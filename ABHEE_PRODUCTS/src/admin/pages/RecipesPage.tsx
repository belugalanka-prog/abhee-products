import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type { PackCost, Recipe } from '../../lib/costing';
import { formatLkr2 } from '../../lib/costing';
import { formatLkr } from '../format';
import { useApi } from '../hooks';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../ui';

type Row = Recipe & {
  productName: string | null;
  summary: { batchCostLkr: number; costPerKgLkr: number; packs: PackCost[]; warnings: number };
};

export function RecipesPage() {
  const { data, error, loading } = useApi<{ recipes: Row[] }>('/recipes');
  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        title="Costing & pricing"
        description="Write down what goes into each batch. The cost per kg and per pack, and a selling price, are worked out from today's ingredient costs."
        actions={
          <Button icon={<Plus className="w-4 h-4" />} onClick={() => navigate('/costing/new')}>
            New recipe
          </Button>
        }
      />
      {error && <Alert className="mb-4">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : !data?.recipes.length ? (
        <Card>
          <EmptyState title="No recipes yet" action={<Button onClick={() => navigate('/costing/new')}>Create your first recipe</Button>}>
            First add your ingredients and what you paid for them, then build a recipe such as "3 kg curry powder".
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.recipes.map((r) => (
            <Link key={r.id} to={`/costing/${r.id}`} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-abhee-red">
              <Card className="h-full hover:border-abhee-ink/30 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-heading text-lg font-extrabold">{r.name}</p>
                    <p className="text-xs text-abhee-muted">
                      Makes {r.outputKg} kg{r.productName ? ` · ${r.productName}` : ' · not linked to a product'}
                    </p>
                  </div>
                  {r.summary.warnings > 0 && <Badge tone="amber">Check</Badge>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-abhee-muted font-bold">Batch cost</p>
                    <p className="font-heading font-extrabold tabular-nums">{formatLkr2(r.summary.batchCostLkr)}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wider text-abhee-muted font-bold">Cost per kg</p>
                    <p className="font-heading font-extrabold tabular-nums">{formatLkr2(r.summary.costPerKgLkr)}</p>
                  </div>
                </div>
                {r.summary.packs.length > 0 && (
                  <ul className="mt-3 pt-3 border-t border-abhee-line text-sm space-y-1">
                    {r.summary.packs.map((p, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>{p.label}</span>
                        <span className="tabular-nums">
                          cost {formatLkr2(p.unitCostLkr)} → <b>{formatLkr(p.suggestedPriceLkr)}</b>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
