import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceListItem, Product } from '../types';
import {
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  resolveSyncPriceColumn,
} from './pricingSyncColumn';
import {
  applyCatalogActivationToProducts,
  buildCatalogPriceSyncPreview,
  buildCatalogProductFromPriceItem,
} from './pricingEngine';
import { buildProductDictionary, priceListItemToSalesBaseItem } from './salesHelpers';

const samplePriceItem: PriceListItem = {
  id: 'pli-1',
  code: 'PAM-100',
  name: 'Bombacha de Campo Clásica',
  sector: '2-RURAL',
  sectorCode: 2,
  costo: 20000,
  publico: 42000,
  lista: 50000,
  lista1: 54000,
  empresa: 38000,
  empSinIva: 31400,
  mayorSinIva: 28000,
  useAutoFormula: false,
  syncWithCatalog: true,
  updatedAt: '2026-12-11T12:00:00.000Z',
};

const sampleCatalogProduct: Product = {
  id: 'prod-1',
  code: 'PAM-100',
  name: 'Bombacha de Campo Clásica',
  category: 'Hombre',
  section: 'Rural',
  subCategory: 'Bombachas',
  description: 'Bombacha',
  features: [],
  price: 50000,
  image: '',
  availableColors: ['Beige'],
  availableSizes: ['40', '42'],
  inStock: true,
};

test('resolveSyncPriceColumn defaults to lista and validates configured columns', () => {
  assert.equal(resolveSyncPriceColumn(undefined), DEFAULT_SYNC_PRICE_COLUMN);
  assert.equal(resolveSyncPriceColumn({ syncPriceColumn: 'publico' }), 'publico');
  assert.equal(resolveSyncPriceColumn({ syncPriceColumn: 'lista1' }), 'lista1');
  assert.equal(resolveSyncPriceColumn({ syncPriceColumn: 'empresa' }), 'empresa');
  assert.equal(resolveSyncPriceColumn({ syncPriceColumn: 'invalid' as any }), 'lista');
  assert.equal(getSyncPriceColumnMeta('publico').label, 'Público');
  assert.equal(getSyncPriceColumnMeta('lista1').label, 'Lista 1 (+8%)');
});

test('getSyncedItemPrice reads exact configured column value', () => {
  assert.equal(getSyncedItemPrice(samplePriceItem, 'publico'), 42000);
  assert.equal(getSyncedItemPrice(samplePriceItem, 'lista'), 50000);
  assert.equal(getSyncedItemPrice(samplePriceItem, 'lista1'), 54000);
  assert.equal(getSyncedItemPrice(samplePriceItem, 'empresa'), 38000);
  assert.equal(getSyncedItemPrice(samplePriceItem, 'empSinIva'), 31400);
  assert.equal(getSyncedItemPrice(samplePriceItem, 'mayorSinIva'), 28000);
});

test('Catalog sync preview, activation, and product creation respect configured syncPriceColumn', () => {
  // Con 'lista' (50000) coincide con catálogo actual (50000) -> sin cambio
  const previewLista = buildCatalogPriceSyncPreview([samplePriceItem], [sampleCatalogProduct], 'lista');
  assert.equal(previewLista.length, 1);
  assert.equal(previewLista[0].nextCatalogLista, 50000);
  assert.equal(previewLista[0].changed, false);

  // Al cambiar la columna sincronizada a 'publico' (42000) -> detecta el cambio a 42000
  const previewPublico = buildCatalogPriceSyncPreview([samplePriceItem], [sampleCatalogProduct], 'publico');
  assert.equal(previewPublico.length, 1);
  assert.equal(previewPublico[0].nextCatalogLista, 42000);
  assert.equal(previewPublico[0].changed, true);

  // Crear producto en catálogo desde Lista de Precios con 'lista1' (54000)
  const created = buildCatalogProductFromPriceItem(samplePriceItem, 'lista1');
  assert.equal(created.price, 54000);

  // Reactivar producto existente con 'publico' (42000) actualiza su precio en catálogo
  const { updatedProducts } = applyCatalogActivationToProducts(
    [samplePriceItem],
    true,
    [{ ...sampleCatalogProduct, inStock: false }],
    'publico'
  );
  assert.equal(updatedProducts[0].inStock, true);
  assert.equal(updatedProducts[0].price, 42000);
});

test('Sales Base_Producto mapping and unified dictionary use configured syncPriceColumn', () => {
  const mappedPublico = priceListItemToSalesBaseItem(samplePriceItem, 'publico');
  assert.equal(mappedPublico.price, 42000);
  assert.equal(mappedPublico.corpPrice, 31400);

  const dictLista1 = buildProductDictionary([], [sampleCatalogProduct], [samplePriceItem], 'lista1');
  assert.equal(dictLista1.byCode.get('PAM-100')?.price, 54000);
});
