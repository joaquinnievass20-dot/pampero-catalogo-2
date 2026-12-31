import {
  PriceListColumnKey,
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
  SyncablePriceColumnKey,
} from '../types';
import {
  computeMaipuCosto,
  DEFAULT_SECTOR_RULES,
  recalculatePriceListItem,
  resolveSyncPriceColumnForSector,
} from './pricingEngine';
import { getColumnDefaultLabelWithSync } from './pricingSyncColumn';

export type InlineEditablePriceColumn =
  | 'code'
  | 'name'
  | 'sector'
  | 'supplier'
  | 'costo'
  | 'maipu_mts'
  | 'maipu_px_tela'
  | 'maipu_costura'
  | 'transnet_lt250'
  | 'transnet_gt250'
  | 'publico'
  | 'lista'
  | 'trabajo'
  | 'lista1'
  | 'empresa'
  | 'empSinIva'
  | 'mayorSinIva'
  | 'promo';

const PRICE_NUMBER_COLS = new Set<SyncablePriceColumnKey | 'trabajo'>([
  'publico',
  'lista',
  'trabajo',
  'lista1',
  'empresa',
  'empSinIva',
  'mayorSinIva',
]);

/**
 * Devuelve el título visible de una columna respetando renombres personalizados
 * guardados en config.columnLabels, con fallback limpio al título por defecto
 * (si se informa syncPriceColumn, la columna sincronizada toma "Precio Lista").
 */
export function resolvePriceColumnLabel(
  colKey: PriceListColumnKey,
  defaultLabel: string,
  columnLabels?: Partial<Record<PriceListColumnKey, string>>,
  syncPriceColumn?: SyncablePriceColumnKey
): string {
  const custom = columnLabels?.[colKey];
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim();
  }
  return getColumnDefaultLabelWithSync(colKey, defaultLabel, syncPriceColumn);
}

/**
 * Actualiza el diccionario de títulos personalizados de columnas.
 * Si el nuevo valor está vacío o coincide con el título por defecto, elimina el override.
 */
export function buildUpdatedColumnLabels(
  currentLabels: Partial<Record<PriceListColumnKey, string>> | undefined,
  colKey: PriceListColumnKey,
  rawLabel: string,
  defaultLabel: string
): Partial<Record<PriceListColumnKey, string>> {
  const next: Partial<Record<PriceListColumnKey, string>> = { ...(currentLabels || {}) };
  const cleaned = rawLabel.trim();
  if (!cleaned || cleaned.toLowerCase() === defaultLabel.trim().toLowerCase()) {
    delete next[colKey];
  } else {
    next[colKey] = cleaned;
  }
  return next;
}

/**
 * Parsea números ingresados inline en formato argentino o estándar:
 * ej. "$ 12.500", "12.500,50", "12500", "1,85", "US$ 14.5".
 */
export function parseInlineNumericInput(raw: string): number | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 0;
  // Quitar prefijos de moneda y espacios
  const stripped = trimmed.replace(/us\$|\$/gi, '').replace(/\s+/g, '');
  if (!stripped) return 0;

  let normalized = stripped;
  const hasComma = stripped.includes(',');
  const hasDot = stripped.includes('.');

  if (hasComma && hasDot) {
    // El último separador define decimales (ej: 12.500,50 vs 12,500.50)
    if (stripped.lastIndexOf(',') > stripped.lastIndexOf('.')) {
      normalized = stripped.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = stripped.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Coma como decimal (ej: 1,85 o 12500,50) salvo 3 dígitos exactos tipo 12,500
    const parts = stripped.split(',');
    if (parts.length === 2 && parts[1].length !== 3) {
      normalized = stripped.replace(',', '.');
    } else {
      normalized = stripped.replace(/,/g, '');
    }
  } else if (hasDot) {
    // En precios ARS, "12.500" o "1.250.000" usa punto como separador de miles
    const parts = stripped.split('.');
    const looksLikeThousands =
      parts.length > 2 ||
      (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3);
    if (looksLikeThousands) {
      normalized = stripped.replace(/\./g, '');
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export interface InlineCellEditResult {
  updatedItem: PriceListItem;
  changed: boolean;
  syncNeeded: boolean;
  error?: string;
}

/**
 * Aplica una edición inline sobre una celda de PriceListItem devolviendo el ítem
 * recalculado (si corresponde) y si requiere sincronizar Base_Producto en Ventas.
 */
export function isCostInputColumn(colKey: InlineEditablePriceColumn): boolean {
  return (
    colKey === 'costo' ||
    colKey === 'maipu_mts' ||
    colKey === 'maipu_px_tela' ||
    colKey === 'maipu_costura' ||
    colKey === 'transnet_lt250' ||
    colKey === 'transnet_gt250'
  );
}

export function isDerivedPriceColumn(colKey: InlineEditablePriceColumn): boolean {
  return PRICE_NUMBER_COLS.has(colKey as SyncablePriceColumnKey | 'trabajo');
}

export function applyInlineCellEdit(
  item: PriceListItem,
  colKey: InlineEditablePriceColumn,
  rawValue: string,
  config: PricingModuleConfig,
  options?: {
    isTransnetView?: boolean;
    updatedBy?: string;
    nowIso?: string;
    autoRecalcOnCostEdit?: boolean;
    lockSingleColumnOnPriceEdit?: boolean;
    clearLocksOnCostEdit?: boolean;
    lockDerivedColumnsInAutoMode?: boolean;
  }
): InlineCellEditResult {
  const nowIso = options?.nowIso || new Date().toISOString();
  const updatedBy = options?.updatedBy || item.updatedBy || 'Admin';
  const syncCol = resolveSyncPriceColumnForSector(config, item.sector);
  const isTransnet = Boolean(options?.isTransnetView || item.sector === 'TRANSNET');

  if (colKey === 'code') {
    const cleanCode = rawValue.trim().toUpperCase();
    if (!cleanCode) {
      return { updatedItem: item, changed: false, syncNeeded: false, error: 'El código no puede quedar vacío.' };
    }
    if (cleanCode === (item.code || '').trim().toUpperCase()) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    return {
      updatedItem: { ...item, code: cleanCode, updatedAt: nowIso, updatedBy },
      changed: true,
      syncNeeded: true,
    };
  }

  if (colKey === 'name') {
    const cleanName = rawValue.trim();
    if (!cleanName) {
      return { updatedItem: item, changed: false, syncNeeded: false, error: 'El nombre del artículo no puede quedar vacío.' };
    }
    if (cleanName === (item.name || '').trim()) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    return {
      updatedItem: { ...item, name: cleanName, updatedAt: nowIso, updatedBy },
      changed: true,
      syncNeeded: true,
    };
  }

  if (colKey === 'supplier') {
    const cleanSup = rawValue.trim();
    if (cleanSup === (item.supplierName || '').trim()) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    return {
      updatedItem: { ...item, supplierName: cleanSup || undefined, updatedAt: nowIso, updatedBy },
      changed: true,
      syncNeeded: false,
    };
  }

  if (colKey === 'sector') {
    const nextSector = rawValue.trim() as PriceSectorKey;
    if (!nextSector || nextSector === item.sector) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    const rule = config.sectorRules?.[nextSector] || DEFAULT_SECTOR_RULES[nextSector];
    const patched: PriceListItem = {
      ...item,
      sector: nextSector,
      sectorCode: rule?.sectorCode ?? item.sectorCode,
      ...(options?.clearLocksOnCostEdit ? { manualColumnLocks: undefined } : {}),
      updatedAt: nowIso,
      updatedBy,
    };
    const finalItem = patched.useAutoFormula ? recalculatePriceListItem(patched, config) : patched;
    return {
      updatedItem: finalItem,
      changed: true,
      syncNeeded: true,
    };
  }

  if (
    options?.lockDerivedColumnsInAutoMode &&
    isDerivedPriceColumn(colKey) &&
    item.useAutoFormula !== false
  ) {
    return {
      updatedItem: item,
      changed: false,
      syncNeeded: false,
      error: 'Solo se edita el Costo: las demás columnas se calculan automáticamente con las fórmulas del rubro.',
    };
  }

  const parsedNum = parseInlineNumericInput(rawValue);
  if (parsedNum === null) {
    return {
      updatedItem: item,
      changed: false,
      syncNeeded: false,
      error: 'Ingresá un valor numérico válido (mayor o igual a 0).',
    };
  }

  if (colKey === 'costo') {
    const shouldAutoRecalc = Boolean(item.useAutoFormula || options?.autoRecalcOnCostEdit);
    const shouldClearLocks = Boolean(options?.clearLocksOnCostEdit);
    if (isTransnet) {
      const nextUsd = Number(parsedNum.toFixed(2));
      if (nextUsd === Number(item.usdCost || 0) && !(shouldClearLocks && item.manualColumnLocks)) {
        return { updatedItem: item, changed: false, syncNeeded: false };
      }
      const basePatched: PriceListItem = {
        ...item,
        usdCost: nextUsd,
        useAutoFormula: shouldAutoRecalc,
        ...(shouldClearLocks ? { manualColumnLocks: undefined } : {}),
        costUpdatedAt: nowIso,
        updatedAt: nowIso,
        updatedBy,
      };
      const nextItem = shouldAutoRecalc ? recalculatePriceListItem(basePatched, config) : basePatched;
      return {
        updatedItem: nextItem,
        changed: true,
        syncNeeded: nextItem[syncCol] !== item[syncCol],
      };
    }
    const nextCosto = Math.round(parsedNum);
    if (nextCosto === Math.round(Number(item.costo || 0)) && !(shouldClearLocks && item.manualColumnLocks)) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    const patched: PriceListItem = {
      ...item,
      costo: nextCosto,
      useAutoFormula: shouldAutoRecalc,
      ...(shouldClearLocks ? { manualColumnLocks: undefined } : {}),
      costUpdatedAt: nowIso,
      updatedAt: nowIso,
      updatedBy,
    };
    const nextItem = shouldAutoRecalc ? recalculatePriceListItem(patched, config) : patched;
    return {
      updatedItem: nextItem,
      changed: true,
      syncNeeded: nextItem[syncCol] !== item[syncCol],
    };
  }

  if (colKey === 'maipu_mts' || colKey === 'maipu_px_tela' || colKey === 'maipu_costura') {
    const nextMeters = colKey === 'maipu_mts' ? Number(parsedNum.toFixed(2)) : Number(item.fabricMeters || 0);
    const nextPxTela = colKey === 'maipu_px_tela' ? Math.round(parsedNum) : Number(item.fabricPricePerMeter || 0);
    const nextSewing = colKey === 'maipu_costura' ? Math.round(parsedNum) : Number(item.sewingCost || 0);
    const shouldClearLocks = Boolean(options?.clearLocksOnCostEdit);
    if (
      ((colKey === 'maipu_mts' && nextMeters === Number(item.fabricMeters || 0)) ||
        (colKey === 'maipu_px_tela' && nextPxTela === Number(item.fabricPricePerMeter || 0)) ||
        (colKey === 'maipu_costura' && nextSewing === Number(item.sewingCost || 0))) &&
      !(shouldClearLocks && item.manualColumnLocks)
    ) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    const shouldAutoRecalc = Boolean(item.useAutoFormula || options?.autoRecalcOnCostEdit);
    const basePatched: PriceListItem = {
      ...item,
      fabricMeters: nextMeters,
      fabricPricePerMeter: nextPxTela,
      sewingCost: nextSewing,
      useAutoFormula: shouldAutoRecalc,
      ...(shouldClearLocks ? { manualColumnLocks: undefined } : {}),
      costUpdatedAt: nowIso,
      updatedAt: nowIso,
      updatedBy,
    };
    basePatched.costo = computeMaipuCosto(basePatched);
    const nextItem = shouldAutoRecalc ? recalculatePriceListItem(basePatched, config) : basePatched;
    return {
      updatedItem: nextItem,
      changed: true,
      syncNeeded: nextItem[syncCol] !== item[syncCol],
    };
  }

  if (colKey === 'transnet_lt250' || colKey === 'transnet_gt250') {
    const nextUsd = Number(parsedNum.toFixed(2));
    const field = colKey === 'transnet_lt250' ? 'usdLt250' : 'usdGt250';
    const shouldClearLocks = Boolean(options?.clearLocksOnCostEdit);
    if (nextUsd === Number(item[field] || 0) && !(shouldClearLocks && item.manualColumnLocks)) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    const nextItem = recalculatePriceListItem(
      {
        ...item,
        [field]: nextUsd,
        useAutoFormula: Boolean(item.useAutoFormula || options?.autoRecalcOnCostEdit),
        ...(shouldClearLocks ? { manualColumnLocks: undefined } : {}),
        costUpdatedAt: nowIso,
        updatedAt: nowIso,
        updatedBy,
      },
      config
    );
    return {
      updatedItem: nextItem,
      changed: true,
      syncNeeded: nextItem[syncCol] !== item[syncCol],
    };
  }

  if (colKey === 'promo') {
    const nextPromo = Math.round(parsedNum);
    if (nextPromo === Math.round(Number(item.promoLista || 0))) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    return {
      updatedItem: { ...item, promoLista: nextPromo, updatedAt: nowIso, updatedBy },
      changed: true,
      syncNeeded: false,
    };
  }

  if (PRICE_NUMBER_COLS.has(colKey as SyncablePriceColumnKey | 'trabajo')) {
    const priceKey = colKey as SyncablePriceColumnKey | 'trabajo';
    const nextPrice = Math.round(parsedNum);
    if (nextPrice === Math.round(Number(item[priceKey] || 0))) {
      return { updatedItem: item, changed: false, syncNeeded: false };
    }
    if (options?.lockSingleColumnOnPriceEdit && item.useAutoFormula) {
      // Bloquear únicamente esta columna para conservar el resto de las fórmulas automáticas activas
      const nextLocks = { ...(item.manualColumnLocks || {}), [priceKey]: true };
      const baseWithLock: PriceListItem = {
        ...item,
        [priceKey]: nextPrice,
        manualColumnLocks: nextLocks,
        updatedAt: nowIso,
        updatedBy,
      };
      const recalced = recalculatePriceListItem(baseWithLock, config);
      return {
        updatedItem: recalced,
        changed: true,
        syncNeeded: priceKey === syncCol || recalced[syncCol] !== item[syncCol],
      };
    }

    // Comportamiento clásico: al editar manualmente una celda de precio específica, desactivar fórmula automática
    const nextItem: PriceListItem = {
      ...item,
      [priceKey]: nextPrice,
      useAutoFormula: false,
      updatedAt: nowIso,
      updatedBy,
    };
    return {
      updatedItem: nextItem,
      changed: true,
      syncNeeded: priceKey === syncCol,
    };
  }

  return { updatedItem: item, changed: false, syncNeeded: false };
}
