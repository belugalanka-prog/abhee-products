import { useState, type FormEvent } from 'react';
import { Plus, ShoppingCart } from 'lucide-react';
import type { Ingredient, IngredientUnit } from '../../lib/costing';
import { formatLkr2 } from '../../lib/costing';
import { api, ApiError, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatDate } from '../format';
import { useApi, useFlash } from '../hooks';
import { Alert, Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, PageHeader, Select, Spinner, TextArea, TextInput, Toggle } from '../ui';

export const UNITS: { value: IngredientUnit; label: string }[] = [
  { value: 'kg', label: 'kg (kilogram)' },
  { value: 'g', label: 'g (gram)' },
  { value: 'l', label: 'l (litre)' },
  { value: 'ml', label: 'ml (millilitre)' },
  { value: 'pcs', label: 'pcs (pieces)' },
];

interface Purchase {
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: IngredientUnit;
  purchasedOn: string;
  quantity: number;
  totalCostLkr: number;
  unitCostLkr: number;
  supplier: string;
  notes: string;
}

type IngDraft = { id?: string; name: string; unit: IngredientUnit; costPerUnitLkr: string; supplier: string; notes: string; isActive: boolean };
const today = () => new Date().toLocaleDateString('en-CA');
export const thisMonth = () => today().slice(0, 7);

export function IngredientsPage() {
  const { admin } = useAuth();
  const ings = useApi<{ ingredients: Ingredient[] }>('/ingredients');
  const [month, setMonth] = useState(thisMonth());
  const purchases = useApi<{ purchases: Purchase[] }>(`/purchases?month=${month}`);
  const [editing, setEditing] = useState<IngDraft | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ kind: 'ingredient' | 'purchase'; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useFlash();
  const [pageError, setPageError] = useState<string | null>(null);
  const isOwner = admin?.role === 'owner';

  const reloadAll = () => {
    void ings.reload();
    void purchases.reload();
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    setPageError(null);
    try {
      await api(deleting.kind === 'ingredient' ? `/ingredients/${deleting.id}` : `/purchases/${deleting.id}`, { method: 'DELETE' });
      setFlash(`Deleted ${deleting.name}.`);
      reloadAll();
    } catch (err) {
      setPageError(errorMessage(err));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const list = ings.data?.ingredients ?? [];
  const monthTotal = (purchases.data?.purchases ?? []).reduce((s, p) => s + p.totalCostLkr, 0);

  return (
    <>
      <PageHeader
        title="Ingredients & purchases"
        description="Everything you buy to make your products, including pouches and labels. Recording a purchase updates the cost used in your recipes."
        actions={
          <>
            <Button variant="secondary" icon={<Plus className="w-4 h-4" />} onClick={() => setEditing({ name: '', unit: 'kg', costPerUnitLkr: '', supplier: '', notes: '', isActive: true })}>
              Add ingredient
            </Button>
            <Button icon={<ShoppingCart className="w-4 h-4" />} disabled={!list.length} onClick={() => setBuying(list.find((i) => i.isActive)?.id ?? list[0]?.id ?? null)}>
              Record purchase
            </Button>
          </>
        }
      />
      {flash && <Alert tone="success" className="mb-4">{flash}</Alert>}
      {(ings.error || pageError) && <Alert className="mb-4">{ings.error || pageError}</Alert>}

      <Card title="Ingredients" className="mb-6">
        {ings.loading && !ings.data ? (
          <Spinner />
        ) : !list.length ? (
          <EmptyState title="No ingredients yet">Add chilli, coriander, turmeric, pouches and anything else you buy.</EmptyState>
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-abhee-muted">
                  <th className="px-5 py-2 font-bold">Name</th>
                  <th className="px-3 py-2 font-bold text-right">Current cost</th>
                  <th className="px-3 py-2 font-bold">Last bought</th>
                  <th className="px-3 py-2 font-bold">Supplier</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-abhee-line">
                {list.map((i) => (
                  <tr key={i.id} className={i.isActive ? '' : 'opacity-60'}>
                    <td className="px-5 py-2.5 font-heading font-bold">
                      {i.name} {!i.isActive && <Badge tone="gray">Off</Badge>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                      {i.costPerUnitLkr > 0 ? `${formatLkr2(i.costPerUnitLkr)} / ${i.unit}` : <Badge tone="amber">No cost</Badge>}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{i.lastPurchasedOn ? formatDate(i.lastPurchasedOn) : '—'}</td>
                    <td className="px-3 py-2.5">{i.supplier || '—'}</td>
                    <td className="px-5 py-2.5">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setBuying(i.id)}>
                          Bought
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing({ ...i, costPerUnitLkr: String(i.costPerUnitLkr) })}>
                          Edit
                        </Button>
                        {isOwner && (
                          <Button size="sm" variant="ghost" onClick={() => setDeleting({ kind: 'ingredient', id: i.id, name: i.name })}>
                            Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Purchases"
        actions={
          <TextInput type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value || thisMonth())} className="!py-1.5 !w-auto" />
        }
      >
        {purchases.error && <Alert className="mb-3">{purchases.error}</Alert>}
        {purchases.loading && !purchases.data ? (
          <Spinner />
        ) : !purchases.data?.purchases.length ? (
          <EmptyState title="No purchases this month" />
        ) : (
          <>
            <ul className="divide-y divide-abhee-line -my-2">
              {purchases.data.purchases.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="w-24 text-abhee-muted">{formatDate(p.purchasedOn)}</span>
                  <span className="flex-1 min-w-[10rem] font-heading font-bold">
                    {p.ingredientName}
                    <span className="font-body font-normal text-abhee-muted">
                      {' '}
                      · {p.quantity} {p.unit} at {formatLkr2(p.unitCostLkr)}/{p.unit}
                      {p.supplier && ` · ${p.supplier}`}
                    </span>
                  </span>
                  <span className="font-heading font-extrabold tabular-nums">{formatLkr2(p.totalCostLkr)}</span>
                  {isOwner && (
                    <Button size="sm" variant="ghost" onClick={() => setDeleting({ kind: 'purchase', id: p.id, name: `the ${p.ingredientName} purchase` })}>
                      Delete
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-4 pt-3 border-t border-abhee-line text-right font-heading font-extrabold">Total spent: {formatLkr2(monthTotal)}</p>
          </>
        )}
      </Card>

      {editing && (
        <IngredientDialog
          draft={editing}
          onClose={() => setEditing(null)}
          onSaved={(name) => {
            setEditing(null);
            setFlash(`Saved ${name}.`);
            reloadAll();
          }}
        />
      )}
      {buying && (
        <PurchaseDialog
          ingredients={list}
          initialId={buying}
          onClose={() => setBuying(null)}
          onSaved={(msg) => {
            setBuying(null);
            setFlash(msg);
            reloadAll();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.name ?? ''}?`}
        message={deleting?.kind === 'purchase' ? 'The cost of the ingredient goes back to its previous purchase.' : 'This cannot be undone.'}
        confirmLabel="Delete"
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      />
    </>
  );
}

function IngredientDialog({ draft, onClose, onSaved }: { draft: IngDraft; onClose: () => void; onSaved: (name: string) => void }) {
  const [d, setD] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof IngDraft>(k: K, v: IngDraft[K]) => setD((x) => ({ ...x, [k]: v }));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = { ...d, id: undefined, costPerUnitLkr: Number(d.costPerUnitLkr) || 0 };
      await api(d.id ? `/ingredients/${d.id}` : '/ingredients', { method: d.id ? 'PUT' : 'POST', body });
      onSaved(d.name);
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError) setErrors(err.fieldErrors);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      title={d.id ? 'Edit ingredient' : 'New ingredient'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button loading={saving} onClick={() => void submit()}>Save ingredient</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Name" htmlFor="i-name" error={errors.name} required>
          <TextInput id="i-name" value={d.name} invalid={Boolean(errors.name)} onChange={(e) => set('name', e.target.value)} placeholder="Dried red chilli" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Measured in" htmlFor="i-unit">
            <Select id="i-unit" value={d.unit} onChange={(e) => set('unit', e.target.value as IngredientUnit)}>
              {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
            </Select>
          </Field>
          <Field label={`Cost per ${d.unit} (Rs.)`} htmlFor="i-cost" error={errors.costPerUnitLkr} hint="Updated when you record a purchase.">
            <TextInput id="i-cost" type="number" min={0} step="0.01" value={d.costPerUnitLkr} onChange={(e) => set('costPerUnitLkr', e.target.value)} />
          </Field>
        </div>
        <Field label="Usual supplier" htmlFor="i-sup">
          <TextInput id="i-sup" value={d.supplier} onChange={(e) => set('supplier', e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="i-notes">
          <TextArea id="i-notes" rows={2} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        <Toggle label="In use" description="Switched-off ingredients stay in old recipes but are hidden from new ones." checked={d.isActive} onChange={(v) => set('isActive', v)} />
      </form>
    </Dialog>
  );
}

function PurchaseDialog({ ingredients, initialId, onClose, onSaved }: { ingredients: Ingredient[]; initialId: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [d, setD] = useState({ ingredientId: initialId, purchasedOn: today(), quantity: '', totalCostLkr: '', supplier: '', notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof d, v: string) => setD((x) => ({ ...x, [k]: v }));
  const ing = ingredients.find((i) => i.id === d.ingredientId);
  const q = Number(d.quantity);
  const t = Number(d.totalCostLkr);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api('/purchases', { method: 'POST', body: { ...d, quantity: q, totalCostLkr: t } });
      onSaved(`Recorded ${d.quantity} ${ing?.unit ?? ''} of ${ing?.name ?? 'ingredient'}. Recipes now use the new cost.`);
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError) setErrors(err.fieldErrors);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      title="Record a purchase"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button loading={saving} onClick={() => void submit()}>Save purchase</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Ingredient" htmlFor="p-ing">
          <Select id="p-ing" value={d.ingredientId} onChange={(e) => set('ingredientId', e.target.value)}>
            {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Date" htmlFor="p-date" error={errors.purchasedOn}>
            <TextInput id="p-date" type="date" value={d.purchasedOn} onChange={(e) => set('purchasedOn', e.target.value)} />
          </Field>
          <Field label={`Quantity (${ing?.unit ?? ''})`} htmlFor="p-qty" error={errors.quantity} required>
            <TextInput id="p-qty" type="number" min={0} step="0.001" value={d.quantity} invalid={Boolean(errors.quantity)} onChange={(e) => set('quantity', e.target.value)} />
          </Field>
          <Field label="Total paid (Rs.)" htmlFor="p-total" error={errors.totalCostLkr} required>
            <TextInput id="p-total" type="number" min={0} step="0.01" value={d.totalCostLkr} invalid={Boolean(errors.totalCostLkr)} onChange={(e) => set('totalCostLkr', e.target.value)} />
          </Field>
        </div>
        {q > 0 && t > 0 && (
          <p className="text-sm font-heading font-bold">
            = {formatLkr2(t / q)} per {ing?.unit}
          </p>
        )}
        <Field label="Supplier" htmlFor="p-sup">
          <TextInput id="p-sup" value={d.supplier} placeholder={ing?.supplier} onChange={(e) => set('supplier', e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="p-notes">
          <TextInput id="p-notes" value={d.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
