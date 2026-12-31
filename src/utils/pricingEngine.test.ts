import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_QUOTE_SIZE_MATRICES,
  DEFAULT_SECTOR_RULES,
  buildExcelQuoteSizeRows,
  hasItemCostInputs,
  insertQuoteSize,
  isItemOutOfSyncWithFormulas,
  isManualQuoteLine,
  mapQuoteLineSizesToCols,
  moveQuoteSize,
  parseWorkbookToPriceListItems,
  recalculateItemFromCostOnly,
  recalculatePriceListItem,
  recalculateQuoteTotals,
  removeQuoteSize,
  resolveQuoteSheetHeader,
  resolveQuoteSizeMatrices,
  resolveQuoteUnitPrice,
} from './pricingEngine';
import { getColumnDefaultLabelWithSync } from './pricingSyncColumn';
import { resolvePriceColumnLabel } from './priceListInlineHelpers';
import { PriceListItem, PriceQuoteRecord } from '../types';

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

test('recalculateQuoteTotals preserves quantity = 0 for newly added lines without forcing quantity to 1', () => {
  const draft: PriceQuoteRecord = {
    id: 'q-zero',
    quoteNumber: '000010',
    dateIso: '2026-12-15',
    companyName: 'Test SA',
    createdBySeller: 'Guadalupe',
    branch: 'Maipú',
    validityText: '15 DÍAS',
    priceMode: 'auto_escala',
    applyIva: true,
    ivaRate: 0.21,
    advancePct: 0.5,
    defaultLogoUnitCost: 0,
    conditionsText: 'Condiciones estándar',
    status: 'borrador',
    items: [
      {
        id: 'l1',
        code: '11111001Q',
        name: 'Camisa Trabajo',
        sector: '1-INDUSTRIA',
        sectorCode: 1,
        sizeMatrixType: 'letters',
        sizes: {},
        quantity: 0,
        unitPrice: 28296,
        logoUnitCost: 0,
        totalLine: 0,
        baseEmpSinIva: 25000,
        basePublico: 35000,
        baseLista: 42000,
      },
    ],
    totalUnits: 0,
    subtotal: 0,
    ivaAmount: 0,
    total: 0,
    advanceAmount: 0,
    balanceAmount: 0,
    createdAt: '2026-12-15T10:00:00Z',
    updatedAt: '2026-12-15T10:00:00Z',
  };

  const calc = recalculateQuoteTotals(draft);
  assert.equal(calc.items[0].quantity, 0);
  assert.equal(calc.items[0].totalLine, 0);
  assert.equal(calc.totalUnits, 0);
  assert.equal(calc.subtotal, 0);
  assert.equal(calc.total, 0);
});

test('DEFAULT_QUOTE_SIZE_MATRICES includes 2MCH and MMCH before MCH (smallest first) and 62, 64 in pants', () => {
  const letters = DEFAULT_QUOTE_SIZE_MATRICES.letters;
  assert.equal(letters[0], '2MCH');
  assert.equal(letters[1], 'MMCH');
  assert.equal(letters[2], 'MCH');
  assert.equal(letters[3], 'CH');

  const pants = DEFAULT_QUOTE_SIZE_MATRICES.pants;
  assert.ok(pants.includes('60'));
  assert.ok(pants.includes('62'));
  assert.ok(pants.includes('64'));
  assert.equal(pants.indexOf('62'), pants.indexOf('60') + 1);
  assert.equal(pants.indexOf('64'), pants.indexOf('62') + 1);
});

test('buildExcelQuoteSizeRows and mapQuoteLineSizesToCols support 2MCH, MMCH, 62, 64 and custom added sizes', () => {
  const defaultGrid = buildExcelQuoteSizeRows();
  // 8 kids + 11 letters = 19 columns by default
  assert.equal(defaultGrid.colCount, 19);
  assert.equal(defaultGrid.row4[defaultGrid.kidsCount], '2MCH');
  assert.equal(defaultGrid.row4[defaultGrid.kidsCount + 1], 'MMCH');
  assert.equal(defaultGrid.row4[defaultGrid.kidsCount + 2], 'MCH');
  assert.ok(defaultGrid.row3.includes('62'));
  assert.ok(defaultGrid.row3.includes('64'));

  const mappedLetters = mapQuoteLineSizesToCols({
    id: 'l-let',
    code: '11111',
    name: 'Chomba',
    sector: '1-INDUSTRIA',
    sectorCode: 1,
    sizeMatrixType: 'letters',
    sizes: { '2MCH': 2, MMCH: 3, MCH: 4, '3XS': 1 },
    quantity: 10,
    unitPrice: 10000,
    logoUnitCost: 0,
    totalLine: 100000,
    baseEmpSinIva: 10000,
    basePublico: 15000,
    baseLista: 18000,
  });
  assert.equal(mappedLetters[defaultGrid.kidsCount], 3); // 2MCH (2) + alias 3XS (1)
  assert.equal(mappedLetters[defaultGrid.kidsCount + 1], 3); // MMCH
  assert.equal(mappedLetters[defaultGrid.kidsCount + 2], 4); // MCH

  const customConfig = {
    ...DEFAULT_PRICING_MODULE_CONFIG,
    quoteSizeMatrices: {
      ...DEFAULT_QUOTE_SIZE_MATRICES,
      letters: insertQuoteSize(DEFAULT_QUOTE_SIZE_MATRICES.letters, '5MG', 'end'),
      pants: insertQuoteSize(DEFAULT_QUOTE_SIZE_MATRICES.pants, '70', 'end'),
    },
  };
  const customGrid = buildExcelQuoteSizeRows(customConfig);
  assert.equal(customGrid.colCount, 20);
  assert.equal(customGrid.row4[19], '5MG');
  assert.ok(customGrid.row3.includes('70'));

  const mappedPants = mapQuoteLineSizesToCols(
    {
      id: 'l-p',
      code: '22222',
      name: 'Pantalón',
      sector: '1-INDUSTRIA',
      sectorCode: 1,
      sizeMatrixType: 'pants',
      sizes: { '62': 5, '64': 2, '70': 1 },
      quantity: 8,
      unitPrice: 20000,
      logoUnitCost: 0,
      totalLine: 160000,
      baseEmpSinIva: 20000,
      basePublico: 30000,
      baseLista: 35000,
    },
    customConfig
  );
  assert.equal(mappedPants[customGrid.row3.indexOf('62')], 5);
  assert.equal(mappedPants[customGrid.row3.indexOf('64')], 2);
  assert.equal(mappedPants[customGrid.row3.indexOf('70')], 1);
});

test('insertQuoteSize, moveQuoteSize, removeQuoteSize, and resolveQuoteSheetHeader work cleanly', () => {
  const insertedStart = insertQuoteSize(['MCH', 'CH'], '2MCH', 'start');
  assert.deepEqual(insertedStart, ['2MCH', 'MCH', 'CH']);

  const insertedMiddle = insertQuoteSize(insertedStart, 'MMCH', 1);
  assert.deepEqual(insertedMiddle, ['2MCH', 'MMCH', 'MCH', 'CH']);

  const moved = moveQuoteSize(insertedMiddle, 2, -1);
  assert.deepEqual(moved, ['2MCH', 'MCH', 'MMCH', 'CH']);

  const removed = removeQuoteSize(moved, 'MMCH');
  assert.deepEqual(removed, ['2MCH', 'MCH', 'CH']);

  // Cannot remove the last remaining size
  assert.deepEqual(removeQuoteSize(['ÚNICO'], 'ÚNICO'), ['ÚNICO']);

  const matrices = resolveQuoteSizeMatrices(DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(matrices.letters.sizes[0], '2MCH');
  assert.ok(matrices.pants.sizes.includes('64'));

  const header = resolveQuoteSheetHeader({
    quoteSheetHeader: {
      companyTitle: 'PAMPERO CUSTOM MENDOZA',
      addressesLine: 'Dirección Custom',
      phonesLine: '261-0000000',
      emailLine: 'custom@pampero.com',
      sellerSignatureLabel: 'Firma Vendedor',
      clientSignatureLabel: 'Firma Cliente',
    },
  });
  assert.equal(header.companyTitle, 'PAMPERO CUSTOM MENDOZA');
  assert.equal(header.emailLine, 'custom@pampero.com');
});

test('recalculatePriceListItem calculates Trabajo, supports formulaOverrides and respects manualColumnLocks', () => {
  const item: PriceListItem = {
    id: 'ind-ovr',
    code: '11111002',
    name: 'Camisa Especial Talle 62',
    sector: '1-INDUSTRIA',
    sectorCode: 1,
    costo: 20000,
    publico: 0,
    lista: 55555, // locked manually
    lista1: 0,
    empresa: 0,
    empSinIva: 0,
    mayorSinIva: 0,
    useAutoFormula: true,
    formulaOverrides: {
      costSurchargePct: 10, // +10% sobre costo -> 22000 efectivo
      publicoMult: 1.8,
    },
    manualColumnLocks: {
      lista: true,
    },
    updatedAt: '2026-12-22T00:00:00Z',
  };

  const calc = recalculatePriceListItem(item, DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(calc.publico, Math.round(22000 * 1.8));
  assert.equal(calc.lista, 55555); // locked!
  assert.equal(calc.trabajo, Math.round(22000 * 1.936));
  assert.equal(calc.empSinIva, Math.round(22000 * 1.34));
});

test('recalculatePriceListItem supports exact Google Sheets TRANSNET USD formula (K=I*USD, L=K*H, M=L*1.21, N=M*1.10)', () => {
  const transnetItem: PriceListItem = {
    id: 'tr-1',
    code: 'TR-20',
    name: 'Balde 20kg',
    sector: 'TRANSNET',
    sectorCode: 9,
    costo: 0,
    usdCost: 10, // I
    kgPerUnit: 20, // H
    publico: 0,
    lista: 0,
    lista1: 0,
    empresa: 0,
    empSinIva: 0,
    mayorSinIva: 0,
    useAutoFormula: true,
    updatedAt: '2026-12-22T00:00:00Z',
  };

  const cfg = { ...DEFAULT_PRICING_MODULE_CONFIG, usdRate: 1500 };
  const calc = recalculatePriceListItem(transnetItem, cfg);
  // K = 10 * 1500 = 15000, L = 15000 * 20 = 300000, M = 300000 * 1.21 = 363000, N = 363000 * 1.10 = 399300
  assert.equal(calc.empSinIva, 300000);
  assert.equal(calc.lista, 363000);
  assert.equal(calc.lista1, 399300);
});

test('manual quote lines preserve manualUnitPrice across auto_escala, lista_final, and other non-manual price modes', () => {
  const manualLine = {
    id: 'ql-manual-1',
    code: 'BORDADO-ESP', // even after renaming code from MANUAL
    name: 'Servicio de bordado especial',
    sector: '1-INDUSTRIA' as const,
    sectorCode: 1,
    sizeMatrixType: 'none' as const,
    sizes: {},
    quantity: 12,
    unitPrice: 0,
    logoUnitCost: 0,
    totalLine: 0,
    baseEmpSinIva: 0,
    basePublico: 0,
    baseLista: 0,
    manualUnitPrice: 4500,
  };

  const catalogLine = {
    id: 'ql-cat-1',
    priceItemId: 'pi-1',
    code: '11111001Q',
    name: 'Camisa Trabajo',
    sector: '1-INDUSTRIA' as const,
    sectorCode: 1,
    sizeMatrixType: 'letters' as const,
    sizes: { M: 10 },
    quantity: 10,
    unitPrice: 0,
    logoUnitCost: 0,
    totalLine: 0,
    baseEmpSinIva: 40000,
    basePublico: 55000,
    baseLista: 65000,
  };

  assert.equal(isManualQuoteLine(manualLine), true);
  assert.equal(isManualQuoteLine(catalogLine), false);

  assert.equal(resolveQuoteUnitPrice(manualLine, 22, 'auto_escala'), 4500);
  assert.equal(resolveQuoteUnitPrice(manualLine, 22, 'lista_final'), 4500);
  assert.equal(resolveQuoteUnitPrice(manualLine, 22, 'lista_menos_10'), 4500);
  assert.equal(resolveQuoteUnitPrice(manualLine, 22, 'empresa_base'), 4500);

  const mixedQuote: PriceQuoteRecord = {
    id: 'q-mixed',
    quoteNumber: '000099',
    dateIso: '2026-12-29',
    companyName: 'Cliente Mixto SA',
    createdBySeller: 'Joaquín',
    branch: 'Maipú',
    validityText: '15 DÍAS',
    priceMode: 'auto_escala',
    applyIva: true,
    ivaRate: 0.21,
    advancePct: 0.5,
    defaultLogoUnitCost: 0,
    conditionsText: 'Condiciones estándar',
    status: 'borrador',
    items: [catalogLine, manualLine],
    totalUnits: 0,
    subtotal: 0,
    ivaAmount: 0,
    total: 0,
    advanceAmount: 0,
    balanceAmount: 0,
    createdAt: '2026-12-29T10:00:00Z',
    updatedAt: '2026-12-29T10:00:00Z',
  };

  const calc = recalculateQuoteTotals(mixedQuote);
  // 22 total units -> catalogLine (1-INDUSTRIA) = 40000 * 1.10 = 44000; manualLine = 4500
  assert.equal(calc.items[0].unitPrice, 44000);
  assert.equal(calc.items[0].totalLine, 440000);
  assert.equal(calc.items[1].unitPrice, 4500);
  assert.equal(calc.items[1].totalLine, 54000);
  assert.equal(calc.subtotal, 494000);
});

test('recalculateItemFromCostOnly & isItemOutOfSyncWithFormulas normalize manual/locked/stale items strictly from Costo', () => {
  const staleItem: PriceListItem = {
    id: 'stale-1',
    code: '11111099',
    name: 'Camisa Stale',
    sector: '1-INDUSTRIA',
    sectorCode: 1,
    costo: 20000,
    publico: 99999, // wrong stale value
    lista: 88888, // wrong stale value
    lista1: 77777,
    empresa: 66666,
    empSinIva: 55555,
    mayorSinIva: 44444,
    useAutoFormula: false,
    manualColumnLocks: { lista: true },
    updatedAt: '2026-12-30T00:00:00Z',
  };

  assert.equal(hasItemCostInputs(staleItem), true);
  assert.equal(isItemOutOfSyncWithFormulas(staleItem, DEFAULT_PRICING_MODULE_CONFIG), true);

  const normalized = recalculateItemFromCostOnly(staleItem, DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(normalized.useAutoFormula, true);
  assert.equal(normalized.manualColumnLocks, undefined);
  assert.equal(normalized.publico, Math.round(20000 * 2.1));
  assert.equal(normalized.lista, Math.round(20000 * 1.936));
  assert.equal(normalized.lista1, normalized.lista);
  assert.equal(normalized.empSinIva, Math.round(20000 * 1.34));
  assert.equal(normalized.mayorSinIva, Math.round(20000 * 1.4));
  assert.equal(normalized.empresa, Math.round(20000 * 1.89486));
  assert.equal(normalized.trabajo, Math.round(20000 * 1.936));
  assert.equal(isItemOutOfSyncWithFormulas(normalized, DEFAULT_PRICING_MODULE_CONFIG), false);
});

test('recalculatePriceListItem recalculates liquidation base prices and promoLista from Costo when useAutoFormula is true', () => {
  const liqItem: PriceListItem = {
    id: 'liq-1',
    code: 'LIQ-100',
    name: 'Campera Invierno Promo',
    sector: 'LIQ_INVIERNO',
    sectorCode: 10,
    costo: 10000,
    publico: 99999, // old stale value
    lista: 88888, // old stale value
    lista1: 0,
    empresa: 0,
    empSinIva: 0,
    mayorSinIva: 0,
    discountPct: 30,
    useAutoFormula: true,
    updatedAt: '2026-12-31T00:00:00Z',
  };

  const calc = recalculatePriceListItem(liqItem, DEFAULT_PRICING_MODULE_CONFIG);
  const expectedPub = Math.round(10000 * DEFAULT_SECTOR_RULES.LIQ_INVIERNO.publicoMult);
  const expectedLista = Math.round(expectedPub * DEFAULT_SECTOR_RULES.LIQ_INVIERNO.listaMult);
  assert.equal(calc.publico, expectedPub);
  assert.equal(calc.lista, expectedLista);
  assert.equal(calc.promoLista, Math.round(expectedLista * 0.7));
});

test('parseWorkbookToPriceListItems in costOnlyMode ignores stale Excel derived prices, updates existing items in place, and supports single-sheet cost-only uploads', () => {
  // 1) Multi-sheet workbook with intentionally WRONG hardcoded derived columns in Excel
  const wb1 = XLSX.utils.book_new();
  const wsInd = XLSX.utils.aoa_to_sheet([
    ['CODIGO', 'ARTICULO', 'COSTO', 'PUBLICO', 'LISTA', 'EMPRESA', 'EMP S/IVA'],
    ['IND-01', 'Pantalón Cargo', 20000, 999999, 888888, 777777, 666666],
  ]);
  XLSX.utils.book_append_sheet(wb1, wsInd, '1-INDUSTRIA');
  const buf1 = XLSX.write(wb1, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const existing: PriceListItem[] = [
    {
      id: 'EXISTING-ID-IND-01',
      code: 'IND-01',
      name: 'Pantalón Cargo Viejo',
      sector: '1-INDUSTRIA',
      sectorCode: 1,
      supplierName: 'Proveedor Propio',
      costo: 15000,
      publico: 31500,
      lista: 29040,
      lista1: 29040,
      empresa: 28423,
      empSinIva: 20100,
      mayorSinIva: 21000,
      useAutoFormula: false,
      manualColumnLocks: { lista: true },
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const parsed1 = parseWorkbookToPriceListItems(
    buf1,
    DEFAULT_PRICING_MODULE_CONFIG,
    [],
    'Joaquín',
    { costOnlyMode: true, existingItems: existing }
  );

  assert.equal(parsed1.items.length, 1);
  assert.equal(parsed1.updatedCount, 1);
  assert.equal(parsed1.createdCount, 0);
  const item1 = parsed1.items[0];
  assert.equal(item1.id, 'EXISTING-ID-IND-01'); // Updated in place without duplicating!
  assert.equal(item1.supplierName, 'Proveedor Propio'); // Preserved existing supplier
  assert.equal(item1.useAutoFormula, true);
  assert.equal(item1.manualColumnLocks, undefined);
  assert.equal(item1.costo, 20000);
  // Stale Excel values (999999 / 888888) were IGNORED and computed purely from Costo + Formulas!
  assert.equal(item1.publico, Math.round(20000 * 2.1));
  assert.equal(item1.lista, Math.round(20000 * 1.936));
  assert.equal(item1.empSinIva, Math.round(20000 * 1.34));

  // 2) Single-sheet generic Excel ("Hoja1") with ONLY CODIGO | ARTICULO | COSTO into fallbackSector
  const wb2 = XLSX.utils.book_new();
  const wsSimple = XLSX.utils.aoa_to_sheet([
    ['CODIGO', 'ARTICULO', 'COSTO'],
    ['CAL-99', 'Botín Nuevo', 50000],
  ]);
  XLSX.utils.book_append_sheet(wb2, wsSimple, 'Hoja1');
  const buf2 = XLSX.write(wb2, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const parsed2 = parseWorkbookToPriceListItems(
    buf2,
    DEFAULT_PRICING_MODULE_CONFIG,
    [],
    'Joaquín',
    { costOnlyMode: true, fallbackSector: '5-CALZADO', existingItems: existing }
  );

  assert.equal(parsed2.items.length, 1);
  assert.equal(parsed2.createdCount, 1);
  const item2 = parsed2.items[0];
  assert.equal(item2.sector, '5-CALZADO');
  assert.equal(item2.costo, 50000);
  assert.equal(item2.useAutoFormula, true);
  assert.equal(item2.publico, Math.round(50000 * 2.1));
  assert.equal(item2.lista, Math.round(Math.round(50000 * 2.1) * 1.1));
  assert.equal(item2.lista1, Math.round(item2.lista * 1.08));
  assert.equal(item2.empSinIva, Math.round(50000 * 1.5));
});



