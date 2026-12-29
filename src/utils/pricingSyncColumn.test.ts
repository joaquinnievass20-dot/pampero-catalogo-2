import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceListItem, PricingModuleConfig, Product, SalesBaseProductoItem } from '../types';
import {
  countCustomSyncPriceSectors,
  DEFAULT_SYNC_PRICE_COLUMN,
  getEffectivePrecioLista,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  isSyncPriceColumnNetWithoutIva,
  resolveEmpresaInvoiceUnitPriceSinIva,
  resolveSyncPriceColumn,
  resolveSyncPriceColumnForItem,
  resolveSyncPriceColumnForSector,
} from './pricingSyncColumn';
import {
  applyCatalogActivationToProducts,
  buildCatalogPriceSyncPreview,
  buildCatalogProductFromPriceItem,
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
} from './pricingEngine';
import { applyInlineCellEdit } from './priceListInlineHelpers';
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

test('Per-list syncPriceColumn allows each list/sector to pick its own Precio Lista column with global fallback', () => {
  const perListConfig: PricingModuleConfig = {
    ...DEFAULT_PRICING_MODULE_CONFIG,
    syncPriceColumn: 'lista',
    sectorRules: {
      ...DEFAULT_SECTOR_RULES,
      '5-CALZADO': {
        ...DEFAULT_SECTOR_RULES['5-CALZADO'],
        syncPriceColumn: 'publico',
      },
      TRANSNET: {
        ...DEFAULT_SECTOR_RULES['TRANSNET'],
        syncPriceColumn: 'empSinIva',
      },
    },
  };

  assert.equal(countCustomSyncPriceSectors(perListConfig), 2);
  assert.equal(resolveSyncPriceColumnForSector(perListConfig, '2-RURAL'), 'lista'); // hereda global
  assert.equal(resolveSyncPriceColumnForSector(perListConfig, '5-CALZADO'), 'publico'); // propio
  assert.equal(resolveSyncPriceColumnForSector(perListConfig, 'TRANSNET'), 'empSinIva'); // propio

  const calzadoItem: PriceListItem = {
    ...samplePriceItem,
    id: 'pli-calz',
    code: 'BOT-500',
    name: 'Botín Seguridad',
    sector: '5-CALZADO',
    sectorCode: 5,
    publico: 85000,
    lista: 98000,
    lista1: 105840,
    empSinIva: 64000,
  };

  const transnetItem: PriceListItem = {
    ...samplePriceItem,
    id: 'pli-tr',
    code: 'TR-900',
    name: 'Desengrasante Industrial 20L',
    sector: 'TRANSNET',
    sectorCode: 9,
    publico: 70000,
    lista: 82000,
    empSinIva: 55000,
  };

  // Cada artículo toma la columna de SU propia lista
  assert.equal(resolveSyncPriceColumnForItem(samplePriceItem, perListConfig), 'lista');
  assert.equal(resolveSyncPriceColumnForItem(calzadoItem, perListConfig), 'publico');
  assert.equal(resolveSyncPriceColumnForItem(transnetItem, perListConfig), 'empSinIva');

  assert.equal(getSyncedItemPrice(samplePriceItem, perListConfig), 50000);
  assert.equal(getSyncedItemPrice(calzadoItem, perListConfig), 85000);
  assert.equal(getSyncedItemPrice(transnetItem, perListConfig), 55000);

  // Carga Empresas: 5-CALZADO (publico c/IVA) desglosa 1.21, TRANSNET (empSinIva) NO divide de nuevo
  const invCalzado = resolveEmpresaInvoiceUnitPriceSinIva(calzadoItem, perListConfig, 1.21);
  assert.equal(invCalzado.resolvedColumn, 'publico');
  assert.equal(invCalzado.isNetSource, false);
  assert.equal(invCalzado.precioLista, 85000);
  assert.equal(Math.round(invCalzado.precioSinIva * 1.21 * 100) / 100, 85000);

  const invTransnet = resolveEmpresaInvoiceUnitPriceSinIva(transnetItem, perListConfig, 1.21);
  assert.equal(invTransnet.resolvedColumn, 'empSinIva');
  assert.equal(invTransnet.isNetSource, true);
  assert.equal(invTransnet.precioLista, 55000);
  assert.equal(invTransnet.precioSinIva, 55000);

  // Diccionario de Ventas usa el precio de cada lista en simultáneo
  const salesDict = buildPriceListProductDictionary(
    [samplePriceItem, calzadoItem, transnetItem],
    perListConfig
  );
  assert.equal(salesDict.byCode.get('PAM-100')?.price, 50000);
  assert.equal(salesDict.byCode.get('BOT-500')?.price, 85000);
  assert.equal(salesDict.byCode.get('TR-900')?.price, 55000);

  // Sincronización con Catálogo Público respeta cada lista por separado
  const catalogCalzado: Product = { ...sampleCatalogProduct, id: 'prod-2', code: 'BOT-500', price: 98000 };
  const preview = buildCatalogPriceSyncPreview(
    [samplePriceItem, calzadoItem],
    [sampleCatalogProduct, catalogCalzado],
    perListConfig
  );
  const ruralMatch = preview.find((m) => m.priceItem.code === 'PAM-100');
  const calzadoMatch = preview.find((m) => m.priceItem.code === 'BOT-500');
  assert.equal(ruralMatch?.nextCatalogLista, 50000);
  assert.equal(ruralMatch?.changed, false);
  assert.equal(calzadoMatch?.nextCatalogLista, 85000);
  assert.equal(calzadoMatch?.changed, true);

  // Edición inline: en 5-CALZADO (sync='publico'), editar 'publico' dispara syncNeeded=true y editar 'lista' NO
  const editPub = applyInlineCellEdit(calzadoItem, 'publico', '88000', perListConfig);
  assert.equal(editPub.changed, true);
  assert.equal(editPub.syncNeeded, true);
  const editLista = applyInlineCellEdit(calzadoItem, 'lista', '99500', perListConfig);
  assert.equal(editLista.changed, true);
  assert.equal(editLista.syncNeeded, false);
});


