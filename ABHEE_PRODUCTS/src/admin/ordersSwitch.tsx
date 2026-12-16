import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { CirclePause, CirclePlay } from 'lucide-react';
import { formatReopenTime, isTakingOrders, type OrderingStatus } from '../lib/ordering';
import { api, errorMessage } from './api';
import { Alert, Button, Card, Dialog, Field, TextInput } from './ui';

/* The "Taking orders" on/off switch: a pill in the menu on every page, and a card on the dashboard. */

type Status = OrderingStatus & { needsUpgrade?: boolean };

interface SwitchState {
  status: Status | null;
  open: boolean;
  openDialog: () => void;
}

const Ctx = createContext<SwitchState | null>(null);

export function useOrdersSwitch(): SwitchState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useOrdersSwitch must be used inside OrdersSwitchProvider');
  return v;
}

export function OrdersSwitchProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [dialog, setDialog] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const s = await api<Status>('/orders-switch');
      setStatus((prev) => ({ ...s, needsUpgrade: prev?.needsUpgrade }));
      setClock(Date.now());
    } catch {
      // Keep the last known state. Each page shows its own errors.
    }
  }, []);

  // Keep it fresh: another team member may flip it, and a timed pause ends by itself.
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const open = isTakingOrders(status, clock);
  return (
    <Ctx.Provider value={{ status, open, openDialog: () => setDialog(true) }}>
      {children}
      <OrdersSwitchDialog open={dialog} status={status} takingOrders={open} onClose={() => setDialog(false)} onSaved={(s) => { setStatus(s); setClock(Date.now()); }} />
    </Ctx.Provider>
  );
}

/** Compact pill for the menu (desktop sidebar and phone top bar). */
export function OrdersSwitchPill({ className = '' }: { className?: string }) {
  const { status, open, openDialog } = useOrdersSwitch();
  if (!status) return null;
  const until = !open && status.ordersPausedUntil ? formatReopenTime(status.ordersPausedUntil) : null;
  return (
    <button
      type="button"
      onClick={openDialog}
      aria-label={open ? 'Taking orders. Tap to pause orders.' : 'Orders paused. Tap to start taking orders.'}
      className={`inline-flex items-center gap-2 rounded-full border px-3 h-9 font-heading text-xs font-bold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-abhee-red ${
        open ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] hover:border-[#166534]' : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] hover:border-[#991B1B]'
      } ${className}`}
    >
      <span className={`h-2.5 w-2.5 rounded-full ${open ? 'bg-[#16A34A]' : 'bg-[#DC2626]'}`} aria-hidden="true" />
      <span className="truncate">{open ? 'Taking orders' : until ? `Paused until ${until.replace(/^today at /, '')}` : 'Orders paused'}</span>
    </button>
  );
}

/** Big card at the top of the dashboard. */
export function OrdersSwitchCard() {
  const { status, open, openDialog } = useOrdersSwitch();
  if (!status) return null;
  const until = formatReopenTime(status.ordersPausedUntil);
  return (
    <Card>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${open ? 'bg-[#16A34A]' : 'bg-[#DC2626]'}`} aria-hidden="true" />
          <div>
            <p className="font-heading text-lg font-black text-abhee-ink">{open ? 'Taking orders' : 'Orders are paused'}</p>
            <p className="text-sm text-abhee-muted">
              {open
                ? 'Customers can check out and send their order on WhatsApp.'
                : `Customers can browse and fill their bag, but cannot place an order${until ? ` until ${until}` : ' until you switch orders back on'}.`}
            </p>
            {!open && status.ordersPausedMessage && <p className="text-sm text-abhee-muted mt-1">Note on the shop: “{status.ordersPausedMessage}”</p>}
          </div>
        </div>
        <Button variant={open ? 'danger' : 'primary'} icon={open ? <CirclePause className="w-4 h-4" /> : <CirclePlay className="w-4 h-4" />} onClick={openDialog}>
          {open ? 'Pause orders' : 'Start taking orders'}
        </Button>
      </div>
      {status.needsUpgrade && (
        <Alert tone="warning" className="mt-4">
          The switch works, but the note and the timer need a quick database update. Run supabase/upgrade-v7-order-switch.sql once in Supabase.
        </Alert>
      )}
    </Card>
  );
}

type Length = '1h' | '3h' | 'morning' | 'custom' | 'manual';

/** 8:00 AM tomorrow in Sri Lanka time (UTC+5:30, no daylight saving). */
function tomorrowMorningSriLanka(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  return new Date(`${tomorrow}T08:00:00+05:30`).toISOString();
}

function OrdersSwitchDialog({
  open, status, takingOrders, onClose, onSaved,
}: { open: boolean; status: Status | null; takingOrders: boolean; onClose: () => void; onSaved: (s: Status) => void }) {
  const [length, setLength] = useState<Length>('3h');
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNote(status?.ordersPausedMessage ?? '');
    setCustom('');
    setLength('3h');
  }, [open, status?.ordersPausedMessage]);

  const save = async (ordersEnabled: boolean) => {
    let pausedUntil: string | null = null;
    if (!ordersEnabled) {
      const now = Date.now();
      if (length === '1h') pausedUntil = new Date(now + 60 * 60 * 1000).toISOString();
      if (length === '3h') pausedUntil = new Date(now + 3 * 60 * 60 * 1000).toISOString();
      if (length === 'morning') pausedUntil = tomorrowMorningSriLanka();
      if (length === 'custom') {
        const t = custom ? new Date(custom) : null;
        if (!t || Number.isNaN(t.getTime()) || t.getTime() <= now) {
          setError('Pick a time later than now.');
          return;
        }
        pausedUntil = t.toISOString();
      }
    }
    setBusy(true);
    setError(null);
    try {
      const s = await api<Status>('/orders-switch', { method: 'PUT', body: { ordersEnabled, pausedMessage: ordersEnabled ? '' : note.trim(), pausedUntil } });
      onSaved(s);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const options: { value: Length; label: string }[] = [
    { value: '1h', label: 'For 1 hour' },
    { value: '3h', label: 'For 3 hours' },
    { value: 'morning', label: 'Until tomorrow, 8:00 AM' },
    { value: 'custom', label: 'Until a time I pick' },
    { value: 'manual', label: 'Until I switch it back on' },
  ];

  if (!takingOrders) {
    const until = formatReopenTime(status?.ordersPausedUntil);
    return (
      <Dialog
        open={open}
        title="Start taking orders again?"
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Keep paused
            </Button>
            <Button loading={busy} icon={<CirclePlay className="w-4 h-4" />} onClick={() => void save(true)}>
              Start taking orders
            </Button>
          </>
        }
      >
        <p>Customers will be able to check out and send orders on WhatsApp straight away.</p>
        {until && <p className="mt-2 text-abhee-muted">Otherwise orders switch back on by themselves {until}.</p>}
        {error && <Alert className="mt-3">{error}</Alert>}
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      title="Pause orders"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep taking orders
          </Button>
          <Button variant="danger" loading={busy} icon={<CirclePause className="w-4 h-4" />} onClick={() => void save(false)}>
            Pause orders
          </Button>
        </>
      }
    >
      <p className="text-abhee-muted">Customers can still look around and fill their bag, but checkout is closed and no order is sent to WhatsApp.</p>
      <fieldset className="mt-4">
        <legend className="font-heading text-sm font-bold">How long?</legend>
        <div className="mt-2 space-y-1.5">
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2.5 rounded-xl border border-abhee-line px-3 py-2 cursor-pointer has-[:checked]:border-abhee-red has-[:checked]:bg-abhee-cream">
              <input type="radio" name="pause-length" value={o.value} checked={length === o.value} onChange={() => setLength(o.value)} className="accent-[#CF0F0F]" />
              <span className="font-semibold">{o.label}</span>
            </label>
          ))}
        </div>
        {length === 'custom' && (
          <div className="mt-3">
            <Field label="Switch back on at" htmlFor="pause-until">
              <TextInput id="pause-until" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} />
            </Field>
          </div>
        )}
      </fieldset>
      <div className="mt-4">
        <Field label="Note for customers (optional)" htmlFor="pause-note" hint="Shown on the shop, e.g. “Back this evening. Thank you for waiting!”">
          <TextInput id="pause-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {error && <Alert className="mt-3">{error}</Alert>}
    </Dialog>
  );
}
