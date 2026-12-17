import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceListItem, Product, SalesBaseProductoItem } from '../types';
import {
  DEFAULT_SYNC_PRICE_COLUMN,
  getEffectivePrecioLista,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  isSyncPriceColumnNetWithoutIva,
  resolveEmpresaInvoiceUnitPriceSinIva,
  resolveSyncPriceColumn,
} from './pricingSyncColumn';
import {
  applyCatalogActivationToProducts,
  buildCatalogPriceSyncPreview,
  buildCatalogProductFromPriceItem,
} from './pricingEngine';
import {
  buildPriceListProductDictionary,
  buildProductDictionary,
  priceListItemToSalesBaseItem,
} from './salesHelpers';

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

test('Sales product dictionary reads exclusively from Lista de Precios and ignores legacy Base_Producto', () => {
  const staleLegacyBase: SalesBaseProductoItem[] = [
    { code: 'OLD-999', name: 'Producto Viejo', sector: 'INDUSTRIA', price: 11111, corpPrice: 9999 },
    { code: 'PAM-100', name: 'Nombre Viejo', sector: 'RURAL', price: 12345, corpPrice: 5555 },
  ];

  const mappedPublico = priceListItemToSalesBaseItem(samplePriceItem, 'publico');
  assert.equal(mappedPublico.price, 42000);
  assert.equal(mappedPublico.corpPrice, 31400);

  const dictLista1 = buildProductDictionary(staleLegacyBase, [sampleCatalogProduct], [samplePriceItem], 'lista1');
  assert.equal(dictLista1.byCode.get('PAM-100')?.price, 54000);
  assert.equal(dictLista1.byCode.get('PAM-100')?.name, 'Bombacha de Campo Clásica');
  assert.equal(dictLista1.byCode.has('OLD-999'), false);
  assert.equal(dictLista1.priceItemByCode.get('PAM-100')?.id, 'pli-1');

  // Prioriza artículo visible y lista regular frente a duplicado oculto o en liquidación
  const hiddenDup: PriceListItem = { ...samplePriceItem, id: 'pli-hidden', hidden: true, lista: 1000 };
  const liqDup: PriceListItem = { ...samplePriceItem, id: 'pli-liq', sector: 'LIQ_INVIERNO', lista: 25000 };
  const dictPrio = buildPriceListProductDictionary([hiddenDup, liqDup, samplePriceItem], 'lista');
  assert.equal(dictPrio.byCode.get('PAM-100')?.price, 50000);
  assert.equal(dictPrio.priceItemByCode.get('PAM-100')?.sector, '2-RURAL');
});

test('resolveEmpresaInvoiceUnitPriceSinIva syncs exact Precio Lista across IVA modes without double-dividing', () => {
  assert.equal(isSyncPriceColumnNetWithoutIva('lista'), false);
  assert.equal(isSyncPriceColumnNetWithoutIva('publico'), false);
  assert.equal(isSyncPriceColumnNetWithoutIva('empSinIva'), true);
  assert.equal(isSyncPriceColumnNetWithoutIva('mayorSinIva'), true);

  // Con columna con IVA ('lista' = 50000) e IVA 21% -> precioSinIva * 1.21 === 50000 exacto
  const res21 = resolveEmpresaInvoiceUnitPriceSinIva(samplePriceItem, 'lista', 1.21);
  assert.equal(res21.precioLista, 50000);
  assert.equal(res21.precioSinIva, 41322.31);
  assert.equal(Math.round(res21.precioSinIva * 1.21 * 100) / 100, 50000);

  // Con IVA 10,5% -> precioSinIva * 1.105 === 50000 exacto
  const res105 = resolveEmpresaInvoiceUnitPriceSinIva(samplePriceItem, 'lista', 1.105);
  assert.equal(Math.round(res105.precioSinIva * 1.105 * 100) / 100, 50000);

  // Con IVA Exento (multiplier = 1) -> precioSinIva === 50000
  const resExento = resolveEmpresaInvoiceUnitPriceSinIva(samplePriceItem, 'lista', 1.0);
  assert.equal(resExento.precioSinIva, 50000);

  // Con columna configurada en 'publico' (42000) e IVA 21% -> total con IVA === 42000
  const resPub = resolveEmpresaInvoiceUnitPriceSinIva(samplePriceItem, 'publico', 1.21);
  assert.equal(resPub.precioLista, 42000);
  assert.equal(Math.round(resPub.precioSinIva * 1.21 * 100) / 100, 42000);

  // Con columna ya sin IVA ('empSinIva' = 31400) -> NO divide por 1.21 de nuevo!
  const resNet = resolveEmpresaInvoiceUnitPriceSinIva(samplePriceItem, 'empSinIva', 1.21);
  assert.equal(resNet.precioLista, 31400);
  assert.equal(resNet.precioSinIva, 31400);
  assert.equal(resNet.isNetSource, true);

  // Fallback a promoLista en artículos de liquidación si la columna principal vale 0
  const promoOnlyItem: PriceListItem = {
    ...samplePriceItem,
    id: 'pli-promo',
    sector: 'LIQ_INVIERNO',
    lista: 0,
    promoLista: 30000,
  };
  assert.equal(getEffectivePrecioLista(promoOnlyItem, 'lista'), 30000);
});

