import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import type { Product } from '../../types/store';
import { costRecipe, formatLkr2, type Ingredient, type PricingMode, type Recipe } from '../../lib/costing';
import { api, ApiError, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatLkr } from '../format';
import { useApi, useFlash } from '../hooks';
import { Alert, Button, Card, ConfirmDialog, Field, PageHeader, Select, Spinner, TextArea, TextInput } from '../ui';

/** Form state keeps numbers as text so fields can be cleared while typing. */
interface Draft {
  name: string;
  productId: string;
  outputKg: string;
  wastagePercent: string;
  labourCostLkr: string;
  overheadCostLkr: string;
  otherCostLkr: string;
  pricingMode: PricingMode;
  pricingPercent: string;
  roundTo: string;
  items: { ingredientId: string; quantity: string }[];
  packs: { label: string; weightGrams: string; packagingCostLkr: string; variantId: string }[];
  notes: string;
}

const blank: Draft = {
  name: '', productId: '', outputKg: '3', wastagePercent: '2', labourCostLkr: '0', overheadCostLkr: '0', otherCostLkr: '0',
  pricingMode: 'markup', pricingPercent: '50', roundTo: '10',
  items: [{ ingredientId: '', quantity: '' }],
  packs: [{ label: '100 g', weightGrams: '100', packagingCostLkr: '0', variantId: '' }],
  notes: '',
};

const num = (v: string) => (v.trim() === '' ? 0 : Number(v));
const toDraft = (r: Recipe): Draft => ({
  name: r.name,
  productId: r.productId ?? '',
  outputKg: String(r.outputKg),
  wastagePercent: String(r.wastagePercent),
  labourCostLkr: String(r.labourCostLkr),
  overheadCostLkr: String(r.overheadCostLkr),
  otherCostLkr: String(r.otherCostLkr),
  pricingMode: r.pricingMode,
  pricingPercent: String(r.pricingPercent),
  roundTo: String(r.roundTo),
  items: r.items.map((i) => ({ ingredientId: i.ingredientId, quantity: String(i.quantity) })),
  packs: r.packs.map((p) => ({ label: p.label, weightGrams: String(p.weightGrams), packagingCostLkr: String(p.packagingCostLkr), variantId: p.variantId ?? '' })),
  notes: r.notes,
});

export function RecipeEditorPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { admin } = useAuth();
  const recipe = useApi<{ recipe: Recipe }>(isNew ? null : `/recipes/${id}`);
  const ings = useApi<{ ingredients: Ingredient[] }>('/ingredients');
  const products = useApi<{ products: Product[] }>('/products');

  const [d, setD] = useState<Draft | null>(isNew ? blank : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmApply, setConfirmApply] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [flash, setFlash] = useFlash(6000);

  useEffect(() => {
    if (recipe.data) setD(toDraft(recipe.data.recipe));
  }, [recipe.data]);

  const ingredients = ings.data?.ingredients ?? [];
  const productList = products.data?.products ?? [];
  const product = productList.find((p) => p.id === d?.productId) ?? null;

  const input = useMemo(
    () =>
      d && {
        outputKg: num(d.outputKg),
        wastagePercent: num(d.wastagePercent),
        labourCostLkr: num(d.labourCostLkr),
        overheadCostLkr: num(d.overheadCostLkr),
        otherCostLkr: num(d.otherCostLkr),
        pricingMode: d.pricingMode,
        pricingPercent: num(d.pricingPercent),
        roundTo: Math.max(1, Math.round(num(d.roundTo)) || 1),
        items: d.items.filter((i) => i.ingredientId).map((i) => ({ ingredientId: i.ingredientId, quantity: num(i.quantity) })),
        packs: d.packs.map((p) => ({ label: p.label, weightGrams: num(p.weightGrams), packagingCostLkr: num(p.packagingCostLkr), variantId: p.variantId || null })),
      },
    [d]
  );
  const cost = useMemo(() => (input ? costRecipe(input, ingredients) : null), [input, ingredients]);

  if ((recipe.loading && !d) || ings.loading || products.loading) return <Spinner />;
  if (recipe.error) return <Alert>{recipe.error}</Alert>;
  if (!d || !input || !cost) return null;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((x) => (x ? { ...x, [k]: v } : x));
    setDirty(true);
    if (errors[k as string]) setErrors((e) => ({ ...e, [k]: '' }));
  };
  const setItem = (i: number, patch: Partial<Draft['items'][number]>) => set('items', d.items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const setPack = (i: number, patch: Partial<Draft['packs'][number]>) => set('packs', d.packs.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const fillPacksFromProduct = () => {
    if (!product) return;
    const old = new Map(d.packs.map((p) => [p.label, p.packagingCostLkr]));
    set(
      'packs',
      product.variants.map((v) => ({ label: v.label, weightGrams: String(v.weightGrams), packagingCostLkr: old.get(v.label) ?? '0', variantId: v.id }))
    );
  };

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = { ...input, name: d.name, productId: d.productId || null, notes: d.notes };
      const res = await api<{ recipe: Recipe }>(isNew ? '/recipes' : `/recipes/${id}`, { method: isNew ? 'POST' : 'PUT', body });
      setDirty(false);
      setErrors({});
      setFlash('Recipe saved.');
      if (isNew) navigate(`/costing/${res.recipe.id}`, { replace: true });
      else setD(toDraft(res.recipe));
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError) setErrors(err.fieldErrors);
    } finally {
      setSaving(false);
    }
  };

  const applyPrices = async () => {
    setApplying(true);
    setError(null);
    try {
      const res = await api<{ updated: { label: string; priceLkr: number }[] }>(`/recipes/${id}/apply-prices`, { method: 'POST' });
      setFlash(`Shop prices updated: ${res.updated.map((u) => `${u.label} ${formatLkr(u.priceLkr)}`).join(', ')}.`);
      void products.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setApplying(false);
      setConfirmApply(false);
    }
  };

  const remove = async () => {
    try {
      await api(`/recipes/${id}`, { method: 'DELETE' });
      navigate('/costing');
    } catch (err) {
      setError(errorMessage(err));
      setConfirmDelete(false);
    }
  };

  const linkedPacks = cost.packs.filter((p) => p.variantId);
  const currentPrice = (variantId: string | null) => product?.variants.find((v) => v.id === variantId)?.priceLkr;
  const numberField = (k: keyof Draft, label: string, opts: { hint?: string; step?: string; required?: boolean } = {}) => (
    <Field label={label} htmlFor={`r-${k}`} error={errors[k]} hint={opts.hint} required={opts.required}>
      <TextInput id={`r-${k}`} type="number" min={0} step={opts.step ?? 'any'} value={d[k] as string} invalid={Boolean(errors[k])} onChange={(e) => set(k, e.target.value as never)} />
    </Field>
  );

  return (
    <form onSubmit={save} noValidate>
      <PageHeader
        title={isNew ? 'New recipe' : d.name || 'Recipe'}
        back={
          <Link to="/costing" className="inline-flex items-center gap-1 text-sm font-semibold text-abhee-muted hover:text-abhee-ink">
            <ArrowLeft className="w-4 h-4" /> All recipes
          </Link>
        }
        actions={
          <>
            {!isNew && (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            <Button type="submit" loading={saving}>
              Save recipe
            </Button>
          </>
        }
      />
      {flash && <Alert tone="success" className="mb-4">{flash}</Alert>}
      {error && <Alert className="mb-4">{error}</Alert>}
      {!ingredients.length && (
        <Alert tone="info" className="mb-4">
          Add your ingredients first on the <Link className="underline font-semibold" to="/ingredients">Ingredients</Link> page.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <div className="space-y-6">
          <Card title="Batch">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Recipe name" htmlFor="r-name" error={errors.name} required>
                <TextInput id="r-name" value={d.name} invalid={Boolean(errors.name)} placeholder="Roasted curry powder, 3 kg batch" onChange={(e) => set('name', e.target.value)} />
              </Field>
              <Field label="Product in the shop" htmlFor="r-product" hint="Link it to update shop prices from here." error={errors.productId}>
                <Select id="r-product" value={d.productId} onChange={(e) => set('productId', e.target.value)}>
                  <option value="">Not linked</option>
                  {productList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              {numberField('outputKg', 'Batch makes (kg)', { hint: 'Finished powder after grinding and roasting.', required: true })}
              {numberField('wastagePercent', 'Wastage %', { hint: 'Lost in sieving, spills and samples.' })}
            </div>
          </Card>

          <Card
            title="Ingredients in this batch"
            actions={
              <Button size="sm" variant="secondary" icon={<Plus className="w-4 h-4" />} onClick={() => set('items', [...d.items, { ingredientId: '', quantity: '' }])}>
                Add line
              </Button>
            }
          >
            <div className="space-y-3">
              {d.items.map((it, i) => {
                const ing = ingredients.find((x) => x.id === it.ingredientId);
                const line = cost.lines.find((l) => l.ingredientId === it.ingredientId && it.ingredientId);
                return (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto] gap-2 items-end">
                    <Field label={i === 0 ? 'Ingredient' : ''} htmlFor={`r-ing-${i}`}>
                      <Select id={`r-ing-${i}`} aria-label="Ingredient" value={it.ingredientId} onChange={(e) => setItem(i, { ingredientId: e.target.value })}>
                        <option value="">Choose…</option>
                        {ingredients
                          .filter((x) => x.isActive || x.id === it.ingredientId)
                          .map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </Select>
                    </Field>
                    <Field label={i === 0 ? 'Quantity' : ''} htmlFor={`r-q-${i}`}>
                      <div className="relative">
                        <TextInput id={`r-q-${i}`} aria-label="Quantity" type="number" min={0} step="any" value={it.quantity} className="pr-10" onChange={(e) => setItem(i, { quantity: e.target.value })} />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-abhee-muted">{ing?.unit ?? ''}</span>
                      </div>
                    </Field>
                    <p className="hidden sm:block pb-2.5 text-sm text-right tabular-nums font-semibold">{line ? formatLkr2(line.costLkr) : '—'}</p>
                    <Button variant="ghost" aria-label="Remove line" onClick={() => set('items', d.items.filter((_, j) => j !== i))} className="mb-0.5">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title="Other costs for the whole batch">
            <div className="grid gap-4 sm:grid-cols-3">
              {numberField('labourCostLkr', 'Labour (Rs.)', { hint: 'Wages for cleaning, roasting, grinding, packing.' })}
              {numberField('overheadCostLkr', 'Mill & electricity (Rs.)', { hint: 'Grinding mill, gas, power, water.' })}
              {numberField('otherCostLkr', 'Other (Rs.)', { hint: 'Transport, rent share, anything else.' })}
            </div>
          </Card>

          <Card
            title="Pack sizes"
            actions={
              <>
                {product && (
                  <Button size="sm" variant="secondary" onClick={fillPacksFromProduct}>
                    Use {product.name} sizes
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon={<Plus className="w-4 h-4" />} onClick={() => set('packs', [...d.packs, { label: '', weightGrams: '', packagingCostLkr: '0', variantId: '' }])}>
                  Add size
                </Button>
              </>
            }
          >
            <div className="space-y-3">
              {d.packs.map((p, i) => (
                <div key={i} className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_minmax(0,1fr)_auto] gap-2 items-end">
                  <Field label={i === 0 ? 'Name' : ''} htmlFor={`r-pl-${i}`}>
                    <TextInput id={`r-pl-${i}`} aria-label="Pack name" value={p.label} onChange={(e) => setPack(i, { label: e.target.value })} />
                  </Field>
                  <Field label={i === 0 ? 'Grams' : ''} htmlFor={`r-pw-${i}`}>
                    <TextInput id={`r-pw-${i}`} aria-label="Grams" type="number" min={1} value={p.weightGrams} onChange={(e) => setPack(i, { weightGrams: e.target.value })} />
                  </Field>
                  <Field label={i === 0 ? 'Packaging (Rs.)' : ''} htmlFor={`r-pp-${i}`}>
                    <TextInput id={`r-pp-${i}`} aria-label="Packaging cost per pack" type="number" min={0} step="any" value={p.packagingCostLkr} onChange={(e) => setPack(i, { packagingCostLkr: e.target.value })} />
                  </Field>
                  <Field label={i === 0 ? 'Shop size' : ''} htmlFor={`r-pv-${i}`}>
                    <Select id={`r-pv-${i}`} aria-label="Shop size" value={p.variantId} disabled={!product} onChange={(e) => setPack(i, { variantId: e.target.value })}>
                      <option value="">{product ? 'Not linked' : 'Link a product first'}</option>
                      {product?.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                    </Select>
                  </Field>
                  <Button variant="ghost" aria-label="Remove size" onClick={() => set('packs', d.packs.filter((_, j) => j !== i))} className="mb-0.5">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
              <p className="text-xs text-abhee-muted">Packaging is everything for one pack: pouch, label, seal, box.</p>
            </div>
          </Card>

          <Card title="Notes">
            <TextArea aria-label="Notes" rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Roasting time, grinding size, supplier tips…" />
          </Card>
        </div>

        {/* Live result */}
        <div className="space-y-6 xl:sticky xl:top-6 self-start">
          <Card title="Pricing">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
              <Field label="Method" htmlFor="r-mode">
                <Select id="r-mode" value={d.pricingMode} onChange={(e) => set('pricingMode', e.target.value as PricingMode)}>
                  <option value="markup">Markup on cost</option>
                  <option value="margin">Profit margin</option>
                </Select>
              </Field>
              </div>
              {numberField('pricingPercent', d.pricingMode === 'markup' ? 'Markup %' : 'Margin %')}
              {numberField('roundTo', 'Round up to', { hint: 'Rs. 5, 10, 50…', step: '1' })}
            </div>
            <p className="mt-3 text-xs text-abhee-muted">
              {d.pricingMode === 'markup'
                ? `Markup: price = cost + ${num(d.pricingPercent)}% of cost.`
                : `Margin: ${num(d.pricingPercent)}% of the selling price is profit.`}
            </p>
          </Card>

          <Card title="Result">
            {cost.warnings.map((w) => (
              <Alert key={w} tone="warning" className="mb-3">{w}</Alert>
            ))}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-abhee-muted">Ingredients</dt>
              <dd className="text-right tabular-nums">{formatLkr2(cost.ingredientCostLkr)}</dd>
              <dt className="text-abhee-muted">Labour, mill & other</dt>
              <dd className="text-right tabular-nums">{formatLkr2(cost.batchCostLkr - cost.ingredientCostLkr)}</dd>
              <dt className="font-heading font-extrabold">Batch cost</dt>
              <dd className="text-right tabular-nums font-heading font-extrabold">{formatLkr2(cost.batchCostLkr)}</dd>
              <dt className="text-abhee-muted">Sellable powder</dt>
              <dd className="text-right tabular-nums">{cost.usableKg} kg</dd>
              <dt className="font-heading font-extrabold">Cost per kg</dt>
              <dd className="text-right tabular-nums font-heading font-extrabold">{formatLkr2(cost.costPerKgLkr)}</dd>
            </dl>

            {cost.packs.length > 0 && (
              <div className="mt-4 -mx-5 overflow-x-auto border-t border-abhee-line">
                <table className="w-full text-sm min-w-[380px]">
                  <thead>
                    <tr className="text-xs uppercase tracking-wider text-abhee-muted text-right">
                      <th className="px-5 py-2 font-bold text-left">Pack</th>
                      <th className="px-2 py-2 font-bold">Cost</th>
                      <th className="px-2 py-2 font-bold">Price</th>
                      <th className="px-5 py-2 font-bold">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-abhee-line">
                    {cost.packs.map((p, i) => {
                      const now = currentPrice(p.variantId);
                      return (
                        <tr key={i} className="text-right tabular-nums">
                          <td className="px-5 py-2 text-left">
                            <span className="font-heading font-bold">{p.label || '—'}</span>
                            <span className="block text-xs text-abhee-muted">{p.packsPerBatch} per batch</span>
                          </td>
                          <td className="px-2 py-2">{formatLkr2(p.unitCostLkr)}</td>
                          <td className="px-2 py-2">
                            <b>{formatLkr(p.suggestedPriceLkr)}</b>
                            {now != null && <span className="block text-xs text-abhee-muted">now {formatLkr(now)}</span>}
                          </td>
                          <td className="px-5 py-2">
                            {formatLkr2(p.profitLkr)}
                            <span className="block text-xs text-abhee-muted">{p.marginPercent}%</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {admin?.role === 'owner' && !isNew && (
              <div className="mt-4 pt-4 border-t border-abhee-line">
                <Button className="w-full" disabled={!linkedPacks.length || dirty} onClick={() => setConfirmApply(true)}>
                  Apply suggested prices to the shop
                </Button>
                <p className="mt-2 text-xs text-abhee-muted">
                  {dirty ? 'Save the recipe first.' : !linkedPacks.length ? 'Link pack sizes to the shop sizes to use this.' : 'Updates the price of each linked size.'}
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmApply}
        title="Update shop prices?"
        message={`${linkedPacks.map((p) => `${p.label}: ${formatLkr(p.suggestedPriceLkr)}`).join(', ')}. Customers see the new prices straight away.`}
        confirmLabel="Update prices"
        danger={false}
        busy={applying}
        onCancel={() => setConfirmApply(false)}
        onConfirm={() => void applyPrices()}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this recipe?"
        message="Shop prices are not changed."
        confirmLabel="Delete recipe"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </form>
  );
}
