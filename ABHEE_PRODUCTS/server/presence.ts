import { Router } from 'express';
import { z } from 'zod';
import { isDbConfigured, query } from './db';
import { ah, rateLimit } from './http';

/**
 * "Who is on the site right now", without websockets.
 *
 * Every open shop tab sends a tiny heartbeat about every 45 seconds while it is visible.
 * Every open admin tab does the same through /api/admin/presence/ping. Anyone heard from
 * in the last ONLINE_SECONDS counts as online. Works on Vercel's serverless functions
 * because nothing has to stay connected.
 */
export const ONLINE_SECONDS = 120;
const KEEP_VISITOR_DAYS = 7;

/** Postgres "table/column does not exist": the database upgrade has not been run yet. */
export function isMissingTable(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === '42P01' || code === '42703';
}

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|lighthouse|headless|monitor|curl|wget/i;

const pingSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  path: z.string().max(300).optional().default('/'),
});

export const presenceRouter = Router();

presenceRouter.post('/presence', rateLimit('presence', 12, 60_000), ah(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = pingSchema.safeParse(req.body);
  const ua = String(req.headers['user-agent'] ?? '');
  if (!parsed.success || !isDbConfigured() || !ua || BOT_UA.test(ua)) {
    res.status(204).end();
    return;
  }
  // Keep only the page path (no query string): it is shown to the owner as "where people are".
  const path = (parsed.data.path.split(/[?#]/)[0] || '/').slice(0, 200);
  try {
    await query(
      `insert into site_visitors (visitor_id, path, first_seen_at, last_seen_at)
       values ($1, $2, now(), now())
       on conflict (visitor_id) do update set path = excluded.path, last_seen_at = now()`,
      [parsed.data.id, path]
    );
    // Housekeeping now and then: forget visitors not seen for a week.
    if (Math.random() < 0.01) {
      void query(`delete from site_visitors where last_seen_at < now() - make_interval(days => $1)`, [KEEP_VISITOR_DAYS]).catch(() => undefined);
    }
  } catch (err) {
    // Never break the shop because of visitor counting (e.g. the upgrade SQL was not run yet).
    if (!isMissingTable(err)) console.error('Visitor heartbeat failed:', err);
  }
  res.status(204).end();
}));

export interface PresenceSummary {
  needsUpgrade: boolean;
  onlineWindowSeconds: number;
  visitors: { now: number; lastHour: number; today: number; pages: Array<{ path: string; count: number }> };
  team: Array<{ id: string; name: string; email: string; role: 'owner' | 'staff'; online: boolean; lastSeenAt: string | null }> | null;
}

/** Live numbers for the admin dashboard. The team list is only for owners. */
export async function presenceSummary(includeTeam: boolean): Promise<PresenceSummary> {
  const empty: PresenceSummary = {
    needsUpgrade: false,
    onlineWindowSeconds: ONLINE_SECONDS,
    visitors: { now: 0, lastHour: 0, today: 0, pages: [] },
    team: null,
  };
  try {
    const [counts] = await query<{ now: number; last_hour: number; today: number }>(
      `select count(*) filter (where last_seen_at > now() - make_interval(secs => $1))::int as now,
              count(*) filter (where last_seen_at > now() - interval '1 hour')::int as last_hour,
              count(*) filter (where last_seen_at >= (date_trunc('day', now() at time zone 'Asia/Colombo') at time zone 'Asia/Colombo'))::int as today
         from site_visitors
        where last_seen_at > now() - interval '2 days'`,
      [ONLINE_SECONDS]
    );
    const pages = await query<{ path: string; count: number }>(
      `select path, count(*)::int as count from site_visitors
        where last_seen_at > now() - make_interval(secs => $1)
        group by path order by count desc, path limit 6`,
      [ONLINE_SECONDS]
    );
    empty.visitors = { now: counts?.now ?? 0, lastHour: counts?.last_hour ?? 0, today: counts?.today ?? 0, pages };
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    empty.needsUpgrade = true;
  }

  if (includeTeam) {
    const rows = await query(
      `select u.id, u.name, u.email, u.role,
              max(s.last_seen_at) as session_seen,
              bool_or(s.last_seen_at > now() - make_interval(secs => $1)) as online,
              u.last_login_at
         from admin_users u
         left join admin_sessions s on s.admin_id = u.id and s.expires_at > now()
        where u.is_active
        group by u.id
        order by bool_or(s.last_seen_at > now() - make_interval(secs => $1)) desc nulls last, max(s.last_seen_at) desc nulls last, u.created_at`,
      [ONLINE_SECONDS]
    );
    // admin_users.last_seen_at (added by the upgrade) remembers people after they sign out.
    let remembered = new Map<string, string>();
    try {
      const seen = await query<{ id: string; last_seen_at: string | null }>(`select id, last_seen_at from admin_users where last_seen_at is not null`);
      remembered = new Map(seen.map((r) => [r.id, r.last_seen_at as string]));
    } catch (err) {
      if (!isMissingTable(err)) throw err;
      empty.needsUpgrade = true;
    }
    const latest = (...vals: Array<string | Date | null | undefined>) => {
      const times = vals.filter(Boolean).map((v) => new Date(v as string).getTime());
      return times.length ? new Date(Math.max(...times)).toISOString() : null;
    };
    empty.team = rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      online: Boolean(r.online),
      lastSeenAt: latest(r.session_seen, remembered.get(r.id), r.last_login_at),
    }));
  }
  return empty;
}

/** Called by the admin panel's heartbeat. Remembers "last seen" even after the session ends. */
export async function touchAdmin(adminId: string): Promise<void> {
  try {
    await query(`update admin_users set last_seen_at = now() where id = $1`, [adminId]);
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }
}
