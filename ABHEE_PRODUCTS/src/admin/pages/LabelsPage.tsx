import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Save } from 'lucide-react';
import type { Product, SiteSettings } from '../../types/store';
import { buildWhatsAppUrl, formatLkr, formatPhoneDisplay } from '../../lib/whatsapp';
import { api, errorMessage } from '../api';
import { useApi, useFlash } from '../hooks';
import { Alert, Button, Card, Field, PageHeader, Select, Spinner, TextArea, TextInput, Toggle } from '../ui';

/* ------------------------------------------------------------------------ */
/* Layout (saved for everyone) and the fields a label can show               */
/* ------------------------------------------------------------------------ */

const FIELDS = [
  { key: 'logo', label: 'Logo' },
  { key: 'sinhala', label: 'Sinhala name' },
  { key: 'weight', label: 'Net weight' },
  { key: 'price', label: 'Price' },
  { key: 'ingredients', label: 'Ingredients' },
  { key: 'storage', label: 'Storage instructions' },
  { key: 'batch', label: 'Batch number' },
  { key: 'dates', label: 'Packed and best before dates' },
  { key: 'madeBy', label: 'Made and packed by' },
  { key: 'phones', label: 'WhatsApp and call numbers' },
  { key: 'email', label: 'Email' },
  { key: 'website', label: 'Website' },
  { key: 'regNo', label: 'Registration number' },
  { key: 'qr', label: 'WhatsApp QR code' },
  { key: 'note', label: 'Footer note' },
] as const;
type FieldKey = (typeof FIELDS)[number]['key'];

interface Template {
  widthMm: number;
  heightMm: number;
  shelfLifeMonths: number;
  regNo: string;
  madeBy: string;
  footerNote: string;
  accent: string;
  show: Partial<Record<FieldKey, boolean>>;
}

const SIZES = [
  { id: 'a4-8', label: '1/8 of A4 (105 × 74 mm)', w: 105, h: 74.25 },
  { id: 'a4-16', label: '1/16 of A4 (52 × 74 mm)', w: 52.5, h: 74.25 },
  { id: 'a4-4', label: '1/4 of A4 (148 × 105 mm)', w: 148.5, h: 105 },
  { id: 's-100x50', label: 'Sticker 100 × 50 mm', w: 100, h: 50 },
  { id: 's-90x60', label: 'Sticker 90 × 60 mm', w: 90, h: 60 },
] as const;

const DEFAULT_TEMPLATE: Template = {
  widthMm: 105,
  heightMm: 74.25,
  shelfLifeMonths: 12,
  regNo: '',
  madeBy: '',
  footerNote: 'Store in a cool, dry place. Close tightly after use.',
  accent: '#CF0F0F',
  show: Object.fromEntries(FIELDS.map((f) => [f.key, f.key !== 'regNo' && f.key !== 'storage'])) as Template['show'],
};

/** Labels are tiled edge to edge so 1/8, 1/4 and 1/16 of A4 fit exactly. */
const PAGE_MARGIN_MM = 0;
const A4 = { w: 210, h: 297 };

const iso = (d: Date) => d.toLocaleDateString('en-CA');
function addMonths(isoDate: string, months: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setMonth(d.getMonth() + months);
  d.setDate(d.getDate() - 1);
  return iso(d);
}
const nice = (isoDate: string) => {
  const d = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

/* ------------------------------------------------------------------------ */

export function LabelsPage() {
  const products = useApi<{ products: Product[] }>('/products');
  const settings = useApi<{ settings: SiteSettings }>('/settings');
  const saved = useApi<{ template: Partial<Template> | null }>('/label-template');

  const [tpl, setTpl] = useState<Template>(DEFAULT_TEMPLATE);
  const [productId, setProductId] = useState('');
  const [variantId, setVariantId] = useState('');
  const [batch, setBatch] = useState('');
  const [packedOn, setPackedOn] = useState(iso(new Date()));
  const [bestBefore, setBestBefore] = useState('');
  const [bestBeforeTouched, setBestBeforeTouched] = useState(false);
  const [priceOverride, setPriceOverride] = useState('');
  const [ingredients, setIngredients] = useState('');
  const [copies, setCopies] = useState('8');
  const [qr, setQr] = useState('');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useFlash();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (saved.data?.template) setTpl({ ...DEFAULT_TEMPLATE, ...saved.data.template, show: { ...DEFAULT_TEMPLATE.show, ...saved.data.template.show } });
  }, [saved.data]);

  const list = products.data?.products ?? [];
  const product = list.find((p) => p.id === productId) ?? null;
  const variant = product?.variants.find((v) => v.id === variantId) ?? null;
  const s = settings.data?.settings;

  // Pick the first product and size so the preview is never empty.
  useEffect(() => {
    if (!productId && list.length) setProductId(list[0].id);
  }, [list, productId]);
  useEffect(() => {
    if (product && !product.variants.some((v) => v.id === variantId)) setVariantId(product.variants[0]?.id ?? '');
    if (product) setIngredients(product.ingredients || '');
    setPriceOverride('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);
  useEffect(() => {
    if (!product) return;
    const d = packedOn.replace(/-/g, '').slice(2);
    setBatch(`${(variant?.sku || product.sku || 'ABH').toUpperCase()}-${d}`);
  }, [product, variant, packedOn]);
  useEffect(() => {
    if (!bestBeforeTouched) setBestBefore(addMonths(packedOn, tpl.shelfLifeMonths));
  }, [packedOn, tpl.shelfLifeMonths, bestBeforeTouched]);

  const whatsappUrl = s ? buildWhatsAppUrl(s.whatsappNumber, `Hello ${s.brandName}, I would like to reorder ${product?.name ?? ''}.`) : '';
  useEffect(() => {
    if (!whatsappUrl) return setQr('');
    QRCode.toDataURL(whatsappUrl, { margin: 0, width: 240, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [whatsappUrl]);

  const setT = <K extends keyof Template>(k: K, v: Template[K]) => setTpl((t) => ({ ...t, [k]: v }));
  const toggle = (k: FieldKey, v: boolean) => setTpl((t) => ({ ...t, show: { ...t.show, [k]: v } }));

  const sizeId = SIZES.find((x) => x.w === tpl.widthMm && x.h === tpl.heightMm)?.id ?? 'custom';
  const perRow = Math.max(1, Math.floor((A4.w - PAGE_MARGIN_MM * 2 + 0.01) / tpl.widthMm));
  const perCol = Math.max(1, Math.floor((A4.h - PAGE_MARGIN_MM * 2 + 0.01) / tpl.heightMm));
  const perPage = perRow * perCol;
  const count = Math.min(Math.max(parseInt(copies, 10) || 1, 1), 400);
  const pages = Math.ceil(count / perPage);

  const saveTemplate = async () => {
    setSaving(true);
    setError(null);
    try {
      await api('/label-template', { method: 'PUT', body: tpl });
      setFlash('Label layout saved for everyone.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const data: LabelData | null =
    product && s
      ? {
          brand: s.brandName,
          logo: s.logoUrl,
          name: product.name,
          sinhala: product.sinhalaName,
          weight: variant ? variant.label || `${variant.weightGrams} g` : '',
          price: priceOverride ? Number(priceOverride) : variant?.priceLkr ?? null,
          ingredients,
          storage: product.storageInstructions,
          batch,
          packedOn: nice(packedOn),
          bestBefore: nice(bestBefore),
          madeBy: tpl.madeBy || [s.brandName, s.businessAddress].filter(Boolean).join(', '),
          whatsapp: formatPhoneDisplay(s.whatsappNumber),
          call: formatPhoneDisplay(s.phoneNumber),
          email: s.email,
          website: window.location.host,
          regNo: tpl.regNo,
          note: tpl.footerNote,
          qr,
        }
      : null;

  if (products.loading || settings.loading || saved.loading) return <Spinner />;
  const loadError = products.error || settings.error || saved.error;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Product labels"
          description="Labels for each spice pack (the delivery label for the parcel is under Delivery labels). Pick the product and size, check the dates, then print on plain A4 or sticker paper."
          actions={
            <>
              <Button variant="secondary" icon={<Save className="w-4 h-4" />} loading={saving} onClick={() => void saveTemplate()}>
                Save layout
              </Button>
              <Button icon={<Printer className="w-4 h-4" />} disabled={!data} onClick={() => window.print()}>
                Print {count} label{count === 1 ? '' : 's'}
              </Button>
            </>
          }
        />
        {flash && <Alert tone="success" className="mb-4">{flash}</Alert>}
        {(error || loadError) && <Alert className="mb-4">{error || loadError}</Alert>}
        {s && (!s.whatsappNumber || !s.phoneNumber) && (
          <Alert tone="warning" className="mb-4">
            Add both the WhatsApp number and the call number in Store settings so they print on the label.
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
          <div className="space-y-4">
            <Card title="This print">
              <div className="space-y-4">
                <Field label="Product" htmlFor="l-product">
                  <Select id="l-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
                    {list.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Pack size" htmlFor="l-variant">
                    <Select id="l-variant" value={variantId} onChange={(e) => { setVariantId(e.target.value); setPriceOverride(''); }}>
                      {product?.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Price (Rs.)" htmlFor="l-price" hint={variant ? `Shop price ${formatLkr(variant.priceLkr)}` : undefined}>
                    <TextInput id="l-price" type="number" min={0} placeholder={variant ? String(variant.priceLkr) : ''} value={priceOverride} onChange={(e) => setPriceOverride(e.target.value)} />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Packed on" htmlFor="l-packed">
                    <TextInput id="l-packed" type="date" value={packedOn} onChange={(e) => setPackedOn(e.target.value)} />
                  </Field>
                  <Field label="Best before" htmlFor="l-bb" hint={bestBeforeTouched ? undefined : `${tpl.shelfLifeMonths} months after packing`}>
                    <TextInput id="l-bb" type="date" value={bestBefore} onChange={(e) => { setBestBefore(e.target.value); setBestBeforeTouched(true); }} />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Batch number" htmlFor="l-batch">
                    <TextInput id="l-batch" value={batch} onChange={(e) => setBatch(e.target.value)} />
                  </Field>
                  <Field label="How many labels" htmlFor="l-copies" hint={`${perPage} fit on one A4 · ${pages} page${pages === 1 ? '' : 's'}`}>
                    <TextInput id="l-copies" type="number" min={1} max={400} value={copies} onChange={(e) => setCopies(e.target.value)} />
                  </Field>
                </div>
                <Field label="Ingredients" htmlFor="l-ing" hint="Taken from the product. Changes here are for this print only.">
                  <TextArea id="l-ing" rows={2} value={ingredients} onChange={(e) => setIngredients(e.target.value)} />
                </Field>
              </div>
            </Card>

            <Card title="Label layout">
              <div className="space-y-4">
                <Field label="Size" htmlFor="l-size">
                  <Select
                    id="l-size"
                    value={sizeId}
                    onChange={(e) => {
                      const size = SIZES.find((x) => x.id === e.target.value);
                      if (size) setTpl((t) => ({ ...t, widthMm: size.w, heightMm: size.h }));
                    }}
                  >
                    {SIZES.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                    <option value="custom">Custom size</option>
                  </Select>
                </Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Width mm" htmlFor="l-w">
                    <TextInput id="l-w" type="number" min={30} max={198} value={tpl.widthMm} onChange={(e) => setT('widthMm', Number(e.target.value) || 30)} />
                  </Field>
                  <Field label="Height mm" htmlFor="l-h">
                    <TextInput id="l-h" type="number" min={20} max={285} value={tpl.heightMm} onChange={(e) => setT('heightMm', Number(e.target.value) || 20)} />
                  </Field>
                  <Field label="Colour" htmlFor="l-accent">
                    <TextInput id="l-accent" type="color" className="h-[42px] p-1" value={tpl.accent} onChange={(e) => setT('accent', e.target.value)} />
                  </Field>
                </div>
                <Field label="Shelf life (months)" htmlFor="l-shelf">
                  <TextInput id="l-shelf" type="number" min={1} max={60} value={tpl.shelfLifeMonths} onChange={(e) => setT('shelfLifeMonths', Math.max(1, Number(e.target.value) || 1))} />
                </Field>
                <Field label="Made and packed by" htmlFor="l-madeby" hint="Leave empty to use the store name and address.">
                  <TextInput id="l-madeby" value={tpl.madeBy} onChange={(e) => setT('madeBy', e.target.value)} />
                </Field>
                <Field label="Registration number" htmlFor="l-reg" hint="For example your food or business registration number.">
                  <TextInput id="l-reg" value={tpl.regNo} onChange={(e) => setT('regNo', e.target.value)} />
                </Field>
                <Field label="Footer note" htmlFor="l-note">
                  <TextInput id="l-note" value={tpl.footerNote} onChange={(e) => setT('footerNote', e.target.value)} />
                </Field>
                <fieldset>
                  <legend className="font-heading text-xs font-bold uppercase tracking-wider text-abhee-ink mb-2">Show on the label</legend>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                    {FIELDS.map((f) => (
                      <label key={f.key} className="flex items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" className="w-4 h-4 accent-abhee-red" checked={tpl.show[f.key] !== false} onChange={(e) => toggle(f.key, e.target.checked)} />
                        {f.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            </Card>
          </div>

          <Card title="Preview (actual size)">
            {data ? (
              <div className="overflow-auto">
                <PackageLabel data={data} tpl={tpl} />
                <p className="mt-3 text-xs text-abhee-muted">
                  If text is cut off, switch off a few fields or pick a bigger size. In the print window choose A4, scale 100% (actual size) and no margins.
                </p>
              </div>
            ) : (
              <p className="text-sm text-abhee-muted">Add a product first.</p>
            )}
          </Card>
        </div>
      </div>

      {/* Only this part is printed. */}
      {data && (
        <div className="hidden print:block">
          <style>{`@page { size: A4; margin: ${PAGE_MARGIN_MM}mm; } html, body { background: #fff !important; }`}</style>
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
              {Array.from({ length: Math.min(perPage, count - page * perPage) }).map((__, i) => (
                <PackageLabel key={i} data={data} tpl={tpl} cutLines />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* The label itself, drawn in millimetres so it prints at the real size      */
/* ------------------------------------------------------------------------ */

interface LabelData {
  brand: string;
  logo: string;
  name: string;
  sinhala: string;
  weight: string;
  price: number | null;
  ingredients: string;
  storage: string;
  batch: string;
  packedOn: string;
  bestBefore: string;
  madeBy: string;
  whatsapp: string;
  call: string;
  email: string;
  website: string;
  regNo: string;
  note: string;
  qr: string;
}

function PackageLabel({ data, tpl, cutLines = false }: { data: LabelData; tpl: Template; cutLines?: boolean }) {
  const on = (k: FieldKey) => tpl.show[k] !== false;
  // Type scales with the label so small stickers stay readable and big ones don't look empty.
  const base = useMemo(() => Math.max(5.5, Math.min(10, Math.min(tpl.heightMm / 9.5, tpl.widthMm / 13))), [tpl.heightMm, tpl.widthMm]);
  const pt = (m: number) => `${(base * m).toFixed(2)}pt`;
  const qrSize = Math.min(tpl.heightMm * 0.3, tpl.widthMm * 0.22, 26);

  return (
    <div
      style={{
        width: `${tpl.widthMm}mm`,
        height: `${tpl.heightMm}mm`,
        padding: '2.6mm',
        boxSizing: 'border-box',
        border: cutLines ? '0.2mm dashed #bbb' : `0.5mm solid ${tpl.accent}`,
        borderRadius: cutLines ? 0 : '2mm',
        background: '#fff',
        color: '#181210',
        fontSize: pt(1),
        lineHeight: 1.22,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        gap: '1mm',
        breakInside: 'avoid',
        fontFamily: 'var(--font-body)',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {/* Top: logo, name, weight and price */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '2mm', borderBottom: `0.4mm solid ${tpl.accent}`, paddingBottom: '1mm' }}>
        {on('logo') && data.logo && <img src={data.logo} alt="" style={{ height: `${Math.min(tpl.heightMm * 0.18, 14)}mm`, width: 'auto' }} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: pt(1.55), lineHeight: 1.05, color: tpl.accent }}>{data.name}</div>
          {on('sinhala') && data.sinhala && <div style={{ fontFamily: 'var(--font-sinhala)', fontWeight: 600, fontSize: pt(1.05) }}>{data.sinhala}</div>}
        </div>
        <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          {on('weight') && data.weight && (
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: pt(1.15) }}>Net wt. {data.weight}</div>
          )}
          {on('price') && data.price != null && (
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: pt(1.35) }}>{formatLkr(data.price)}</div>
          )}
        </div>
      </div>

      {/* Middle: ingredients and storage */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {on('ingredients') && data.ingredients && (
          <div>
            <b>Ingredients:</b> {data.ingredients}
          </div>
        )}
        {on('storage') && data.storage && (
          <div style={{ marginTop: '0.6mm' }}>
            <b>Storage:</b> {data.storage}
          </div>
        )}
        {(on('batch') || on('dates')) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '3mm', marginTop: '0.8mm', fontFamily: 'var(--font-heading)', fontWeight: 700 }}>
            {on('batch') && data.batch && <span>Batch: {data.batch}</span>}
            {on('dates') && data.packedOn && <span>Packed: {data.packedOn}</span>}
            {on('dates') && data.bestBefore && <span>Best before: {data.bestBefore}</span>}
          </div>
        )}
      </div>

      {/* Bottom: who made it and how to reach you */}
      <div style={{ display: 'flex', gap: '2mm', alignItems: 'flex-end', borderTop: '0.2mm solid #E9E2D6', paddingTop: '1mm' }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: pt(0.92) }}>
          {on('madeBy') && data.madeBy && <div>Made &amp; packed by: {data.madeBy}</div>}
          {on('phones') && (data.whatsapp || data.call) && (
            <div style={{ fontWeight: 700 }}>
              {data.whatsapp && <>WhatsApp: {data.whatsapp}</>}
              {data.whatsapp && data.call && ' · '}
              {data.call && <>Call: {data.call}</>}
            </div>
          )}
          {(on('email') || on('website')) && (
            <div>
              {on('email') && data.email}
              {on('email') && on('website') && data.email && ' · '}
              {on('website') && data.website}
            </div>
          )}
          {on('regNo') && data.regNo && <div>Reg. No: {data.regNo}</div>}
          {on('note') && data.note && <div style={{ fontStyle: 'italic' }}>{data.note}</div>}
        </div>
        {on('qr') && data.qr && (
          <div style={{ textAlign: 'center', fontSize: pt(0.7), fontWeight: 700 }}>
            <img src={data.qr} alt="WhatsApp QR code" style={{ width: `${qrSize}mm`, height: `${qrSize}mm`, display: 'block' }} />
            Reorder
          </div>
        )}
      </div>
    </div>
  );
}
