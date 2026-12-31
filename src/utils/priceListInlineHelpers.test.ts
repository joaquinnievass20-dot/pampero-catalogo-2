import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceListItem, PricingModuleConfig } from '../types';
import { DEFAULT_PRICING_MODULE_CONFIG } from './pricingEngine';
import {
  applyInlineCellEdit,
  buildUpdatedColumnLabels,
  parseInlineNumericInput,
  resolvePriceColumnLabel,
} from './priceListInlineHelpers';

const baseConfig: PricingModuleConfig = {
  ...DEFAULT_PRICING_MODULE_CONFIG,
  syncPriceColumn: 'lista',
};

const sampleItem: PriceListItem = {
  id: 'PLI-1',
  code: '1001',
  name: 'Pantalón Cargo Grafa',
  sector: '1-INDUSTRIA',
  sectorCode: 1,
  supplierName: 'Pampero Central',
  costo: 20000,
  publico: 40000,
  lista: 46000,
  lista1: 49680,
  empresa: 42000,
  empSinIva: 34711,
  mayorSinIva: 30000,
  useAutoFormula: true,
  hidden: false,
  updatedAt: '2026-12-11T00:00:00Z',
};

test('resolvePriceColumnLabel and buildUpdatedColumnLabels handle custom overrides and default fallback', () => {
  assert.equal(resolvePriceColumnLabel('lista', 'Lista', undefined), 'Lista');
  assert.equal(
    resolvePriceColumnLabel('lista', 'Lista', { lista: 'Precio Salón' }),
    'Precio Salón'
  );
  assert.equal(resolvePriceColumnLabel('lista', 'Lista', { lista: '   ' }), 'Lista');

  const added = buildUpdatedColumnLabels(undefined, 'lista1', 'Lista Tarjeta (+8%)', 'Lista 1 (+8%)');
  assert.equal(added.lista1, 'Lista Tarjeta (+8%)');

  // Clearing or resetting to default removes the override cleanly
  const cleared = buildUpdatedColumnLabels(added, 'lista1', '   ', 'Lista 1 (+8%)');
  assert.equal('lista1' in cleared, false);

  const resetToDefault = buildUpdatedColumnLabels(added, 'lista1', 'lista 1 (+8%)', 'Lista 1 (+8%)');
  assert.equal('lista1' in resetToDefault, false);
});

test('parseInlineNumericInput handles Argentine thousands dots, currency prefixes, and decimal commas', () => {
  assert.equal(parseInlineNumericInput('$ 46.500'), 46500);
  assert.equal(parseInlineNumericInput('1.250.000'), 1250000);
  assert.equal(parseInlineNumericInput('12.500,50'), 12500.5);
  assert.equal(parseInlineNumericInput('1,85'), 1.85);
  assert.equal(parseInlineNumericInput('US$ 14.5'), 14.5);
  assert.equal(parseInlineNumericInput('abc'), null);
  assert.equal(parseInlineNumericInput('-500'), null);
});

test('applyInlineCellEdit updates a specific price cell manually without auto-formula overwriting it', () => {
  const res = applyInlineCellEdit(sampleItem, 'lista', '$ 52.000', baseConfig, {
    updatedBy: 'joaquin',
    nowIso: '2026-12-11T15:00:00Z',
  });
  assert.equal(res.changed, true);
  assert.equal(res.syncNeeded, true); // 'lista' is the active syncPriceColumn
  assert.equal(res.updatedItem.lista, 52000);
  assert.equal(res.updatedItem.useAutoFormula, false);
  assert.equal(res.updatedItem.publico, 40000); // untouched

  // Editing a non-synced column updates it without flagging sales sync
  const resPub = applyInlineCellEdit(sampleItem, 'publico', '41500', baseConfig);
  assert.equal(resPub.changed, true);
  assert.equal(resPub.syncNeeded, false);
  assert.equal(resPub.updatedItem.publico, 41500);
  assert.equal(resPub.updatedItem.useAutoFormula, false);
});

test('applyInlineCellEdit recalculates dependent prices when editing costo with useAutoFormula=true', () => {
  const res = applyInlineCellEdit(sampleItem, 'costo', '25.000', baseConfig);
  assert.equal(res.changed, true);
  assert.equal(res.updatedItem.costo, 25000);
  assert.ok(res.updatedItem.lista > sampleItem.lista);
  assert.equal(res.syncNeeded, true);
});

test('applyInlineCellEdit validates non-empty code and name', () => {
  const emptyCode = applyInlineCellEdit(sampleItem, 'code', '   ', baseConfig);
  assert.equal(emptyCode.changed, false);
  assert.ok(emptyCode.error);

  const validName = applyInlineCellEdit(sampleItem, 'name', 'Pantalón Cargo Reforzado', baseConfig);
  assert.equal(validName.changed, true);
  assert.equal(validName.syncNeeded, true);
  assert.equal(validName.updatedItem.name, 'Pantalón Cargo Reforzado');
});

test('applyInlineCellEdit autoRecalcOnCostEdit forces auto-formula, recalculates prices, and stamps costUpdatedAt', () => {
  const manualItem: PriceListItem = { ...sampleItem, useAutoFormula: false };
  const res = applyInlineCellEdit(manualItem, 'costo', '30000', baseConfig, {
    nowIso: '2026-12-22T18:00:00.000Z',
    autoRecalcOnCostEdit: true,
  });
  assert.equal(res.changed, true);
  assert.equal(res.updatedItem.useAutoFormula, true);
  assert.equal(res.updatedItem.costo, 30000);
  assert.equal(res.updatedItem.costUpdatedAt, '2026-12-22T18:00:00.000Z');
  assert.equal(res.updatedItem.publico, Math.round(30000 * 2.1));
});

test('applyInlineCellEdit lockSingleColumnOnPriceEdit locks only the edited price column while preserving auto-formula on others', () => {
  const res = applyInlineCellEdit(sampleItem, 'lista', '55000', baseConfig, {
    lockSingleColumnOnPriceEdit: true,
  });
  assert.equal(res.changed, true);
  assert.equal(res.updatedItem.useAutoFormula, true);
  assert.equal(res.updatedItem.lista, 55000);
  assert.equal(res.updatedItem.manualColumnLocks?.lista, true);

  // Subsequent cost edit recalculates publico but preserves locked lista
  const resCost = applyInlineCellEdit(res.updatedItem, 'costo', '25000', baseConfig, {
    autoRecalcOnCostEdit: true,
  });
  assert.equal(resCost.updatedItem.lista, 55000);
  assert.equal(resCost.updatedItem.publico, Math.round(25000 * 2.1));
});

test('applyInlineCellEdit maipu_px_tela recalculates Maipu costo and stamps costUpdatedAt', () => {
  const maipuItem: PriceListItem = {
    ...sampleItem,
    id: 'maipu-1',
    sector: 'MAIPU',
    sectorCode: 8,
    fabricMeters: 2,
    fabricPricePerMeter: 10000,
    sewingCost: 5000,
    talleresExtraCost: 650,
    useAutoFormula: true,
  };
  const res = applyInlineCellEdit(maipuItem, 'maipu_px_tela', '12000', baseConfig, {
    nowIso: '2026-12-22T19:00:00.000Z',
    autoRecalcOnCostEdit: true,
  });
  assert.equal(res.changed, true);
  assert.equal(res.updatedItem.fabricPricePerMeter, 12000);
  assert.equal(res.updatedItem.costUpdatedAt, '2026-12-22T19:00:00.000Z');
  // ((12000 / 2) * 1.03) + 5000 + 650 = 6180 + 5650 = 11830
  assert.equal(res.updatedItem.costo, 11830);
});

test('applyInlineCellEdit with clearLocksOnCostEdit and lockDerivedColumnsInAutoMode enforces cost-only calculation', () => {
  const lockedItem: PriceListItem = {
    ...sampleItem,
    costo: 20000,
    publico: 99999,
    lista: 88888,
    useAutoFormula: true,
    manualColumnLocks: { publico: true, lista: true },
  };

  // Derived price columns are blocked while useAutoFormula is active
  const blocked = applyInlineCellEdit(lockedItem, 'lista', '77777', baseConfig, {
    lockDerivedColumnsInAutoMode: true,
  });
  assert.equal(blocked.changed, false);
  assert.ok(blocked.error && blocked.error.includes('Solo se edita el Costo'));

  // Editing Costo clears all stale manualColumnLocks and recalculates EVERY derived column from formulas
  const costEdit = applyInlineCellEdit(lockedItem, 'costo', '30000', baseConfig, {
    autoRecalcOnCostEdit: true,
    clearLocksOnCostEdit: true,
    lockDerivedColumnsInAutoMode: true,
  });
  assert.equal(costEdit.changed, true);
  assert.equal(costEdit.updatedItem.costo, 30000);
  assert.equal(costEdit.updatedItem.manualColumnLocks, undefined);
  assert.equal(costEdit.updatedItem.publico, Math.round(30000 * 2.1));
  assert.equal(costEdit.updatedItem.lista, Math.round(30000 * 1.936));
  assert.equal(costEdit.updatedItem.empSinIva, Math.round(30000 * 1.34));
  assert.equal(costEdit.updatedItem.mayorSinIva, Math.round(30000 * 1.4));
  assert.equal(costEdit.updatedItem.empresa, Math.round(30000 * 1.89486));
});


