import {
  DragonfishParserConfig,
  PriceListItem,
  PriceSectorKey,
  Product,
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesLiqColaboradorProfile,
  SalesModuleAppearanceConfig,
  SyncablePriceColumnKey,
} from '../types';
import {
  DEFAULT_SYNC_PRICE_COLUMN,
  getEffectivePrecioLista,
  SyncPriceColumnSource,
} from './pricingSyncColumn';

export const DEFAULT_CLOSING_SUMMARY_TEMPLATE =
  `¡Cierre de {local} procesado con éxito!\n\n` +
  `📅 Fecha principal: {fecha} · {comprobantes} comprobantes ({items} artículos)\n\n` +
  `💰 RESUMEN:\n` +
  `💵 Efectivo: {efectivo}\n` +
  `💳 Débito: {debito}\n` +
  `💳 Crédito: {credito}\n` +
  `📱 MP: {mp}\n` +
  `📱 MODO: {modo}\n` +
  `📒 Cta. Cte: {ctacte}\n` +
  `🏦 Cheques: {cheques}\n` +
  `--------------------------------\n` +
  `📈 TOTAL VENTAS: {total}`;

export const DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE =
  `📝 Retiros apartados en caja ({retiros_cantidad}): {retiros_total} · Apartado por: {apartado_por} ({estado_retiros} — no descuenta ventas).`;

export const DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE =
  `⚠️ Se enviaron {ctacte_nuevas} facturas a la Cuenta Corriente.`;

export const CLOSING_SUMMARY_VARIABLES: Array<{ token: string; label: string }> = [
  { token: '{local}', label: 'Local' },
  { token: '{fecha}', label: 'Fecha' },
  { token: '{comprobantes}', label: 'Cant. comprobantes' },
  { token: '{items}', label: 'Cant. artículos' },
  { token: '{efectivo}', label: 'Efectivo' },
  { token: '{debito}', label: 'Débito' },
  { token: '{credito}', label: 'Crédito' },
  { token: '{mp}', label: 'Mercado Pago' },
  { token: '{modo}', label: 'MODO' },
  { token: '{ctacte}', label: 'Cta. Cte.' },
  { token: '{cheques}', label: 'Cheques' },
  { token: '{total}', label: 'Total ventas' },
  { token: '{retiros_cantidad}', label: 'Cant. retiros' },
  { token: '{retiros_total}', label: 'Total retiros' },
  { token: '{apartado_por}', label: 'Apartado por' },
  { token: '{estado_retiros}', label: 'Estado retiros' },
  { token: '{entregado_a}', label: 'Entregado a' },
  { token: '{ctacte_nuevas}', label: 'Facturas a Cta. Cte.' },
];

export const normalizeClosingSummaryWording = (template: string): string => {
  return String(template || '')
    .replace(/(?<![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_{])([ií])tems(?![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_}_])/gi, (match) =>
      match[0] === match[0].toUpperCase() ? 'Artículos' : 'artículos'
    )
    .replace(/(?<![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_{])([ií])tem(?![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_}_])/gi, (match) =>
      match[0] === match[0].toUpperCase() ? 'Artículo' : 'artículo'
    );
};

export const renderClosingSummaryTemplate = (
  template: string,
  values: Record<string, string | number>
): string => {
  const normalizedValues: Record<string, string | number> = { ...values };
  if (
    Object.prototype.hasOwnProperty.call(normalizedValues, 'items') &&
    !Object.prototype.hasOwnProperty.call(normalizedValues, 'articulos')
  ) {
    normalizedValues.articulos = normalizedValues.items;
  }
  const interpolated = String(template || '').replace(/\{([a-z0-9_]+)\}/gi, (full, key) => {
    const k = String(key).toLowerCase();
    return Object.prototype.hasOwnProperty.call(normalizedValues, k)
      ? String(normalizedValues[k])
      : full;
  });
  return normalizeClosingSummaryWording(interpolated);
};

export const DEFAULT_DRAGONFISH_PARSER_CONFIG: DragonfishParserConfig = {
  useBrutoColumnForDiscount: true,
  acceptPercentRecHeader: true,
  ignoreVueltoLines: true,
  ignoreCreditNotesInDuplicateCheck: true,
  confirmOnSameDayBranchDuplicate: true,
  comprobantePrefixes: ['FC', 'TK', 'FE', 'NC', 'FAC', 'CEN'],
  ignoreLineTokens: ['CONTROL STOCK', 'ZOO LOGIC'],
  paymentRules: {
    cuentaCorrienteTokens: ['CUENTA', 'CC', 'CTA', 'CTE', 'CORRIENTE'],
    chequeTokens: ['CHEQUE', 'CHQ', 'ECHEQ', 'VALOR'],
    mercadoPagoTokens: ['MERCADO', 'MERCADOPAGO', 'MP', 'M.P', 'TRANSFERENCIA', 'TRANSF', 'QR'],
    modoTokens: ['MODO', 'MD'],
    efectivoTokens: ['EFECTIVO', 'PESOS', 'CONTADO'],
    debitoTokens: ['DEBITO', 'DÉBITO', 'MAESTRO', 'ELECTRON'],
    creditoTokens: [
      'CREDITO',
      'CRÉDITO',
      'TARJETA',
      'VISA',
      'NARANJA',
      'MASTERCARD',
      'AMEX',
      'AMERICAN',
      'CABAL',
      'CA',
    ],
  },
  closingSummaryTemplate: DEFAULT_CLOSING_SUMMARY_TEMPLATE,
  closingSummaryWithdrawalsLine: DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE,
  closingSummaryReceivablesLine: DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE,
};

export const DEFAULT_SALES_APPEARANCE_CONFIG: SalesModuleAppearanceConfig = {
  moduleTitle: 'MÓDULO VENTA',
  moduleSubtitle: 'Cierres Dragonfish, Empresas, No Venta, Cta. Cte. & Tableros',
  headerBgColor: '#18231C',
  navBarBgColor: '#111914',
  accentColor: '#FDB813',
  dashboardBgColor: '#1B1B1B',
  dashboardCardBgColor: '#252525',
  chartPrimaryColor: '#FDB813',
  chartSecondaryColor: '#FFE066',
  positiveColor: '#34D399',
  negativeColor: '#F87171',
  branchColors: {
    CIUDAD: '#FDB813',
    'LUJAN DE CUYO': '#FFE066',
    MAIPU: '#FFF3B0',
  },
  tabLabels: {
    tableros: 'Tableros',
    carga_publico: 'Carga_Público',
    carga_empresas: 'Carga_Empresas',
    carga_no_venta: 'Carga_No_Venta',
    control_cierres: 'Control_Cierres',
    cuenta_corriente: 'Cuenta_Corriente',
    liq_colaborador: 'Liq_Colaborador',
    base_general: 'Base_General',
    base_no_ventas: 'Base_No_Ventas',
    base_producto: 'Base_Producto',
  },
  sendButtonLabel: 'ENVIAR',
  sendButtonBg: '#FDB813',
  sendButtonText: '#18231C',
  noUsarButtonLabel: 'NO USAR (Horas Históricas)',
  registerInvoiceLabel: 'REGISTRAR FACTURA',
  registerNoVentaLabel: 'REGISTRAR NO VENTA',
};

export const DEFAULT_LIQ_COLABORADOR_PROFILE: SalesLiqColaboradorProfile = {
  id: 'LIQ-GUSTAVO-MAIPU',
  collaboratorName: 'Gustavo Sanchez',
  branch: 'MAIPU',
  sellerMatch: 'GUSTAVO',
  ctaCteClientMatch: 'SANCHEZ, GUSTAVO | GUSTAVO SANCHEZ',
  periodTitle: 'Octubre 2026 - Octubre 2028',
  startMonthIso: '2026-09',
  monthsCount: 26,
  pisoVentasArs: 16000000,
  pctSobrePiso: 0.02,
  pctBajoPiso: 0.005,
  capitalInicialUsd: 3200,
  comisionNuevaPct: 0.04,
  comisionViejaPct: 0.01,
  ivaDivisor: 1.21,
  usdRateFallback: 1624.52,
  monthlyUsdRates: {
    '2026-09': 1528.86,
    '2026-10': 1560.34,
  },
  monthlyLaborCosts: {},
  clientPortfolioOverrides: {},
  advances: [],
  paymentsHistory: [],
};

// Listas exactas según capturas de Google Sheets
export const SALES_SECTORS = [
  'INDUSTRIA',
  'RURAL',
  'VTV',
  'INFANTIL',
  'CALZADOS',
  'EPP',
  'ACCESORIOS',
  'GENERAL',
  'AVENTURA',
] as const;

export const SALES_NO_VENTA_REASONS = [
  'SOLO MIRABA',
  'MUY CARO',
  'NO LE GUSTÓ',
  'FALTA DE STOCK',
  'NO HAY COLOR',
  'NO HAY TALLE',
  'PRENDA SIN PRECIO',
  'NO LE DIO LA TARJETA',
  'NO TRABAJAMOS EL MODELO',
  'SOLO CONSULTABA',
  'NO ES MUY FEMENINO',
] as const;

export const SALES_COMPANY_TYPES = [
  'EMPRESA NUEVA',
  'EMPRESA HISTÓRICA',
] as const;

export const SALES_CC_PAYMENT_METHODS = [
  'EFECTIVO',
  'DEBITO',
  'CREDITO',
  'MERCADO PAGO',
  'TRANSFERENCIA',
  'MODO',
  'CHEQUE',
] as const;

export type SalesPaymentBucket =
  | 'efectivo'
  | 'debito'
  | 'credito'
  | 'mercadoPago'
  | 'modo'
  | 'cuentaCorriente'
  | 'cheque';

export const SALES_PAYMENT_BUCKET_LABELS: Record<SalesPaymentBucket, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  mercadoPago: 'Mercado Pago / Transf.',
  modo: 'MODO',
  cuentaCorriente: 'Cuenta Corriente',
  cheque: 'Cheque',
};

const stripAccentsUpper = (raw?: string): string =>
  String(raw || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const matchesNormalizedTokens = (upperNoAccents: string, tokens: string[]): boolean => {
  return tokens.some((rawTok) => {
    const tok = stripAccentsUpper(rawTok);
    if (!tok) return false;
    if (tok.length <= 2) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`).test(upperNoAccents);
    }
    return upperNoAccents.includes(tok);
  });
};

/**
 * Clasifica un texto de medio de pago hacia la columna exacta de Base_General.
 * - NUNCA manda un valor desconocido por defecto a 'credito' (devuelve null).
 * - Prioriza Mercado Pago / Transferencia / MODO / Cta. Cte. / Cheque específico antes de tokens genéricos como 'VALOR' o 'PAGO'.
 */
export const classifySalesPaymentBucket = (
  rawText?: string,
  customRules?: Partial<DragonfishParserConfig['paymentRules']>
): SalesPaymentBucket | null => {
  const txt = stripAccentsUpper(rawText);
  if (!txt) return null;

  const rules = {
    ...DEFAULT_DRAGONFISH_PARSER_CONFIG.paymentRules,
    ...(customRules || {}),
  };

  // Filtrar tokens demasiado genéricos que generan falsos positivos ("VALOR", "PAGO")
  const strictChequeTokens = (rules.chequeTokens || []).filter((t) => stripAccentsUpper(t) !== 'VALOR');
  const strictMpTokens = Array.from(
    new Set([
      ...(rules.mercadoPagoTokens || []).filter((t) => stripAccentsUpper(t) !== 'PAGO'),
      'MERCADO',
      'MERCADOPAGO',
      'MP',
      'M.P',
      'TRANSFERENCIA',
      'TRANSF',
      'CBU',
      'ALIAS',
      'QR',
    ])
  );

  // 1. Cuenta Corriente
  if (matchesNormalizedTokens(txt, rules.cuentaCorrienteTokens || [])) {
    return 'cuentaCorriente';
  }
  // 2. Mercado Pago / Transferencia (antes de 'VALOR' y antes de 'CREDITO')
  if (matchesNormalizedTokens(txt, strictMpTokens)) {
    return 'mercadoPago';
  }
  // 3. MODO
  if (matchesNormalizedTokens(txt, rules.modoTokens || [])) {
    return 'modo';
  }
  // 4. Cheque explícito (sin el token genérico 'VALOR')
  if (matchesNormalizedTokens(txt, strictChequeTokens)) {
    return 'cheque';
  }
  // 5. Débito (antes de Crédito porque "TARJETA DEBITO VISA" contiene "TARJETA" y "VISA")
  if (matchesNormalizedTokens(txt, rules.debitoTokens || [])) {
    return 'debito';
  }
  // 6. Efectivo
  if (matchesNormalizedTokens(txt, rules.efectivoTokens || [])) {
    return 'efectivo';
  }
  // 7. Crédito explícito
  if (matchesNormalizedTokens(txt, rules.creditoTokens || [])) {
    return 'credito';
  }
  // 8. Respaldo solo si el usuario configuró 'VALOR' en cheques y no coincidió nada más
  if (
    (rules.chequeTokens || []).some((t) => stripAccentsUpper(t) === 'VALOR') &&
    matchesNormalizedTokens(txt, ['VALOR', 'VALORES'])
  ) {
    return 'cheque';
  }

  return null;
};

export const SALES_IVA_CONDITIONS = [
  { value: '21%', label: '21%', multiplier: 1.21 },
  { value: '10,5%', label: '10,5%', multiplier: 1.105 },
  { value: 'IVA Exento', label: 'IVA Exento', multiplier: 1.0 },
] as const;

const MONTHS_ES_LOWER = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const WEEKDAYS_ORDERED = [
  '7-Domingo',
  '1-Lunes',
  '2-Martes',
  '3-Miércoles',
  '4-Jueves',
  '5-Viernes',
  '6-Sábado',
];

export const formatARS = (val: number): string => {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(val) || 0);
};

export const formatARSCompact = (val: number): string => {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)} M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)} mil`;
  return `${sign}${Math.round(abs)}`;
};

export const normalizeSalesLocal = (raw?: string): string => {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!clean) return 'GENERAL';
  if (clean.includes('CIUDAD')) return 'CIUDAD';
  if (clean.includes('LUJAN')) return 'LUJAN DE CUYO';
  if (clean.includes('MAIPU')) return 'MAIPU';
  return clean.replace(/^PAMPERO\s+/, '').trim() || clean;
};

const MISSING_NO_VENTA_LOCAL_TOKENS = new Set([
  '',
  'SIN LOCAL',
  'SIN ASIGNAR',
  'SIN SUCURSAL',
  'GENERAL',
  'NINGUNO',
  'NINGUNA',
  'TODAS',
  'TODOS',
  'N/A',
  'NA',
  'S/L',
  'SL',
  '-',
  '--',
  'NULL',
  'UNDEFINED',
]);

export const isMissingNoVentaLocal = (raw?: string): boolean => {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  return MISSING_NO_VENTA_LOCAL_TOKENS.has(clean);
};

/**
 * Normaliza el campo `local` de los registros de No Ventas:
 * cualquier registro vacío o marcado como "Sin local" / "GENERAL" / "Sin asignar"
 * se asigna automáticamente a Ciudad ('CIUDAD' -> Pampero Ciudad de Mendoza).
 */
export const normalizeNoVentaLocal = (raw?: string): string => {
  if (isMissingNoVentaLocal(raw)) return 'CIUDAD';
  const normalized = normalizeSalesLocal(raw);
  if (isMissingNoVentaLocal(normalized)) return 'CIUDAD';
  return normalized;
};

const DEFAULT_CANONICAL_SALES_BRANCHES = [
  'Pampero Ciudad de Mendoza',
  'Pampero Luján de Cuyo',
  'Pampero Maipú',
];

const toSalesBranchTitleCase = (raw: string): string => {
  const lowerWords = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y']);
  return raw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (!word) return '';
      if (idx > 0 && lowerWords.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
};

/**
 * Sincroniza el texto de "Local" mostrado en Cierres, Retiros y Bases con el nombre oficial
 * configurado en Sucursales, evitando mezcla de MAYÚSCULAS y minúsculas entre filas.
 */
export const formatSalesLocalDisplay = (
  rawLocal?: string,
  configuredBranchNames?: string[]
): string => {
  const trimmed = String(rawLocal || '').trim();
  if (!trimmed) return 'General';

  const key = normalizeSalesLocal(trimmed);
  if (key === 'GENERAL') return 'General';

  const candidates =
    Array.isArray(configuredBranchNames) && configuredBranchNames.length > 0
      ? configuredBranchNames
      : DEFAULT_CANONICAL_SALES_BRANCHES;

  const exactMatch = candidates.find(
    (name) => Boolean(name?.trim()) && normalizeSalesLocal(name) === key
  );
  if (exactMatch) return exactMatch.trim();

  const fallbackMatch = DEFAULT_CANONICAL_SALES_BRANCHES.find(
    (name) => normalizeSalesLocal(name) === key
  );
  if (fallbackMatch) return fallbackMatch;

  return toSalesBranchTitleCase(trimmed);
};

export const parseArgentineNumber = (val: unknown): number => {
  if (val === '' || val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let txt = String(val)
    .trim()
    .toUpperCase()
    .replace(/[^0-9,.-]/g, '');
  if (!txt || txt === '-') return 0;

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
  return isNaN(n) ? 0 : n;
};

export const excelSerialToDate = (serial: number): Date | null => {
  if (typeof serial !== 'number' || isNaN(serial) || serial < 20000 || serial > 90000) return null;
  const utcDays = Math.floor(serial - 25569);
  const utcValue = utcDays * 86400 * 1000;
  const d = new Date(utcValue);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

export const excelTimeFractionToStr = (val: unknown): string => {
  if (val instanceof Date && !isNaN(val.getTime())) {
    // Solo tratar como hora un Date de época Excel (1899/1900/1901).
    // Una fecha calendario real (ej. 2026-12-15T00:00:00Z -> 21:00 en UTC-3) NUNCA debe tomarse como Hora alta!
    if (val.getUTCFullYear() > 1901) return '';
    const hh = String(val.getUTCHours()).padStart(2, '0');
    const mm = String(val.getUTCMinutes()).padStart(2, '0');
    const ss = String(val.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  if (typeof val === 'number' && val > 0 && val < 1) {
    const totalSecs = Math.round(val * 86400);
    const hh = Math.floor(totalSecs / 3600) % 24;
    const mm = Math.floor((totalSecs % 3600) / 60);
    const ss = totalSecs % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  const txt = String(val || '').trim();
  const m = txt.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s*m\.?)?$/i);
  if (m) {
    let hh = Number(m[1]);
    const mm = Number(m[2]);
    const ss = Number(m[3] || '0');
    const ampm = m[4]?.toLowerCase();
    if (ampm === 'p' && hh < 12) hh += 12;
    if (ampm === 'a' && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    }
  }
  return '';
};

export const parseFlexDateToIso = (val: unknown, fallbackIso?: string): string => {
  if (val instanceof Date && !isNaN(val.getTime())) {
    // SheetJS con cellDates crea fechas en 00:00:00Z (o con pocos segundos de redondeo);
    // en zonas horarias negativas (Argentina UTC-3) getDate() local las corre 1 día atrás.
    const isUtcMidnightLike =
      (val.getUTCHours() === 0 && val.getUTCMinutes() <= 2) ||
      (val.getUTCHours() === 23 && val.getUTCMinutes() >= 58);
    if (isUtcMidnightLike) {
      const rounded = new Date(val.getTime() + 12 * 3600 * 1000);
      return `${rounded.getUTCFullYear()}-${String(rounded.getUTCMonth() + 1).padStart(2, '0')}-${String(rounded.getUTCDate()).padStart(2, '0')}`;
    }
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }
  if (typeof val === 'number') {
    const d = excelSerialToDate(val);
    if (d) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  const txt = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(txt)) return txt.slice(0, 10);

  const slash = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const day = Number(slash[1]);
    const month = Number(slash[2]);
    let year = Number(slash[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const inline = txt.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (inline) {
    const day = Number(inline[1]);
    const month = Number(inline[2]);
    let year = Number(inline[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return fallbackIso || getTodayIsoLocal();
};

export const getTodayIsoLocal = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const toSalesDisplayDate = (iso?: string): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}/${m}/${y}`;
};

export const formatSalesMesAnio = (iso?: string): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m] = iso.split('-').map(Number);
  return `${MONTHS_ES_LOWER[(m - 1) % 12] || ''} ${y}`;
};

export const formatSalesMesAnioPago = (iso?: string): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return iso.slice(0, 7); // '2026-12'
};

export const formatSalesDia = (iso?: string): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return WEEKDAYS_ORDERED[dt.getDay()] || '';
};

export const extractHoraGraf = (hora?: string): string => {
  if (!hora) return '';
  const match = String(hora).trim().match(/^(\d{1,2})/);
  if (!match) return '';
  return match[1].padStart(2, '0');
};

export const mapCategoryToSector = (category?: string): string => {
  const raw = String(category || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) return 'GENERAL';
  if (raw.includes('CALZADO') || raw.includes('BOTA') || raw.includes('ZAPAT')) return 'CALZADOS';
  if (raw.includes('INFANTIL') || raw.includes('NINO')) return 'INFANTIL';
  if (raw.includes('EPP') || raw.includes('SEGURIDAD') || raw.includes('CASCO') || raw.includes('GUANTE')) return 'EPP';
  if (raw.includes('RURAL') || raw.includes('CAMPO') || raw.includes('BOMBACH')) return 'RURAL';
  if (raw.includes('INDUSTRIA') || raw.includes('TRABAJO') || raw.includes('CARGO')) return 'INDUSTRIA';
  if (raw.includes('VTV')) return 'VTV';
  if (raw.includes('AVENTURA') || raw.includes('URBANO') || raw.includes('OUTDOOR')) return 'AVENTURA';
  if (raw.includes('ACCESORIO') || raw.includes('CINTO') || raw.includes('BOINA') || raw.includes('GORR')) return 'ACCESORIOS';
  if (raw.includes('MAIPU') || raw.includes('TALLER')) return 'MAIPU';
  if (raw.includes('TRANSNET') || raw.includes('QUIMIC')) return 'TRANSNET';
  if (raw.includes('LIQ')) return 'LIQUIDACION';
  const stripped = raw.replace(/^\d+[\s._-]+/, '').trim();
  return stripped || 'GENERAL';
};

export const mapSalesSectorToPriceSectorKey = (sector?: string): PriceSectorKey => {
  const raw = String(sector || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) return '1-INDUSTRIA';
  if (raw.includes('INDUSTRIA')) return '1-INDUSTRIA';
  if (raw.includes('RURAL') || raw.includes('CAMPO')) return '2-RURAL';
  if (raw.includes('VTV') || raw.includes('AVENTURA') || raw.includes('URBANO')) return '3-VTV';
  if (raw.includes('INFANTIL') || raw.includes('NINO')) return '4-NIÑOS';
  if (raw.includes('CALZADO')) return '5-CALZADO';
  if (raw.includes('EPP') || raw.includes('SEGURIDAD')) return '6-EPP';
  if (raw.includes('ACCESORIO')) return '7-ACCESORIOS';
  if (raw.includes('MAIPU') || raw.includes('TALLER')) return 'MAIPU';
  if (raw.includes('TRANSNET')) return 'TRANSNET';
  return '1-INDUSTRIA';
};

const LIQUIDACION_PRICE_SECTORS = new Set([
  'LIQ_INVIERNO',
  'LIQ_VERANO',
  'WEEK_SALE',
  'LIQ_CALZADO',
]);

export const priceListItemToSalesBaseItem = (
  item: PriceListItem,
  syncColumn: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): SalesBaseProductoItem => {
  const code = String(item.code || '').trim();
  const effectivePrecioLista = getEffectivePrecioLista(item, syncColumn);
  const pricePublic = effectivePrecioLista > 0 ? effectivePrecioLista : undefined;
  const priceCorp = Number(item.empSinIva) || Number(item.empresa) || undefined;
  return {
    code,
    name: String(item.name || '').trim() || code,
    sector: mapCategoryToSector(item.sector),
    price: pricePublic,
    corpPrice: priceCorp,
    source: 'price_list',
    priceListSector: item.sector,
    updatedAt: item.updatedAt || new Date().toISOString(),
  };
};

export interface UnifiedProductDictionary {
  byCode: Map<string, SalesBaseProductoItem>;
  priceItemByCode: Map<string, PriceListItem>;
  list: SalesBaseProductoItem[];
}

/**
 * Construye el diccionario de productos de Ventas tomando EXCLUSIVAMENTE la Lista de Precios
 * oficial (sincronizado en vivo con el Precio Lista de cada lista).
 * Si un mismo código aparece en más de una pestaña, prioriza artículos visibles y listas regulares
 * sobre ocultos o liquidaciones.
 */
export const buildPriceListProductDictionary = (
  priceListItems: PriceListItem[] = [],
  syncColumn: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): UnifiedProductDictionary => {
  const byCode = new Map<string, SalesBaseProductoItem>();
  const priceItemByCode = new Map<string, PriceListItem>();

  const itemPriority = (item: PriceListItem): number => {
    let score = 0;
    if (!item.hidden) score += 100;
    if (!LIQUIDACION_PRICE_SECTORS.has(String(item.sector || '').toUpperCase())) score += 20;
    if (getEffectivePrecioLista(item, syncColumn) > 0) score += 10;
    return score;
  };

  (priceListItems || []).forEach((item) => {
    const code = String(item.code || '').trim();
    if (!code) return;
    const key = code.toUpperCase();
    const existingRaw = priceItemByCode.get(key);
    if (existingRaw && itemPriority(existingRaw) > itemPriority(item)) {
      return;
    }
    const mapped = priceListItemToSalesBaseItem(item, syncColumn);
    priceItemByCode.set(key, item);
    byCode.set(key, mapped);
  });

  return {
    byCode,
    priceItemByCode,
    list: Array.from(byCode.values()).sort((a, b) =>
      a.code.localeCompare(b.code, 'es', { numeric: true })
    ),
  };
};

export const buildProductDictionary = (
  _baseProducto: SalesBaseProductoItem[],
  _catalogProducts: Product[],
  priceListItems: PriceListItem[] = [],
  syncColumn: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): UnifiedProductDictionary => {
  return buildPriceListProductDictionary(priceListItems, syncColumn);
};

export interface ParsedDragonfishInvoiceItem {
  cod: string;
  desc: string;
  cant: number;
  precio: number;
}

export interface ParsedDragonfishInvoice {
  dateIso: string;
  hora: string;
  comprobante: string;
  cliente: string;
  cuit: string;
  vendedor?: string;
  items: ParsedDragonfishInvoiceItem[];
  pagos: {
    ef: number;
    db: number;
    cr: number;
    mp: number;
    md: number;
    cc: number;
    ch: number;
  };
}

export interface DragonfishParseResult {
  invoices: ParsedDragonfishInvoice[];
  rows: SalesGeneralRow[];
  newReceivables: SalesCuentaCorrienteRecord[];
  hoursMap: Record<string, string>;
  totals: {
    ef: number;
    db: number;
    cr: number;
    mp: number;
    md: number;
    cc: number;
    ch: number;
    total: number;
    units: number;
  };
  detectedBranches: string[];
  diagnostics: {
    detectedBrutoColumn: boolean;
    detectedVendedorColumn: boolean;
    detectedSellersCount: number;
    skippedVueltoLines: number;
    unrecognizedPaymentLines: Array<{ lineNumber: number; text: string; amount: number }>;
    unmappedProductCodes: Array<{ code: string; originalDesc: string }>;
  };
}

export const rawInputToMatrix = (text: string): string[][] => {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => {
      if (line.includes('\t')) return line.split('\t');
      if (line.includes(';')) return line.split(';');
      if (/\s{2,}/.test(line.trim())) return line.trim().split(/\s{2,}/);
      return [line];
    });
};


const TIME_ONLY_REGEX = /^\d{1,2}:\d{2}(:\d{2})?$/;
const DATE_ONLY_REGEX = /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/;
const COMPROBANTE_LIKE_REGEX = /^(FCV|FEN|NC|ND|TICKET|FAC|PRES)\b/i;
const OBSERVATION_FALLBACK_REGEX =
  /^(cambio(\b|[-_/])|devoluci[oó]n\b|obs\.?\b|observaci[oó]n\b|anulado\b|nota\b|s\/c\b)/i;

/**
 * Limpia y valida un valor de celda candidato a nombre de cliente en reportes Dragonfish.
 * Evita que horarios (ej. "20:37:33"), fechas, comprobantes o notas de cambio en modo fallback
 * contaminen la columna CLIENTE.
 */
export const sanitizeDragonfishClientName = (
  raw: unknown,
  options?: { strictFallback?: boolean }
): string => {
  if (raw === null || raw === undefined) return 'Consumidor Final';
  if (raw instanceof Date) return 'Consumidor Final';
  if (typeof raw === 'number') return 'Consumidor Final';

  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '-' || trimmed === '0') return 'Consumidor Final';
  if (TIME_ONLY_REGEX.test(trimmed)) return 'Consumidor Final';
  if (DATE_ONLY_REGEX.test(trimmed)) return 'Consumidor Final';
  if (COMPROBANTE_LIKE_REGEX.test(trimmed)) return 'Consumidor Final';

  // Rechazar valores puramente numéricos o montos formateados (ej. "26.600,00" o "30-11223344-9")
  const digitsStripped = trimmed.replace(/[\d.,$\s-]/g, '');
  if (!digitsStripped) return 'Consumidor Final';

  if (options?.strictFallback && OBSERVATION_FALLBACK_REGEX.test(trimmed)) {
    return 'Consumidor Final';
  }

  return trimmed;
};

const SELLER_HEADER_BLACKLIST_REGEX =
  /^(nombre|vendedor(\s+desc\.?)?|vend\.?|hora(\s+alta)?|subtotal(\s+bruto)?|dtos\.?|total|totale|rec\.?|cliente(\s+desc\.?)?|observaciones?|consumidor\s+final|c\.?\s*final|varios|pesos|efectivo|contado|anulado|cambio|devoluci[oó]n|s\/c|obs\.?)$/i;

/**
 * Limpia y valida una celda candidata a nombre de vendedor en reportes Dragonfish
 * (ej. "ROMINA G", "01 - AGUSTIN ABATTE"). Rechaza fechas, horas, importes numéricos, clientes genéricos y encabezados.
 */
export const sanitizeDragonfishSellerName = (raw: unknown): string => {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return '';
  if (typeof raw === 'number') return '';

  let trimmed = String(raw).replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed === '-' || trimmed === '0') return '';

  // Quitar prefijo de etiqueta o código numérico de vendedor Dragonfish (ej. "Vendedor: ROMINA G", "01 - ROMINA G")
  trimmed = trimmed
    .replace(/^(vendedor|vend\.?|usuario|operador)\s*[:\-]\s*/i, '')
    .replace(/^\d{1,4}\s*[-–:.]\s*/, '')
    .trim();

  if (!trimmed || trimmed === '-' || trimmed === '0') return '';
  if (TIME_ONLY_REGEX.test(trimmed) || excelTimeFractionToStr(trimmed)) return '';
  if (DATE_ONLY_REGEX.test(trimmed)) return '';
  if (COMPROBANTE_LIKE_REGEX.test(trimmed)) return '';
  if (SELLER_HEADER_BLACKLIST_REGEX.test(trimmed)) return '';
  if (OBSERVATION_FALLBACK_REGEX.test(trimmed)) return '';

  // Rechazar valores puramente numéricos o montos formateados (ej. "73.340,00", "-340,00")
  const lettersOnly = trimmed.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  if (lettersOnly.length < 2) return '';

  return trimmed;
};

/**
 * Valida que una celda sea realmente un comprobante Dragonfish (ej. "FCV B 0001-00007190",
 * "FEN B 0006-00002904", "NC B 0001-00000123") y nunca un nombre de producto con guion
 * (ej. "FERCHU-ZAPATILLA..." o "CARTERA LA ESTANCIA - CHICA").
 */
export const isDragonfishComprobante = (
  rawCell: unknown,
  prefixes: string[]
): boolean => {
  if (rawCell instanceof Date || typeof rawCell === 'number') return false;
  const cellTxt = String(rawCell ?? '').trim().toUpperCase();
  if (!cellTxt || !cellTxt.includes('-')) return false;
  if (
    cellTxt.includes('GMT') ||
    /\b202[0-9]-\d{2}-\d{2}\b/.test(cellTxt)
  ) {
    return false;
  }
  // Todo comprobante real incluye numeración con guion (punto de venta - número)
  if (!/\d{1,5}\s*-\s*\d{3,10}/.test(cellTxt)) return false;

  return prefixes.some((rawPrefix) => {
    const p = String(rawPrefix || '').trim().toUpperCase();
    if (!p) return false;
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (
      new RegExp(`^${escaped}[A-Z]?\\s`).test(cellTxt) ||
      new RegExp(`^${escaped}[-\\s]?\\d`).test(cellTxt) ||
      (p === 'FAC' && /^FACTURA\s/.test(cellTxt)) ||
      (p === 'NC' && /^N\/C\s/.test(cellTxt))
    );
  });
};

export const parseDragonfishReport = (
  matrix: unknown[][],
  options: {
    batchId: string;
    local: string;
    vendedor: string;
    fallbackDateIso: string;
    productDict?: Map<string, SalesBaseProductoItem>;
    parserConfig?: DragonfishParserConfig;
    resolveSellerName?: (rawSeller: string) => string;
  }
): DragonfishParseResult => {
  const cfg: DragonfishParserConfig = {
    ...DEFAULT_DRAGONFISH_PARSER_CONFIG,
    ...(options.parserConfig || {}),
    paymentRules: {
      ...DEFAULT_DRAGONFISH_PARSER_CONFIG.paymentRules,
      ...(options.parserConfig?.paymentRules || {}),
    },
  };

  const localNorm = normalizeSalesLocal(options.local || 'Público');
  const vendedorFinal = String(options.vendedor || 'General').trim() || 'General';

  let colCod = 0;
  let colDesc = 1;
  let colCant = 2;
  let colPrecio = 3;
  let colBruto = -1;
  let colCliDesc = -1;
  let colCliCuit = -1;
  let colHora = -1;
  let colVendedor = -1;

  let detectedBrutoColumn = false;
  let detectedVendedorColumn = false;
  let detectedSellersCount = 0;
  let skippedVueltoLines = 0;
  const unrecognizedPaymentLines: Array<{ lineNumber: number; text: string; amount: number }> = [];
  const unmappedMap = new Map<string, string>();

  const facturas: ParsedDragonfishInvoice[] = [];
  let facActual: (ParsedDragonfishInvoice & { enPagos: boolean }) | null = null;
  const detectedBranchesSet = new Set<string>();
  let lastValidDateIso = '';


  for (let i = 0; i < matrix.length; i++) {
    const fila = matrix[i] || [];
    const joinedClean = fila.map((c) => String(c ?? '').trim()).join('').trim();
    if (!joinedClean) continue;

    const txt = fila.map((c) => String(c ?? '')).join(' ').toUpperCase();
    if (txt.includes('BASE DE DATOS')) {
      const idx = fila.findIndex((c) => String(c ?? '').toUpperCase().includes('BASE DE DATOS'));
      if (idx >= 0) {
        const nextVal = fila.slice(idx + 1).find((c) => String(c ?? '').trim() !== '');
        if (nextVal) detectedBranchesSet.add(normalizeSalesLocal(String(nextVal)));
      }
    }
    if (cfg.ignoreLineTokens.some((tok) => tok && txt.includes(tok.toUpperCase()))) continue;

    // Detectar cabecera de columnas de artículos (incluye columna BRUTO con descuentos)
    if (txt.includes('ART') && (txt.includes('CANT') || txt.includes('DESC'))) {
      colBruto = -1;
      for (let c = 0; c < fila.length; c++) {
        const cell = String(fila[c] ?? '').trim().toUpperCase();
        if (!cell) continue;
        if (cell.includes('DESC') && !cell.includes('CLIENTE')) colDesc = c;
        else if (
          cell === 'ARTICULO' ||
          cell === 'ARTÍCULO' ||
          cell === 'CÓDIGO' ||
          cell === 'CODIGO' ||
          cell === 'ART.'
        ) {
          colCod = c;
        } else if (cell.includes('CANT')) colCant = c;
        else if (cfg.useBrutoColumnForDiscount && cell === 'BRUTO') {
          colBruto = c;
          detectedBrutoColumn = true;
        } else if (cell.includes('PRECIO') || cell.includes('IMPORTE') || cell.includes('UNITARIO')) {
          colPrecio = c;
        }
      }
      if (colBruto !== -1) {
        colPrecio = colBruto;
      }
    }

    // Detectar cabecera de cliente, hora y vendedor (ej. "Fecha | Comprobante | Cliente | Cliente desc. | Subtotal bruto | Dtos. | Hora alta | Nombre / Vendedor")
    const normalizeDfHdr = (v: unknown): string =>
      String(v ?? '')
        .replace(/[\r\n\u00A0]+/g, ' ')
        .trim()
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[.:]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (
      txt.includes('CLIENTE DESC') ||
      (txt.includes('CLIENTE') &&
        (txt.includes('COMPROBANTE') ||
          txt.includes('FECHA') ||
          txt.includes('RAZON') ||
          txt.includes('RAZÓN'))) ||
      (txt.includes('COMPROBANTE') &&
        (txt.includes('FECHA') ||
          txt.includes('HORA') ||
          txt.includes('VENDEDOR') ||
          txt.includes('VEND') ||
          txt.includes('NOMBRE')))
    ) {
      let rowHasExplicitClientDesc = false;
      let rowHoraCol = -1;
      for (let c = 0; c < fila.length; c++) {
        const cellHdr = normalizeDfHdr(fila[c]);
        if (!cellHdr) continue;
        if (
          cellHdr === 'CLIENTE DESC' ||
          cellHdr === 'DESC CLIENTE' ||
          cellHdr === 'CLIENTE DESCRIPCION' ||
          cellHdr === 'NOMBRE CLIENTE' ||
          cellHdr === 'RAZON SOCIAL'
        ) {
          rowHasExplicitClientDesc = true;
        }
        if (cellHdr === 'HORA' || cellHdr === 'HORA ALTA' || cellHdr.startsWith('HORA ')) {
          rowHoraCol = c;
          colHora = c;
        }
      }

      for (let c = 0; c < fila.length; c++) {
        const cellCli = normalizeDfHdr(fila[c]);
        if (!cellCli || cellCli.includes('OBS') || cellCli.startsWith('HORA')) continue;
        if (
          cellCli === 'CLIENTE DESC' ||
          cellCli === 'DESC CLIENTE' ||
          cellCli === 'CLIENTE DESCRIPCION' ||
          cellCli === 'NOMBRE CLIENTE' ||
          cellCli === 'RAZON SOCIAL'
        ) {
          colCliDesc = c;
        } else if (
          cellCli === 'VENDEDOR' ||
          cellCli === 'VEND' ||
          cellCli === 'VENDEDOR DESC' ||
          cellCli === 'VENDEDOR DESCRIPCION' ||
          cellCli === 'DESC VENDEDOR' ||
          cellCli === 'NOMBRE VENDEDOR' ||
          cellCli === 'VENDEDOR NOMBRE' ||
          cellCli === 'VEND NOMBRE' ||
          cellCli === 'NOMBRE VEND' ||
          cellCli === 'NOMBRE DEL VENDEDOR' ||
          cellCli === 'ASESOR' ||
          cellCli === 'EMPLEADO' ||
          cellCli === 'USUARIO' ||
          cellCli === 'OPERADOR' ||
          (cellCli.includes('VENDEDOR') && !cellCli.includes('COD'))
        ) {
          colVendedor = c;
          detectedVendedorColumn = true;
        } else if (cellCli === 'NOMBRE') {
          // En Dragonfish, cuando ya existe "Cliente desc." (o "Nombre" aparece tras "Hora alta" / "Subtotal" / "Cliente"),
          // la columna "Nombre" corresponde al VENDEDOR de la factura, nunca al cliente.
          if (
            rowHasExplicitClientDesc ||
            colCliDesc !== -1 ||
            (rowHoraCol !== -1 && c > rowHoraCol) ||
            (colCliCuit !== -1 && c > colCliCuit) ||
            txt.includes('SUBTOTAL') ||
            txt.includes('DTOS') ||
            txt.includes('COMPROBANTE')
          ) {
            colVendedor = c;
            detectedVendedorColumn = true;
          } else {
            colCliDesc = c;
          }
        }
        if (
          cellCli === 'CLIENTE' ||
          cellCli === 'CUIT' ||
          cellCli === 'DOC' ||
          cellCli === 'COD CLIENTE'
        ) {
          colCliCuit = c;
        }
      }
    }

    // Buscar número de comprobante real (nunca nombres de producto con guion)
    let compFound = '';
    let compColIdx = -1;
    for (let c = 0; c < Math.min(22, fila.length); c++) {
      if (isDragonfishComprobante(fila[c], cfg.comprobantePrefixes)) {
        compFound = String(fila[c] ?? '').trim().toUpperCase();
        compColIdx = c;
        break;
      }
    }

    if (compFound) {
      // Fecha real de la fila (detectar ANTES de cerrar la factura actual para distinguir referencias de pago sin fecha)
      let dateIso = lastValidDateIso || options.fallbackDateIso;
      let dateColIdx = -1;
      if (fila[0] instanceof Date) {
        dateIso = parseFlexDateToIso(fila[0], lastValidDateIso || options.fallbackDateIso);
        dateColIdx = 0;
      } else if (fila[1] instanceof Date) {
        dateIso = parseFlexDateToIso(fila[1], lastValidDateIso || options.fallbackDateIso);
        dateColIdx = 1;
      } else {
        for (let fCol = 0; fCol < Math.min(4, fila.length); fCol++) {
          const val = fila[fCol];
          if (typeof val === 'number' && val > 35000 && val < 90000) {
            dateIso = parseFlexDateToIso(val, lastValidDateIso || options.fallbackDateIso);
            dateColIdx = fCol;
            break;
          }
          const m = String(val ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
          if (m) {
            dateIso = parseFlexDateToIso(m[0], lastValidDateIso || options.fallbackDateIso);
            dateColIdx = fCol;
            break;
          }
        }
      }

      // Si estamos dentro del bloque de pagos (Valor / Recibido) o dentro del bloque de artículos
      // (ej. fila "SEÑA | FCV B 0001-00007217 | -100.000,00") y aparece un comprobante de referencia
      // SIN fecha en columnas iniciales, NO abrir factura fantasma.
      const isPaymentReferenceWithoutDate =
        Boolean(facActual?.enPagos) && dateColIdx === -1 && compColIdx >= 3;
      const colCodRaw = String(fila[colCod] ?? '').trim();
      const isArticleReferenceWithoutDate =
        Boolean(facActual && !facActual.enPagos) &&
        dateColIdx === -1 &&
        colCodRaw !== '' &&
        compColIdx > colCod &&
        (compColIdx === colDesc ||
          /^(SE[ÑN]A|VALE|ANTICIPO|DEV|DEVOL|SALDO|NC|N\/C|CR[EÉ]DITO)/i.test(colCodRaw));

      if (isArticleReferenceWithoutDate) {
        continue;
      }

      if (!isPaymentReferenceWithoutDate) {
        if (dateColIdx !== -1 && dateIso) {
          lastValidDateIso = dateIso;
        }
        if (facActual && facActual.comprobante === compFound) continue;
        if (facActual) {
          const { enPagos: _ep, ...cleanFac } = facActual;
          facturas.push(cleanFac);
        }

      // Hora exacta (HH:mm:ss) — primero en colHora detectada, luego buscando sin pisar Fecha ni Comprobante
      let horaEncontrada = '';
      let horaColIdx = -1;
      if (colHora !== -1 && colHora !== dateColIdx && colHora !== compColIdx) {
        const directHora = excelTimeFractionToStr(fila[colHora]);
        if (directHora) {
          horaEncontrada = directHora;
          horaColIdx = colHora;
        }
      }
      if (!horaEncontrada) {
        for (let h = 0; h < fila.length; h++) {
          if (h === dateColIdx || h === compColIdx) continue;
          const hStr = excelTimeFractionToStr(fila[h]);
          if (hStr) {
            horaEncontrada = hStr;
            horaColIdx = h;
            break;
          }
        }
      }

      let nombreCli = 'Consumidor Final';
      let cuitCli = '-';
      if (colCliDesc !== -1) {
        // Cuando la columna de descripción de cliente fue detectada en cabecera,
        // si la celda está vacía corresponde a Consumidor Final: NUNCA tomar fila[11] (observaciones/hora).
        nombreCli = sanitizeDragonfishClientName(fila[colCliDesc]);
      } else if (colCliCuit !== -1) {
        // Algunos reportes tienen una sola columna "CLIENTE" con el nombre textual
        nombreCli = sanitizeDragonfishClientName(fila[colCliCuit], { strictFallback: true });
      } else if (fila[11] !== undefined && fila[11] !== '') {
        nombreCli = sanitizeDragonfishClientName(fila[11], { strictFallback: true });
      }
      if (colCliCuit !== -1 && fila[colCliCuit] !== undefined && fila[colCliCuit] !== '') {
        cuitCli = String(fila[colCliCuit]).trim() || '-';
      }

      // Detectar vendedor de la factura (columna "Nombre" / "Vendedor" en Dragonfish):
      // 1) Columna exacta detectada en cabecera
      // 2) Celda inmediatamente posterior a Hora alta (rescata filas $0 / celdas combinadas / reportes sin cabecera)
      // 3) Columnas vecinas ±1/±2 a colVendedor (celdas combinadas de Crystal Reports)
      let rawInvoiceSeller = '';
      if (colVendedor !== -1) {
        rawInvoiceSeller = sanitizeDragonfishSellerName(fila[colVendedor]);
      }
      if (!rawInvoiceSeller && horaColIdx !== -1) {
        for (let sc = horaColIdx + 1; sc < fila.length; sc++) {
          if (sc === colCliDesc || sc === colCliCuit || sc === compColIdx || sc === dateColIdx) continue;
          const candidate = sanitizeDragonfishSellerName(fila[sc]);
          if (candidate) {
            rawInvoiceSeller = candidate;
            detectedVendedorColumn = true;
            break;
          }
        }
      }
      if (!rawInvoiceSeller && colVendedor !== -1) {
        for (const offset of [1, -1, 2, -2]) {
          const sc = colVendedor + offset;
          if (sc < 0 || sc >= fila.length) continue;
          if (sc === colCliDesc || sc === colCliCuit || sc === compColIdx || sc === dateColIdx || sc === horaColIdx) {
            continue;
          }
          const candidate = sanitizeDragonfishSellerName(fila[sc]);
          if (candidate) {
            rawInvoiceSeller = candidate;
            break;
          }
        }
      }

      let invoiceVendedor = vendedorFinal;
      if (rawInvoiceSeller) {
        detectedSellersCount++;
        const resolved = options.resolveSellerName
          ? options.resolveSellerName(rawInvoiceSeller)
          : rawInvoiceSeller;
        invoiceVendedor = String(resolved || rawInvoiceSeller).trim() || vendedorFinal;
      }

      facActual = {
        dateIso,
        hora: horaEncontrada,
        comprobante: compFound,
        cliente: nombreCli,
        cuit: cuitCli,
        vendedor: invoiceVendedor,
        items: [],
        pagos: { ef: 0, db: 0, cr: 0, mp: 0, md: 0, cc: 0, ch: 0 },
        enPagos: false,
      };
      continue;
      }
    }

    if (!facActual) continue;

    // Algunos formatos de reporte Dragonfish imprimen el Vendedor en una línea aparte debajo del comprobante
    // (ej. "Vendedor: ROMINA G" o ["Vendedor", "01", "ROMINA G"]) antes de los artículos/pagos.
    if (!facActual.enPagos && facActual.items.length === 0 && /\b(VENDEDOR|VEND\.?)\b/i.test(txt)) {
      const vendCellIdx = fila.findIndex((c) => /^\s*(vendedor|vend\.?)\s*[:\-]?/i.test(String(c ?? '')));
      if (vendCellIdx !== -1) {
        let inlineSeller = sanitizeDragonfishSellerName(fila[vendCellIdx]);
        if (!inlineSeller) {
          for (let sc = vendCellIdx + 1; sc < fila.length; sc++) {
            const candidate = sanitizeDragonfishSellerName(fila[sc]);
            if (candidate) {
              inlineSeller = candidate;
              break;
            }
          }
        }
        if (inlineSeller) {
          detectedVendedorColumn = true;
          if (facActual.vendedor === vendedorFinal) detectedSellersCount++;
          const resolved = options.resolveSellerName
            ? options.resolveSellerName(inlineSeller)
            : inlineSeller;
          facActual.vendedor = String(resolved || inlineSeller).trim() || vendedorFinal;
          continue;
        }
      }
    }

    if (
      (txt.includes('VALOR') && txt.includes('RECIBIDO')) ||
      (cfg.acceptPercentRecHeader && txt.includes('% REC') && txt.includes('RECIBIDO'))
    ) {
      facActual.enPagos = true;
      continue;
    }

    if (facActual.enPagos) {
      // Ignoramos VUELTO porque el monto RECIBIDO en PESOS ya viene neto
      if (cfg.ignoreVueltoLines && txt.includes('VUELTO')) {
        skippedVueltoLines++;
        continue;
      }

      const esTotal = txt.includes('TOTALE');
      if (esTotal) continue;

      let monto = 0;
      for (let c = fila.length - 1; c >= 0; c--) {
        const n = parseArgentineNumber(fila[c]);
        if (n !== 0 && Math.abs(n) < 99000000) {
          monto = n;
          break;
        }
      }

      const bucket = classifySalesPaymentBucket(txt, cfg.paymentRules);

      if (bucket && monto !== 0) {
        if (bucket === 'cuentaCorriente') {
          facActual.pagos.cc += monto;
        } else if (bucket === 'cheque') {
          facActual.pagos.ch += monto;
        } else if (bucket === 'mercadoPago') {
          facActual.pagos.mp += monto;
        } else if (bucket === 'modo') {
          facActual.pagos.md += monto;
        } else if (bucket === 'efectivo') {
          facActual.pagos.ef += monto;
        } else if (bucket === 'debito') {
          facActual.pagos.db += monto;
        } else if (bucket === 'credito') {
          facActual.pagos.cr += monto;
        }
      } else if (!bucket && monto !== 0 && !txt.includes('OBSERV') && !txt.includes('REGISTRO')) {
        unrecognizedPaymentLines.push({
          lineNumber: i + 1,
          text: joinedClean.slice(0, 120),
          amount: monto,
        });
      }
    } else {
      const codStr = fila[colCod] !== undefined && fila[colCod] !== null ? String(fila[colCod]).trim() : '';
      const esBasura =
        txt.includes('TOTALE') ||
        txt.includes('REGISTROS') ||
        txt.includes('FECHA') ||
        txt.includes('COMPROBANTE') ||
        txt.includes('ARTICULO') ||
        txt.includes('ARTÍCULO') ||
        txt.includes('DESCRIPCION');

      if (codStr !== '' && !esBasura) {
        const descOriginal =
          fila[colDesc] !== undefined && fila[colDesc] !== null ? String(fila[colDesc]).trim() : 'Prenda';
        const dictHit = options.productDict?.get(codStr.toUpperCase());
        const desc = dictHit?.name ? dictHit.name : descOriginal;
        if (options.productDict && !dictHit && !unmappedMap.has(codStr.toUpperCase())) {
          unmappedMap.set(codStr.toUpperCase(), descOriginal);
        }

        let cant = parseArgentineNumber(fila[colCant]);
        const precioBruto = parseArgentineNumber(fila[colPrecio]);

        // Filas de aplicación de seña en el detalle de artículos (ej. "SEÑA | -100.000,00") no son prendas físicas
        if (/^SE[ÑN]A$/i.test(codStr) && precioBruto < 0) {
          continue;
        }

        let precio =
          colBruto !== -1 && cfg.useBrutoColumnForDiscount && cant !== 0
            ? Math.abs(precioBruto / cant)
            : precioBruto;

        if (precio > 9900000) precio = 0;
        if (Math.abs(cant) > 1000) cant = 1;

        if (cant > 0 || (cant < 0 && precio !== 0)) {
          facActual.items.push({ cod: codStr, desc, cant, precio });
        }
      }
    }
  }

  if (facActual) {
    const { enPagos: _ep, ...cleanFac } = facActual;
    facturas.push(cleanFac);
  }

  const rows: SalesGeneralRow[] = [];
  const newReceivables: SalesCuentaCorrienteRecord[] = [];
  const hoursMap: Record<string, string> = {};
  const totals = { ef: 0, db: 0, cr: 0, mp: 0, md: 0, cc: 0, ch: 0, total: 0, units: 0 };

  facturas.forEach((f, fIdx) => {
    if (f.hora) {
      hoursMap[f.comprobante] = f.hora;
    }

    const totPagosFac = f.pagos.ef + f.pagos.db + f.pagos.cr + f.pagos.mp + f.pagos.md + f.pagos.cc + f.pagos.ch;
    if (f.items.length === 0 && totPagosFac !== 0) {
      f.items.push({ cod: 'DEV', desc: 'DEVOLUCIÓN / SALDO A FAVOR', cant: 1, precio: 0 });
    }
    if (f.items.length === 0) return;

    if (f.pagos.cc > 0) {
      newReceivables.push({
        id: `cc-${options.batchId}-${fIdx}`,
        cuit: f.cuit || '-',
        cliente: f.cliente || 'Consumidor Final',
        fechaFactura: toSalesDisplayDate(f.dateIso),
        fechaFacturaIso: f.dateIso,
        comprobante: f.comprobante,
        origen: 'Salón',
        montoDeuda: Math.round(f.pagos.cc * 100) / 100,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    const subtotal = f.items.reduce((a, b) => a + b.cant * b.precio, 0);
    totals.ef += f.pagos.ef;
    totals.db += f.pagos.db;
    totals.cr += f.pagos.cr;
    totals.mp += f.pagos.mp;
    totals.md += f.pagos.md;
    totals.cc += f.pagos.cc;
    totals.ch += f.pagos.ch;
    totals.total += totPagosFac;

    f.items.forEach((item, iIdx) => {
      const prop = subtotal > 0 ? (item.cant * item.precio) / subtotal : subtotal === 0 ? 1 / f.items.length : 0;
      const paymentDateIso = f.pagos.cc > 0 ? '' : f.dateIso;

      const ef = Math.round(f.pagos.ef * prop * 100) / 100;
      const db = Math.round(f.pagos.db * prop * 100) / 100;
      const cr = Math.round(f.pagos.cr * prop * 100) / 100;
      const mp = Math.round(f.pagos.mp * prop * 100) / 100;
      const md = Math.round(f.pagos.md * prop * 100) / 100;
      const cc = Math.round(f.pagos.cc * prop * 100) / 100;
      const ch = Math.round(f.pagos.ch * prop * 100) / 100;
      const rowTotal = Math.round((ef + db + cr + mp + md + cc + ch) * 100) / 100;

      totals.units += item.cant;

      rows.push({
        id: `${options.batchId}-r-${fIdx}-${iIdx}`,
        batchId: options.batchId,
        dateIso: f.dateIso,
        fecha: toSalesDisplayDate(f.dateIso),
        local: localNorm,
        vendedor: f.vendedor || vendedorFinal,
        factura: f.comprobante,
        tipoCliente: 'Salón',
        cliente: f.cliente,
        codigo: item.cod,
        detalle: item.desc,
        cantidad: item.cant,
        precioUnitario: item.precio,
        efectivo: ef,
        debito: db,
        credito: cr,
        mercadoPago: mp,
        modo: md,
        cuentaCorriente: cc,
        cheque: ch,
        tipoEmpresa: '',
        paymentDateIso,
        fechaPago: paymentDateIso ? toSalesDisplayDate(paymentDateIso) : '',
        mesAnioPago: paymentDateIso ? formatSalesMesAnioPago(paymentDateIso) : '',
        mesAnio: formatSalesMesAnio(f.dateIso),
        dia: formatSalesDia(f.dateIso),
        total: rowTotal,
        hora: f.hora,
        horaGraf: extractHoraGraf(f.hora),
      });
    });
  });

  return {
    invoices: facturas,
    rows,
    newReceivables,
    hoursMap,
    totals,
    detectedBranches: Array.from(detectedBranchesSet),
    diagnostics: {
      detectedBrutoColumn,
      detectedVendedorColumn,
      detectedSellersCount,
      skippedVueltoLines,
      unrecognizedPaymentLines,
      unmappedProductCodes: Array.from(unmappedMap.entries()).map(([code, originalDesc]) => ({
        code,
        originalDesc,
      })),
    },
  };
};

const isStandaloneCreditNoteComprobante = (r: SalesGeneralRow): boolean => {
  const comp = String(r.factura || '').trim().toUpperCase();
  return comp.startsWith('NC') || comp.startsWith('N/C') || comp.startsWith('DEV');
};

const getLogicalUploadGroupKey = (batch: SalesBatchRecord): { uploadKey: string; chunkOrder: number } => {
  const idStr = String(batch.id || '').trim();
  const chunkMatch = idStr.match(/^((?:hist|pub|emp)(?:-(?:add|rep))?-\d+(?:-[a-z0-9]+)?)-c(\d+)$/i);
  if (chunkMatch) {
    return {
      uploadKey: chunkMatch[1].toLowerCase(),
      chunkOrder: parseInt(chunkMatch[2], 10) || 0,
    };
  }
  return { uploadKey: idStr || `batch-${batch.createdAt || ''}`, chunkOrder: 0 };
};

const roundMoney2 = (val: unknown): number => {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
};

const buildItemCoreSignature = (r: SalesGeneralRow): string => {
  const code = String(r.codigo || '').trim().toUpperCase();
  const det = String(r.detalle || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const qty = Math.round((Number(r.cantidad) || 0) * 1000) / 1000;
  const unit = roundMoney2(r.precioUnitario);
  return `${code}|${det}|${qty}|${unit}`;
};

const buildPaymentSignature = (r: SalesGeneralRow): string => {
  return [
    roundMoney2(r.efectivo),
    roundMoney2(r.debito),
    roundMoney2(r.credito),
    roundMoney2(r.mercadoPago),
    roundMoney2(r.modo),
    roundMoney2(r.cuentaCorriente),
    roundMoney2(r.cheque),
    roundMoney2(r.total),
  ].join('|');
};

const rowHasNonZeroPaymentOrTotal = (r: SalesGeneralRow): boolean => {
  return (
    Math.abs(roundMoney2(r.total)) > 0.009 ||
    Math.abs(roundMoney2(r.efectivo)) > 0.009 ||
    Math.abs(roundMoney2(r.debito)) > 0.009 ||
    Math.abs(roundMoney2(r.credito)) > 0.009 ||
    Math.abs(roundMoney2(r.mercadoPago)) > 0.009 ||
    Math.abs(roundMoney2(r.modo)) > 0.009 ||
    Math.abs(roundMoney2(r.cuentaCorriente)) > 0.009 ||
    Math.abs(roundMoney2(r.cheque)) > 0.009
  );
};

export interface DuplicateDaySummary {
  dayKey: string;
  dateIso: string;
  fechaDisplay: string;
  local: string;
  tipoCliente: string;
  duplicateInvoiceCount: number;
  totalInvoicesOnDay: number;
  extraCopyRowCount: number;
  extraCopyRowIds: string[];
  allRowIds: string[];
  uploadCount: number;
  reason: 'multiple_uploads' | 'repeated_closing_in_sheet';
}

export interface DuplicateClosingDetectionResult {
  duplicateComprobantes: Set<string>;
  duplicateCompositeKeys: Set<string>;
  duplicateBatchIds: Set<string>;
  duplicateRowIds: Set<string>;
  extraCopyRowIds: Set<string>;
  duplicateRowCount: number;
  duplicateCopyRowCount: number;
  duplicateDays: DuplicateDaySummary[];
}

// Detector de cierres / días duplicados:
// Nunca marca una factura por tener 2 artículos iguales dentro del mismo cierre.
// Detecta únicamente cuando las facturas de un mismo (local + fecha + canal) fueron cargadas
// 2 o más veces — ya sea en dos cargas/lotes distintos o pegando el cierre completo dos veces
// dentro de una misma planilla Excel (ordenada o sin ordenar).
export const findDuplicateInvoiceBatchIds = (
  batches: SalesBatchRecord[],
  ignoreCreditNotes = true
): DuplicateClosingDetectionResult => {
  const orderedBatches = [...batches].sort((a, b) => {
    const ga = getLogicalUploadGroupKey(a);
    const gb = getLogicalUploadGroupKey(b);
    if (ga.uploadKey === gb.uploadKey) {
      return ga.chunkOrder - gb.chunkOrder;
    }
    return String(a.createdAt || a.id || '').localeCompare(String(b.createdAt || b.id || ''));
  });

  interface RowEntry {
    row: SalesGeneralRow;
    batchId: string;
    uploadKey: string;
    comp: string;
    loc: string;
    fechaStr: string;
    fechaDisplay: string;
    tipo: string;
    legacyKey: string;
    streamSeq: number;
    itemSig: string;
    paySig: string;
    hasPay: boolean;
    isCreditNoteComp: boolean;
  }

  interface DayGroup {
    dayKey: string;
    dateIso: string;
    fechaDisplay: string;
    local: string;
    tipoCliente: string;
    entries: RowEntry[];
  }

  const streamCounters = new Map<string, number>();
  const dayMap = new Map<string, DayGroup>();

  orderedBatches.forEach((b) => {
    const { uploadKey } = getLogicalUploadGroupKey(b);
    (b.rows || []).forEach((r) => {
      const comp = String(r.factura || '').trim().toUpperCase().replace(/\s+/g, ' ');
      if (!comp || !comp.includes('-')) return;
      const isCreditNoteComp = isStandaloneCreditNoteComprobante(r);
      if (ignoreCreditNotes && isCreditNoteComp) return;

      const loc = normalizeSalesLocal(r.local);
      const rawDate = String(r.dateIso || r.fecha || '').trim();
      const fechaStr = parseFlexDateToIso(rawDate, rawDate);
      const fechaDisplay = String(r.fecha || '').trim() || toSalesDisplayDate(fechaStr);
      const tipo = String(r.tipoCliente || 'Salón').trim().toUpperCase();

      const streamKey = `${uploadKey}|${loc}|${fechaStr}|${tipo}`;
      const nextSeq = (streamCounters.get(streamKey) || 0) + 1;
      streamCounters.set(streamKey, nextSeq);

      const dayKey = `${loc}|${fechaStr}|${tipo}`;
      const legacyKey = `${loc}|${fechaStr}|${comp}`;

      if (!dayMap.has(dayKey)) {
        dayMap.set(dayKey, {
          dayKey,
          dateIso: fechaStr,
          fechaDisplay,
          local: loc,
          tipoCliente: tipo,
          entries: [],
        });
      }

      dayMap.get(dayKey)!.entries.push({
        row: r,
        batchId: b.id,
        uploadKey,
        comp,
        loc,
        fechaStr,
        fechaDisplay,
        tipo,
        legacyKey,
        streamSeq: nextSeq,
        itemSig: buildItemCoreSignature(r),
        paySig: buildPaymentSignature(r),
        hasPay: rowHasNonZeroPaymentOrTotal(r),
        isCreditNoteComp,
      });
    });
  });

  const duplicateComprobantes = new Set<string>();
  const duplicateCompositeKeys = new Set<string>();
  const duplicateBatchIds = new Set<string>();
  const duplicateRowIds = new Set<string>();
  const extraCopyRowIds = new Set<string>();
  const duplicateDays: DuplicateDaySummary[] = [];

  const registerDuplicateEntries = (
    comp: string,
    legacyKey: string,
    originalEntries: RowEntry[],
    extraEntries: RowEntry[],
    dayDupComps: Set<string>,
    dayExtraIds: Set<string>,
    dayAllIds: Set<string>
  ) => {
    if (extraEntries.length === 0) return;
    duplicateCompositeKeys.add(legacyKey);
    duplicateComprobantes.add(comp);
    dayDupComps.add(comp);
    originalEntries.forEach((e) => {
      duplicateRowIds.add(e.row.id);
      duplicateBatchIds.add(e.batchId);
      dayAllIds.add(e.row.id);
    });
    extraEntries.forEach((e) => {
      duplicateRowIds.add(e.row.id);
      extraCopyRowIds.add(e.row.id);
      duplicateBatchIds.add(e.batchId);
      dayExtraIds.add(e.row.id);
      dayAllIds.add(e.row.id);
    });
  };

  dayMap.forEach((day) => {
    const allCompsOnDay = new Set(day.entries.map((e) => e.comp));
    const totalInvoicesOnDay = allCompsOnDay.size;
    if (totalInvoicesOnDay === 0) return;

    // Agrupar todas las filas del día por carga lógica (uploadKey)
    const byUpload = new Map<string, RowEntry[]>();
    day.entries.forEach((entry) => {
      const list = byUpload.get(entry.uploadKey) || [];
      list.push(entry);
      byUpload.set(entry.uploadKey, list);
    });

    const uploadKeys = Array.from(byUpload.keys());
    const dayDupComps = new Set<string>();
    const dayExtraIds = new Set<string>();
    const dayAllIds = new Set<string>();
    let detectedReason: 'multiple_uploads' | 'repeated_closing_in_sheet' | null = null;

    // =========================================================================
    // CASO 1: Múltiples cargas / lotes distintos para el MISMO (local + fecha + canal)
    // (ej. apretaron ENVIAR 2 veces el mismo día, o un cierre en vivo también está en el Excel histórico)
    // =========================================================================
    if (uploadKeys.length > 1) {
      // Mapear comprobantes por upload
      const compMapByUpload = new Map<string, Map<string, RowEntry[]>>();
      uploadKeys.forEach((uk) => {
        const cMap = new Map<string, RowEntry[]>();
        (byUpload.get(uk) || []).forEach((e) => {
          const arr = cMap.get(e.comp) || [];
          arr.push(e);
          cMap.set(e.comp, arr);
        });
        compMapByUpload.set(uk, cMap);
      });

      // Comparamos cada upload posterior contra los anteriores para detectar comprobantes repetidos
      const seenCompOriginals = new Map<string, RowEntry[]>();
      const firstUploadMap = compMapByUpload.get(uploadKeys[0])!;
      firstUploadMap.forEach((rows, comp) => {
        seenCompOriginals.set(comp, rows);
      });

      for (let u = 1; u < uploadKeys.length; u++) {
        const uk = uploadKeys[u];
        const candCompMap = compMapByUpload.get(uk)!;
        const sharedPaidComps: string[] = [];
        const sharedAllComps: string[] = [];

        candCompMap.forEach((candRows, comp) => {
          const origRows = seenCompOriginals.get(comp);
          if (!origRows) return;
          sharedAllComps.push(comp);
          const origHasPay = origRows.some((e) => e.hasPay);
          const candHasPay = candRows.some((e) => e.hasPay);
          if (origHasPay && candHasPay) {
            sharedPaidComps.push(comp);
          }
        });

        // Un cierre duplicado entre dos cargas tiene:
        // - >= 2 comprobantes compartidos con pago (cierre entero o bloque del día duplicado), O
        // - 1 comprobante compartido con pago cuando esa carga solo tiene 1 comprobante (día de 1 sola venta subido 2 veces)
        const isDuplicatedUpload =
          sharedPaidComps.length >= 2 ||
          (sharedPaidComps.length === 1 &&
            (candCompMap.size === 1 || seenCompOriginals.size === 1));

        if (isDuplicatedUpload) {
          detectedReason = 'multiple_uploads';
          // Incluir TODOS los comprobantes repetidos en esta carga duplicada (incluidos cambios $0 y líneas negativas)
          sharedAllComps.forEach((comp) => {
            const origRows = seenCompOriginals.get(comp)!;
            const candRows = candCompMap.get(comp)!;
            registerDuplicateEntries(
              comp,
              origRows[0].legacyKey,
              origRows,
              candRows,
              dayDupComps,
              dayExtraIds,
              dayAllIds
            );
          });
        }

        // Registrar comprobantes nuevos de esta carga como originales para cargas posteriores
        candCompMap.forEach((rows, comp) => {
          if (!seenCompOriginals.has(comp)) {
            seenCompOriginals.set(comp, rows);
          }
        });
      }
    }

    // =========================================================================
    // CASO 2: Dentro de una MISMA carga lógica (ej. planilla Excel histórica donde pegaron
    // todas las facturas de un mismo día 2 veces — en dos bloques separados o ordenadas por factura)
    // REGLA ESTRICTA: Nunca marcar una factura individual por tener 2 artículos iguales.
    // Solo se marca si el DÍA entero (múltiples facturas del mismo local + fecha, o la única
    // factura de un día de 1 venta) repite sus pagos completos 2 o más veces.
    // =========================================================================
    uploadKeys.forEach((uk) => {
      const entriesInUpload = byUpload.get(uk) || [];
      if (entriesInUpload.length <= 1) return;

      const byComp = new Map<string, RowEntry[]>();
      entriesInUpload.forEach((e) => {
        const arr = byComp.get(e.comp) || [];
        arr.push(e);
        byComp.set(e.comp, arr);
      });

      const paidCompsInUpload = Array.from(byComp.values()).filter((rows) =>
        rows.some((r) => r.hasPay)
      ).length;

      interface CompIntraInfo {
        comp: string;
        rows: RowEntry[];
        blocks: RowEntry[][];
        paidBlocks: RowEntry[][];
        repeatedSamePayCount: number;
      }

      const compInfos: CompIntraInfo[] = [];

      byComp.forEach((rows, comp) => {
        // Dividir en bloques contiguos (separados por otras facturas del mismo día)
        const blocks: RowEntry[][] = [];
        let cur: RowEntry[] = [rows[0]];
        for (let i = 1; i < rows.length; i++) {
          if (rows[i].streamSeq === rows[i - 1].streamSeq + 1) {
            cur.push(rows[i]);
          } else {
            blocks.push(cur);
            cur = [rows[i]];
          }
        }
        blocks.push(cur);

        const paidBlocks = blocks.filter((b) => b.some((e) => e.hasPay));

        // Contar cuántas filas de pago con el MISMO paySig > 0 existen en esta factura
        // (cubre cierres duplicados que fueron ordenados por número de factura en Excel)
        const paySigCounts = new Map<string, number>();
        rows.forEach((e) => {
          if (!e.hasPay) return;
          paySigCounts.set(e.paySig, (paySigCounts.get(e.paySig) || 0) + 1);
        });
        let maxSamePaySig = 0;
        paySigCounts.forEach((cnt) => {
          if (cnt > maxSamePaySig) maxSamePaySig = cnt;
        });

        compInfos.push({
          comp,
          rows,
          blocks,
          paidBlocks,
          repeatedSamePayCount: maxSamePaySig,
        });
      });

      // ¿Cuántas facturas DISTINTAS de este día tienen su pago completo repetido 2+ veces?
      const invoicesWithRepeatedPayment = compInfos.filter(
        (ci) => ci.paidBlocks.length >= 2 || ci.repeatedSamePayCount >= 2
      );

      // Condición de DÍA DUPLICADO dentro de una misma planilla:
      // - Al menos 2 facturas distintas del mismo día repiten su pago completo, Y representan una
      //   porción real del cierre (>= 40% de las facturas pagas del día, o >= 3 facturas repetidas), O
      // - Día con exactamente 1 factura paga que fue pegada 2+ veces con el mismo pago completo
      //   (sin ser dos artículos distintos).
      const isDuplicatedDayInSheet =
        (invoicesWithRepeatedPayment.length >= 2 &&
          (invoicesWithRepeatedPayment.length >= 3 ||
            paidCompsInUpload === 0 ||
            invoicesWithRepeatedPayment.length / Math.max(1, paidCompsInUpload) >= 0.4)) ||
        (paidCompsInUpload === 1 &&
          invoicesWithRepeatedPayment.length === 1 &&
          invoicesWithRepeatedPayment[0].paidBlocks.length >= 2);

      if (!isDuplicatedDayInSheet) return;

      if (!detectedReason) detectedReason = 'repeated_closing_in_sheet';

      compInfos.forEach((ci) => {
        // Caso 2A: La factura aparece en 2+ bloques separados por otras facturas del mismo día
        // (cubre tanto facturas con pago como cambios $0 dentro del día duplicado)
        if (ci.blocks.length >= 2 && (ci.paidBlocks.length >= 2 || ci.paidBlocks.length === 0)) {
          const origBlock = ci.blocks[0];
          const extraBlocksRows = ci.blocks.slice(1).flat();
          registerDuplicateEntries(
            ci.comp,
            origBlock[0].legacyKey,
            origBlock,
            extraBlocksRows,
            dayDupComps,
            dayExtraIds,
            dayAllIds
          );
          return;
        }

        // Caso 2B: Día duplicado que fue ordenado por número de factura en Excel
        // (las copias de cada factura quedaron juntas en 1 solo bloque con pagos repetidos k veces)
        if (ci.repeatedSamePayCount >= 2) {
          const copyFactor = ci.repeatedSamePayCount;
          const byRowSig = new Map<string, RowEntry[]>();
          ci.rows.forEach((e) => {
            const sig = `${e.itemSig}|${e.paySig}`;
            const list = byRowSig.get(sig) || [];
            list.push(e);
            byRowSig.set(sig, list);
          });

          const origRows: RowEntry[] = [];
          const extraRows: RowEntry[] = [];
          byRowSig.forEach((group) => {
            if (group.length >= copyFactor) {
              const keepCount = Math.max(1, Math.floor(group.length / copyFactor));
              origRows.push(...group.slice(0, keepCount));
              extraRows.push(...group.slice(keepCount));
            } else {
              origRows.push(...group);
            }
          });

          if (extraRows.length > 0) {
            registerDuplicateEntries(
              ci.comp,
              ci.rows[0].legacyKey,
              origRows,
              extraRows,
              dayDupComps,
              dayExtraIds,
              dayAllIds
            );
          }
        }
      });
    });

    if (dayExtraIds.size > 0 && detectedReason) {
      duplicateDays.push({
        dayKey: day.dayKey,
        dateIso: day.dateIso,
        fechaDisplay: day.fechaDisplay,
        local: day.local,
        tipoCliente: day.tipoCliente,
        duplicateInvoiceCount: dayDupComps.size,
        totalInvoicesOnDay,
        extraCopyRowCount: dayExtraIds.size,
        extraCopyRowIds: Array.from(dayExtraIds),
        allRowIds: Array.from(dayAllIds),
        uploadCount: uploadKeys.length,
        reason: detectedReason,
      });
    }
  });

  // Ordenar días duplicados del más reciente al más antiguo
  duplicateDays.sort((a, b) => b.dateIso.localeCompare(a.dateIso) || a.local.localeCompare(b.local));

  return {
    duplicateComprobantes,
    duplicateCompositeKeys,
    duplicateBatchIds,
    duplicateRowIds,
    extraCopyRowIds,
    duplicateRowCount: duplicateRowIds.size,
    duplicateCopyRowCount: extraCopyRowIds.size,
    duplicateDays,
  };
};


