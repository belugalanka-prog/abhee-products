/**
 * Batch costing and price suggestions. Shared by the admin screen (live preview)
 * and the server (when prices are applied), so both always agree.
 */

export type IngredientUnit = 'kg' | 'g' | 'l' | 'ml' | 'pcs';
export type PricingMode = 'markup' | 'margin';

export interface Ingredient {
  id: string;
  name: string;
  unit: IngredientUnit;
  costPerUnitLkr: number;
  supplier: string;
  notes: string;
  isActive: boolean;
  lastPurchasedOn?: string | null;
}

export interface RecipeItem {
  ingredientId: string;
  /** In the ingredient's own unit (kg, g, l, ml or pcs). */
  quantity: number;
}

export interface RecipePack {
  label: string;
  weightGrams: number;
  /** Pouch, sticker, seal, box... for one pack. */
  packagingCostLkr: number;
  /** Product size whose price "Apply prices" updates. */
  variantId: string | null;
}

export interface RecipeInput {
  outputKg: number;
  wastagePercent: number;
  labourCostLkr: number;
  overheadCostLkr: number;
  otherCostLkr: number;
  pricingMode: PricingMode;
  pricingPercent: number;
  roundTo: number;
  items: RecipeItem[];
  packs: RecipePack[];
}

export interface Recipe extends RecipeInput {
  id: string;
  name: string;
  productId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CostLine {
  ingredientId: string;
  name: string;
  unit: IngredientUnit | '';
  quantity: number;
  costPerUnitLkr: number;
  costLkr: number;
  missing: boolean;
}

export interface PackCost {
  label: string;
  weightGrams: number;
  variantId: string | null;
  contentCostLkr: number;
  packagingCostLkr: number;
  unitCostLkr: number;
  suggestedPriceLkr: number;
  profitLkr: number;
  marginPercent: number;
  packsPerBatch: number;
}

export interface RecipeCost {
  lines: CostLine[];
  ingredientCostLkr: number;
  batchCostLkr: number;
  usableKg: number;
  costPerKgLkr: number;
  packs: PackCost[];
  warnings: string[];
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Selling price from a cost. Markup adds % on cost; margin keeps % of the price as profit. Rounded up. */
export function priceFromCost(cost: number, mode: PricingMode, percent: number, roundTo = 1): number {
  if (cost <= 0) return 0;
  const p = Math.max(0, n(percent));
  let raw: number;
  if (mode === 'margin') {
    const m = Math.min(p, 95) / 100;
    raw = cost / (1 - m);
  } else {
    raw = cost * (1 + p / 100);
  }
  const step = Math.max(1, Math.round(n(roundTo)) || 1);
  // Round up so rounding never eats into the profit.
  return Math.ceil(round2(raw) / step) * step;
}

export function costRecipe(recipe: RecipeInput, ingredients: Pick<Ingredient, 'id' | 'name' | 'unit' | 'costPerUnitLkr'>[]): RecipeCost {
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const warnings: string[] = [];

  const lines: CostLine[] = recipe.items.map((item) => {
    const ing = byId.get(item.ingredientId);
    const quantity = n(item.quantity);
    if (!ing) {
      return { ingredientId: item.ingredientId, name: 'Removed ingredient', unit: '', quantity, costPerUnitLkr: 0, costLkr: 0, missing: true };
    }
    return {
      ingredientId: ing.id,
      name: ing.name,
      unit: ing.unit,
      quantity,
      costPerUnitLkr: n(ing.costPerUnitLkr),
      costLkr: round2(quantity * n(ing.costPerUnitLkr)),
      missing: false,
    };
  });
  if (lines.some((l) => l.missing)) warnings.push('An ingredient in this recipe was deleted. Remove that line or pick another ingredient.');
  if (lines.some((l) => !l.missing && l.costPerUnitLkr === 0)) warnings.push('Some ingredients have no cost yet. Record a purchase or enter a cost for them.');

  const ingredientCostLkr = round2(lines.reduce((s, l) => s + l.costLkr, 0));
  const batchCostLkr = round2(ingredientCostLkr + n(recipe.labourCostLkr) + n(recipe.overheadCostLkr) + n(recipe.otherCostLkr));
  const wastage = Math.min(Math.max(n(recipe.wastagePercent), 0), 89.99);
  const usableKg = round2(n(recipe.outputKg) * (1 - wastage / 100) * 1000) / 1000;
  const costPerKgLkr = usableKg > 0 ? round2(batchCostLkr / usableKg) : 0;

  // Input weight check: only kg/g ingredients can be compared with the output weight.
  const inputKg = lines.reduce((s, l) => s + (l.unit === 'kg' ? l.quantity : l.unit === 'g' ? l.quantity / 1000 : 0), 0);
  if (inputKg > 0 && n(recipe.outputKg) > inputKg * 1.05) {
    warnings.push(`The batch makes ${n(recipe.outputKg)} kg but the ingredients only weigh ${round2(inputKg)} kg. Check the quantities.`);
  }
  if (recipe.pricingMode === 'margin' && n(recipe.pricingPercent) >= 95) warnings.push('A margin of 95% or more is not possible; 95% was used.');

  const packs: PackCost[] = recipe.packs.map((p) => {
    const weightGrams = n(p.weightGrams);
    const contentCostLkr = round2((costPerKgLkr * weightGrams) / 1000);
    const packagingCostLkr = round2(n(p.packagingCostLkr));
    const unitCostLkr = round2(contentCostLkr + packagingCostLkr);
    const suggestedPriceLkr = priceFromCost(unitCostLkr, recipe.pricingMode, recipe.pricingPercent, recipe.roundTo);
    const profitLkr = round2(suggestedPriceLkr - unitCostLkr);
    return {
      label: p.label,
      weightGrams,
      variantId: p.variantId ?? null,
      contentCostLkr,
      packagingCostLkr,
      unitCostLkr,
      suggestedPriceLkr,
      profitLkr,
      marginPercent: suggestedPriceLkr > 0 ? round2((profitLkr / suggestedPriceLkr) * 100) : 0,
      packsPerBatch: weightGrams > 0 ? Math.floor((usableKg * 1000) / weightGrams) : 0,
    };
  });

  return { lines, ingredientCostLkr, batchCostLkr, usableKg, costPerKgLkr, packs, warnings };
}

/** Sri Lankan style labels: "Rs. 1,250.00" with two decimals for costing screens. */
export function formatLkr2(v: number): string {
  return `Rs. ${n(v).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
