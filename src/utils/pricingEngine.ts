import * as XLSX from 'xlsx';
import {
  PriceListColumnKey,
  PriceListItem,
  PriceQuoteLineItem,
  PriceQuotePriceMode,
  PriceQuoteRecord,
  PriceSectorKey,
  PricingModuleAppearanceConfig,
  PricingModuleConfig,
  PricingSectorRule,
  PricingSupplier,
  Product,
  QuoteSheetHeaderConfig,
  QuoteSizeMatricesConfig,
  QuoteSizeMatrixGroupKey,
  QuoteSizeMatrixType,
  SyncablePriceColumnKey,
} from '../types';
import { inferDefaultRangeForSuffix, normalizeSpecialSuffix, resolveSpecialRangeSizes } from './sizeUtils';
import {
  countCustomSyncPriceSectors,
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  isSyncablePriceColumn,
  resolveSyncPriceColumn,
  resolveSyncPriceColumnForItem,
  resolveSyncPriceColumnForSector,
  resolveSyncPriceColumnFromSource,
  SYNCABLE_PRICE_COLUMNS,
  SyncPriceColumnSource,
} from './pricingSyncColumn';

export {
  countCustomSyncPriceSectors,
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  isSyncablePriceColumn,
  resolveSyncPriceColumn,
  resolveSyncPriceColumnForItem,
  resolveSyncPriceColumnForSector,
  resolveSyncPriceColumnFromSource,
  SYNCABLE_PRICE_COLUMNS,
};
export type { SyncPriceColumnSource };

export const DEFAULT_PRICING_APPEARANCE: PricingModuleAppearanceConfig = {
  moduleTitle: 'PRECIOS, PROVEEDORES & COTIZADOR',
  moduleSubtitle: 'Listas por rubro, fórmulas por proveedor, análisis de costos y presupuestos corporativos',
  headerBgColor: '#18231C',
  navBarBgColor: '#111914',
  accentColor: '#FDB813',
  pageBgColor: '#F5F2EC',
  cardBgColor: '#FFFFFF',
  cardBorderColor: '#DCD4C9',
  quotePaperAccentColor: '#18231C',
  buttonBgColor: '#18231C',
  buttonTextColor: '#FDB813',
  positiveColor: '#16A34A',
  warningColor: '#B9522F',
  tabLabels: {
    listas: '1. Listas de Precios',
    cotizador: '2. Cotizador & Presupuestos',
    proveedores: '3. Proveedores & Costos',
    reglas: '4. Reglas & Márgenes',
  },
};

export const DEFAULT_SECTOR_RULES: Record<PriceSectorKey, PricingSectorRule> = {
  '1-INDUSTRIA': {
    sector: '1-INDUSTRIA',
    sectorCode: 1,
    label: '1 · Industria',
    shortLabel: 'Industria',
    empSinIvaMult: 1.34,
    mayorSinIvaMult: 1.4,
    empresaMult: 1.89486, // 1.45 * 1.21 * 1.08
    publicoMult: 2.1,
    listaMode: 'costo_mult',
    listaMult: 1.936, // 1.6 * 1.21
    lista1Recargo: 0, // En Google Sheets 1-INDUSTRIA!L2 = 0 (Lista 1 = Lista)
    trabajoMult: 1.936, // 1.6 * 1.21 (Columna F "trabajo")
    scaleRuleType: 'A',
  },
  '2-RURAL': {
    sector: '2-RURAL',
    sectorCode: 2,
    label: '2 · Rural',
    shortLabel: 'Rural',
    empSinIvaMult: 1.5,
    mayorSinIvaMult: 1.35,
    empresaMult: 1.89486, // 1.45 * 1.21 * 1.08
    publicoMult: 2.1,
    listaMode: 'costo_mult',
    listaMult: 2.2,
    lista1Recargo: 0.08,
    trabajoMult: 1.936, // 1.6 * 1.21 (Columna F/M "trabajo")
    scaleRuleType: 'A',
  },
  '3-VTV': {
    sector: '3-VTV',
    sectorCode: 3,
    label: '3 · VTV / Urbano',
    shortLabel: 'VTV',
    empSinIvaMult: 1.55,
    mayorSinIvaMult: 1.35,
    empresaMult: 2.02554, // 1.55 * 1.21 * 1.08
    publicoMult: 2.1,
    listaMode: 'publico_mult',
    listaMult: 1.21,
    lista1Recargo: 0.08,
    scaleRuleType: 'B',
  },
  '4-NIÑOS': {
    sector: '4-NIÑOS',
    sectorCode: 4,
    label: '4 · Niños',
    shortLabel: 'Niños',
    empSinIvaMult: 1.5,
    mayorSinIvaMult: 1.35,
    empresaMult: 1.89486, // 1.45 * 1.21 * 1.08
    publicoMult: 2.0,
    listaMode: 'publico_mult',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'B',
  },
  '5-CALZADO': {
    sector: '5-CALZADO',
    sectorCode: 5,
    label: '5 · Calzado',
    shortLabel: 'Calzado',
    empSinIvaMult: 1.5,
    mayorSinIvaMult: 1.4,
    empresaMult: 1.7545, // 1.45 * 1.21
    publicoMult: 2.1,
    listaMode: 'publico_mult',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'A',
  },
  '6-EPP': {
    sector: '6-EPP',
    sectorCode: 6,
    label: '6 · EPP / Seguridad',
    shortLabel: 'EPP',
    empSinIvaMult: 1.5,
    mayorSinIvaMult: 1.35,
    empresaMult: 1.7545, // 1.45 * 1.21
    publicoMult: 2.1,
    listaMode: 'publico_mult',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'A',
  },
  '7-ACCESORIOS': {
    sector: '7-ACCESORIOS',
    sectorCode: 7,
    label: '7 · Accesorios',
    shortLabel: 'Accesorios',
    empSinIvaMult: 1.4,
    mayorSinIvaMult: 1.25,
    empresaMult: 1.7545, // 1.45 * 1.21
    publicoMult: 2.1,
    listaMode: 'publico_mult',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'B',
  },
  MAIPU: {
    sector: 'MAIPU',
    sectorCode: 8,
    label: 'Maipú · Taller Propio',
    shortLabel: 'Taller Maipú',
    empSinIvaMult: 1.5,
    mayorSinIvaMult: 1.3,
    empresaMult: 1.7545, // 1.45 * 1.21
    publicoMult: 2.2, // f neto s/IVA
    listaMode: 'publico_mult',
    listaMult: 1.21, // f * 1.21
    lista1Recargo: 0.08,
    scaleRuleType: 'A',
  },
  TRANSNET: {
    sector: 'TRANSNET',
    sectorCode: 9,
    label: 'Transnet · Químicos (U$S)',
    shortLabel: 'Transnet',
    empSinIvaMult: 1.3,
    mayorSinIvaMult: 1.2,
    empresaMult: 1.573,
    publicoMult: 1.8,
    listaMode: 'publico_mult',
    listaMult: 1.21,
    lista1Recargo: 0.1, // C/CH 30D +10%
    scaleRuleType: 'A',
  },
  LIQ_INVIERNO: {
    sector: 'LIQ_INVIERNO',
    sectorCode: 10,
    label: 'Liquidación Invierno',
    shortLabel: 'Liq. Invierno',
    empSinIvaMult: 1.35,
    mayorSinIvaMult: 1.25,
    empresaMult: 1.65,
    publicoMult: 2.1,
    listaMode: 'promo_discount',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'B',
    isLiquidacion: true,
    defaultDiscountPct: 30,
  },
  LIQ_VERANO: {
    sector: 'LIQ_VERANO',
    sectorCode: 11,
    label: 'Liquidación Verano',
    shortLabel: 'Liq. Verano',
    empSinIvaMult: 1.35,
    mayorSinIvaMult: 1.25,
    empresaMult: 1.65,
    publicoMult: 2.1,
    listaMode: 'promo_discount',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'B',
    isLiquidacion: true,
    defaultDiscountPct: 30,
  },
  WEEK_SALE: {
    sector: 'WEEK_SALE',
    sectorCode: 12,
    label: 'Week Sale (-20%)',
    shortLabel: 'Week Sale',
    empSinIvaMult: 1.4,
    mayorSinIvaMult: 1.3,
    empresaMult: 1.7,
    publicoMult: 2.1,
    listaMode: 'promo_discount',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'B',
    isLiquidacion: true,
    defaultDiscountPct: 20,
  },
  LIQ_CALZADO: {
    sector: 'LIQ_CALZADO',
    sectorCode: 13,
    label: 'Liquidación Calzado',
    shortLabel: 'Liq. Calzado',
    empSinIvaMult: 1.4,
    mayorSinIvaMult: 1.3,
    empresaMult: 1.7,
    publicoMult: 2.1,
    listaMode: 'promo_discount',
    listaMult: 1.1,
    lista1Recargo: 0.08,
    scaleRuleType: 'A',
    isLiquidacion: true,
    defaultDiscountPct: 30,
  },
};

export const ALL_PRICE_SECTORS: PriceSectorKey[] = [
  '1-INDUSTRIA',
  '2-RURAL',
  '3-VTV',
  '4-NIÑOS',
  '5-CALZADO',
  '6-EPP',
  '7-ACCESORIOS',
  'MAIPU',
  'TRANSNET',
  'LIQ_INVIERNO',
  'LIQ_VERANO',
  'WEEK_SALE',
  'LIQ_CALZADO',
];

export const PRICE_LIST_COLUMN_DEFS: Array<{
  key: PriceListColumnKey;
  label: string;
  costOnly?: boolean;
  adminOnly?: boolean;
}> = [
  { key: 'code', label: 'Código' },
  { key: 'name', label: 'Artículo' },
  { key: 'sector', label: 'Rubro / Pestaña' },
  { key: 'supplier', label: 'Proveedor' },
  { key: 'formulaMode', label: 'Modo Fórmula', adminOnly: true },
  { key: 'costo', label: 'Costo ($ / U$S)', costOnly: true },
  { key: 'costUpdatedAt', label: 'Últ. Costo', costOnly: true },
  { key: 'maipu_mts', label: 'Mts Tela (Maipú)', costOnly: true },
  { key: 'maipu_px_tela', label: 'Px Tela x Mt (Maipú)', costOnly: true },
  { key: 'maipu_costura', label: 'Costura (Maipú)', costOnly: true },
  { key: 'transnet_lt250', label: 'U$S <250 (Transnet)' },
  { key: 'transnet_gt250', label: 'U$S >250 (Transnet)' },
  { key: 'publico', label: 'Público' },
  { key: 'lista', label: 'Lista' },
  { key: 'trabajo', label: 'Trabajo (Ind./Rural)' },
  { key: 'lista1', label: 'Lista 1 (+8%)' },
  { key: 'empresa', label: 'Empresa' },
  { key: 'empSinIva', label: 'Emp s/IVA' },
  { key: 'mayorSinIva', label: 'Mayor s/IVA' },
  { key: 'promo', label: 'Promo / Stock' },
  { key: 'catalog', label: 'Catálogo Web (ON/OFF)', adminOnly: true },
];

export function getOrderedPriceSectors(config?: Partial<PricingModuleConfig> | null): PriceSectorKey[] {
  const rules = config?.sectorRules || DEFAULT_SECTOR_RULES;
  const allKeys = Array.from(new Set([...ALL_PRICE_SECTORS, ...Object.keys(rules)]));
  const order = Array.isArray(config?.sectorOrder) ? config!.sectorOrder! : [];
  if (order.length === 0) return allKeys;
  const inOrder = order.filter((k) => allKeys.includes(k));
  const remaining = allKeys.filter((k) => !inOrder.includes(k));
  return [...inOrder, ...remaining];
}

export const DEFAULT_QUOTE_CONDITIONS = `Plazo de entrega: 30 días corridos a partir de la confirmación del pedido.
Forma de pago: Transferencia o cheque (50 % de anticipo y 50 % contra entrega).
Validez de la oferta: . El precio se congela únicamente con el pago del 50 % de seña; caso contrario, queda sujeto a variación sin previo aviso.
Aclaraciones importantes:
- Los precios detallados no incluyen IVA.
- Los talles especiales tienen un recargo del 10 %.
- Las prendas bordadas no tienen cambio.`;

export const DEFAULT_PRICING_MODULE_CONFIG: PricingModuleConfig = {
  usdRate: 1500,
  lista1Recargo: 0.08,
  defaultLogoCost: 4800,
  defaultIvaRate: 0.21,
  defaultAdvancePct: 0.5,
  defaultValidityText: '15 DÍAS',
  defaultConditionsText: DEFAULT_QUOTE_CONDITIONS,
  nextQuoteSeq: 1,
  sectorRules: DEFAULT_SECTOR_RULES,
  sectorOrder: [...ALL_PRICE_SECTORS],
  hiddenSectors: [],
  hiddenColumns: [],
  syncPriceColumn: DEFAULT_SYNC_PRICE_COLUMN,
  quoteSizeMatrices: {
    letters: ['2MCH', 'MMCH', 'MCH', 'CH', 'M', 'G', 'MG', 'MMG', '2MG', '3MG', '4MG'],
    pants: ['36', '38', '40', '42', '44', '46', '48', '50', '52', '54', '56', '58', '60', '62', '64', '66', '68'],
    kids: ['2', '4', '6', '8', '10', '12', '14', '16'],
    footwear: ['33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46'],
    gloves: ['17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30'],
  },
  quoteSheetHeader: {
    companyTitle: 'PAMPERO GRAN MENDOZA',
    addressesLine: 'San Martin 477, Ciudad - Patricios 384, Lujan de Cuyo.',
    phonesLine: '0261-4933530 / 2615276713',
    emailLine: 'ventas@pamperomaipu.com.ar',
    sellerSignatureLabel: 'FIRMA VENDEDOR',
    clientSignatureLabel: 'FIRMA CLIENTE',
  },
  stalePriceAlertEnabled: true,
  stalePriceAlertDays: 60,
  stalePriceAlertSectors: [
    '1-INDUSTRIA',
    '2-RURAL',
    '3-VTV',
    '4-NIÑOS',
    '5-CALZADO',
    '6-EPP',
    '7-ACCESORIOS',
    'MAIPU',
  ],
  appearance: DEFAULT_PRICING_APPEARANCE,
};

export const DEFAULT_QUOTE_SIZE_MATRICES: QuoteSizeMatricesConfig = {
  letters: ['2MCH', 'MMCH', 'MCH', 'CH', 'M', 'G', 'MG', 'MMG', '2MG', '3MG', '4MG'],
  pants: ['36', '38', '40', '42', '44', '46', '48', '50', '52', '54', '56', '58', '60', '62', '64', '66', '68'],
  kids: ['2', '4', '6', '8', '10', '12', '14', '16'],
  footwear: ['33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46'],
  gloves: ['17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30'],
};

export const DEFAULT_QUOTE_SHEET_HEADER: Required<QuoteSheetHeaderConfig> = {
  companyTitle: 'PAMPERO GRAN MENDOZA',
  addressesLine: 'San Martin 477, Ciudad - Patricios 384, Lujan de Cuyo.',
  phonesLine: '0261-4933530 / 2615276713',
  emailLine: 'ventas@pamperomaipu.com.ar',
  sellerSignatureLabel: 'FIRMA VENDEDOR',
  clientSignatureLabel: 'FIRMA CLIENTE',
};

export const QUOTE_SIZE_MATRICES: Record<
  QuoteSizeMatrixGroupKey,
  { label: string; sizes: string[] }
> = {
  letters: {
    label: 'Letras (2MCH a 4MG / S a 4XL)',
    sizes: [...DEFAULT_QUOTE_SIZE_MATRICES.letters],
  },
  pants: {
    label: 'Pantalones / Bombachas (36 a 68)',
    sizes: [...DEFAULT_QUOTE_SIZE_MATRICES.pants],
  },
  kids: {
    label: 'Niños / Pares (2 a 16)',
    sizes: [...DEFAULT_QUOTE_SIZE_MATRICES.kids],
  },
  footwear: {
    label: 'Calzado (33 a 46)',
    sizes: [...DEFAULT_QUOTE_SIZE_MATRICES.footwear],
  },
  gloves: {
    label: 'Guantes / Chicos (17 a 30)',
    sizes: [...DEFAULT_QUOTE_SIZE_MATRICES.gloves],
  },
};

export function normalizeQuoteSizeToken(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function normalizeQuoteSizeList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  raw.forEach((item) => {
    const clean = normalizeQuoteSizeToken(item);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  });
  return out.length > 0 ? out : [...fallback];
}

export function resolveQuoteSizeMatricesConfig(
  config?: Partial<PricingModuleConfig> | null
): QuoteSizeMatricesConfig {
  const raw = config?.quoteSizeMatrices;
  return {
    letters: normalizeQuoteSizeList(raw?.letters, DEFAULT_QUOTE_SIZE_MATRICES.letters),
    pants: normalizeQuoteSizeList(raw?.pants, DEFAULT_QUOTE_SIZE_MATRICES.pants),
    kids: normalizeQuoteSizeList(raw?.kids, DEFAULT_QUOTE_SIZE_MATRICES.kids),
    footwear: normalizeQuoteSizeList(raw?.footwear, DEFAULT_QUOTE_SIZE_MATRICES.footwear),
    gloves: normalizeQuoteSizeList(raw?.gloves, DEFAULT_QUOTE_SIZE_MATRICES.gloves),
  };
}

function formatRangeSummary(sizes: string[]): string {
  if (!sizes.length) return '';
  if (sizes.length === 1) return sizes[0];
  return `${sizes[0]} a ${sizes[sizes.length - 1]}`;
}

export function resolveQuoteSizeMatrices(
  config?: Partial<PricingModuleConfig> | null
): Record<QuoteSizeMatrixGroupKey, { label: string; shortLabel: string; sizes: string[] }> {
  const cfg = resolveQuoteSizeMatricesConfig(config);
  return {
    letters: {
      label: `Letras (${formatRangeSummary(cfg.letters)})`,
      shortLabel: `Letras (${cfg.letters[0]}..${cfg.letters[cfg.letters.length - 1]})`,
      sizes: cfg.letters,
    },
    pants: {
      label: `Pantalones / Bombachas (${formatRangeSummary(cfg.pants)})`,
      shortLabel: `Pantalones / Bombachas (${cfg.pants[0]}..${cfg.pants[cfg.pants.length - 1]})`,
      sizes: cfg.pants,
    },
    kids: {
      label: `Niños / Pares (${formatRangeSummary(cfg.kids)})`,
      shortLabel: `Niños / Pares (${cfg.kids[0]}..${cfg.kids[cfg.kids.length - 1]})`,
      sizes: cfg.kids,
    },
    footwear: {
      label: `Calzado (${formatRangeSummary(cfg.footwear)})`,
      shortLabel: `Calzado (${cfg.footwear[0]}..${cfg.footwear[cfg.footwear.length - 1]})`,
      sizes: cfg.footwear,
    },
    gloves: {
      label: `Guantes / Chicos (${formatRangeSummary(cfg.gloves)})`,
      shortLabel: `Guantes / Chicos (${cfg.gloves[0]}..${cfg.gloves[cfg.gloves.length - 1]})`,
      sizes: cfg.gloves,
    },
  };
}

export function resolveQuoteSheetHeader(
  config?: Partial<PricingModuleConfig> | null
): Required<QuoteSheetHeaderConfig> {
  const raw = config?.quoteSheetHeader;
  return {
    companyTitle: String(raw?.companyTitle ?? '').trim() || DEFAULT_QUOTE_SHEET_HEADER.companyTitle,
    addressesLine: String(raw?.addressesLine ?? '').trim() || DEFAULT_QUOTE_SHEET_HEADER.addressesLine,
    phonesLine: String(raw?.phonesLine ?? '').trim() || DEFAULT_QUOTE_SHEET_HEADER.phonesLine,
    emailLine: String(raw?.emailLine ?? '').trim() || DEFAULT_QUOTE_SHEET_HEADER.emailLine,
    sellerSignatureLabel:
      String(raw?.sellerSignatureLabel ?? '').trim() || DEFAULT_QUOTE_SHEET_HEADER.sellerSignatureLabel,
    clientSignatureLabel:
      String(raw?.clientSignatureLabel ?? '').trim() || DEFAULT_QUOTE_SHEET_HEADER.clientSignatureLabel,
  };
}

export function insertQuoteSize(
  list: string[],
  rawSize: string,
  position: 'start' | 'end' | number = 'end'
): string[] {
  const clean = normalizeQuoteSizeToken(rawSize);
  if (!clean) return [...list];
  const filtered = list.filter((s) => normalizeQuoteSizeToken(s) !== clean);
  if (position === 'start') return [clean, ...filtered];
  if (position === 'end') return [...filtered, clean];
  const safeIdx = Math.max(0, Math.min(filtered.length, Math.floor(position)));
  return [...filtered.slice(0, safeIdx), clean, ...filtered.slice(safeIdx)];
}

export function moveQuoteSize(list: string[], index: number, delta: -1 | 1): string[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return [...list];
  }
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

export function removeQuoteSize(list: string[], size: string): string[] {
  const target = normalizeQuoteSizeToken(size);
  const next = list.filter((s) => normalizeQuoteSizeToken(s) !== target);
  return next.length > 0 ? next : [...list];
}

export interface ExcelQuoteSizeGrid {
  colCount: number;
  row1: string[]; // gloves
  row2: string[]; // footwear
  row3: string[]; // pants
  row4: string[]; // kids + letters
  kidsCount: number;
}

function padRow(items: string[], colCount: number): string[] {
  if (items.length >= colCount) return items.slice(0, colCount);
  return [...items, ...Array(colCount - items.length).fill('')];
}

export function buildExcelQuoteSizeRows(
  config?: Partial<PricingModuleConfig> | null
): ExcelQuoteSizeGrid {
  const cfg = resolveQuoteSizeMatricesConfig(config);
  const row4Raw = [...cfg.kids, ...cfg.letters];
  const colCount = Math.max(
    17,
    cfg.gloves.length,
    cfg.footwear.length,
    cfg.pants.length,
    row4Raw.length
  );
  return {
    colCount,
    row1: padRow(cfg.gloves, colCount),
    row2: padRow(cfg.footwear, colCount),
    row3: padRow(cfg.pants, colCount),
    row4: padRow(row4Raw, colCount),
    kidsCount: cfg.kids.length,
  };
}

export const EXCEL_QUOTE_SIZE_ROWS = buildExcelQuoteSizeRows();

/**
 * Mapea los talles de una línea de presupuesto exactamente a las columnas dinámicas de la planilla Excel/PDF.
 */
export function mapQuoteLineSizesToCols(
  item: PriceQuoteLineItem,
  config?: Partial<PricingModuleConfig> | null
): Array<number | null> {
  const grid = buildExcelQuoteSizeRows(config);
  const cols: Array<number | null> = Array(grid.colCount).fill(null);
  if (!item.sizes || item.sizeMatrixType === 'none') return cols;

  const letterAliases: Record<string, string> = {
    '3XS': '2MCH',
    XXXS: '2MCH',
    '2XS': 'MMCH',
    XXS: 'MMCH',
    XS: 'MCH',
    S: 'CH',
    M: 'M',
    L: 'G',
    XL: 'MG',
    XXL: '2MG',
    '2XL': '2MG',
    '3XL': '3MG',
    '4XL': '4MG',
  };

  Object.entries(item.sizes).forEach(([rawKey, rawQty]) => {
    const qty = Number(rawQty || 0);
    if (qty <= 0) return;
    const key = normalizeQuoteSizeToken(rawKey);
    let colIdx = -1;

    if (item.sizeMatrixType === 'gloves') {
      const normalized = key.includes('/') ? key.split('/')[0].trim() : key;
      colIdx = grid.row1.indexOf(normalized);
    } else if (item.sizeMatrixType === 'footwear') {
      colIdx = grid.row2.indexOf(key);
    } else if (item.sizeMatrixType === 'pants') {
      colIdx = grid.row3.indexOf(key);
    } else if (item.sizeMatrixType === 'kids') {
      const idx = grid.row4.slice(0, grid.kidsCount).indexOf(key);
      colIdx = idx >= 0 ? idx : grid.row4.indexOf(key);
    } else if (item.sizeMatrixType === 'letters') {
      const mapped = letterAliases[key] || key;
      const lettersSlice = grid.row4.slice(grid.kidsCount);
      const exactIdx = lettersSlice.indexOf(key);
      if (exactIdx >= 0) {
        colIdx = grid.kidsCount + exactIdx;
      } else {
        const mappedIdx = lettersSlice.indexOf(mapped);
        colIdx = mappedIdx >= 0 ? grid.kidsCount + mappedIdx : grid.row4.indexOf(mapped);
      }
    }

    if (colIdx >= 0 && colIdx < grid.colCount) {
      cols[colIdx] = (cols[colIdx] || 0) + qty;
    }
  });

  return cols;
}

/** Alias retrocompatible para consumidores existentes */
export function mapQuoteLineSizesTo17Cols(
  item: PriceQuoteLineItem,
  config?: Partial<PricingModuleConfig> | null
): Array<number | null> {
  return mapQuoteLineSizesToCols(item, config);
}

export const KNOWN_QUOTE_SELLERS = [
  'AGUSTIN',
  'AGUSTINA',
  'DANA',
  'GUADALUPE',
  'ITATI',
  'LUZ',
  'RAMIRO',
  'ROMINA',
];

export function parseSheetNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw === null || raw === undefined) return 0;
  let txt = String(raw)
    .trim()
    .toUpperCase()
    .replace(/\$/g, '')
    .replace(/U\$S|USD/g, '')
    .replace(/[^0-9,.\-]/g, '');
  if (!txt) return 0;

  if (txt.includes('.') && txt.includes(',')) {
    const lastDot = txt.lastIndexOf('.');
    const lastComma = txt.lastIndexOf(',');
    if (lastDot > lastComma) {
      txt = txt.replace(/,/g, '');
    } else {
      txt = txt.replace(/\./g, '').replace(',', '.');
    }
  } else if (txt.includes('.')) {
    const parts = txt.split('.');
    if (parts.length > 1 && parts[parts.length - 1].length === 3) {
      txt = txt.replace(/\./g, '');
    }
  } else if (txt.includes(',')) {
    const parts = txt.split(',');
    if (parts.length > 1 && parts[parts.length - 1].length === 3) {
      txt = txt.replace(/,/g, '');
    } else {
      txt = txt.replace(',', '.');
    }
  }
  const n = parseFloat(txt);
  return Number.isFinite(n) ? n : 0;
}

export function formatArs(value: number): string {
  const n = Math.round(Number(value) || 0);
  return `$${n.toLocaleString('es-AR')}`;
}

export function normalizePriceCode(raw: string): string {
  return String(raw || '').trim().toUpperCase();
}

export function parseCostDateCell(raw: unknown): string | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return raw.toISOString();
  }
  const DAY_MS = 24 * 60 * 60 * 1000;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 80000) {
    const utcMs = Math.round((raw - 25569) * DAY_MS);
    const d = new Date(utcMs);
    return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
  }
  const txt = String(raw).trim();
  if (!txt) return undefined;
  const arMatch = txt.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (arMatch) {
    const day = Number(arMatch[1]);
    const month = Number(arMatch[2]);
    let year = Number(arMatch[3]);
    if (year < 100) year += 2000;
    const hour = arMatch[4] ? Number(arMatch[4]) : 12;
    const min = arMatch[5] ? Number(arMatch[5]) : 0;
    const sec = arMatch[6] ? Number(arMatch[6]) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      const d = new Date(Date.UTC(year, month - 1, day, hour, min, sec));
      if (Number.isFinite(d.getTime())) return d.toISOString();
    }
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(txt)) {
    const d = new Date(txt);
    if (Number.isFinite(d.getTime())) return d.toISOString();
  }
  return undefined;
}

export function computeMaipuCosto(item: Partial<PriceListItem>): number {
  const mts = Number(item.fabricMeters || 0);
  const pxTela = Number(item.fabricPricePerMeter || 0);
  const costura = Number(item.sewingCost || 0);
  const waste = Number(item.fabricMarkupWaste || 1.03);
  const extra = item.talleresExtraCost !== undefined ? Number(item.talleresExtraCost) : 650;
  if (mts > 0 && pxTela > 0) {
    return Math.round((pxTela / mts) * waste + costura + extra);
  }
  return Math.round(Number(item.costo || 0));
}

export function hasItemCostInputs(item: PriceListItem): boolean {
  if (Number(item.costo || 0) > 0) return true;
  if (item.sector === 'MAIPU') {
    return (
      (Number(item.fabricMeters || 0) > 0 && Number(item.fabricPricePerMeter || 0) > 0) ||
      Number(item.sewingCost || 0) > 0
    );
  }
  if (item.sector === 'TRANSNET') {
    return (
      Number(item.usdCost || 0) > 0 ||
      Number(item.usdLt250 || 0) > 0 ||
      Number(item.usdGt250 || 0) > 0
    );
  }
  return false;
}

export function recalculatePriceListItem(
  item: PriceListItem,
  config: PricingModuleConfig
): PriceListItem {
  const rule = config.sectorRules?.[item.sector] || DEFAULT_SECTOR_RULES[item.sector] || DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
  const ov = item.formulaOverrides || {};
  const locks = item.manualColumnLocks || {};
  const recargo = Number(
    ov.lista1Recargo !== undefined
      ? ov.lista1Recargo
      : rule.lista1Recargo !== undefined
        ? rule.lista1Recargo
        : config.lista1Recargo ?? 0.08
  );

  const pickVal = (
    key: 'publico' | 'lista' | 'lista1' | 'empresa' | 'empSinIva' | 'mayorSinIva' | 'trabajo',
    computed: number
  ): number => {
    if (locks[key]) {
      return Math.round(Number(item[key] ?? computed));
    }
    return computed;
  };

  if (item.sector === 'TRANSNET') {
    const rate = Number(item.customUsdRate || config.usdRate || 1500);
    const kg = Number(item.kgPerUnit || 1);
    const usdCost = Number(item.usdCost || 0);
    const usdLt250 = Number(item.usdLt250 || 0);
    const usdGt250 = Number(item.usdGt250 || 0);

    if (item.useAutoFormula && (usdCost > 0 || usdLt250 > 0 || usdGt250 > 0)) {
      // Fórmula real de Google Sheets TRANSNET: K=I*1500, L=K*H (kg/factor), M=L*1.21, N=M*1.10
      const hasBracketUsd = usdLt250 > 0 || usdGt250 > 0;
      if (usdCost > 0 && !hasBracketUsd) {
        const netArs = Math.round(usdCost * rate * kg); // L = (I * USD) * H
        const conIva = Math.round(netArs * 1.21); // M = L * 1.21
        const conCheque = Math.round(conIva * (1 + (recargo || 0.1))); // N = M * 1.10
        const publico = pickVal('publico', netArs);
        const lista = pickVal('lista', conIva);
        const lista1 = pickVal('lista1', conCheque);
        const empSinIva = pickVal('empSinIva', netArs);
        const empresa = pickVal('empresa', conIva);
        const mayorSinIva = pickVal('mayorSinIva', Math.round(netArs * 0.92));
        return {
          ...item,
          sectorCode: rule.sectorCode,
          costo: netArs,
          publico,
          lista,
          lista1,
          empresa,
          empSinIva,
          mayorSinIva,
        };
      }

      const costo = Math.round((usdCost || usdGt250 * 0.65) * rate * kg);
      const calcPublico = Math.round((usdLt250 || usdCost * 1.8) * rate * kg);
      const calcEmpSinIva = Math.round((usdGt250 || usdLt250 * 0.9 || usdCost * 1.5) * rate * kg);
      const publico = pickVal('publico', calcPublico);
      const empSinIva = pickVal('empSinIva', calcEmpSinIva);
      const lista = pickVal('lista', Math.round(publico * 1.21));
      const lista1 = pickVal('lista1', Math.round(lista * (1 + (recargo || 0.1))));
      const empresa = pickVal('empresa', Math.round(empSinIva * 1.21));
      const mayorSinIva = pickVal('mayorSinIva', Math.round(empSinIva * 0.92));
      return {
        ...item,
        sectorCode: rule.sectorCode,
        costo,
        publico,
        lista,
        lista1,
        empresa,
        empSinIva,
        mayorSinIva,
      };
    }
  }

  let effectiveCosto = Number(item.costo || 0);
  if (item.sector === 'MAIPU' && Number(item.fabricMeters || 0) > 0 && Number(item.fabricPricePerMeter || 0) > 0) {
    effectiveCosto = computeMaipuCosto(item);
  }

  // Recargo opcional sobre costo (ej. +10% talle especial como D260 = D259*1.1 en 3-VTV)
  const costSurchargePct = Number(ov.costSurchargePct || 0);
  const formulaBaseCosto =
    costSurchargePct !== 0
      ? effectiveCosto * (1 + costSurchargePct / 100)
      : effectiveCosto;

  if (!item.useAutoFormula) {
    const lista = Math.round(Number(item.lista || 0));
    const discountPct = Number(item.discountPct ?? rule.defaultDiscountPct ?? 0);
    const promoLista = rule.isLiquidacion && discountPct > 0
      ? Math.round(lista * (1 - discountPct / 100))
      : item.promoLista;
    return {
      ...item,
      sectorCode: rule.sectorCode,
      costo: Math.round(effectiveCosto),
      lista1: item.lista1 > 0 ? Math.round(item.lista1) : Math.round(lista * (1 + recargo)),
      promoLista,
    };
  }

  // Liquidaciones con lista base pero sin costo, o con costo
  if (rule.isLiquidacion) {
    const discountPct = Number(item.discountPct ?? rule.defaultDiscountPct ?? 30);
    let baseLista = Math.round(Number(item.lista || 0));
    let publico = Math.round(Number(item.publico || 0));
    const effPublicoMult = Number(ov.publicoMult ?? rule.publicoMult);
    const effListaMult = Number(ov.listaMult ?? rule.listaMult);
    const effEmpSinIvaMult = Number(ov.empSinIvaMult ?? rule.empSinIvaMult);
    const effMayorSinIvaMult = Number(ov.mayorSinIvaMult ?? rule.mayorSinIvaMult);
    const effEmpresaMult = Number(ov.empresaMult ?? rule.empresaMult);

    if (formulaBaseCosto > 0) {
      publico = Math.round(formulaBaseCosto * effPublicoMult);
      baseLista =
        rule.listaMode === 'costo_mult'
          ? Math.round(formulaBaseCosto * effListaMult)
          : Math.round(publico * effListaMult);
    } else if (baseLista > 0 && publico === 0) {
      publico = Math.round(baseLista / 1.21);
    }
    const empSinIva = formulaBaseCosto > 0
      ? Math.round(formulaBaseCosto * effEmpSinIvaMult)
      : Math.round(baseLista * 0.65);
    const mayorSinIva = formulaBaseCosto > 0
      ? Math.round(formulaBaseCosto * effMayorSinIvaMult)
      : Math.round(baseLista * 0.58);
    const empresa = formulaBaseCosto > 0
      ? Math.round(formulaBaseCosto * effEmpresaMult)
      : Math.round(empSinIva * 1.21);
    const promoLista = Math.round(baseLista * (1 - discountPct / 100));
    return {
      ...item,
      sectorCode: rule.sectorCode,
      costo: Math.round(effectiveCosto),
      publico: pickVal('publico', publico),
      lista: pickVal('lista', baseLista),
      lista1: pickVal('lista1', Math.round(baseLista * (1 + recargo))),
      empresa: pickVal('empresa', empresa),
      empSinIva: pickVal('empSinIva', empSinIva),
      mayorSinIva: pickVal('mayorSinIva', mayorSinIva),
      discountPct,
      promoLista,
    };
  }

  // Fórmulas estándares de Rubros 1..7 + Maipú (con soporte para excepciones puntuales por artículo)
  const effPublicoMult = Number(ov.publicoMult ?? rule.publicoMult);
  const effListaMult = Number(ov.listaMult ?? rule.listaMult);
  const effEmpSinIvaMult = Number(ov.empSinIvaMult ?? rule.empSinIvaMult);
  const effMayorSinIvaMult = Number(ov.mayorSinIvaMult ?? rule.mayorSinIvaMult);
  const effEmpresaMult = Number(ov.empresaMult ?? rule.empresaMult);
  const effTrabajoMult = ov.trabajoMult !== undefined ? Number(ov.trabajoMult) : Number(rule.trabajoMult || 0);

  const publico = pickVal('publico', Math.round(formulaBaseCosto * effPublicoMult));
  let calcLista = 0;
  if (rule.listaMode === 'costo_mult') {
    calcLista = Math.round(formulaBaseCosto * effListaMult);
  } else if (rule.listaMode === 'publico_mult') {
    calcLista = Math.round(publico * effListaMult);
  } else {
    calcLista = Math.round(formulaBaseCosto * effListaMult);
  }
  const lista = pickVal('lista', calcLista);

  const empSinIva = pickVal('empSinIva', Math.round(formulaBaseCosto * effEmpSinIvaMult));
  const mayorSinIva = pickVal('mayorSinIva', Math.round(formulaBaseCosto * effMayorSinIvaMult));
  const empresa = pickVal('empresa', Math.round(formulaBaseCosto * effEmpresaMult));
  const lista1 = pickVal('lista1', Math.round(lista * (1 + recargo)));
  const trabajo =
    effTrabajoMult > 0
      ? pickVal('trabajo', Math.round(formulaBaseCosto * effTrabajoMult))
      : item.trabajo;

  return {
    ...item,
    sectorCode: rule.sectorCode,
    costo: Math.round(effectiveCosto),
    publico,
    lista,
    ...(trabajo !== undefined ? { trabajo } : {}),
    lista1,
    empresa,
    empSinIva,
    mayorSinIva,
  };
}

/**
 * Fuerza el recálculo 100% automático desde el Costo (o insumos Maipú / U$S Transnet),
 * limpiando cualquier candado manual por columna para evitar precios desfasados.
 */
export function recalculateItemFromCostOnly(
  item: PriceListItem,
  config: PricingModuleConfig,
  options?: {
    preserveOverrides?: boolean;
    updatedBy?: string;
    nowIso?: string;
  }
): PriceListItem {
  if (!hasItemCostInputs(item)) {
    return recalculatePriceListItem(item, config);
  }
  const cleaned: PriceListItem = {
    ...item,
    useAutoFormula: true,
    manualColumnLocks: undefined,
    ...(options?.preserveOverrides === false ? { formulaOverrides: undefined } : {}),
    ...(options?.nowIso ? { updatedAt: options.nowIso } : {}),
    ...(options?.updatedBy ? { updatedBy: options.updatedBy } : {}),
  };
  return recalculatePriceListItem(cleaned, config);
}

/**
 * Detecta si un artículo con Costo cargado tiene alguna columna calculada desfasada
 * respecto de las fórmulas vigentes del rubro, o está en modo Manual / con celdas bloqueadas.
 */
export function isItemOutOfSyncWithFormulas(
  item: PriceListItem,
  config: PricingModuleConfig
): boolean {
  if (!hasItemCostInputs(item)) return false;
  if (!item.useAutoFormula) return true;
  if (item.manualColumnLocks && Object.values(item.manualColumnLocks).some(Boolean)) {
    return true;
  }
  const expected = recalculateItemFromCostOnly(item, config);
  if (
    Math.round(Number(item.costo || 0)) !== Math.round(Number(expected.costo || 0)) ||
    Math.round(Number(item.publico || 0)) !== Math.round(Number(expected.publico || 0)) ||
    Math.round(Number(item.lista || 0)) !== Math.round(Number(expected.lista || 0)) ||
    Math.round(Number(item.lista1 || 0)) !== Math.round(Number(expected.lista1 || 0)) ||
    Math.round(Number(item.empresa || 0)) !== Math.round(Number(expected.empresa || 0)) ||
    Math.round(Number(item.empSinIva || 0)) !== Math.round(Number(expected.empSinIva || 0)) ||
    Math.round(Number(item.mayorSinIva || 0)) !== Math.round(Number(expected.mayorSinIva || 0))
  ) {
    return true;
  }
  if (
    expected.trabajo !== undefined &&
    Math.round(Number(item.trabajo || 0)) !== Math.round(Number(expected.trabajo || 0))
  ) {
    return true;
  }
  if (
    expected.promoLista !== undefined &&
    Math.round(Number(item.promoLista || 0)) !== Math.round(Number(expected.promoLista || 0))
  ) {
    return true;
  }
  return false;
}

/**
 * Resuelve el precio unitario en el Cotizador replicando exactamente la fórmula F18
 * de la hoja `ORIGINAL (NO ELIMINAR)` de Google Sheets + los modos rápidos desde Precio Lista y Escala Automática.
 *
 * Fórmula F18 verificada en planilla Google Sheets:
 * - Si total unidades < 10 -> AG18 (Precio Lista sincronizado / LISTA 1)
 * - Si Rubro es 1 (Industria), 2 (Rural), 5 (Calzado) o 6 (EPP):
 *     10..50 u. -> EMP S/IVA * 1.10
 *     51..119 u. -> EMP S/IVA * 1.05
 *     >= 120 u. -> EMP S/IVA
 * - Si Rubro es 3 (VTV), 4 (Niños) o 7 (Accesorios):
 *     10..20 u. -> EMP S/IVA * 1.36
 *     >= 21 u. -> EMP S/IVA * 1.15
 */
/**
 * Determina si un renglón del cotizador es manual / personalizado (sin precios base de catálogo/lista).
 * Permite editar su precio unitario libremente incluso cuando el presupuesto usa modo automático o de lista.
 */
export function isManualQuoteLine(line: {
  priceItemId?: string;
  code?: string;
  baseEmpSinIva?: number;
  basePublico?: number;
  baseLista?: number;
}): boolean {
  const hasCatalogBase =
    Number(line.baseEmpSinIva || 0) > 0 ||
    Number(line.basePublico || 0) > 0 ||
    Number(line.baseLista || 0) > 0;
  return !hasCatalogBase;
}

export function resolveQuoteUnitPrice(
  line: {
    priceItemId?: string;
    code?: string;
    sector: PriceSectorKey;
    sectorCode: number;
    baseEmpSinIva: number;
    basePublico: number;
    baseLista: number;
    manualUnitPrice?: number;
    unitPrice?: number;
  },
  totalUnits: number,
  priceMode: PriceQuotePriceMode,
  customPct = 0,
  sectorRules: Record<PriceSectorKey, PricingSectorRule> = DEFAULT_SECTOR_RULES
): number {
  if (priceMode === 'manual') {
    return Math.max(0, Math.round(Number(line.manualUnitPrice ?? line.baseEmpSinIva ?? 0)));
  }

  // Renglones manuales (sin precios base de lista): respetan siempre el precio unitario cargado
  // sin obligar a cambiar todo el presupuesto a modo "Edición Manual por Ítem".
  if (isManualQuoteLine(line)) {
    const manual = Number(line.manualUnitPrice ?? line.unitPrice ?? 0);
    return Number.isFinite(manual) ? Math.max(0, Math.round(manual)) : 0;
  }

  const empSinIva = Number(line.baseEmpSinIva || 0);
  const lista = Number(line.baseLista || 0);
  const publico = Number(line.basePublico || 0);
  const precioLista =
    lista > 0 ? lista : publico > 0 ? publico : Math.round(empSinIva * 1.45);
  const retailNet =
    publico > 0
      ? publico
      : lista > 0
        ? Math.round(lista / 1.21)
        : Math.round(empSinIva * 1.45);

  const computeAutoScale = (): number => {
    // < 10 unidades -> AG18 en Google Sheets (Precio Lista sincronizado)
    if (totalUnits < 10) {
      return Math.round(precioLista);
    }

    const rule = sectorRules?.[line.sector] || DEFAULT_SECTOR_RULES[line.sector];
    const isRuleA =
      rule?.scaleRuleType === 'A' ||
      line.sectorCode === 1 ||
      line.sectorCode === 2 ||
      line.sectorCode === 5 ||
      line.sectorCode === 6;

    if (empSinIva <= 0) {
      return Math.round(precioLista);
    }

    if (isRuleA) {
      // Sectores 1 (Industria), 2 (Rural), 5 (Calzado), 6 (EPP)
      if (totalUnits <= 50) return Math.round(empSinIva * 1.1);
      if (totalUnits <= 119) return Math.round(empSinIva * 1.05);
      return Math.round(empSinIva);
    }

    // Sectores 3 (VTV), 4 (Niños), 7 (Accesorios), etc.
    if (totalUnits <= 20) return Math.round(empSinIva * 1.36);
    return Math.round(empSinIva * 1.15);
  };

  // Modos desde Precio Lista (columna sincronizada con Catálogo y Buscador)
  if (priceMode === 'lista_final') {
    return Math.round(precioLista);
  }
  if (priceMode === 'lista_menos_5') {
    return Math.round(precioLista * 0.95);
  }
  if (priceMode === 'lista_menos_10') {
    return Math.round(precioLista * 0.9);
  }
  if (priceMode === 'lista_menos_15') {
    return Math.round(precioLista * 0.85);
  }
  if (priceMode === 'lista_menos_20') {
    return Math.round(precioLista * 0.8);
  }
  if (priceMode === 'lista_menos_pct') {
    const pct = Math.min(100, Math.max(-100, Number(customPct || 0)));
    return Math.max(0, Math.round(precioLista * (1 - pct / 100)));
  }
  if (priceMode === 'lista_menos_iva') {
    return Math.round(precioLista / 1.21);
  }
  if (priceMode === 'lista_menos_10_iva') {
    return Math.round((precioLista * 0.9) / 1.21);
  }

  // Modos desde Automático por Escala (Google Sheets F18)
  if (priceMode === 'auto_escala') {
    return computeAutoScale();
  }
  if (priceMode === 'auto_menos_5') {
    return Math.round(computeAutoScale() * 0.95);
  }
  if (priceMode === 'auto_menos_10') {
    return Math.round(computeAutoScale() * 0.9);
  }
  if (priceMode === 'auto_menos_15') {
    return Math.round(computeAutoScale() * 0.85);
  }
  if (priceMode === 'auto_menos_pct') {
    const pct = Math.min(100, Math.max(-100, Number(customPct || 0)));
    return Math.max(0, Math.round(computeAutoScale() * (1 - pct / 100)));
  }

  // Modos heredados / Empresa s/IVA directo
  if (priceMode === 'empresa_base') {
    return Math.round(empSinIva > 0 ? empSinIva : retailNet);
  }
  if (priceMode === 'empresa_mas_5') {
    return Math.round((empSinIva > 0 ? empSinIva : retailNet) * 1.05);
  }
  if (priceMode === 'empresa_mas_10') {
    return Math.round((empSinIva > 0 ? empSinIva : retailNet) * 1.1);
  }
  if (priceMode === 'empresa_mas_pct') {
    return Math.round((empSinIva > 0 ? empSinIva : retailNet) * (1 + Number(customPct || 0) / 100));
  }

  return computeAutoScale();
}

export function recalculateQuoteTotals(
  quote: PriceQuoteRecord,
  sectorRules: Record<PriceSectorKey, PricingSectorRule> = DEFAULT_SECTOR_RULES
): PriceQuoteRecord {
  const sumItemUnits = (item: PriceQuoteLineItem): number => {
    if (item.sizeMatrixType !== 'none') {
      const matrixSum = Object.values(item.sizes || {}).reduce((acc, q) => acc + Math.max(0, Number(q) || 0), 0);
      if (matrixSum > 0) return matrixSum;
    }
    return Math.max(0, Number(item.quantity || 0));
  };

  const totalUnits = quote.items.reduce((acc, it) => acc + sumItemUnits(it), 0);

  const updatedItems: PriceQuoteLineItem[] = quote.items.map((item) => {
    const qty = sumItemUnits(item);
    const unitPrice = resolveQuoteUnitPrice(
      item,
      totalUnits,
      quote.priceMode,
      quote.customPricePct || 0,
      sectorRules
    );
    const logoUnitCost = Math.max(0, Number(item.logoUnitCost ?? 0));
    const totalLine = Math.round(qty * (unitPrice + logoUnitCost));
    return {
      ...item,
      quantity: qty,
      unitPrice,
      totalLine,
    };
  });

  const subtotal = updatedItems.reduce((acc, it) => acc + it.totalLine, 0);
  const ivaRate = quote.applyIva ? Number(quote.ivaRate ?? 0.21) : 0;
  const ivaAmount = Math.round(subtotal * ivaRate);
  const total = Math.round(subtotal + ivaAmount);
  const advancePct = Math.max(0, Math.min(1, Number(quote.advancePct ?? 0.5)));
  const advanceAmount = Math.round(total * advancePct);
  const balanceAmount = Math.max(0, total - advanceAmount);

  return {
    ...quote,
    items: updatedItems,
    totalUnits,
    subtotal,
    ivaAmount,
    total,
    advanceAmount,
    balanceAmount,
  };
}

export function inferSizeMatrixForSector(sector: PriceSectorKey, productName = ''): QuoteSizeMatrixType {
  const low = productName.toLowerCase();
  if (sector === '5-CALZADO' || sector === 'LIQ_CALZADO' || low.includes('botin') || low.includes('zapato') || low.includes('bota')) {
    return 'footwear';
  }
  if (sector === '4-NIÑOS' || low.includes('niñ') || low.includes('infant')) {
    return 'kids';
  }
  if (
    low.includes('pantal') ||
    low.includes('bombacha') ||
    low.includes('bermuda') ||
    low.includes('jean') ||
    low.includes('cargo')
  ) {
    return 'pants';
  }
  if (sector === '6-EPP' && low.includes('guante')) {
    return 'gloves';
  }
  if (sector === '7-ACCESORIOS' || sector === 'TRANSNET') {
    return 'none';
  }
  return 'letters';
}

export function inferSectorFromCatalogProduct(p: Product): PriceSectorKey {
  const cat = (p.category || '').toLowerCase();
  const sec = (p.section || '').toLowerCase();
  const sub = (p.subCategory || '').toLowerCase();
  const name = (p.name || '').toLowerCase();

  if (cat.includes('infan') || name.includes('niñ')) return '4-NIÑOS';
  if (sec.includes('calzado') || sub.includes('calzado') || name.includes('botín') || name.includes('botin') || name.includes('zapato')) {
    return '5-CALZADO';
  }
  if (sec.includes('epp') || sub.includes('seguridad') || name.includes('casco') || name.includes('guante') || name.includes('anteojo')) {
    return '6-EPP';
  }
  if (sec.includes('rural') || name.includes('bombacha') || name.includes('alpargata')) return '2-RURAL';
  if (sec.includes('accesor') || sub.includes('accesor') || name.includes('gorra') || name.includes('mochila') || name.includes('bolso')) {
    return '7-ACCESORIOS';
  }
  if (cat.includes('corporat') || sec.includes('industr') || name.includes('cargo') || name.includes('mameluco') || name.includes('camisa trabajo')) {
    return '1-INDUSTRIA';
  }
  return '3-VTV';
}

/**
 * Construye un Product listo para mostrarse en el Catálogo Público a partir de un artículo de Lista de Precios.
 * Regla estricta de privacidad: solo traslada el precio de la columna sincronizada configurada (`syncColumn`), nunca costos internos.
 */
export function buildCatalogProductFromPriceItem(
  item: PriceListItem,
  syncColumn: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): Product {
  const sec = String(item.sector || '').toUpperCase();
  const lowName = String(item.name || '').toLowerCase();

  let category = 'Hombre';
  let section = 'Urbano';
  let subCategory = 'General';
  let sizeType: 'letters' | 'numbers' = 'letters';
  let availableSizes = ['S', 'M', 'L', 'XL', 'XXL'];

  if (sec === '1-INDUSTRIA' || sec === 'MAIPU' || sec === 'TRANSNET') {
    category = 'Venta Corporativa';
    section = 'Industria';
    subCategory = sec === 'TRANSNET' ? 'Químicos e Higiene' : 'Ropa de Trabajo';
  } else if (sec === '2-RURAL') {
    category = 'Hombre';
    section = 'Rural';
    subCategory = lowName.includes('bombacha') ? 'Bombachas' : 'Rural';
  } else if (sec === '3-VTV') {
    category = 'Hombre';
    section = 'Urbano';
    subCategory = lowName.includes('campera') || lowName.includes('buzo') ? 'Abrigos' : 'Urbano';
  } else if (sec === '4-NIÑOS') {
    category = 'Infantil';
    section = 'Infantil';
    subCategory = 'Niños';
    sizeType = 'numbers';
    availableSizes = ['4', '6', '8', '10', '12', '14', '16'];
  } else if (sec === '5-CALZADO' || sec === 'LIQ_CALZADO') {
    category = 'Venta Corporativa';
    section = 'Calzado';
    subCategory = 'Calzado de Seguridad';
    sizeType = 'numbers';
    availableSizes = ['37', '38', '39', '40', '41', '42', '43', '44', '45'];
  } else if (sec === '6-EPP') {
    category = 'Venta Corporativa';
    section = 'EPP';
    subCategory = 'Seguridad Industrial';
    availableSizes = ['Único'];
  } else if (sec === '7-ACCESORIOS') {
    category = 'Hombre';
    section = 'Accesorios';
    subCategory = 'Accesorios';
    availableSizes = ['Único'];
  }

  if (
    lowName.includes('pantal') ||
    lowName.includes('bombacha') ||
    lowName.includes('jean') ||
    lowName.includes('cargo')
  ) {
    sizeType = 'numbers';
    availableSizes = ['38', '40', '42', '44', '46', '48', '50', '52', '54'];
  }

  const cleanCode = (item.code || '').trim().toUpperCase();
  const safeId = `prod-pl-${cleanCode.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now().toString(36)}`;

  return {
    id: safeId,
    code: cleanCode,
    name: item.name.trim(),
    category,
    section,
    subCategory,
    description: `${item.name.trim()} — Línea oficial Pampero Mendoza.`,
    features: [],
    price: Math.max(0, getSyncedItemPrice(item, syncColumn)),
    discountPercentage: item.discountPct ? Math.round(item.discountPct) : 0,
    promotionTag: item.discountPct ? `Liquidación -${item.discountPct}%` : undefined,
    image: '',
    images: [],
    availableColors: ['Consultar'],
    availableSizes,
    sizeType,
    isUnisex: sec === '3-VTV' || sec === '1-INDUSTRIA' || sec === '7-ACCESORIOS',
    inStock: true,
    isFeatured: false,
  };
}

/**
 * Activa o desactiva (o publica automáticamente si aún no existía) una lista de PriceListItems
 * dentro del array de productos del Catálogo Público.
 */
export function applyCatalogActivationToProducts(
  targetItems: PriceListItem[],
  activate: boolean,
  products: Product[],
  syncColumn: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): {
  updatedProducts: Product[];
  activatedCount: number;
  createdCount: number;
  deactivatedCount: number;
} {
  const next = products.map((p) => ({ ...p }));
  const codeToIndex = new Map<string, number>();
  next.forEach((p, idx) => {
    const key = (p.code || '').trim().toUpperCase();
    if (key && !codeToIndex.has(key)) codeToIndex.set(key, idx);
  });

  let activatedCount = 0;
  let createdCount = 0;
  let deactivatedCount = 0;

  targetItems.forEach((item) => {
    const codeKey = (item.code || '').trim().toUpperCase();
    if (!codeKey) return;
    const existingIdx = codeToIndex.get(codeKey);
    const syncedPrice = Math.max(0, getSyncedItemPrice(item, syncColumn));

    if (existingIdx !== undefined) {
      const current = next[existingIdx];
      if (activate) {
        next[existingIdx] = {
          ...current,
          inStock: true,
          price: syncedPrice > 0 ? syncedPrice : current.price,
        };
        activatedCount += 1;
      } else {
        if (current.inStock !== false) {
          next[existingIdx] = {
            ...current,
            inStock: false,
          };
          deactivatedCount += 1;
        }
      }
    } else if (activate) {
      const created = buildCatalogProductFromPriceItem(item, syncColumn);
      codeToIndex.set(codeKey, next.length);
      next.push(created);
      createdCount += 1;
    }
  });

  return {
    updatedProducts: next,
    activatedCount,
    createdCount,
    deactivatedCount,
  };
}

export function normalizeSheetNameToSector(
  rawSheetName: string,
  customRules?: Record<string, PricingSectorRule>
): PriceSectorKey | null {
  const upper = String(rawSheetName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  if (!upper) return null;
  if (
    upper.includes('ORIGINAL') ||
    upper.includes('COT') ||
    upper.includes('CARGA') ||
    upper.includes('RESUMEN') ||
    upper.includes('BASE')
  ) {
    return null;
  }

  if (customRules) {
    const customMatch = Object.keys(customRules).find((k) => {
      const rule = customRules[k];
      const normKey = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
      const normShort = (rule?.shortLabel || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
      return upper === normKey || (normShort && upper === normShort);
    });
    if (customMatch) return customMatch;
  }

  if (upper.includes('INDUSTRIA') || upper.startsWith('1-') || upper === '1') return '1-INDUSTRIA';
  if (upper.includes('RURAL') || upper.startsWith('2-') || upper === '2') return '2-RURAL';
  if (upper.includes('VTV') || upper.startsWith('3-') || upper === '3') return '3-VTV';
  if (upper.includes('NINO') || upper.startsWith('4-') || upper === '4') return '4-NIÑOS';
  if (upper.includes('LIQ') && upper.includes('CALZADO')) return 'LIQ_CALZADO';
  if (upper.includes('CALZADO') || upper.startsWith('5-') || upper === '5') return '5-CALZADO';
  if (upper.includes('EPP') || upper.startsWith('6-') || upper === '6') return '6-EPP';
  if (upper.includes('ACCESOR') || upper.startsWith('7-') || upper === '7') return '7-ACCESORIOS';
  if (upper.includes('MAIPU')) return 'MAIPU';
  if (upper.includes('TRANSNET')) return 'TRANSNET';
  if (upper.includes('INVIERNO')) return 'LIQ_INVIERNO';
  if (upper.includes('VERANO')) return 'LIQ_VERANO';
  if (upper.includes('WEEK')) return 'WEEK_SALE';
  return null;
}

export interface ParseWorkbookOptions {
  /** Si es true (por defecto), ignora precios fijos del Excel y calcula todas las columnas derivadas desde Costo + Fórmulas */
  costOnlyMode?: boolean;
  /** Rubro destino cuando el archivo tiene una hoja genérica (ej. Hoja1 / Costos) */
  fallbackSector?: PriceSectorKey;
  /** Artículos ya cargados para actualizar por código sin duplicar IDs */
  existingItems?: PriceListItem[];
}

export interface ParsedExcelImportResult {
  items: PriceListItem[];
  sheetsDetected: Array<{ sheetName: string; sector: PriceSectorKey; count: number }>;
  suppliersDetected: string[];
  updatedCount: number;
  createdCount: number;
  costOnlyApplied: boolean;
}

export function parseWorkbookToPriceListItems(
  buffer: ArrayBuffer,
  config: PricingModuleConfig,
  existingSuppliers: PricingSupplier[] = [],
  updatedBy = 'Admin',
  options?: ParseWorkbookOptions
): ParsedExcelImportResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const items: PriceListItem[] = [];
  const sheetsDetected: Array<{ sheetName: string; sector: PriceSectorKey; count: number }> = [];
  const supplierNamesSet = new Set<string>();
  const nowIso = new Date().toISOString();
  const costOnlyMode = options?.costOnlyMode !== false;
  let updatedCount = 0;
  let createdCount = 0;

  const existingBySectorCode = new Map<string, PriceListItem>();
  const existingByCode = new Map<string, PriceListItem>();
  (options?.existingItems || []).forEach((it) => {
    const normCode = normalizePriceCode(it.code || '');
    if (!normCode) return;
    existingBySectorCode.set(`${it.sector}::${normCode}`, it);
    if (!existingByCode.has(normCode)) {
      existingByCode.set(normCode, it);
    }
  });

  const findSupplierId = (supName: string): string | undefined => {
    const norm = supName.trim().toLowerCase();
    return existingSuppliers.find((s) => s.name.trim().toLowerCase() === norm)?.id;
  };

  // Verificar si alguna hoja coincide explícitamente con un rubro conocido
  const hasAnyNamedSectorSheet = wb.SheetNames.some((name) =>
    Boolean(normalizeSheetNameToSector(name, config.sectorRules))
  );

  wb.SheetNames.forEach((sheetName) => {
    const matchedSector = normalizeSheetNameToSector(sheetName, config.sectorRules);
    if (!matchedSector && hasAnyNamedSectorSheet) return;
    if (!matchedSector && !options?.fallbackSector && existingByCode.size === 0) return;

    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const matrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
    if (!matrix || matrix.length === 0) return;

    // Buscar fila de encabezado dentro de las primeras 15 filas
    let headerIdx = -1;
    const colMap: Record<string, number> = {};

    for (let r = 0; r < Math.min(matrix.length, 15); r++) {
      const row = matrix[r] || [];
      const tokens = row.map((c) =>
        String(c || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase()
          .trim()
      );
      const hasNameCol = tokens.some(
        (t) =>
          t === 'ARTICULO' ||
          t === 'ARTICULOS' ||
          t === 'PRODUCTO' ||
          t === 'DETALLE' ||
          t === 'DESCRIPCION'
      );
      const hasCodeCol = tokens.some((t) => t.includes('CODIGO') || t === 'COD' || t === 'SKU');
      const hasPriceCol = tokens.some(
        (t) =>
          t === 'COSTO' ||
          t === 'COSTO NETO' ||
          t === 'COSTO BASE' ||
          t === 'PRECIO COSTO' ||
          t === 'LISTA' ||
          t === 'PUBLICO' ||
          t.includes('USD') ||
          t.includes('U$S') ||
          t.includes('TELA')
      );

      if (hasNameCol || hasPriceCol || (hasCodeCol && tokens.length >= 2)) {
        headerIdx = r;
        tokens.forEach((tok, idx) => {
          if (!tok) return;
          if (tok.includes('CODIGO') || tok === 'COD' || tok === 'SKU') colMap.code = idx;
          else if (
            tok === 'ARTICULO' ||
            tok === 'ARTICULOS' ||
            tok === 'PRODUCTO' ||
            tok === 'DESCRIPCION' ||
            tok === 'DETALLE'
          )
            colMap.name = idx;
          else if (tok === 'PROVEEDOR' || tok === 'MARCA') colMap.supplier = idx;
          else if (
            tok === 'COSTO' ||
            tok === 'COSTO NETO' ||
            tok === 'COSTO BASE' ||
            tok === 'PRECIO COSTO' ||
            tok === 'COSTO $'
          )
            colMap.costo = idx;
          else if (tok === 'PUBLICO' || tok === 'PVP') colMap.publico = idx;
          else if (tok === 'LISTA 1' || tok === 'LISTA1') colMap.lista1 = idx;
          else if (tok === 'LISTA' || tok === 'PRECIO LISTA' || tok === 'LISTA C/IVA')
            colMap.lista = idx;
          else if (tok === 'TRABAJO') colMap.trabajo = idx;
          else if (
            tok === 'EMP S/IVA' ||
            tok === 'EMP. S/IVA' ||
            tok === 'EMPRESA S/IVA' ||
            tok === 'EMPRES S/IVA'
          )
            colMap.empSinIva = idx;
          else if (tok === 'EMPRESA' || tok === 'EMP' || tok === 'EMPRES' || tok === 'EMP C/IVA')
            colMap.empresa = idx;
          else if (
            tok === 'MAYOR S/IVA' ||
            tok === 'MAYOR S/IVA2' ||
            tok === 'MAYOR' ||
            tok === 'MAYORISTA'
          )
            colMap.mayorSinIva = idx;
          else if (tok.includes('MTS')) colMap.mts = idx;
          else if (tok.includes('PX TELA') || tok.includes('TELA')) colMap.pxTela = idx;
          else if (tok === 'VERO' || tok.includes('COSTURA') || tok.includes('VERO COSTO'))
            colMap.sewing = idx;
          else if (
            (tok.includes('ULT') && tok.includes('COSTO')) ||
            tok === 'FECHA COSTO' ||
            tok === 'MODIFICACION'
          )
            colMap.costDate = idx;
          else if (tok.includes('DESC') || tok === 'DTO' || tok === '% DESC')
            colMap.discount = idx;
          else if (tok === 'STOCK' || tok === 'CANT') colMap.stock = idx;
          else if (tok.includes('PROMO') || tok.includes('LIQ') || tok.includes('FINAL'))
            colMap.promoLista = idx;
          else if (tok.includes('< 250') || tok.includes('<250')) colMap.usdLt250 = idx;
          else if (tok.includes('> 250') || tok.includes('>250')) colMap.usdGt250 = idx;
          else if (tok.includes('KG')) colMap.kg = idx;
          else if (tok.includes('U$S') || tok.includes('USD')) {
            if (colMap.usdCost === undefined) colMap.usdCost = idx;
          }
        });
        break;
      }
    }

    if (headerIdx === -1) {
      headerIdx = 0;
    }

    // Fallback para planillas simples de 2 columnas (Código | Costo) o 3 columnas (Código | Artículo | Costo)
    if (colMap.code === undefined && colMap.name === undefined && colMap.costo === undefined) {
      colMap.code = 0;
      const sampleRow = matrix[headerIdx + 1] || matrix[0] || [];
      const nonEmptyCount = sampleRow.filter((v) => String(v ?? '').trim() !== '').length;
      if (nonEmptyCount === 2) {
        colMap.costo = 1;
      } else {
        colMap.name = 1;
        colMap.costo = 2;
      }
    } else if (colMap.name === undefined && colMap.code !== undefined && colMap.costo === undefined) {
      colMap.name = colMap.code + 1;
    }

    const sheetSectorCounts = new Map<PriceSectorKey, number>();

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const rawCode = colMap.code !== undefined ? String(row[colMap.code] ?? '').trim() : '';
      const rawName = colMap.name !== undefined ? String(row[colMap.name] ?? '').trim() : '';
      if (!rawCode && !rawName) continue;
      if (rawName.toUpperCase() === 'ARTICULO' || rawCode.toUpperCase() === 'CODIGO') continue;

      const costo = colMap.costo !== undefined ? parseSheetNumber(row[colMap.costo]) : 0;
      const rawPublico = colMap.publico !== undefined ? parseSheetNumber(row[colMap.publico]) : 0;
      const rawLista = colMap.lista !== undefined ? parseSheetNumber(row[colMap.lista]) : 0;
      const rawTrabajo = colMap.trabajo !== undefined ? parseSheetNumber(row[colMap.trabajo]) : 0;
      const rawLista1 = colMap.lista1 !== undefined ? parseSheetNumber(row[colMap.lista1]) : 0;
      const rawEmpresa = colMap.empresa !== undefined ? parseSheetNumber(row[colMap.empresa]) : 0;
      const rawEmpSinIva = colMap.empSinIva !== undefined ? parseSheetNumber(row[colMap.empSinIva]) : 0;
      const rawMayorSinIva =
        colMap.mayorSinIva !== undefined ? parseSheetNumber(row[colMap.mayorSinIva]) : 0;
      const usdCost = colMap.usdCost !== undefined ? parseSheetNumber(row[colMap.usdCost]) : 0;
      const usdLt250 =
        colMap.usdLt250 !== undefined ? parseSheetNumber(row[colMap.usdLt250]) : undefined;
      const usdGt250 =
        colMap.usdGt250 !== undefined ? parseSheetNumber(row[colMap.usdGt250]) : undefined;
      const rawPromoLista =
        colMap.promoLista !== undefined ? parseSheetNumber(row[colMap.promoLista]) : 0;
      const fabricMeters =
        colMap.mts !== undefined ? parseSheetNumber(row[colMap.mts]) : undefined;
      const fabricPricePerMeter =
        colMap.pxTela !== undefined ? parseSheetNumber(row[colMap.pxTela]) : undefined;
      const sewingCost =
        colMap.sewing !== undefined ? parseSheetNumber(row[colMap.sewing]) : undefined;

      // Resolver rubro de la fila y coincidencia con artículo ya existente
      const prelimCode = rawCode ? normalizePriceCode(rawCode) : '';
      const existingMatch =
        (matchedSector && prelimCode
          ? existingBySectorCode.get(`${matchedSector}::${prelimCode}`)
          : undefined) ||
        (options?.fallbackSector && prelimCode
          ? existingBySectorCode.get(`${options.fallbackSector}::${prelimCode}`)
          : undefined) ||
        (prelimCode ? existingByCode.get(prelimCode) : undefined);

      const sector: PriceSectorKey | undefined =
        matchedSector || existingMatch?.sector || options?.fallbackSector;
      if (!sector) continue;

      const rule =
        config.sectorRules?.[sector] ||
        DEFAULT_SECTOR_RULES[sector] ||
        DEFAULT_SECTOR_RULES['1-INDUSTRIA'];

      // Detectar fecha de modificación de costo (Columna explícita, o Columna N=13 / O=14 en 5-CALZADO de Google Sheets)
      const parsedCostDate =
        (colMap.costDate !== undefined ? parseCostDateCell(row[colMap.costDate]) : undefined) ||
        parseCostDateCell(row[13]) ||
        (sector === '5-CALZADO' ? parseCostDateCell(row[14]) : undefined);

      const hasFormulaInputs =
        costo > 0 ||
        usdCost > 0 ||
        Boolean(usdLt250 && usdLt250 > 0) ||
        Boolean(usdGt250 && usdGt250 > 0) ||
        (sector === 'MAIPU' &&
          ((Boolean(fabricMeters) && Boolean(fabricPricePerMeter)) || Boolean(sewingCost)));

      if (
        !hasFormulaInputs &&
        rawLista <= 0 &&
        rawPublico <= 0 &&
        rawPromoLista <= 0
      ) {
        continue; // Saltar títulos de subsección sin precios ni costos
      }

      const rawSupFromSheet =
        colMap.supplier !== undefined ? String(row[colMap.supplier] || '').trim() : '';
      const supName =
        rawSupFromSheet ||
        existingMatch?.supplierName ||
        (sector === 'TRANSNET'
          ? 'Transnet'
          : sector === 'MAIPU'
            ? 'Taller Maipú (Confección Propia)'
            : 'Pampero Central');

      supplierNamesSet.add(supName);

      const sectorIdx = (sheetSectorCounts.get(sector) || 0) + 1;
      const finalCode = normalizePriceCode(
        rawCode || `${rule.shortLabel.toUpperCase()}-${sectorIdx}`
      );
      const safeId =
        existingMatch?.id ||
        `PLI-${sector}-${finalCode.replace(/[^A-Z0-9_-]/g, '_')}-${sectorIdx}`;

      // En modo Solo Costos (por defecto): si la fila tiene Costo / insumos, ignoramos
      // los valores fijos que traía el Excel en Público/Lista/Empresa/etc. y dejamos
      // que recalculatePriceListItem calcule TODAS las columnas exclusivamente con las fórmulas.
      const computeStrictlyFromCost = costOnlyMode && hasFormulaInputs;
      const costChangedFromExisting =
        !existingMatch ||
        Math.round(Number(existingMatch.costo || 0)) !== Math.round(costo) ||
        (sector === 'TRANSNET' && Number(existingMatch.usdCost || 0) !== usdCost);

      const baseItem: PriceListItem = {
        ...(existingMatch || {}),
        id: safeId,
        code: finalCode,
        name: rawName || existingMatch?.name || finalCode,
        sector,
        sectorCode: rule.sectorCode,
        supplierId: findSupplierId(supName) || existingMatch?.supplierId,
        supplierName: supName,
        costo,
        costUpdatedAt:
          parsedCostDate ||
          (costChangedFromExisting && hasFormulaInputs ? nowIso : existingMatch?.costUpdatedAt),
        publico: computeStrictlyFromCost ? 0 : rawPublico,
        lista: computeStrictlyFromCost ? 0 : rawLista,
        ...(computeStrictlyFromCost
          ? { trabajo: undefined }
          : rawTrabajo > 0
            ? { trabajo: rawTrabajo }
            : {}),
        lista1: computeStrictlyFromCost ? 0 : rawLista1,
        empresa: computeStrictlyFromCost ? 0 : rawEmpresa,
        empSinIva: computeStrictlyFromCost ? 0 : rawEmpSinIva,
        mayorSinIva: computeStrictlyFromCost ? 0 : rawMayorSinIva,
        useAutoFormula: computeStrictlyFromCost ? true : hasFormulaInputs && !rule.isLiquidacion,
        manualColumnLocks: computeStrictlyFromCost ? undefined : existingMatch?.manualColumnLocks,
        fabricMeters: fabricMeters ?? existingMatch?.fabricMeters,
        fabricPricePerMeter: fabricPricePerMeter ?? existingMatch?.fabricPricePerMeter,
        sewingCost: sewingCost ?? existingMatch?.sewingCost,
        talleresExtraCost:
          sector === 'MAIPU' ? existingMatch?.talleresExtraCost ?? 650 : existingMatch?.talleresExtraCost,
        usdCost: usdCost || existingMatch?.usdCost || undefined,
        usdLt250: usdLt250 ?? existingMatch?.usdLt250,
        usdGt250: usdGt250 ?? existingMatch?.usdGt250,
        kgPerUnit:
          colMap.kg !== undefined
            ? parseSheetNumber(row[colMap.kg]) || 1
            : existingMatch?.kgPerUnit,
        discountPct:
          colMap.discount !== undefined
            ? parseSheetNumber(row[colMap.discount])
            : existingMatch?.discountPct ?? rule.defaultDiscountPct,
        stockQty:
          colMap.stock !== undefined
            ? parseSheetNumber(row[colMap.stock])
            : existingMatch?.stockQty,
        promoLista: computeStrictlyFromCost
          ? undefined
          : rawPromoLista || existingMatch?.promoLista || undefined,
        syncWithCatalog: existingMatch ? existingMatch.syncWithCatalog !== false : true,
        hidden: existingMatch ? Boolean(existingMatch.hidden) : false,
        updatedAt: nowIso,
        updatedBy,
      };

      const item = recalculatePriceListItem(baseItem, config);
      items.push(item);
      sheetSectorCounts.set(sector, sectorIdx);
      if (existingMatch) updatedCount++;
      else createdCount++;
    }

    sheetSectorCounts.forEach((count, sector) => {
      if (count > 0) {
        sheetsDetected.push({ sheetName, sector, count });
      }
    });
  });

  return {
    items,
    sheetsDetected,
    suppliersDetected: Array.from(supplierNamesSet),
    updatedCount,
    createdCount,
    costOnlyApplied: costOnlyMode,
  };
}

export interface CatalogSyncMatch {
  priceItem: PriceListItem;
  product: Product;
  specialSuffix?: string;
  rangeLabel?: string;
  currentCatalogLista: number;
  nextCatalogLista: number;
  changed: boolean;
}

/**
 * Compara la lista de precios interna contra el Catálogo Público y prepara la sincronización.
 * REGLA ESTRICTA: Al Catálogo Público ÚNICAMENTE se sincroniza el precio de la columna configurada (`syncColumn`).
 * Nunca se expone Costo ni márgenes internos al catálogo.
 */
export function buildCatalogPriceSyncPreview(
  priceItems: PriceListItem[],
  products: Product[],
  syncColumn: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): CatalogSyncMatch[] {
  const matches: CatalogSyncMatch[] = [];
  const seenKeys = new Set<string>();

  priceItems.forEach((item) => {
    if (item.hidden) return;
    if (item.syncWithCatalog === false) return;
    const configRules = syncColumn && typeof syncColumn === 'object' ? syncColumn.sectorRules : undefined;
    const rule = configRules?.[item.sector] || DEFAULT_SECTOR_RULES[item.sector];
    // No pisar el catálogo regular con ítems de liquidación temporal salvo que se use explícitamente
    if (rule?.isLiquidacion) return;

    const targetLista = getSyncedItemPrice(item, syncColumn);
    if (targetLista <= 0) return;

    const rawCode = normalizePriceCode(item.code);
    if (!rawCode) return;

    // 1. Exact code match
    const exactProd = products.find((p) => normalizePriceCode(p.code) === rawCode);
    if (exactProd) {
      const k = `${exactProd.id}__BASE`;
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        matches.push({
          priceItem: item,
          product: exactProd,
          currentCatalogLista: Math.round(Number(exactProd.price || 0)),
          nextCatalogLista: targetLista,
          changed: Math.round(Number(exactProd.price || 0)) !== targetLista,
        });
      }
      return;
    }

    // 2. Special size suffix (-1, -2, -3...)
    const suffixMatch = rawCode.match(/^(.*?)[-_](\d+)$/);
    if (suffixMatch) {
      const baseCandidate = normalizePriceCode(suffixMatch[1]);
      const normSuffix = normalizeSpecialSuffix(`-${suffixMatch[2]}`);
      const parentProd = products.find((p) => normalizePriceCode(p.code) === baseCandidate);
      if (parentProd) {
        const k = `${parentProd.id}__${normSuffix}`;
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          const existingRange = parentProd.specialSizeRanges?.find(
            (r) => normalizeSpecialSuffix(r.suffix) === normSuffix
          );
          const defaults = inferDefaultRangeForSuffix(normSuffix);
          const currentPrice = Math.round(Number(existingRange?.price ?? parentProd.price ?? 0));
          matches.push({
            priceItem: item,
            product: parentProd,
            specialSuffix: normSuffix,
            rangeLabel: existingRange?.rangeLabel || existingRange?.sizeRangeLabel || defaults.rangeLabel,
            currentCatalogLista: currentPrice,
            nextCatalogLista: targetLista,
            changed: currentPrice !== targetLista,
          });
        }
      }
    }
  });

  return matches;
}

/**
 * Aplica únicamente `PRECIO LISTA` (`product.price` y `specialSizeRanges[i].price`)
 * al array de productos del Catálogo Público.
 */
export function applyListPricesToCatalogProducts(
  matches: CatalogSyncMatch[],
  products: Product[]
): Product[] {
  const byProductId = new Map<string, CatalogSyncMatch[]>();
  matches.forEach((m) => {
    const arr = byProductId.get(m.product.id) || [];
    arr.push(m);
    byProductId.set(m.product.id, arr);
  });

  return products.map((p) => {
    const list = byProductId.get(p.id);
    if (!list || list.length === 0) return p;

    let nextPrice = p.price;
    let nextSpecialRanges = Array.isArray(p.specialSizeRanges)
      ? p.specialSizeRanges.map((r) => ({
          ...r,
          suffix: normalizeSpecialSuffix(r.suffix),
          sizes: resolveSpecialRangeSizes(r),
        }))
      : [];

    list.forEach((m) => {
      if (m.specialSuffix) {
        const normSuf = normalizeSpecialSuffix(m.specialSuffix);
        const defaults = inferDefaultRangeForSuffix(normSuf);
        const idx = nextSpecialRanges.findIndex((r) => normalizeSpecialSuffix(r.suffix) === normSuf);
        if (idx >= 0) {
          nextSpecialRanges[idx] = {
            ...nextSpecialRanges[idx],
            price: m.nextCatalogLista,
          };
        } else {
          nextSpecialRanges.push({
            id: `range-${Date.now()}-${normSuf.replace(/\D/g, '')}`,
            suffix: normSuf,
            rangeLabel: m.rangeLabel || defaults.rangeLabel,
            sizeRangeLabel: m.rangeLabel || defaults.rangeLabel,
            label: m.rangeLabel || defaults.rangeLabel,
            fromSize: defaults.fromSize,
            toSize: defaults.toSize,
            sizes: defaults.sizes,
            price: m.nextCatalogLista,
          });
        }
      } else {
        nextPrice = m.nextCatalogLista;
      }
    });

    return {
      ...p,
      price: nextPrice,
      specialSizeRanges: nextSpecialRanges,
    };
  });
}

export function computeGrossMarginPct(cost: number, salePrice: number): number {
  if (!salePrice || salePrice <= 0) return 0;
  return Number((((salePrice - cost) / salePrice) * 100).toFixed(1));
}

export function computeMarkupPct(cost: number, salePrice: number): number {
  if (!cost || cost <= 0) return 0;
  return Number((((salePrice - cost) / cost) * 100).toFixed(1));
}

export function exportPriceListToExcel(
  items: PriceListItem[],
  fileName = `listas_precios_pampero_${new Date().toISOString().slice(0, 10)}.xlsx`
) {
  const wb = XLSX.utils.book_new();
  const bySector = new Map<string, PriceListItem[]>();

  items.forEach((it) => {
    const arr = bySector.get(it.sector) || [];
    arr.push(it);
    bySector.set(it.sector, arr);
  });

  if (bySector.size === 0) {
    const emptyWs = XLSX.utils.json_to_sheet([
      {
        CODIGO: 'EJ-01',
        ARTICULO: 'Bombacha de Campo Pampero',
        PROVEEDOR: 'Pampero Central',
        COSTO: 25000,
        PUBLICO: 52500,
        LISTA: 55000,
        LISTA_1: 59400,
        EMPRESA: 47372,
        EMP_SIN_IVA: 37500,
        MAYOR_SIN_IVA: 33750,
      },
    ]);
    XLSX.utils.book_append_sheet(wb, emptyWs, '1-INDUSTRIA');
  } else {
    bySector.forEach((rows, sector) => {
      const sheetRows = rows.map((r) => ({
        CODIGO: r.code,
        ARTICULO: r.name,
        PROVEEDOR: r.supplierName || '',
        COSTO: Math.round(r.costo || 0),
        PUBLICO: Math.round(r.publico || 0),
        LISTA: Math.round(r.lista || 0),
        ...(r.trabajo ? { TRABAJO: Math.round(r.trabajo) } : {}),
        'LISTA 1 (+8%)': Math.round(r.lista1 || 0),
        EMPRESA: Math.round(r.empresa || 0),
        'EMP S/IVA': Math.round(r.empSinIva || 0),
        'MAYOR S/IVA': Math.round(r.mayorSinIva || 0),
        ...(r.discountPct ? { '% DESC': r.discountPct, 'PRECIO PROMO': Math.round(r.promoLista || 0) } : {}),
        ...(r.stockQty !== undefined ? { STOCK: r.stockQty } : {}),
        'ULT. COSTO': r.costUpdatedAt ? r.costUpdatedAt.slice(0, 10) : '',
      }));
      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const safeName = sector.slice(0, 31).replace(/[:\\/?*\[\]]/g, '_');
      XLSX.utils.book_append_sheet(wb, ws, safeName);
    });
  }

  XLSX.writeFile(wb, fileName);
}
