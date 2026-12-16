import test from 'node:test';
import assert from 'node:assert/strict';
import { formatReopenTime, isTakingOrders } from './ordering';

const now = Date.parse('2026-12-16T10:00:00Z'); // 3:30 PM in Sri Lanka

test('open when switched on, or before settings load', () => {
  assert.equal(isTakingOrders(null, now), true);
  assert.equal(isTakingOrders({ ordersEnabled: true, ordersPausedUntil: null }, now), true);
});

test('closed while paused', () => {
  assert.equal(isTakingOrders({ ordersEnabled: false, ordersPausedUntil: null }, now), false);
  assert.equal(isTakingOrders({ ordersEnabled: false, ordersPausedUntil: '2026-12-16T12:00:00Z' }, now), false);
});

test('opens again once the pause time has passed', () => {
  assert.equal(isTakingOrders({ ordersEnabled: false, ordersPausedUntil: '2026-12-16T09:59:00Z' }, now), true);
});

test('reopen time is shown in Sri Lanka time', () => {
  const d = new Date(now);
  assert.equal(formatReopenTime('2026-12-16T12:30:00Z', d), 'today at 6:00 PM');
  assert.equal(formatReopenTime('2026-12-17T02:30:00Z', d), 'tomorrow at 8:00 AM');
  assert.equal(formatReopenTime('2026-12-22T02:30:00Z', d), 'Tue 22 Dec at 8:00 AM');
  assert.equal(formatReopenTime(null, d), null);
});
