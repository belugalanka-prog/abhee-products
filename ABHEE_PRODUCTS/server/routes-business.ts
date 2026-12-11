import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from './auth';
import { query, queryOne, transaction } from './db';
import { ah, HttpError, parseBody } from './http';
import { costRecipe, type Ingredient, type Recipe } from '../src/lib/costing';

/**
 * Business tools: ingredients and purchases, expenses, batch costing with price
 * suggestions, a monthly profit summary and the package label layout.
 */
export const businessRouter = Router();

const staff = requireAdmin();
const owner = requireAdmin({ role: 'owner' });

const uuid = z.string().uuid();
function idParam(v: string): string {
  if (!uuid.safeParse(v).success) throw new HttpError(404, 'Not found.');
  return v;
}
const money = z.coerce.number().min(0, 'Must be 0 or more.').max(100_000_000);
const qty = z.coerce.number().positive('Must be more than 0.').max(1_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.');
const text = (max: number) => z.string().trim().max(max).default('');

type Row = Record<string, any>;

// ---------------------------------------------------------------------------
// Ingredients
// ---------------------------------------------------------------------------
function mapIngredient(r: Row): Ingredient {
  return {
    id: r.id,
    name: r.name,
    unit: r.unit,
    costPerUnitLkr: r.cost_per_unit_lkr,
    supplier: r.supplier,
    notes: r.notes,
    isActive: r.is_active,
    lastPurchasedOn: r.last_purchased_on ?? null,
  };
}

async function listIngredients(): Promise<Ingredient[]> {
  const rows = await query(
    `select i.*, (select max(purchased_on)::text from ingredient_purchases p where p.ingredient_id = i.id) as last_purchased_on
       from ingredients i order by i.is_active desc, lower(i.name)`
  );
  return rows.map(mapIngredient);
}

const ingredientSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name.').max(120),
  unit: z.enum(['kg', 'g', 'l', 'ml', 'pcs']),
  costPerUnitLkr: money,
  supplier: text(120),
  notes: text(500),
  isActive: z.boolean().default(true),
});

businessRouter.get('/ingredients', staff, ah(async (_req, res) => {
  res.json({ ingredients: await listIngredients() });
}));

businessRouter.post('/ingredients', staff, ah(async (req, res) => {
  const b = parseBody(ingredientSchema, req.body);
  const row = await queryOne(
    `insert into ingredients (name, unit, cost_per_unit_lkr, supplier, notes, is_active) values ($1,$2,$3,$4,$5,$6) returning *`,
    [b.name, b.unit, b.costPerUnitLkr, b.supplier, b.notes, b.isActive]
  );
  res.status(201).json({ ingredient: mapIngredient(row!) });
}));

businessRouter.put('/ingredients/:id', staff, ah(async (req, res) => {
  const b = parseBody(ingredientSchema, req.body);
  const row = await queryOne(
    `update ingredients set name=$2, unit=$3, cost_per_unit_lkr=$4, supplier=$5, notes=$6, is_active=$7 where id=$1 returning *`,
    [idParam(req.params.id), b.name, b.unit, b.costPerUnitLkr, b.supplier, b.notes, b.isActive]
  );
  if (!row) throw new HttpError(404, 'Ingredient not found.');
  res.json({ ingredient: mapIngredient(row) });
}));

businessRouter.delete('/ingredients/:id', owner, ah(async (req, res) => {
  const id = idParam(req.params.id);
  const used = await query(`select name from recipes where items @> $1::jsonb`, [JSON.stringify([{ ingredientId: id }])]);
  if (used.length) {
    throw new HttpError(409, `Used in ${used.map((r) => r.name).join(', ')}. Remove it from those recipes first, or switch it off instead.`);
  }
  const rows = await query(`delete from ingredients where id = $1 returning id`, [id]);
  if (!rows.length) throw new HttpError(404, 'Ingredient not found.');
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Purchases (newest purchase sets the ingredient's cost)
// ---------------------------------------------------------------------------
const purchaseSchema = z.object({
  ingredientId: uuid,
  purchasedOn: day,
  quantity: qty,
  totalCostLkr: money,
  supplier: text(120),
  notes: text(500),
});

const REFRESH_COST = `update ingredients i set cost_per_unit_lkr = coalesce((
    select round(p.total_cost_lkr / p.quantity, 4) from ingredient_purchases p
     where p.ingredient_id = i.id order by p.purchased_on desc, p.created_at desc limit 1
  ), i.cost_per_unit_lkr) where i.id = $1`;

function mapPurchase(r: Row) {
  return {
    id: r.id,
    ingredientId: r.ingredient_id,
    ingredientName: r.ingredient_name,
    unit: r.unit,
    purchasedOn: r.purchased_on,
    quantity: r.quantity,
    totalCostLkr: r.total_cost_lkr,
    unitCostLkr: r.quantity > 0 ? Math.round((r.total_cost_lkr / r.quantity) * 100) / 100 : 0,
    supplier: r.supplier,
    notes: r.notes,
  };
}

businessRouter.get('/purchases', staff, ah(async (req, res) => {
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : null;
  const ingredient = typeof req.query.ingredientId === 'string' && uuid.safeParse(req.query.ingredientId).success ? req.query.ingredientId : null;
  const rows = await query(
    `select p.*, p.purchased_on::text as purchased_on, i.name as ingredient_name, i.unit
       from ingredient_purchases p join ingredients i on i.id = p.ingredient_id
      where ($1::text is null or to_char(p.purchased_on, 'YYYY-MM') = $1)
        and ($2::uuid is null or p.ingredient_id = $2)
      order by p.purchased_on desc, p.created_at desc limit 500`,
    [month, ingredient]
  );
  res.json({ purchases: rows.map(mapPurchase) });
}));

businessRouter.post('/purchases', staff, ah(async (req, res) => {
  const b = parseBody(purchaseSchema, req.body);
  const id = await transaction(async (c) => {
    const ing = await c.query(`select id from ingredients where id = $1 for update`, [b.ingredientId]);
    if (!ing.rowCount) throw new HttpError(404, 'Ingredient not found.');
    const r = await c.query(
      `insert into ingredient_purchases (ingredient_id, purchased_on, quantity, total_cost_lkr, supplier, notes)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [b.ingredientId, b.purchasedOn, b.quantity, b.totalCostLkr, b.supplier, b.notes]
    );
    if (b.supplier) await c.query(`update ingredients set supplier = $2 where id = $1 and supplier = ''`, [b.ingredientId, b.supplier]);
    await c.query(REFRESH_COST, [b.ingredientId]);
    return r.rows[0].id as string;
  });
  res.status(201).json({ id });
}));

businessRouter.delete('/purchases/:id', owner, ah(async (req, res) => {
  const id = idParam(req.params.id);
  await transaction(async (c) => {
    const r = await c.query(`delete from ingredient_purchases where id = $1 returning ingredient_id`, [id]);
    if (!r.rowCount) throw new HttpError(404, 'Purchase not found.');
    await c.query(REFRESH_COST, [r.rows[0].ingredient_id]);
  });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
const expenseSchema = z.object({
  spentOn: day,
  category: z.string().trim().min(2, 'Pick or type a category.').max(60),
  description: text(300),
  amountLkr: money.refine((v) => v > 0, 'Enter the amount.'),
});
const mapExpense = (r: Row) => ({ id: r.id, spentOn: r.spent_on, category: r.category, description: r.description, amountLkr: r.amount_lkr });

businessRouter.get('/expenses', staff, ah(async (req, res) => {
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : null;
  const [rows, cats] = await Promise.all([
    query(
      `select *, spent_on::text as spent_on from expenses where ($1::text is null or to_char(spent_on, 'YYYY-MM') = $1)
        order by expenses.spent_on desc, expenses.created_at desc limit 500`,
      [month]
    ),
    query(`select distinct category from expenses order by category`),
  ]);
  res.json({ expenses: rows.map(mapExpense), categories: cats.map((r) => r.category) });
}));

businessRouter.post('/expenses', staff, ah(async (req, res) => {
  const b = parseBody(expenseSchema, req.body);
  const row = await queryOne(
    `insert into expenses (spent_on, category, description, amount_lkr) values ($1,$2,$3,$4) returning *, spent_on::text as spent_on`,
    [b.spentOn, b.category, b.description, b.amountLkr]
  );
  res.status(201).json({ expense: mapExpense(row!) });
}));

businessRouter.put('/expenses/:id', staff, ah(async (req, res) => {
  const b = parseBody(expenseSchema, req.body);
  const row = await queryOne(
    `update expenses set spent_on=$2, category=$3, description=$4, amount_lkr=$5 where id=$1 returning *, spent_on::text as spent_on`,
    [idParam(req.params.id), b.spentOn, b.category, b.description, b.amountLkr]
  );
  if (!row) throw new HttpError(404, 'Expense not found.');
  res.json({ expense: mapExpense(row) });
}));

businessRouter.delete('/expenses/:id', owner, ah(async (req, res) => {
  const rows = await query(`delete from expenses where id = $1 returning id`, [idParam(req.params.id)]);
  if (!rows.length) throw new HttpError(404, 'Expense not found.');
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Monthly summary: sales vs purchases vs expenses
// ---------------------------------------------------------------------------
businessRouter.get('/business/summary', staff, ah(async (req, res) => {
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
    ? req.query.month
    : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }).slice(0, 7);
  const [sales, purchases, expenses, byCategory, months] = await Promise.all([
    queryOne(
      `select count(*)::int as orders,
              coalesce(sum(subtotal_lkr), 0) as products_lkr,
              coalesce(sum(total_lkr - subtotal_lkr), 0) as delivery_lkr,
              coalesce(sum(total_lkr) filter (where payment_status = 'paid'), 0) as paid_lkr
         from orders
        where status not in ('cancelled', 'pending_whatsapp')
          and to_char(created_at at time zone 'Asia/Colombo', 'YYYY-MM') = $1`,
      [month]
    ),
    queryOne(`select coalesce(sum(total_cost_lkr), 0) as total from ingredient_purchases where to_char(purchased_on, 'YYYY-MM') = $1`, [month]),
    queryOne(`select coalesce(sum(amount_lkr), 0) as total from expenses where to_char(spent_on, 'YYYY-MM') = $1`, [month]),
    query(
      `select category, sum(amount_lkr) as total from expenses where to_char(spent_on, 'YYYY-MM') = $1 group by category order by total desc`,
      [month]
    ),
    query(
      `with m as (
         select to_char(created_at at time zone 'Asia/Colombo', 'YYYY-MM') as month, sum(subtotal_lkr) as sales, 0::numeric as costs
           from orders where status not in ('cancelled', 'pending_whatsapp') group by 1
         union all
         select to_char(purchased_on, 'YYYY-MM'), 0, sum(total_cost_lkr) from ingredient_purchases group by 1
         union all
         select to_char(spent_on, 'YYYY-MM'), 0, sum(amount_lkr) from expenses group by 1
       )
       select month, sum(sales) as sales, sum(costs) as costs from m group by month order by month desc limit 12`
    ),
  ]);
  const productSales = Number(sales?.products_lkr ?? 0);
  const purchaseTotal = Number(purchases?.total ?? 0);
  const expenseTotal = Number(expenses?.total ?? 0);
  res.json({
    month,
    orders: sales?.orders ?? 0,
    productSalesLkr: productSales,
    deliveryChargesLkr: Number(sales?.delivery_lkr ?? 0),
    paidLkr: Number(sales?.paid_lkr ?? 0),
    purchasesLkr: purchaseTotal,
    expensesLkr: expenseTotal,
    profitLkr: Math.round((productSales - purchaseTotal - expenseTotal) * 100) / 100,
    expensesByCategory: byCategory.map((r) => ({ category: r.category, totalLkr: Number(r.total) })),
    history: months.map((r) => ({ month: r.month, salesLkr: Number(r.sales), costsLkr: Number(r.costs) })),
  });
}));

// ---------------------------------------------------------------------------
// Recipes / costing sheets
// ---------------------------------------------------------------------------
const recipeSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name.').max(120),
  productId: uuid.nullable().default(null),
  outputKg: qty,
  wastagePercent: z.coerce.number().min(0).max(89, 'Wastage must be under 90%.'),
  labourCostLkr: money,
  overheadCostLkr: money,
  otherCostLkr: money,
  pricingMode: z.enum(['markup', 'margin']),
  pricingPercent: z.coerce.number().min(0).max(1000),
  roundTo: z.coerce.number().int().min(1).max(1000),
  items: z.array(z.object({ ingredientId: uuid, quantity: qty })).max(60),
  packs: z.array(z.object({
    label: z.string().trim().min(1, 'Name the pack.').max(60),
    weightGrams: qty,
    packagingCostLkr: money,
    variantId: uuid.nullable().default(null),
  })).max(20),
  notes: text(2000),
}).refine((r) => r.pricingMode !== 'margin' || r.pricingPercent < 95, { path: ['pricingPercent'], message: 'Margin must be below 95%.' });

function mapRecipe(r: Row): Recipe & { productName: string | null } {
  return {
    id: r.id,
    name: r.name,
    productId: r.product_id,
    productName: r.product_name ?? null,
    outputKg: r.output_kg,
    wastagePercent: r.wastage_percent,
    labourCostLkr: r.labour_cost_lkr,
    overheadCostLkr: r.overhead_cost_lkr,
    otherCostLkr: r.other_cost_lkr,
    pricingMode: r.pricing_mode,
    pricingPercent: r.pricing_percent,
    roundTo: r.round_to,
    items: r.items ?? [],
    packs: r.packs ?? [],
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const RECIPE_SELECT = `select r.*, p.name as product_name from recipes r left join products p on p.id = r.product_id`;

businessRouter.get('/recipes', staff, ah(async (_req, res) => {
  const [rows, ingredients] = await Promise.all([query(`${RECIPE_SELECT} order by lower(r.name)`), listIngredients()]);
  const recipes = rows.map(mapRecipe).map((r) => {
    const c = costRecipe(r, ingredients);
    return { ...r, summary: { batchCostLkr: c.batchCostLkr, costPerKgLkr: c.costPerKgLkr, packs: c.packs, warnings: c.warnings.length } };
  });
  res.json({ recipes });
}));

businessRouter.get('/recipes/:id', staff, ah(async (req, res) => {
  const row = await queryOne(`${RECIPE_SELECT} where r.id = $1`, [idParam(req.params.id)]);
  if (!row) throw new HttpError(404, 'Recipe not found.');
  res.json({ recipe: mapRecipe(row) });
}));

async function saveRecipe(id: string | null, body: unknown) {
  const b = parseBody(recipeSchema, body);
  if (b.productId) {
    const p = await queryOne(`select id from products where id = $1`, [b.productId]);
    if (!p) throw new HttpError(400, 'That product no longer exists.', { fieldErrors: { productId: 'Pick a product.' } });
    const variantIds = b.packs.map((p) => p.variantId).filter(Boolean) as string[];
    if (variantIds.length) {
      const ok = await query(`select id from product_variants where product_id = $1 and id = any($2::uuid[])`, [b.productId, variantIds]);
      if (ok.length !== new Set(variantIds).size) throw new HttpError(400, 'A pack is linked to a size from another product. Pick the sizes again.');
    }
  } else {
    b.packs.forEach((p) => (p.variantId = null));
  }
  const params = [
    b.name, b.productId, b.outputKg, b.wastagePercent, b.labourCostLkr, b.overheadCostLkr, b.otherCostLkr,
    b.pricingMode, b.pricingPercent, b.roundTo, JSON.stringify(b.items), JSON.stringify(b.packs), b.notes,
  ];
  const row = id
    ? await queryOne(
        `update recipes set name=$2, product_id=$3, output_kg=$4, wastage_percent=$5, labour_cost_lkr=$6, overhead_cost_lkr=$7,
           other_cost_lkr=$8, pricing_mode=$9, pricing_percent=$10, round_to=$11, items=$12::jsonb, packs=$13::jsonb, notes=$14
         where id=$1 returning id`,
        [id, ...params]
      )
    : await queryOne(
        `insert into recipes (name, product_id, output_kg, wastage_percent, labour_cost_lkr, overhead_cost_lkr, other_cost_lkr,
           pricing_mode, pricing_percent, round_to, items, packs, notes)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13) returning id`,
        params
      );
  if (!row) throw new HttpError(404, 'Recipe not found.');
  const full = await queryOne(`${RECIPE_SELECT} where r.id = $1`, [row.id]);
  return mapRecipe(full!);
}

businessRouter.post('/recipes', staff, ah(async (req, res) => {
  res.status(201).json({ recipe: await saveRecipe(null, req.body) });
}));

businessRouter.put('/recipes/:id', staff, ah(async (req, res) => {
  res.json({ recipe: await saveRecipe(idParam(req.params.id), req.body) });
}));

businessRouter.delete('/recipes/:id', staff, ah(async (req, res) => {
  const rows = await query(`delete from recipes where id = $1 returning id`, [idParam(req.params.id)]);
  if (!rows.length) throw new HttpError(404, 'Recipe not found.');
  res.json({ ok: true });
}));

/** Sets the shop price of every linked size to the suggested price, using today's ingredient costs. */
businessRouter.post('/recipes/:id/apply-prices', owner, ah(async (req, res) => {
  const row = await queryOne(`${RECIPE_SELECT} where r.id = $1`, [idParam(req.params.id)]);
  if (!row) throw new HttpError(404, 'Recipe not found.');
  const recipe = mapRecipe(row);
  if (!recipe.productId) throw new HttpError(400, 'Link this recipe to a product first.');
  const cost = costRecipe(recipe, await listIngredients());
  const linked = cost.packs.filter((p) => p.variantId && p.suggestedPriceLkr > 0);
  if (!linked.length) throw new HttpError(400, 'No pack is linked to a product size yet.');
  const updated = await transaction(async (c) => {
    const out: { label: string; priceLkr: number }[] = [];
    for (const p of linked) {
      const r = await c.query(
        `update product_variants set price_lkr = $3,
            compare_at_price_lkr = case when compare_at_price_lkr is not null and compare_at_price_lkr <= $3 then null else compare_at_price_lkr end
          where id = $1 and product_id = $2 returning label`,
        [p.variantId, recipe.productId, p.suggestedPriceLkr]
      );
      if (r.rowCount) out.push({ label: r.rows[0].label, priceLkr: p.suggestedPriceLkr });
    }
    return out;
  });
  res.json({ updated });
}));

// ---------------------------------------------------------------------------
// Package label layout (shared by everyone who prints labels)
// ---------------------------------------------------------------------------
const labelTemplateSchema = z.object({
  widthMm: z.coerce.number().min(30).max(210),
  heightMm: z.coerce.number().min(20).max(297),
  shelfLifeMonths: z.coerce.number().int().min(1).max(60),
  regNo: text(80),
  madeBy: text(200),
  footerNote: text(200),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#CF0F0F'),
  show: z.record(z.string(), z.boolean()).default({}),
});

businessRouter.get('/label-template', staff, ah(async (_req, res) => {
  const row = await queryOne(`select value from app_config where key = 'label_template'`);
  res.json({ template: row?.value ?? null });
}));

businessRouter.put('/label-template', staff, ah(async (req, res) => {
  const b = parseBody(labelTemplateSchema, req.body);
  await query(
    `insert into app_config (key, value) values ('label_template', $1::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(b)]
  );
  res.json({ template: b });
}));

// ---------------------------------------------------------------------------
// Delivery label layout (the label stuck on the outside of each parcel)
// ---------------------------------------------------------------------------
const deliveryTemplateSchema = z.object({
  widthMm: z.coerce.number().min(50).max(210),
  heightMm: z.coerce.number().min(40).max(297),
  title: z.string().trim().min(1).max(60),
  copiesPerOrder: z.coerce.number().int().min(1).max(4),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#CF0F0F'),
  footerNote: text(200),
  show: z.record(z.string(), z.boolean()).default({}),
});

businessRouter.get('/delivery-label-template', staff, ah(async (_req, res) => {
  const row = await queryOne(`select value from app_config where key = 'delivery_label_template'`);
  res.json({ template: row?.value ?? null });
}));

businessRouter.put('/delivery-label-template', staff, ah(async (req, res) => {
  const b = parseBody(deliveryTemplateSchema, req.body);
  await query(
    `insert into app_config (key, value) values ('delivery_label_template', $1::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(b)]
  );
  res.json({ template: b });
}));
