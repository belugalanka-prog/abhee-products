import { Clock } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatReopenTime } from '../../lib/ordering';

/** Shown instead of "Checkout" while the owner has paused orders. */
export function OrdersPausedNotice({ compact = false }: { compact?: boolean }) {
  const { ordering } = useStore();
  const back = formatReopenTime(ordering?.ordersPausedUntil);
  const note = ordering?.ordersPausedMessage?.trim();
  return (
    <div role="status" className={`rounded-2xl border border-[#F99A16]/40 bg-[#FFF8E6] text-[#181210] ${compact ? 'p-4' : 'p-6 sm:p-7'}`}>
      <div className="flex items-start gap-3">
        <Clock className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} text-[#B45309] shrink-0 mt-0.5`} aria-hidden="true" />
        <div>
          <p className={`font-heading font-black ${compact ? 'text-sm' : 'text-lg'}`}>We're not taking orders right now</p>
          {note && <p className="mt-1 text-sm text-[#574942]">{note}</p>}
          <p className="mt-1 text-sm text-[#574942]">
            {back ? `Orders open again ${back}.` : 'Please check back a little later.'} Your bag is saved on this device, so you can place
            your order then.
          </p>
        </div>
      </div>
    </div>
  );
}

/** One line for the top of every page while orders are paused. */
export function OrdersPausedBar() {
  const { ordering } = useStore();
  const back = formatReopenTime(ordering?.ordersPausedUntil);
  const note = ordering?.ordersPausedMessage?.trim();
  return (
    <div role="status" className="bg-[#FFE52A] text-[#181210] px-4 py-2 text-center text-xs sm:text-sm font-heading font-bold">
      <Clock className="inline w-4 h-4 mr-1.5 -mt-0.5" aria-hidden="true" />
      We're not taking orders right now{back ? `. Back ${back}` : ''}.{note ? ` ${note}` : ''}
    </div>
  );
}
