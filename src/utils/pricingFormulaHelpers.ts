import {
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
} from '../types';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  normalizePriceCode,
  parseCostDateCell,
  parseSheetNumber,
  recalculatePriceListItem,
} from './pricingEngine';

export { parseCostDateCell };

export type CostStalenessTier =
  | 'sin_fecha'
  | 'fresh'      // <= 30 días (#C6EFCE)
  | 'ok'         // 31..60 días (#A9D18E)
  | 'warn'       // 61..90 días (#FFE699)
  | 'old'        // 91..120 días (#FDC38B)
  | 'critical';  // > 120 días (#FFCCCC)

export type CostStalenessFilterKey =
  | 'todos'
  | 'fresh'
  | 'gt30'
  | 'gt60'
  | 'gt90'
  | 'gt120'
  | 'sin_fecha';

export interface CostStalenessInfo {
  tier: CostStalenessTier;
  days: number | null;
  formattedDate: string;
  shortLabel: string;
  bgHex: string | null;
  textHex: string;
  borderHex: string;
}

export const DEFAULT_MONITORED_COST_SECTORS: PriceSectorKey[] = [
  '1-INDUSTRIA',
  '2-RURAL',
  '3-VTV',
  '4-NIÑOS',
  '5-CALZADO',
  '6-EPP',
  '7-ACCESORIOS',
  'MAIPU',
];

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Replica exactamente el semáforo de `aplicarFormatoCondicionalFechas()` de Google Sheets:
 * - Vacía: sin color
 * - <= 30 días: Verde claro (#C6EFCE)
 * - 31 a 60 días: Verde suave (#A9D18E)
 * - 61 a 90 días: Amarillo suave (#FFE699)
 * - 91 a 120 días: Naranja suave (#FDC38B)
 * - > 120 días: Rojo suave (#FFCCCC)
 */
export function getCostStalenessInfo(
  costUpdatedAt?: string | null,
  now: Date = new Date()
): CostStalenessInfo {
  if (!costUpdatedAt) {
    return {
      tier: 'sin_fecha',
      days: null,
      formattedDate: 'Sin fecha',
      shortLabel: 'Sin fecha',
      bgHex: null,
      textHex: '#6F6860',
      borderHex: '#DCD4C9',
    };
  }

  const parsed = new Date(costUpdatedAt);
  if (!Number.isFinite(parsed.getTime())) {
    return {
      tier: 'sin_fecha',
      days: null,
      formattedDate: 'Sin fecha',
      shortLabel: 'Sin fecha',
      bgHex: null,
      textHex: '#6F6860',
      borderHex: '#DCD4C9',
    };
  }

  const startOfNow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startOfDate = Date.UTC(
    parsed.getUTCFullYear(),
    parsed.getUTCMonth(),
    parsed.getUTCDate()
  );
  const days = Math.max(0, Math.floor((startOfNow - startOfDate) / DAY_MS));

  const dd = String(parsed.getUTCDate()).padStart(2, '0');
  const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getUTCFullYear();
  const formattedDate = `${dd}/${mm}/${yyyy}`;
  const shortLabel = days === 0 ? 'Hoy' : `${days}d`;

  if (days > 120) {
    return {
      tier: 'critical',
      days,
      formattedDate,
      shortLabel,
      bgHex: '#FFCCCC',
      textHex: '#7F1D1D',
      borderHex: '#F87171',
    };
  }
  if (days > 90) {
    return {
      tier: 'old',
      days,
      formattedDate,
      shortLabel,
      bgHex: '#FDC38B',
      textHex: '#7C2D12',
      borderHex: '#FB923C',
    };
  }
  if (days > 60) {
    return {
      tier: 'warn',
      days,
      formattedDate,
      shortLabel,
      bgHex: '#FFE699',
      textHex: '#713F12',
      borderHex: '#FACC15',
    };
  }
  if (days > 30) {
    return {
      tier: 'ok',
      days,
      formattedDate,
      shortLabel,
      bgHex: '#A9D18E',
      textHex: '#14532D',
      borderHex: '#4ADE80',
    };
  }
  return {
    tier: 'fresh',
    days,
    formattedDate,
    shortLabel,
    bgHex: '#C6EFCE',
    textHex: '#14532D',
    borderHex: '#86EFAC',
  };
}

export function matchesCostStalenessFilter(
  costUpdatedAt: string | undefined,
  filter: CostStalenessFilterKey,
  now: Date = new Date()
): boolean {
  if (filter === 'todos') return true;
  const info = getCostStalenessInfo(costUpdatedAt, now);
  if (filter === 'sin_fecha') return info.days === null;
  if (info.days === null) return false;
  if (filter === 'fresh') return info.days <= 30;
  if (filter === 'gt30') return info.days > 30;
  if (filter === 'gt60') return info.days > 60;
  if (filter === 'gt90') return info.days > 90;
  if (filter === 'gt120') return info.days > 120;
  return true;
}

export interface StalePriceSectorSummary {
  sector: PriceSectorKey;
  sectorLabel: string;
  staleCount: number;
  criticalCount: number; // > 120 días
  maxDays: number;
  thresholdDays: number;
}

export interface StalePriceAlertSettings {
  enabled: boolean;
  thresholdDays: number;
  monitoredSectors: PriceSectorKey[];
}

export function resolveStalePriceAlertSettings(
  config?: Partial<PricingModuleConfig> | null
): StalePriceAlertSettings {
  const enabled = config?.stalePriceAlertEnabled !== false;
  const rawDays = Number(config?.stalePriceAlertDays);
  const thresholdDays =
    Number.isFinite(rawDays) && rawDays >= 1 ? Math.round(rawDays) : 60;
  const monitoredSectors =
    Array.isArray(config?.stalePriceAlertSectors) && config!.stalePriceAlertSectors!.length > 0
      ? config!.stalePriceAlertSectors!
      : DEFAULT_MONITORED_COST_SECTORS;

  return { enabled, thresholdDays, monitoredSectors };
}

/**
 * Agrupa artículos activos con costo desactualizado (>= thresholdDays) por rubro
 * para disparar alertas en la campanita del Administrador.
 */
export function buildStalePriceSectorSummaries(
  priceItems: PriceListItem[],
  config?: Partial<PricingModuleConfig> | null,
  now: Date = new Date()
): StalePriceSectorSummary[] {
  const settings = resolveStalePriceAlertSettings(config);
  if (!settings.enabled || !Array.isArray(priceItems) || priceItems.length === 0) {
    return [];
  }

  const monitoredSet = new Set<string>(settings.monitoredSectors);
  const grouped = new Map<
    string,
    { sectorLabel: string; staleCount: number; criticalCount: number; maxDays: number }
  >();

  priceItems.forEach((item) => {
    if (!item || item.hidden) return;
    if (!monitoredSet.has(item.sector)) return;
    if (!item.costUpdatedAt) return;

    const info = getCostStalenessInfo(item.costUpdatedAt, now);
    if (info.days === null || info.days < settings.thresholdDays) return;

    const rule =
      config?.sectorRules?.[item.sector] ||
      DEFAULT_SECTOR_RULES[item.sector];
    const sectorLabel = rule?.shortLabel || item.sector;

    const entry = grouped.get(item.sector) || {
      sectorLabel,
      staleCount: 0,
      criticalCount: 0,
      maxDays: 0,
    };
    entry.staleCount += 1;
    if (info.days > 120) entry.criticalCount += 1;
    if (info.days > entry.maxDays) entry.maxDays = info.days;
    grouped.set(item.sector, entry);
  });

  return Array.from(grouped.entries())
    .map(([sector, data]) => ({
      sector,
      sectorLabel: data.sectorLabel,
      staleCount: data.staleCount,
      criticalCount: data.criticalCount,
      maxDays: data.maxDays,
      thresholdDays: settings.thresholdDays,
    }))
    .sort((a, b) => b.staleCount - a.staleCount || b.maxDays - a.maxDays);
}

// ============================================================================
// ACTUALIZADOR EXPRÉS DE COSTOS (2 COLUMNAS: CÓDIGO + COSTO NUEVO)
// ============================================================================

export interface ExpressCostMatchedRow {
  code: string;
  inputCosto: number;
  before: PriceListItem;
  after: PriceListItem;
  deltaArs: number;
  deltaPct: number | null;
}

export interface ExpressCostUnmatchedRow {
  code: string;
  inputCosto: number;
  rawLine: string;
}

export interface ExpressCostParseResult {
  matched: ExpressCostMatchedRow[];
  unmatched: ExpressCostUnmatchedRow[];
  ignoredRows: number;
}

/**
 * Parsea texto pegado (desde Excel / Google Sheets / CSV) con 2 columnas:
 * Código [TAB / ; / , / espacios] Costo Nuevo
 * y genera la vista previa recalculada con fórmulas activas + sello de costUpdatedAt.
 */
export function parseExpressCostText(
  rawText: string,
  priceItems: PriceListItem[],
  config: PricingModuleConfig = DEFAULT_PRICING_MODULE_CONFIG,
  options?: {
    sectorFilter?: 'TODOS' | PriceSectorKey;
    updatedBy?: string;
    nowIso?: string;
    forceAutoFormula?: boolean;
  }
): ExpressCostParseResult {
  const nowIso = options?.nowIso || new Date().toISOString();
  const updatedBy = options?.updatedBy || 'Admin';
  const forceAutoFormula = options?.forceAutoFormula !== false;
  const sectorFilter = options?.sectorFilter || 'TODOS';

  const byCode = new Map<string, PriceListItem[]>();
  priceItems.forEach((it) => {
    if (sectorFilter !== 'TODOS' && it.sector !== sectorFilter) return;
    const key = normalizePriceCode(it.code);
    if (!key) return;
    const arr = byCode.get(key) || [];
    arr.push(it);
    byCode.set(key, arr);
  });

  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const matched: ExpressCostMatchedRow[] = [];
  const unmatched: ExpressCostUnmatchedRow[] = [];
  let ignoredRows = 0;

  const seenUpdates = new Set<string>();

  for (const line of lines) {
    // Detectar separador: tab > punto y coma > coma > múltiples espacios
    let cols: string[];
    if (line.includes('\t')) {
      cols = line.split('\t').map((c) => c.trim());
    } else if (line.includes(';')) {
      cols = line.split(';').map((c) => c.trim());
    } else if (line.includes(',') && !/\$\s*[\d.]+,\d{1,2}$/.test(line)) {
      cols = line.split(',').map((c) => c.trim());
    } else {
      cols = line.split(/\s{2,}|\s+(?=\$?\d)/).map((c) => c.trim());
    }

    const nonEmptyCols = cols.filter(Boolean);
    if (nonEmptyCols.length < 2) {
      ignoredRows += 1;
      continue;
    }

    const codeCandidate = normalizePriceCode(nonEmptyCols[0]);
    if (
      !codeCandidate ||
      codeCandidate === 'CODIGO' ||
      codeCandidate === 'CÓDIGO' ||
      codeCandidate === 'SKU' ||
      codeCandidate === 'ARTICULO'
    ) {
      ignoredRows += 1;
      continue;
    }

    // Buscar el último valor numérico válido en la fila (soporta 2 cols "COD | COSTO" o 3 cols "COD | ARTICULO | COSTO")
    let parsedCost = 0;
    for (let i = nonEmptyCols.length - 1; i >= 1; i--) {
      const candidateNum = parseSheetNumber(nonEmptyCols[i]);
      if (candidateNum > 0) {
        parsedCost = candidateNum;
        break;
      }
    }

    if (parsedCost <= 0) {
      ignoredRows += 1;
      continue;
    }

    const targets = byCode.get(codeCandidate);
    if (!targets || targets.length === 0) {
      unmatched.push({ code: codeCandidate, inputCosto: parsedCost, rawLine: line });
      continue;
    }

    targets.forEach((before) => {
      if (seenUpdates.has(before.id)) return;
      seenUpdates.add(before.id);

      const isTransnet = before.sector === 'TRANSNET';
      const nextBase: PriceListItem = {
        ...before,
        ...(isTransnet
          ? { usdCost: Number(parsedCost.toFixed(2)) }
          : { costo: Math.round(parsedCost) }),
        useAutoFormula: forceAutoFormula ? true : before.useAutoFormula,
        ...(forceAutoFormula ? { manualColumnLocks: undefined } : {}),
        costUpdatedAt: nowIso,
        updatedAt: nowIso,
        updatedBy,
      };
      const after = recalculatePriceListItem(nextBase, config);
      const prevCosto = isTransnet ? Number(before.usdCost || 0) : Number(before.costo || 0);
      const nextCosto = isTransnet ? Number(after.usdCost || 0) : Number(after.costo || 0);
      const deltaArs = Math.round(nextCosto - prevCosto);
      const deltaPct =
        prevCosto > 0 ? Number((((nextCosto - prevCosto) / prevCosto) * 100).toFixed(1)) : null;

      matched.push({
        code: before.code,
        inputCosto: parsedCost,
        before,
        after,
        deltaArs,
        deltaPct,
      });
    });
  }

  return { matched, unmatched, ignoredRows };
}

export type InspectableFormulaColumnKey =
  | 'costo'
  | 'publico'
  | 'lista'
  | 'lista1'
  | 'empresa'
  | 'empSinIva'
  | 'mayorSinIva'
  | 'trabajo'
  | 'promo';

export interface PriceCellFormulaInfo {
  /** Fórmula corta para mostrar dentro de la celda (ej: "= Costo × 2.1") */
  shortFormula: string;
  /** Fórmula detallada con valores reales para la barra fx (ej: "Costo ($20.000) × 2.1 = $42.000") */
  detailedFormula: string;
  /** Etiqueta de origen ("Fórmula del rubro", "Excepción de artículo", "Manual (fijo)") */
  sourceLabel: string;
  /** true si el valor proviene de fórmula automática activa */
  isFormulaDriven: boolean;
  /** true si tiene excepción de multiplicador puntual o candado manual */
  isCustomOrLocked: boolean;
  /** Valor esperado según las fórmulas vigentes (para auditar desfasajes) */
  expectedValue?: number;
}

function fmtMult(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Number(val.toFixed(5));
  return String(rounded);
}

function fmtMoney(val: number): string {
  return `$${Math.round(Number(val || 0)).toLocaleString('es-AR')}`;
}

/**
 * Devuelve la fórmula exacta (corta y detallada con números) que genera cada celda
 * de un PriceListItem según la configuración de rubros y posibles excepciones del artículo.
 */
export function describePriceCellFormula(
  item: PriceListItem,
  colKey: InspectableFormulaColumnKey,
  config: PricingModuleConfig
): PriceCellFormulaInfo {
  const rule =
    config.sectorRules?.[item.sector] ||
    DEFAULT_SECTOR_RULES[item.sector] ||
    DEFAULT_SECTOR_RULES['1-INDUSTRIA'];
  const ov = item.formulaOverrides || {};
  const locks = item.manualColumnLocks || {};
  const recargo = Number(
    ov.lista1Recargo !== undefined
      ? ov.lista1Recargo
      : rule.lista1Recargo !== undefined
        ? rule.lista1Recargo
        : config.lista1Recargo ?? 0.08
  );
  const recargoPctLabel = `${Number((recargo * 100).toFixed(2))}%`;

  const computed = recalculatePriceListItem(
    { ...item, useAutoFormula: true, manualColumnLocks: undefined },
    config
  );

  // Columna COSTO (es dato de entrada salvo Maipú con tela/costura o Transnet en U$S)
  if (colKey === 'costo') {
    if (
      item.sector === 'MAIPU' &&
      Number(item.fabricMeters || 0) > 0 &&
      Number(item.fabricPricePerMeter || 0) > 0
    ) {
      const mts = Number(item.fabricMeters || 0);
      const px = Number(item.fabricPricePerMeter || 0);
      const sew = Number(item.sewingCost || 0);
      const extra = Number(item.talleresExtraCost ?? 650);
      return {
        shortFormula: `= (${fmtMoney(px)}/${mts}×1.03)+${fmtMoney(sew)}+${extra}`,
        detailedFormula: `Costo Taller = (${fmtMoney(px)} / ${mts} m × 1.03) + Costura ${fmtMoney(sew)} + Avíos ${fmtMoney(extra)} = ${fmtMoney(computed.costo)}`,
        sourceLabel: 'Fórmula Taller Maipú',
        isFormulaDriven: true,
        isCustomOrLocked: false,
        expectedValue: computed.costo,
      };
    }
    if (item.sector === 'TRANSNET' && Number(item.usdCost || 0) > 0) {
      const rate = Number(item.customUsdRate || config.usdRate || 1500);
      const kg = Number(item.kgPerUnit || 1);
      return {
        shortFormula: `= US$${item.usdCost} × ${rate} × ${kg}kg`,
        detailedFormula: `Costo ARS = US$${item.usdCost} × Dólar ${fmtMoney(rate)} × ${kg} kg = ${fmtMoney(computed.costo)}`,
        sourceLabel: 'Fórmula Transnet (U$S)',
        isFormulaDriven: true,
        isCustomOrLocked: Boolean(item.customUsdRate),
        expectedValue: computed.costo,
      };
    }
    return {
      shortFormula: 'Dato base (editable)',
      detailedFormula: `Costo base cargado manualmente: ${fmtMoney(item.costo)} (todas las demás columnas se calculan desde acá)`,
      sourceLabel: 'Costo base',
      isFormulaDriven: false,
      isCustomOrLocked: false,
      expectedValue: Math.round(Number(item.costo || 0)),
    };
  }

  // Modo Manual o celda bloqueada manualmente
  if (!item.useAutoFormula) {
    return {
      shortFormula: 'Manual (fijo)',
      detailedFormula: `Modo Manual activo en ${item.code}. Activá "Auto" o hacé clic en "Recalcular desde Costos" para aplicar la fórmula del rubro (${rule.shortLabel}).`,
      sourceLabel: 'Manual (fijo)',
      isFormulaDriven: false,
      isCustomOrLocked: true,
      expectedValue:
        colKey === 'promo'
          ? computed.promoLista
          : Number(computed[colKey as keyof PriceListItem] || 0),
    };
  }

  if (colKey !== 'promo' && locks[colKey as keyof typeof locks]) {
    return {
      shortFormula: 'Fijado manual',
      detailedFormula: `Celda con valor fijo viejo (${fmtMoney(Number(item[colKey] || 0))}). Fórmula del rubro daría ${fmtMoney(Number(computed[colKey] || 0))}. Editá el Costo o usá "Recalcular desde Costos" para normalizarla.`,
      sourceLabel: 'Candado manual',
      isFormulaDriven: false,
      isCustomOrLocked: true,
      expectedValue: Number(computed[colKey] || 0),
    };
  }

  // TRANSNET
  if (item.sector === 'TRANSNET') {
    const rate = Number(item.customUsdRate || config.usdRate || 1500);
    const kg = Number(item.kgPerUnit || 1);
    const usdCost = Number(item.usdCost || 0);
    const hasBrackets = Number(item.usdLt250 || 0) > 0 || Number(item.usdGt250 || 0) > 0;

    if (usdCost > 0 && !hasBrackets) {
      if (colKey === 'publico' || colKey === 'empSinIva') {
        return {
          shortFormula: `= US$${usdCost} × ${rate} × ${kg}`,
          detailedFormula: `Neto ARS = US$${usdCost} × ${fmtMoney(rate)} × ${kg} kg = ${fmtMoney(computed[colKey])}`,
          sourceLabel: 'Fórmula Transnet',
          isFormulaDriven: true,
          isCustomOrLocked: false,
          expectedValue: computed[colKey],
        };
      }
      if (colKey === 'lista' || colKey === 'empresa') {
        return {
          shortFormula: '= Neto × 1.21',
          detailedFormula: `Con IVA = Neto (${fmtMoney(computed.empSinIva)}) × 1.21 = ${fmtMoney(computed[colKey])}`,
          sourceLabel: 'Fórmula Transnet',
          isFormulaDriven: true,
          isCustomOrLocked: false,
          expectedValue: computed[colKey],
        };
      }
      if (colKey === 'lista1') {
        return {
          shortFormula: `= Lista × ${fmtMult(1 + (recargo || 0.1))}`,
          detailedFormula: `Lista 1 (Cheque) = Lista (${fmtMoney(computed.lista)}) × (1 + ${Number(((recargo || 0.1) * 100).toFixed(1))}%) = ${fmtMoney(computed.lista1)}`,
          sourceLabel: 'Fórmula Transnet',
          isFormulaDriven: true,
          isCustomOrLocked: false,
          expectedValue: computed.lista1,
        };
      }
      if (colKey === 'mayorSinIva') {
        return {
          shortFormula: '= Neto × 0.92',
          detailedFormula: `Mayor s/IVA = Neto (${fmtMoney(computed.empSinIva)}) × 0.92 = ${fmtMoney(computed.mayorSinIva)}`,
          sourceLabel: 'Fórmula Transnet',
          isFormulaDriven: true,
          isCustomOrLocked: false,
          expectedValue: computed.mayorSinIva,
        };
      }
    }
  }

  // Costo efectivo (con recargo opcional de talle especial)
  const effectiveCosto = computed.costo;
  const costSurchargePct = Number(ov.costSurchargePct || 0);
  const formulaBaseCosto =
    costSurchargePct !== 0 ? effectiveCosto * (1 + costSurchargePct / 100) : effectiveCosto;
  const costoTag = costSurchargePct !== 0 ? `(Costo+${costSurchargePct}%)` : 'Costo';
  const costoValText =
    costSurchargePct !== 0
      ? `${fmtMoney(effectiveCosto)} × ${fmtMult(1 + costSurchargePct / 100)}`
      : fmtMoney(effectiveCosto);

  const effPublicoMult = Number(ov.publicoMult ?? rule.publicoMult);
  const effListaMult = Number(ov.listaMult ?? rule.listaMult);
  const effEmpSinIvaMult = Number(ov.empSinIvaMult ?? rule.empSinIvaMult);
  const effMayorSinIvaMult = Number(ov.mayorSinIvaMult ?? rule.mayorSinIvaMult);
  const effEmpresaMult = Number(ov.empresaMult ?? rule.empresaMult);
  const effTrabajoMult =
    ov.trabajoMult !== undefined ? Number(ov.trabajoMult) : Number(rule.trabajoMult || 0);

  if (colKey === 'publico') {
    const isCustom = ov.publicoMult !== undefined || costSurchargePct !== 0;
    return {
      shortFormula: `= ${costoTag} × ${fmtMult(effPublicoMult)}${isCustom ? '*' : ''}`,
      detailedFormula: `Público = ${costoTag} (${costoValText}) × ${fmtMult(effPublicoMult)} = ${fmtMoney(computed.publico)}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.publico,
    };
  }

  if (colKey === 'lista') {
    const isCustom = ov.listaMult !== undefined || costSurchargePct !== 0;
    if (rule.listaMode === 'publico_mult' || (rule.isLiquidacion && rule.listaMode !== 'costo_mult')) {
      return {
        shortFormula: `= Púb × ${fmtMult(effListaMult)}${isCustom ? '*' : ''}`,
        detailedFormula: `Lista = Público (${fmtMoney(computed.publico)}) × ${fmtMult(effListaMult)} = ${fmtMoney(computed.lista)}`,
        sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
        isFormulaDriven: true,
        isCustomOrLocked: isCustom,
        expectedValue: computed.lista,
      };
    }
    return {
      shortFormula: `= ${costoTag} × ${fmtMult(effListaMult)}${isCustom ? '*' : ''}`,
      detailedFormula: `Lista = ${costoTag} (${costoValText}) × ${fmtMult(effListaMult)} = ${fmtMoney(computed.lista)}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.lista,
    };
  }

  if (colKey === 'lista1') {
    const isCustom = ov.lista1Recargo !== undefined;
    if (recargo === 0) {
      return {
        shortFormula: '= Lista (+0%)',
        detailedFormula: `Lista 1 = Lista (${fmtMoney(computed.lista)}) · recargo 0% en ${rule.shortLabel} = ${fmtMoney(computed.lista1)}`,
        sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
        isFormulaDriven: true,
        isCustomOrLocked: isCustom,
        expectedValue: computed.lista1,
      };
    }
    return {
      shortFormula: `= Lista + ${recargoPctLabel}${isCustom ? '*' : ''}`,
      detailedFormula: `Lista 1 = Lista (${fmtMoney(computed.lista)}) × (1 + ${recargoPctLabel}) = ${fmtMoney(computed.lista1)}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.lista1,
    };
  }

  if (colKey === 'empresa') {
    const isCustom = ov.empresaMult !== undefined || costSurchargePct !== 0;
    return {
      shortFormula: `= ${costoTag} × ${fmtMult(effEmpresaMult)}${isCustom ? '*' : ''}`,
      detailedFormula: `Empresa c/IVA = ${costoTag} (${costoValText}) × ${fmtMult(effEmpresaMult)} = ${fmtMoney(computed.empresa)}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.empresa,
    };
  }

  if (colKey === 'empSinIva') {
    const isCustom = ov.empSinIvaMult !== undefined || costSurchargePct !== 0;
    return {
      shortFormula: `= ${costoTag} × ${fmtMult(effEmpSinIvaMult)}${isCustom ? '*' : ''}`,
      detailedFormula: `Emp s/IVA = ${costoTag} (${costoValText}) × ${fmtMult(effEmpSinIvaMult)} = ${fmtMoney(computed.empSinIva)}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.empSinIva,
    };
  }

  if (colKey === 'mayorSinIva') {
    const isCustom = ov.mayorSinIvaMult !== undefined || costSurchargePct !== 0;
    return {
      shortFormula: `= ${costoTag} × ${fmtMult(effMayorSinIvaMult)}${isCustom ? '*' : ''}`,
      detailedFormula: `Mayor s/IVA = ${costoTag} (${costoValText}) × ${fmtMult(effMayorSinIvaMult)} = ${fmtMoney(computed.mayorSinIva)}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.mayorSinIva,
    };
  }

  if (colKey === 'trabajo') {
    const isCustom = ov.trabajoMult !== undefined || costSurchargePct !== 0;
    if (effTrabajoMult <= 0) {
      return {
        shortFormula: 'No aplica',
        detailedFormula: `La columna Trabajo no tiene multiplicador configurado en ${rule.shortLabel}.`,
        sourceLabel: `Fórmula ${rule.shortLabel}`,
        isFormulaDriven: false,
        isCustomOrLocked: false,
      };
    }
    return {
      shortFormula: `= ${costoTag} × ${fmtMult(effTrabajoMult)}${isCustom ? '*' : ''}`,
      detailedFormula: `Trabajo = ${costoTag} (${costoValText}) × ${fmtMult(effTrabajoMult)} = ${fmtMoney(computed.trabajo || Math.round(formulaBaseCosto * effTrabajoMult))}`,
      sourceLabel: isCustom ? 'Excepción de artículo' : `Fórmula ${rule.shortLabel}`,
      isFormulaDriven: true,
      isCustomOrLocked: isCustom,
      expectedValue: computed.trabajo,
    };
  }

  // Promo (liquidaciones)
  const discountPct = Number(item.discountPct ?? rule.defaultDiscountPct ?? 30);
  return {
    shortFormula: `= Lista − ${discountPct}%`,
    detailedFormula: `Promo Liquidación = Lista (${fmtMoney(computed.lista)}) × (1 − ${discountPct}%) = ${fmtMoney(computed.promoLista || Math.round(computed.lista * (1 - discountPct / 100)))}`,
    sourceLabel: `Liquidación ${rule.shortLabel}`,
    isFormulaDriven: true,
    isCustomOrLocked: false,
    expectedValue: computed.promoLista,
  };
}

export interface SectorFormulaSimulationRow {
  colKey: InspectableFormulaColumnKey;
  label: string;
  shortFormula: string;
  detailedFormula: string;
  value: number;
}

/**
 * Simula todas las columnas derivadas para un rubro dado a partir de un Costo de prueba
 * (o U$S en Transnet), devolviendo cada fórmula legible y su resultado exacto.
 */
export function buildSectorFormulaSimulation(
  sector: PriceSectorKey,
  sampleCosto: number,
  config: PricingModuleConfig
): SectorFormulaSimulationRow[] {
  const rule =
    config.sectorRules?.[sector] ||
    DEFAULT_SECTOR_RULES[sector] ||
    DEFAULT_SECTOR_RULES['1-INDUSTRIA'];

  const sampleItem: PriceListItem = recalculatePriceListItem(
    {
      id: 'SIM-SAMPLE',
      code: 'EJEMPLO',
      name: 'Artículo de Prueba',
      sector,
      sectorCode: rule.sectorCode,
      costo: sector === 'TRANSNET' ? 0 : Math.max(0, Math.round(sampleCosto)),
      usdCost: sector === 'TRANSNET' ? Math.max(0, sampleCosto) : undefined,
      kgPerUnit: sector === 'TRANSNET' ? 1 : undefined,
      publico: 0,
      lista: 0,
      lista1: 0,
      empresa: 0,
      empSinIva: 0,
      mayorSinIva: 0,
      discountPct: rule.isLiquidacion ? rule.defaultDiscountPct ?? 30 : undefined,
      useAutoFormula: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    config
  );

  const cols: Array<{ key: InspectableFormulaColumnKey; label: string; value: number }> = [
    { key: 'publico', label: 'Público', value: sampleItem.publico },
    { key: 'lista', label: 'Lista', value: sampleItem.lista },
    { key: 'lista1', label: 'Lista 1', value: sampleItem.lista1 },
    { key: 'empresa', label: 'Empresa c/IVA', value: sampleItem.empresa },
    { key: 'empSinIva', label: 'Emp s/IVA', value: sampleItem.empSinIva },
    { key: 'mayorSinIva', label: 'Mayor s/IVA', value: sampleItem.mayorSinIva },
  ];

  if (Number(rule.trabajoMult || 0) > 0) {
    cols.push({ key: 'trabajo', label: 'Trabajo', value: sampleItem.trabajo || 0 });
  }
  if (rule.isLiquidacion) {
    cols.push({ key: 'promo', label: 'Promo Liq.', value: sampleItem.promoLista || 0 });
  }

  return cols.map((c) => {
    const desc = describePriceCellFormula(sampleItem, c.key, config);
    return {
      colKey: c.key,
      label: c.label,
      shortFormula: desc.shortFormula,
      detailedFormula: desc.detailedFormula,
      value: c.value,
    };
  });
}
