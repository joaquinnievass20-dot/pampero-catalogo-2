import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  recalculatePriceListItem,
  resolveQuoteUnitPrice,
} from './pricingEngine';
import { getColumnDefaultLabelWithSync } from './pricingSyncColumn';
import { resolvePriceColumnLabel } from './priceListInlineHelpers';
import { PriceListItem } from '../types';

test('1-INDUSTRIA uses lista1Recargo = 0 matching Google Sheets 1-INDUSTRIA!L2', () => {
  assert.equal(DEFAULT_SECTOR_RULES['1-INDUSTRIA'].lista1Recargo, 0);
  const item: PriceListItem = {
    id: 'ind-1',
    code: '11111001Q',
    name: 'Pantalón Cargo Industria',
    sector: '1-INDUSTRIA',
    sectorCode: 1,
    costo: 19197,
    publico: 0,
    lista: 0,
    lista1: 0,
    empresa: 0,
    empSinIva: 0,
    mayorSinIva: 0,
    useAutoFormula: true,
    updatedAt: '2026-12-12T00:00:00Z',
  };
  const calc = recalculatePriceListItem(item, DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(calc.lista, calc.lista1);
  assert.equal(calc.publico, Math.round(19197 * 2.1));
  assert.equal(calc.empSinIva, Math.round(19197 * 1.34));
});

test('resolveQuoteUnitPrice replicates exact Google Sheets F18 formula across all quantity brackets', () => {
  // Real Google Sheets case 1: MARIA REINAGA (<10u -> AG18 = Precio Lista / Lista 1)
  const p96Calzado = {
    sector: '5-CALZADO' as const,
    sectorCode: 5,
    baseEmpSinIva: 71139,
    basePublico: 99595,
    baseLista: 118319, // LISTA 1 / Precio Lista sincronizado
  };
  assert.equal(resolveQuoteUnitPrice(p96Calzado, 7, 'auto_escala'), 118319);

  // Real Google Sheets case 2: Maderas Cuyo y Sol (11u, Rule A 10..50 -> EMP S/IVA * 1.10)
  const botinPatrio = {
    sector: '5-CALZADO' as const,
    sectorCode: 5,
    baseEmpSinIva: 64500,
    basePublico: 90300,
    baseLista: 107276,
  };
  assert.equal(resolveQuoteUnitPrice(botinPatrio, 11, 'auto_escala'), 70950);

  // Rule A 51..119 -> EMP S/IVA * 1.05
  assert.equal(resolveQuoteUnitPrice(botinPatrio, 60, 'auto_escala'), Math.round(64500 * 1.05));

  // Rule A >= 120 -> EMP S/IVA base
  assert.equal(resolveQuoteUnitPrice(botinPatrio, 120, 'auto_escala'), 64500);

  // Rule B (3-VTV, 4-NIÑOS, 7-ACCESORIOS)
  const camperaVtv = {
    sector: '3-VTV' as const,
    sectorCode: 3,
    baseEmpSinIva: 50000,
    basePublico: 67742,
    baseLista: 88525,
  };
  assert.equal(resolveQuoteUnitPrice(camperaVtv, 5, 'auto_escala'), 88525); // <10u -> Precio Lista
  assert.equal(resolveQuoteUnitPrice(camperaVtv, 15, 'auto_escala'), Math.round(50000 * 1.36)); // 10..20 -> +36%
  assert.equal(resolveQuoteUnitPrice(camperaVtv, 21, 'auto_escala'), Math.round(50000 * 1.15)); // >=21 -> +15%
});

test('resolveQuoteUnitPrice supports fast Precio Lista and Automático discount presets', () => {
  const sample = {
    sector: '1-INDUSTRIA' as const,
    sectorCode: 1,
    baseEmpSinIva: 40000,
    basePublico: 62000,
    baseLista: 100000,
  };

  // Presets sobre Precio Lista
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'lista_final'), 100000);
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'lista_menos_5'), 95000);
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'lista_menos_10'), 90000);
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'lista_menos_15'), 85000);
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'lista_menos_20'), 80000);
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'lista_menos_pct', 12), 88000);

  // Presets sobre Automático por Escala (15u -> 40000 * 1.10 = 44000)
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'auto_escala'), 44000);
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'auto_menos_5'), Math.round(44000 * 0.95));
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'auto_menos_10'), Math.round(44000 * 0.9));
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'auto_menos_15'), Math.round(44000 * 0.85));
  assert.equal(resolveQuoteUnitPrice(sample, 15, 'auto_menos_pct', 8), Math.round(44000 * 0.92));

  // Con <10u Automático -10% descuenta sobre Precio Lista
  assert.equal(resolveQuoteUnitPrice(sample, 4, 'auto_menos_10'), 90000);
});

test('Synchronized price column is canonically named Precio Lista everywhere while preserving overrides', () => {
  assert.equal(getColumnDefaultLabelWithSync('lista', 'Lista', 'lista'), 'Precio Lista');
  assert.equal(getColumnDefaultLabelWithSync('lista1', 'Lista 1 (+8%)', 'lista1'), 'Precio Lista');
  assert.equal(getColumnDefaultLabelWithSync('lista', 'Lista', 'lista1'), 'Lista Base');
  assert.equal(getColumnDefaultLabelWithSync('publico', 'Público', 'lista1'), 'Público');

  assert.equal(resolvePriceColumnLabel('lista1', 'Lista 1 (+8%)', undefined, 'lista1'), 'Precio Lista');
  assert.equal(
    resolvePriceColumnLabel('lista1', 'Lista 1 (+8%)', { lista1: 'Lista Especial' }, 'lista1'),
    'Lista Especial'
  );
});
