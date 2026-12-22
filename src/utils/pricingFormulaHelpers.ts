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
