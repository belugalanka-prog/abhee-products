import type { SiteSettings } from '../types/store';

export type OrderingStatus = Pick<SiteSettings, 'ordersEnabled' | 'ordersPausedMessage' | 'ordersPausedUntil'>;

const SHOP_TIME_ZONE = 'Asia/Colombo';

/** True when the shop takes orders now. A timed pause counts as over once its time has passed. */
export function isTakingOrders(s: Partial<OrderingStatus> | null | undefined, now = Date.now()): boolean {
  if (!s || s.ordersEnabled !== false) return true;
  return Boolean(s.ordersPausedUntil && Date.parse(s.ordersPausedUntil) <= now);
}

function dayKey(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: SHOP_TIME_ZONE });
}

/** "today at 6:00 PM", "tomorrow at 8:00 AM" or "Mon 22 Dec at 8:00 AM", in Sri Lanka time. */
export function formatReopenTime(iso: string | null | undefined, now = new Date()): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const time = at.toLocaleTimeString('en-US', { timeZone: SHOP_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  if (dayKey(at) === dayKey(now)) return `today at ${time}`;
  if (dayKey(at) === dayKey(tomorrow)) return `tomorrow at ${time}`;
  const day = at.toLocaleDateString('en-GB', { timeZone: SHOP_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });
  return `${day} at ${time}`;
}
