import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Tells the server "someone is looking at the shop" about every 45 seconds while the tab is
 * visible, so the admin dashboard can show how many people are on the site right now.
 * Sends only a random browser id and the page path: no names, cookies or personal data.
 */
const KEY = 'abhee_visitor_id';
const EVERY_MS = 45_000;

function visitorId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'nostorage' + Math.random().toString(36).slice(2, 14);
  }
}

function ping(path: string) {
  if (document.visibilityState !== 'visible') return;
  void fetch('/api/presence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: visitorId(), path }),
    keepalive: true,
    credentials: 'omit',
  }).catch(() => undefined);
}

export function useVisitorHeartbeat() {
  const { pathname } = useLocation();
  useEffect(() => {
    ping(pathname);
    const timer = window.setInterval(() => ping(pathname), EVERY_MS);
    const onVisible = () => ping(pathname);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pathname]);
}
