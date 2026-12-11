import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer, Save } from 'lucide-react';
import type { Order, SiteSettings } from '../../types/store';
import { formatLkr, formatPhoneDisplay } from '../../lib/whatsapp';
import { api, errorMessage } from '../api';
import { useApi, useFlash } from '../hooks';
import { Alert, Button, Card, Field, PageHeader, Select, Spinner, TextInput } from '../ui';

/* ------------------------------------------------------------------------ */
/* Layout options (saved for everyone)                                       */
/* ------------------------------------------------------------------------ */

const FIELDS = [
  { key: 'logo', label: 'Logo' },
  { key: 'from', label: 'From (your details)' },
  { key: 'email', label: 'Your email' },
  { key: 'note', label: 'Customer note' },
  { key: 'weight', label: 'Weights' },
  { key: 'prices', label: 'Item prices' },
  { key: 'cod', label: 'Amount to collect (COD)' },
  { key: 'courier', label: 'Courier and tracking' },
  { key: 'signatures', label: 'Delivered by / Received by' },
  { key: 'footer', label: 'Footer note' },
] as const;
type FieldKey = (typeof FIELDS)[number]['key'];

interface Template {
  widthMm: number;
  heightMm: number;
  title: string;
  copiesPerOrder: number;
  accent: string;
  footerNote: string;
  show: Partial<Record<FieldKey, boolean>>;
}

const SIZES = [
  { id: 'a4-8', label: '1/8 of A4 (105 × 74 mm)', w: 105, h: 74.25 },
  { id: 'a4-4', label: '1/4 of A4 (148 × 105 mm)', w: 148.5, h: 105 },
  { id: 'a4-2', label: '1/2 of A4 (210 × 148 mm)', w: 210, h: 148.5 },
  { id: 'a4-1', label: 'Full A4 (210 × 297 mm)', w: 210, h: 297 },
] as const;

const DEFAULT_TEMPLATE: Template = {
  widthMm: 105,
  heightMm: 74.25,
  title: 'DELIVERY / GOODS RECEIPT',
  copiesPerOrder: 1,
  accent: '#CF0F0F',
  footerNote: 'Thank you for buying ABHEE PRODUCTS. Please check the parcel before signing.',
  show: { logo: true, from: true, email: true, note: true, weight: true, prices: false, cod: true, courier: true, signatures: true, footer: true },
};

const A4 = { w: 210, h: 297 };

/* ------------------------------------------------------------------------ */

export function DeliveryLabelsPage() {
  const [params] = useSearchParams();
  const ids = (params.get('ids') || '').split(',').filter(Boolean);
  const orders = useApi<{ orders: Order[] }>(ids.length ? `/orders/by-ids?ids=${ids.join(',')}` : null);
  const settings = useApi<{ settings: SiteSettings }>('/settings');
  const saved = useApi<{ template: Partial<Template> | null }>('/delivery-label-template');
  const [tpl, setTpl] = useState<Template>(DEFAULT_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useFlash();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (saved.data?.template) setTpl({ ...DEFAULT_TEMPLATE, ...saved.data.template, show: { ...DEFAULT_TEMPLATE.show, ...saved.data.template.show } });
  }, [saved.data]);

  const setT = <K extends keyof Template>(k: K, v: Template[K]) => setTpl((t) => ({ ...t, [k]: v }));
  const sizeId = SIZES.find((x) => x.w === tpl.widthMm && x.h === tpl.heightMm)?.id ?? 'custom';
  const perRow = Math.max(1, Math.floor((A4.w + 0.01) / tpl.widthMm));
  const perCol = Math.max(1, Math.floor((A4.h + 0.01) / tpl.heightMm));
  const perPage = perRow * perCol;

  const list = orders.data?.orders ?? [];
  const labels = useMemo(() => list.flatMap((o) => Array.from({ length: tpl.copiesPerOrder }, () => o)), [list, tpl.copiesPerOrder]);
  const pages = Math.max(1, Math.ceil(labels.length / perPage));
  const s = settings.data?.settings;

  const saveTemplate = async () => {
    setSaving(true);
    setError(null);
    try {
      await api('/delivery-label-template', { method: 'PUT', body: tpl });
      setFlash('Delivery label layout saved for everyone.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (!ids.length) {
    return (
      <>
        <PageHeader title="Delivery labels" back={<BackLink />} />
        <Alert tone="info">
          Open <Link className="underline font-semibold" to="/orders">Orders</Link>, tick the orders you are sending, then press <b>Delivery labels</b>.
        </Alert>
      </>
    );
  }
  if (orders.loading || settings.loading || saved.loading) return <Spinner />;
  const loadError = orders.error || settings.error || saved.error;
  const missingCall = list.filter((o) => !o.customerCallPhone).length;
  const cancelled = list.filter((o) => o.status === 'cancelled').length;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          back={<BackLink />}
          title={`Delivery labels · ${list.length} order${list.length === 1 ? '' : 's'}`}
          description="Stick one on the outside of each parcel. Ask the customer to sign the Received by box."
          actions={
            <>
              <Button variant="secondary" icon={<Save className="w-4 h-4" />} loading={saving} onClick={() => void saveTemplate()}>
                Save layout
              </Button>
              <Button icon={<Printer className="w-4 h-4" />} disabled={!list.length || !s} onClick={() => window.print()}>
                Print {labels.length} label{labels.length === 1 ? '' : 's'}
              </Button>
            </>
          }
        />
        {flash && <Alert tone="success" className="mb-4">{flash}</Alert>}
        {(error || loadError) && <Alert className="mb-4">{error || loadError}</Alert>}
        {cancelled > 0 && <Alert tone="warning" className="mb-4">{cancelled} of these orders {cancelled === 1 ? 'is' : 'are'} cancelled.</Alert>}
        {missingCall > 0 && (
          <Alert tone="info" className="mb-4">
            {missingCall} older order{missingCall === 1 ? ' was' : 's were'} placed before the second number was asked for, so only the WhatsApp number is printed.
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <Card title="Layout">
            <div className="space-y-4">
              <Field label="Size" htmlFor="d-size" hint={`${perPage} fit on one A4 · ${pages} page${pages === 1 ? '' : 's'}`}>
                <Select
                  id="d-size"
                  value={sizeId}
                  onChange={(e) => {
                    const size = SIZES.find((x) => x.id === e.target.value);
                    if (size) setTpl((t) => ({ ...t, widthMm: size.w, heightMm: size.h }));
                  }}
                >
                  {SIZES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  <option value="custom">Custom size</option>
                </Select>
              </Field>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Width mm" htmlFor="d-w">
                  <TextInput id="d-w" type="number" min={50} max={210} value={tpl.widthMm} onChange={(e) => setT('widthMm', Math.min(210, Number(e.target.value) || 50))} />
                </Field>
                <Field label="Height mm" htmlFor="d-h">
                  <TextInput id="d-h" type="number" min={40} max={297} value={tpl.heightMm} onChange={(e) => setT('heightMm', Math.min(297, Number(e.target.value) || 40))} />
                </Field>
                <Field label="Colour" htmlFor="d-accent">
                  <TextInput id="d-accent" type="color" className="h-[42px] p-1" value={tpl.accent} onChange={(e) => setT('accent', e.target.value)} />
                </Field>
              </div>
              <div className="grid grid-cols-[1fr_6rem] gap-3">
                <Field label="Title" htmlFor="d-title">
                  <TextInput id="d-title" value={tpl.title} onChange={(e) => setT('title', e.target.value)} />
                </Field>
                <Field label="Copies each" htmlFor="d-copies">
                  <Select id="d-copies" value={tpl.copiesPerOrder} onChange={(e) => setT('copiesPerOrder', Number(e.target.value))}>
                    {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </Field>
              </div>
              <Field label="Footer note" htmlFor="d-note">
                <TextInput id="d-note" value={tpl.footerNote} onChange={(e) => setT('footerNote', e.target.value)} />
              </Field>
              <fieldset>
                <legend className="font-heading text-xs font-bold uppercase tracking-wider text-abhee-ink mb-2">Show on the label</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                  {FIELDS.map((f) => (
                    <label key={f.key} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-abhee-red"
                        checked={tpl.show[f.key] !== false}
                        onChange={(e) => setTpl((t) => ({ ...t, show: { ...t.show, [f.key]: e.target.checked } }))}
                      />
                      {f.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="text-xs text-abhee-muted">
                In the print window choose A4, scale 100% (actual size) and margins None. Use "Copies each" 2 to keep one for your records.
              </p>
            </div>
          </Card>

          <Card title="Preview (actual size)">
            {s && list.length ? (
              <div className="overflow-auto space-y-4">
                {list.map((o) => <DeliveryLabel key={o.id} order={o} settings={s} tpl={tpl} />)}
              </div>
            ) : (
              <p className="text-sm text-abhee-muted">No orders found.</p>
            )}
          </Card>
        </div>
      </div>

      {/* Only this part is printed. */}
      {s && list.length > 0 && (
        <div className="hidden print:block">
          <style>{`@page { size: A4; margin: 0; } html, body { background: #fff !important; }`}</style>
          {Array.from({ length: pages }).map((_, page) => (
            <div
              key={page}
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${perRow}, ${tpl.widthMm}mm)`,
                gridAutoRows: `${tpl.heightMm}mm`,
                breakAfter: page < pages - 1 ? 'page' : 'auto',
              }}
            >
              {labels.slice(page * perPage, (page + 1) * perPage).map((o, i) => (
                <DeliveryLabel key={`${o.id}-${i}`} order={o} settings={s} tpl={tpl} cutLines />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function BackLink() {
  return (
    <Link to="/orders" className="inline-flex items-center gap-1 text-sm font-semibold text-abhee-muted hover:text-abhee-ink">
      <ArrowLeft className="w-4 h-4" /> Orders
    </Link>
  );
}

/* ------------------------------------------------------------------------ */
/* The label, drawn in millimetres so it prints at the real size             */
/* ------------------------------------------------------------------------ */

const fmtKg = (g: number) => (g >= 1000 ? `${(g / 1000).toLocaleString('en-LK', { maximumFractionDigits: 2 })} kg` : `${g} g`);

function DeliveryLabel({ order, settings, tpl, cutLines = false }: { order: Order; settings: SiteSettings; tpl: Template; cutLines?: boolean }) {
  const on = (k: FieldKey) => tpl.show[k] !== false;
  const base = Math.max(5.5, Math.min(11, tpl.heightMm / 11.5, tpl.widthMm / 16));
  const pt = (m: number) => `${(base * m).toFixed(2)}pt`;
  const line = 0.25;
  const border = `${line}mm solid #181210`;
  const accent = tpl.accent;

  const totalPackages = order.items.reduce((n, i) => n + i.quantity, 0);
  const weightKnown = order.items.every((i) => i.weightGrams);
  const totalGrams = order.items.reduce((n, i) => n + (i.weightGrams ?? 0) * i.quantity, 0);
  const date = new Date(order.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const paid = order.paymentStatus === 'paid';

  // Fit the item list into the space left after the fixed parts of the label.
  const rowMm = base * 0.3528 * 1.45;
  const fixedMm = 40 * (base / 6.45) + (on('signatures') ? 0 : -6) + (on('cod') || on('courier') ? 0 : -4);
  const maxRows = Math.max(1, Math.floor((tpl.heightMm - fixedMm) / rowMm));
  const shown = order.items.length > maxRows ? order.items.slice(0, maxRows - 1) : order.items;
  const hidden = order.items.length - shown.length;

  const head: CSSProperties = {
    background: accent,
    color: '#fff',
    fontFamily: 'var(--font-heading)',
    fontWeight: 800,
    fontSize: pt(0.9),
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    padding: '0.5mm 1.5mm',
    WebkitPrintColorAdjust: 'exact',
    printColorAdjust: 'exact',
  };
  const cell: CSSProperties = { padding: '0.5mm 1.5mm', borderTop: border, verticalAlign: 'top' };

  return (
    <div
      style={{
        width: `${tpl.widthMm}mm`,
        height: `${tpl.heightMm}mm`,
        padding: '2.5mm',
        boxSizing: 'border-box',
        outline: cutLines ? '0.2mm dashed #bbb' : 'none',
        outlineOffset: '-0.1mm',
        background: '#fff',
        color: '#181210',
        fontFamily: 'var(--font-body)',
        fontSize: pt(1),
        lineHeight: 1.22,
        breakInside: 'avoid',
        overflow: 'hidden',
      }}
    >
      <div style={{ border, height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
        {/* Title, order number and date */}
        <div style={{ display: 'flex', alignItems: 'stretch' }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '1.5mm', padding: '1mm 1.5mm' }}>
            {on('logo') && settings.logoUrl && <img src={settings.logoUrl} alt="" style={{ height: pt(2.6), width: 'auto' }} />}
            <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: pt(1.45), lineHeight: 1.05 }}>{tpl.title}</span>
          </div>
          <div style={{ borderLeft: border, fontSize: pt(0.95), minWidth: '34%' }}>
            <div style={{ padding: '0.5mm 1.5mm', borderBottom: border }}>
              No: <b style={{ fontFamily: 'var(--font-heading)' }}>{order.orderNumber}</b>
            </div>
            <div style={{ padding: '0.5mm 1.5mm' }}>Date: {date}</div>
          </div>
        </div>

        {/* From / Deliver to */}
        <div style={{ display: 'grid', gridTemplateColumns: on('from') ? '1fr 1.25fr' : '1fr', borderTop: border }}>
          {on('from') && (
            <div style={{ borderRight: border, minWidth: 0 }}>
              <div style={head}>Received from</div>
              <div style={{ padding: '0.6mm 1.5mm', fontSize: pt(0.92) }}>
                <div style={{ fontWeight: 800 }}>{settings.brandName}</div>
                {settings.businessAddress && <div>{settings.businessAddress}</div>}
                {settings.whatsappNumber && <div>WhatsApp: {formatPhoneDisplay(settings.whatsappNumber)}</div>}
                {settings.phoneNumber && <div>Call: {formatPhoneDisplay(settings.phoneNumber)}</div>}
                {on('email') && settings.email && <div>{settings.email}</div>}
              </div>
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={head}>Deliver to</div>
            <div style={{ padding: '0.6mm 1.5mm' }}>
              <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: pt(1.2) }}>{order.customerName}</div>
              <div style={{ fontSize: pt(1.05) }}>{order.deliveryAddress}</div>
              <div style={{ fontSize: pt(1.05), fontWeight: 700 }}>
                {order.city}, {order.district}
                {order.postalCode ? ` ${order.postalCode}` : ''}
              </div>
              <div style={{ fontWeight: 700 }}>
                WhatsApp: {order.customerPhone}
                {order.customerCallPhone && <> · Call: {order.customerCallPhone}</>}
              </div>
              {on('note') && order.deliveryInstructions && <div style={{ fontStyle: 'italic' }}>Note: {order.deliveryInstructions}</div>}
            </div>
          </div>
        </div>

        {/* Items */}
        <div style={{ flex: 1, minHeight: 0, borderTop: border, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: pt(0.95) }}>
            <thead>
              <tr>
                <th style={{ ...head, textAlign: 'center', width: '12%' }}>Qty</th>
                <th style={{ ...head, textAlign: 'left' }}>Description</th>
                <th style={{ ...head, textAlign: 'left', width: '18%' }}>Pack size</th>
                {on('weight') && <th style={{ ...head, textAlign: 'right', width: '16%' }}>Weight</th>}
                {on('prices') && <th style={{ ...head, textAlign: 'right', width: '18%' }}>Amount</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id}>
                  <td style={{ ...cell, textAlign: 'center', fontWeight: 800 }}>{i.quantity}</td>
                  <td style={cell}>{i.productName}</td>
                  <td style={cell}>{i.variantLabel}</td>
                  {on('weight') && <td style={{ ...cell, textAlign: 'right' }}>{i.weightGrams ? fmtKg(i.weightGrams * i.quantity) : '—'}</td>}
                  {on('prices') && <td style={{ ...cell, textAlign: 'right' }}>{formatLkr(i.lineTotalLkr)}</td>}
                </tr>
              ))}
              {hidden > 0 && (
                <tr>
                  <td style={cell} />
                  <td style={{ ...cell, fontStyle: 'italic' }} colSpan={2 + (on('weight') ? 1 : 0) + (on('prices') ? 1 : 0)}>
                    + {hidden} more item{hidden === 1 ? '' : 's'} (see order {order.orderNumber})
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Payment and courier */}
        {(on('cod') || on('courier')) && (
          <div style={{ display: 'flex', borderTop: border, fontSize: pt(0.95) }}>
            {on('cod') && (
              <div
                style={{
                  padding: '0.7mm 1.5mm',
                  fontFamily: 'var(--font-heading)',
                  fontWeight: 900,
                  fontSize: pt(1.15),
                  background: paid ? '#DCFCE7' : '#FFE52A',
                  borderRight: on('courier') ? border : undefined,
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
              >
                {paid ? 'PAID · do not collect' : `COD: collect ${formatLkr(order.totalLkr)}`}
              </div>
            )}
            {on('courier') && (
              <div style={{ padding: '0.7mm 1.5mm', flex: 1, alignSelf: 'center' }}>
                Courier: <b>{order.courier.courierCompany || '________'}</b>
                {'  '}Tracking: <b>{order.courier.trackingNumber || '________'}</b>
              </div>
            )}
          </div>
        )}

        {/* Signature row, like a goods receipt */}
        {on('signatures') && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: pt(0.85), tableLayout: 'fixed' }}>
            <thead>
              <tr>
                {['Delivered by', on('weight') ? 'Total weight' : null, 'Total packages', 'Order no', 'Received by'].filter(Boolean).map((h) => (
                  <th key={h} style={{ ...head, fontSize: pt(0.78), textAlign: 'center', borderLeft: '0.2mm solid #fff' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr style={{ height: `${Math.max(5, base * 0.9)}mm` }}>
                <td style={{ ...cell, borderRight: border }} />
                {on('weight') && <td style={{ ...cell, textAlign: 'center', borderRight: border, fontWeight: 700 }}>{totalGrams ? `${weightKnown ? '' : '≈ '}${fmtKg(totalGrams)}` : '—'}</td>}
                <td style={{ ...cell, textAlign: 'center', borderRight: border, fontWeight: 700 }}>{totalPackages}</td>
                <td style={{ ...cell, textAlign: 'center', borderRight: border, fontWeight: 700 }}>{order.orderNumber}</td>
                <td style={cell} />
              </tr>
            </tbody>
          </table>
        )}
        {on('footer') && tpl.footerNote && (
          <div style={{ borderTop: border, padding: '0.4mm 1.5mm', fontSize: pt(0.78), fontStyle: 'italic', textAlign: 'center' }}>{tpl.footerNote}</div>
        )}
      </div>
    </div>
  );
}
