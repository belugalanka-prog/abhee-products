import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Eye } from 'lucide-react';
import { api, errorMessage } from './api';
import { timeAgo } from './format';
import { Alert, Card } from './ui';

/* "Live now": shop visitors on the site right now, and which team members are online. */

export interface TeamPresence {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'staff';
  online: boolean;
  lastSeenAt: string | null;
}

export interface Presence {
  needsUpgrade: boolean;
  onlineWindowSeconds: number;
  visitors: { now: number; lastHour: number; today: number; pages: Array<{ path: string; count: number }> };
  team: TeamPresence[] | null;
}

const HEARTBEAT_MS = 60_000;
const REFRESH_MS = 20_000;

/** Keeps the signed-in person marked as "online" while an admin tab is open and visible. */
export function useAdminHeartbeat() {
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === 'visible') void api('/presence/ping', { method: 'POST' }).catch(() => undefined);
    };
    beat();
    const timer = window.setInterval(beat, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', beat);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
    };
  }, []);
}

/** Loads live numbers and refreshes them every 20 seconds while the tab is visible. */
export function usePresence() {
  const [data, setData] = useState<Presence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const load = useCallback(async () => {
    if (busy.current || document.visibilityState !== 'visible') return;
    busy.current = true;
    try {
      setData(await api<Presence>('/presence'));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      busy.current = false;
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [load]);
  return { data, error, reload: load };
}

export function OnlineDot({ online, className = '' }: { online: boolean; className?: string }) {
  return (
    <span className={`relative inline-flex w-2.5 h-2.5 shrink-0 ${className}`} aria-hidden="true">
      {online && <span className="absolute inset-0 rounded-full bg-[#16A34A] opacity-60 motion-safe:animate-ping" />}
      <span className={`relative inline-flex w-2.5 h-2.5 rounded-full ${online ? 'bg-[#16A34A]' : 'bg-[#CBC3B6]'}`} />
    </span>
  );
}

export function lastSeenText(p: Pick<TeamPresence, 'online' | 'lastSeenAt'>): string {
  if (p.online) return 'Online now';
  if (!p.lastSeenAt) return 'Not seen yet';
  return `Last seen ${timeAgo(p.lastSeenAt)}`;
}

const titleCase = (slug: string) =>
  decodeURIComponent(slug)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Turns a shop address like /product/roasted-curry-powder into "Roasted Curry Powder". */
export function pageLabel(path: string): string {
  const p = path.replace(/\/+$/, '') || '/';
  const fixed: Record<string, string> = {
    '/': 'Home page',
    '/shop': 'Shop',
    '/cart': 'Cart',
    '/checkout': 'Checkout',
    '/about': 'About us',
    '/contact': 'Contact',
    '/privacy': 'Privacy policy',
    '/cancellation-refund': 'Refund policy',
  };
  if (fixed[p]) return fixed[p];
  const m = /^\/(product|category)\/([^/]+)/.exec(p);
  if (m) return `${titleCase(m[2])}${m[1] === 'category' ? ' (category)' : ''}`;
  return p;
}

function Stat({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div>
      <p className={`font-heading font-black tabular-nums ${strong ? 'text-4xl text-abhee-ink' : 'text-2xl'}`}>{value}</p>
      <p className="mt-0.5 text-xs font-semibold text-abhee-muted">{label}</p>
    </div>
  );
}

/** Dashboard card. Owners also see who in the team is online. */
export function LiveNowCard() {
  const { data, error } = usePresence();
  const v = data?.visitors;
  const team = data?.team ?? null;
  const onlineTeam = team?.filter((t) => t.online).length ?? 0;
  const minutes = Math.round((data?.onlineWindowSeconds ?? 120) / 60);

  return (
    <div className={`grid gap-6 ${team ? 'lg:grid-cols-5' : ''}`}>
      <Card
        className={team ? 'lg:col-span-3' : ''}
        title={
          <span className="inline-flex items-center gap-2">
            <OnlineDot online={(v?.now ?? 0) > 0} /> Live on your shop
          </span>
        }
        actions={<span className="text-xs text-abhee-muted">Updates every 20 seconds</span>}
      >
        {error && !data && <Alert>{error}</Alert>}
        {data?.needsUpgrade && (
          <Alert tone="warning" className="mb-4">
            Visitor counting is waiting for a quick database update. Run <strong>upgrade-v6-online.sql</strong> once in Supabase → SQL Editor.
          </Alert>
        )}
        {!data && !error && <p className="text-sm text-abhee-muted">Loading…</p>}
        {v && (
          <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:gap-8">
            <div className="flex sm:flex-col gap-6 sm:gap-4">
              <Stat label={`On the site now (last ${minutes} min)`} value={v.now} strong />
              <div className="flex gap-6">
                <Stat label="Last hour" value={v.lastHour} />
                <Stat label="Today" value={v.today} />
              </div>
            </div>
            <div className="min-w-0">
              <p className="font-heading text-xs font-bold uppercase tracking-wider text-abhee-muted mb-2">Looking at right now</p>
              {v.pages.length === 0 ? (
                <p className="text-sm text-abhee-muted">Nobody is browsing at the moment. This fills in as soon as someone opens the shop.</p>
              ) : (
                <ul className="space-y-1.5">
                  {v.pages.map((p) => (
                    <li key={p.path} className="flex items-center justify-between gap-3 text-sm">
                      <a href={p.path} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 min-w-0 hover:underline">
                        <Eye className="w-3.5 h-3.5 shrink-0 text-abhee-muted" aria-hidden="true" />
                        <span className="truncate">{pageLabel(p.path)}</span>
                      </a>
                      <span className="font-heading font-bold tabular-nums">{p.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>

      {team && (
        <Card
          className="lg:col-span-2"
          title={`Team online (${onlineTeam} of ${team.length})`}
          actions={
            <Link to="/team" className="inline-flex items-center gap-1 text-sm font-bold text-abhee-red hover:underline">
              Team <ArrowRight className="w-4 h-4" />
            </Link>
          }
        >
          <ul className="divide-y divide-abhee-line -my-2">
            {team.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5">
                <OnlineDot online={t.online} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">
                    {t.name || t.email} <span className="text-xs font-normal text-abhee-muted">· {t.role === 'owner' ? 'Owner' : 'Staff'}</span>
                  </p>
                </div>
                <span className={`text-xs whitespace-nowrap ${t.online ? 'font-bold text-[#15803D]' : 'text-abhee-muted'}`}>{lastSeenText(t)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
