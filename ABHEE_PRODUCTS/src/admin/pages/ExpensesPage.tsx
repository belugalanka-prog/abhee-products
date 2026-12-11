import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { formatLkr2 } from '../../lib/costing';
import { api, ApiError, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatDate } from '../format';
import { useApi, useFlash } from '../hooks';
import { Alert, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, PageHeader, Spinner, TextInput } from '../ui';
import { thisMonth } from './IngredientsPage';

interface Expense {
  id: string;
  spentOn: string;
  category: string;
  description: string;
  amountLkr: number;
}

interface Summary {
  month: string;
  orders: number;
  productSalesLkr: number;
  deliveryChargesLkr: number;
  paidLkr: number;
  purchasesLkr: number;
  expensesLkr: number;
  profitLkr: number;
  expensesByCategory: { category: string; totalLkr: number }[];
  history: { month: string; salesLkr: number; costsLkr: number }[];
}

const SUGGESTED = ['Rent', 'Electricity', 'Water', 'Gas', 'Grinding mill', 'Wages', 'Transport', 'Courier', 'Packaging', 'Printing', 'Advertising', 'Phone & internet', 'Repairs', 'Other'];
type Draft = { id?: string; spentOn: string; category: string; description: string; amountLkr: string };

const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

export function ExpensesPage() {
  const { admin } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const summary = useApi<Summary>(`/business/summary?month=${month}`);
  const expenses = useApi<{ expenses: Expense[]; categories: string[] }>(`/expenses?month=${month}`);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useFlash();
  const [pageError, setPageError] = useState<string | null>(null);

  const reload = () => {
    void summary.reload();
    void expenses.reload();
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/expenses/${deleting.id}`, { method: 'DELETE' });
      setFlash('Expense deleted.');
      reload();
    } catch (err) {
      setPageError(errorMessage(err));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const s = summary.data;
  const categories = Array.from(new Set([...(expenses.data?.categories ?? []), ...SUGGESTED]));
  const maxHist = Math.max(1, ...(s?.history.flatMap((h) => [h.salesLkr, h.costsLkr]) ?? [1]));

  return (
    <>
      <PageHeader
        title="Profit & expenses"
        description="Sales from confirmed orders against what you spent on ingredients and running the business."
        actions={
          <>
            <TextInput type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value || thisMonth())} className="!w-auto" />
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setEditing({ spentOn: new Date().toLocaleDateString('en-CA'), category: '', description: '', amountLkr: '' })}>
              Add expense
            </Button>
          </>
        }
      />
      {flash && <Alert tone="success" className="mb-4">{flash}</Alert>}
      {(summary.error || expenses.error || pageError) && <Alert className="mb-4">{summary.error || expenses.error || pageError}</Alert>}

      {summary.loading && !s ? (
        <Spinner />
      ) : s ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
            <Stat label="Product sales" value={formatLkr2(s.productSalesLkr)} note={`${s.orders} order${s.orders === 1 ? '' : 's'} · delivery ${formatLkr2(s.deliveryChargesLkr)} not counted`} />
            <Stat label="Ingredient purchases" value={formatLkr2(s.purchasesLkr)} />
            <Stat label="Other expenses" value={formatLkr2(s.expensesLkr)} />
            <Stat
              label={s.profitLkr >= 0 ? 'Profit' : 'Loss'}
              value={formatLkr2(Math.abs(s.profitLkr))}
              tone={s.profitLkr >= 0 ? 'good' : 'bad'}
              note={`Money received so far: ${formatLkr2(s.paidLkr)}`}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] mb-6">
            <Card title={`Expenses in ${monthName(s.month)}`}>
              {expenses.loading && !expenses.data ? (
                <Spinner />
              ) : !expenses.data?.expenses.length ? (
                <EmptyState title="No expenses this month">Add rent, electricity, wages, transport and other costs.</EmptyState>
              ) : (
                <ul className="divide-y divide-abhee-line -my-2">
                  {expenses.data.expenses.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                      <span className="w-24 text-abhee-muted">{formatDate(x.spentOn)}</span>
                      <span className="flex-1 min-w-[10rem]">
                        <b className="font-heading">{x.category}</b>
                        {x.description && <span className="text-abhee-muted"> · {x.description}</span>}
                      </span>
                      <span className="font-heading font-extrabold tabular-nums">{formatLkr2(x.amountLkr)}</span>
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setEditing({ ...x, amountLkr: String(x.amountLkr) })}>Edit</Button>
                        {admin?.role === 'owner' && <Button size="sm" variant="ghost" onClick={() => setDeleting(x)}>Delete</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="By category">
              {!s.expensesByCategory.length ? (
                <p className="text-sm text-abhee-muted">Nothing yet.</p>
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {s.expensesByCategory.map((c) => (
                    <li key={c.category}>
                      <div className="flex justify-between gap-3">
                        <span>{c.category}</span>
                        <span className="tabular-nums font-semibold">{formatLkr2(c.totalLkr)}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-abhee-cream overflow-hidden">
                        <div className="h-full bg-abhee-orange" style={{ width: `${Math.max(2, (c.totalLkr / Math.max(1, s.expensesLkr)) * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {s.history.length > 0 && (
            <Card title="Last 12 months">
              <div className="flex items-center gap-4 text-xs text-abhee-muted mb-3">
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-abhee-red" /> Sales</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-abhee-ink/30" /> Purchases + expenses</span>
              </div>
              <ul className="space-y-2 text-sm">
                {s.history.map((h) => (
                  <li key={h.month} className="grid grid-cols-[6rem_1fr_7rem] items-center gap-3">
                    <button type="button" className="text-left font-semibold hover:text-abhee-red cursor-pointer" onClick={() => setMonth(h.month)}>
                      {new Date(`${h.month}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}
                    </button>
                    <div className="space-y-1">
                      <div className="h-2 rounded-full bg-abhee-red" style={{ width: `${(h.salesLkr / maxHist) * 100}%` }} title={`Sales ${formatLkr2(h.salesLkr)}`} />
                      <div className="h-2 rounded-full bg-abhee-ink/30" style={{ width: `${(h.costsLkr / maxHist) * 100}%` }} title={`Costs ${formatLkr2(h.costsLkr)}`} />
                    </div>
                    <span className={`text-right tabular-nums font-heading font-bold ${h.salesLkr - h.costsLkr >= 0 ? 'text-[#166534]' : 'text-[#B91C1C]'}`}>
                      {formatLkr2(h.salesLkr - h.costsLkr)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      ) : null}

      {editing && (
        <ExpenseDialog
          draft={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setFlash('Expense saved.');
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this expense?"
        message={deleting ? `${deleting.category} · ${formatLkr2(deleting.amountLkr)} on ${formatDate(deleting.spentOn)}` : ''}
        confirmLabel="Delete expense"
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      />
    </>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="bg-white rounded-2xl border border-abhee-line p-5">
      <p className="text-xs uppercase tracking-wider font-bold text-abhee-muted">{label}</p>
      <p className={`mt-1 font-heading text-2xl font-black tabular-nums ${tone === 'good' ? 'text-[#166534]' : tone === 'bad' ? 'text-[#B91C1C]' : ''}`}>{value}</p>
      {note && <p className="mt-1 text-xs text-abhee-muted">{note}</p>}
    </div>
  );
}

function ExpenseDialog({ draft, categories, onClose, onSaved }: { draft: Draft; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof Draft, v: string) => setD((x) => ({ ...x, [k]: v }));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api(d.id ? `/expenses/${d.id}` : '/expenses', { method: d.id ? 'PUT' : 'POST', body: { ...d, id: undefined, amountLkr: Number(d.amountLkr) || 0 } });
      onSaved();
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
      title={d.id ? 'Edit expense' : 'New expense'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button loading={saving} onClick={() => void submit()}>Save expense</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" htmlFor="e-date" error={errors.spentOn}>
            <TextInput id="e-date" type="date" value={d.spentOn} onChange={(e) => set('spentOn', e.target.value)} />
          </Field>
          <Field label="Amount (Rs.)" htmlFor="e-amount" error={errors.amountLkr} required>
            <TextInput id="e-amount" type="number" min={0} step="0.01" value={d.amountLkr} invalid={Boolean(errors.amountLkr)} onChange={(e) => set('amountLkr', e.target.value)} />
          </Field>
        </div>
        <Field label="Category" htmlFor="e-cat" error={errors.category} hint="Pick one or type your own." required>
          <TextInput id="e-cat" list="e-cat-list" value={d.category} invalid={Boolean(errors.category)} onChange={(e) => set('category', e.target.value)} />
          <datalist id="e-cat-list">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
        </Field>
        <Field label="Description" htmlFor="e-desc">
          <TextInput id="e-desc" value={d.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
