import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceListItem } from '../types';
import {
  pushQuickPriceHistory,
  removeQuickPriceHistoryItem,
  searchQuickPriceItems,
} from './quickPriceLookup';

const mkItem = (overrides: Partial<PriceListItem>): PriceListItem => ({
  id: 'id-1',
  code: '1001',
  name: 'Bombacha de Campo Gabardina',
  sector: '1-INDUSTRIA',
  sectorCode: 1,
  supplierName: 'Pampero Central',
  costo: 20000,
  publico: 38000,
  lista: 45000,
  lista1: 48600,
  empresa: 40500,
  empSinIva: 33471,
  mayorSinIva: 29250,
  useAutoFormula: true,
  syncWithCatalog: true,
  hidden: false,
  updatedAt: '2026-12-10T12:00:00Z',
  ...overrides,
});

const sampleItems: PriceListItem[] = [
  mkItem({ id: 'p1', code: '1001', name: 'Bombacha de Campo Gabardina', lista: 45000 }),
  mkItem({ id: 'p2', code: '10015', name: 'Camisa Ombú Trabajo', lista: 39000 }),
  mkItem({ id: 'p3', code: '2050', name: 'Botín Funcional Francés', sector: '2-CALZADO', lista: 89000 }),
  mkItem({ id: 'p4', code: '9999', name: 'Artículo Oculto', hidden: true, lista: 10000 }),
];

test('searchQuickPriceItems prioritizes exact code, then prefix, and ignores accents and hidden items', () => {
  const byCode = searchQuickPriceItems(sampleItems, '1001');
  assert.equal(byCode.length, 2);
  assert.equal(byCode[0].code, '1001');
  assert.equal(byCode[1].code, '10015');

  const accentInsensitive = searchQuickPriceItems(sampleItems, 'botin frances');
  assert.equal(accentInsensitive.length, 1);
  assert.equal(accentInsensitive[0].id, 'p3');

  const hiddenResult = searchQuickPriceItems(sampleItems, '9999');
  assert.equal(hiddenResult.length, 0);
});

test('pushQuickPriceHistory deduplicates, keeps newest first, respects cap, and removes cleanly', () => {
  let hist = pushQuickPriceHistory([], sampleItems[0], 2, new Date('2026-12-10T14:05:00'));
  hist = pushQuickPriceHistory(hist, sampleItems[1], 2, new Date('2026-12-10T14:06:00'));
  assert.deepEqual(hist.map((h) => h.itemId), ['p2', 'p1']);
  assert.equal(hist[0].consultedAt, '14:06');

  // Re-consulting p1 moves it to top without duplicating
  hist = pushQuickPriceHistory(hist, sampleItems[0], 2, new Date('2026-12-10T14:08:00'));
  assert.deepEqual(hist.map((h) => h.itemId), ['p1', 'p2']);

  // Adding p3 trims oldest (p2) due to maxItems=2
  hist = pushQuickPriceHistory(hist, sampleItems[2], 2, new Date('2026-12-10T14:10:00'));
  assert.deepEqual(hist.map((h) => h.itemId), ['p3', 'p1']);

  hist = removeQuickPriceHistoryItem(hist, 'p3');
  assert.deepEqual(hist.map((h) => h.itemId), ['p1']);
});
