import { PriceListItem, PricingModuleConfig, SyncablePriceColumnKey } from '../types';

export interface SyncablePriceColumnMeta {
  key: SyncablePriceColumnKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const DEFAULT_SYNC_PRICE_COLUMN: SyncablePriceColumnKey = 'lista';

export const SYNCABLE_PRICE_COLUMNS: SyncablePriceColumnMeta[] = [
  {
    key: 'publico',
    label: 'Público',
    shortLabel: 'Público',
    description: 'Precio de mostrador / contado público',
  },
  {
    key: 'lista',
    label: 'Lista',
    shortLabel: 'Lista',
    description: 'Precio de lista estándar con recargo habitual',
  },
  {
    key: 'lista1',
    label: 'Lista 1 (+8%)',
    shortLabel: 'Lista 1',
    description: 'Precio de lista con recargo Lista 1 (+8%)',
  },
  {
    key: 'empresa',
    label: 'Empresa',
    shortLabel: 'Empresa',
    description: 'Precio corporativo Empresa con IVA incluido',
  },
  {
    key: 'empSinIva',
    label: 'Emp s/IVA',
    shortLabel: 'Emp s/IVA',
    description: 'Precio corporativo Empresa neto sin IVA',
  },
  {
    key: 'mayorSinIva',
    label: 'Mayor s/IVA',
    shortLabel: 'Mayor s/IVA',
    description: 'Precio mayorista neto sin IVA',
  },
];

const VALID_SYNC_COLUMNS = new Set<SyncablePriceColumnKey>(
  SYNCABLE_PRICE_COLUMNS.map((c) => c.key)
);

export function isSyncablePriceColumn(key: unknown): key is SyncablePriceColumnKey {
  return typeof key === 'string' && VALID_SYNC_COLUMNS.has(key as SyncablePriceColumnKey);
}

export function resolveSyncPriceColumn(
  config?: Partial<PricingModuleConfig> | null
): SyncablePriceColumnKey {
  const raw = config?.syncPriceColumn;
  return isSyncablePriceColumn(raw) ? raw : DEFAULT_SYNC_PRICE_COLUMN;
}

export function getSyncPriceColumnMeta(
  colKey?: SyncablePriceColumnKey | null
): SyncablePriceColumnMeta {
  const resolved = isSyncablePriceColumn(colKey) ? colKey : DEFAULT_SYNC_PRICE_COLUMN;
  return (
    SYNCABLE_PRICE_COLUMNS.find((c) => c.key === resolved) ||
    SYNCABLE_PRICE_COLUMNS[1]
  );
}

export const SYNCED_PRICE_COLUMN_CANONICAL_LABEL = 'Precio Lista';

export function getColumnDefaultLabelWithSync(
  colKey: string,
  baseDefaultLabel: string,
  syncColumn?: SyncablePriceColumnKey | null
): string {
  if (!syncColumn || !isSyncablePriceColumn(syncColumn)) {
    return baseDefaultLabel;
  }
  if (colKey === syncColumn) {
    return SYNCED_PRICE_COLUMN_CANONICAL_LABEL;
  }
  if (colKey === 'lista' && syncColumn !== 'lista') {
    return 'Lista Base';
  }
  return baseDefaultLabel;
}

/**
 * Obtiene el valor numérico de la columna configurada como precio sincronizado
 * para un artículo de la Lista de Precios.
 */
export function getSyncedItemPrice(
  item: PriceListItem,
  syncColumn: SyncablePriceColumnKey = DEFAULT_SYNC_PRICE_COLUMN
): number {
  const col = isSyncablePriceColumn(syncColumn) ? syncColumn : DEFAULT_SYNC_PRICE_COLUMN;
  const rawVal = Number(item?.[col] ?? 0);
  if (Number.isFinite(rawVal) && rawVal > 0) {
    return Math.round(rawVal);
  }
  return 0;
}
