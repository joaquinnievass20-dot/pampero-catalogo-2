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
