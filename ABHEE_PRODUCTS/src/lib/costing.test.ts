import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costRecipe, priceFromCost } from './costing';

const ings = [
  { id: 'chilli', name: 'Dried chilli', unit: 'kg' as const, costPerUnitLkr: 1200 },
  { id: 'cor', name: 'Coriander', unit: 'kg' as const, costPerUnitLkr: 800 },
  { id: 'pouch', name: 'Pouch', unit: 'pcs' as const, costPerUnitLkr: 0 },
];

test('markup and margin pricing round up', () => {
  assert.equal(priceFromCost(100, 'markup', 40, 10), 140);
  assert.equal(priceFromCost(101, 'markup', 40, 10), 150); // 141.4 -> 150
  assert.equal(priceFromCost(60, 'margin', 40, 1), 100); // 60 / 0.6
  assert.equal(priceFromCost(0, 'markup', 40, 10), 0);
});

test('3 kg curry powder batch is costed per kg and per pack', () => {
  const r = costRecipe(
    {
      outputKg: 3, wastagePercent: 0, labourCostLkr: 300, overheadCostLkr: 200, otherCostLkr: 0,
      pricingMode: 'markup', pricingPercent: 50, roundTo: 10,
      items: [{ ingredientId: 'chilli', quantity: 2 }, { ingredientId: 'cor', quantity: 1 }],
      packs: [{ label: '100 g', weightGrams: 100, packagingCostLkr: 20, variantId: null }],
    },
    ings
  );
  assert.equal(r.ingredientCostLkr, 3200);
  assert.equal(r.batchCostLkr, 3700);
  assert.equal(r.costPerKgLkr, 1233.33);
  assert.equal(r.packs[0].contentCostLkr, 123.33);
  assert.equal(r.packs[0].unitCostLkr, 143.33);
  assert.equal(r.packs[0].suggestedPriceLkr, 220); // 214.995 -> 220
  assert.equal(r.packs[0].packsPerBatch, 30);
  assert.deepEqual(r.warnings, []);
});

test('wastage raises cost per kg and missing ingredients warn', () => {
  const r = costRecipe(
    {
      outputKg: 1, wastagePercent: 10, labourCostLkr: 0, overheadCostLkr: 0, otherCostLkr: 0,
      pricingMode: 'margin', pricingPercent: 30, roundTo: 1,
      items: [{ ingredientId: 'chilli', quantity: 1 }, { ingredientId: 'gone', quantity: 1 }, { ingredientId: 'pouch', quantity: 5 }],
      packs: [],
    },
    ings
  );
  assert.equal(r.usableKg, 0.9);
  assert.equal(r.costPerKgLkr, 1333.33);
  assert.equal(r.warnings.length, 2);
});
