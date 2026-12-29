import { PriceListItem, PricingModuleConfig, SyncablePriceColumnKey } from '../types';

export interface SyncablePriceColumnMeta {
  key: SyncablePriceColumnKey;
  label: string;
  shortLabel: string;
  description: string;
}

export type SyncPriceColumnSource =
  | SyncablePriceColumnKey
  | Partial<PricingModuleConfig>
  | null
  | undefined;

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

/**
 * Resuelve la columna "Precio Lista" para una lista/rubro específico.
 * Si esa lista tiene su propia `syncPriceColumn` configurada en `config.sectorRules[sector]`,
 * la usa; de lo contrario hereda la columna general (`config.syncPriceColumn`).
 */
export function resolveSyncPriceColumnForSector(
  config?: Partial<PricingModuleConfig> | null,
  sector?: string | null
): SyncablePriceColumnKey {
  if (sector && config?.sectorRules) {
    const sectorOverride = config.sectorRules[sector]?.syncPriceColumn;
    if (isSyncablePriceColumn(sectorOverride)) {
      return sectorOverride;
    }
  }
  return resolveSyncPriceColumn(config);
}

/**
 * Resuelve la columna "Precio Lista" a partir de una fuente que puede ser:
 * - Una columna explícita (`SyncablePriceColumnKey`)
 * - Un objeto `PricingModuleConfig` (resolviendo por `sector` si se provee, o la general)
 */
export function resolveSyncPriceColumnFromSource(
  syncSource?: SyncPriceColumnSource,
  sector?: string | null
): SyncablePriceColumnKey {
  if (isSyncablePriceColumn(syncSource)) {
    return syncSource;
  }
  if (syncSource && typeof syncSource === 'object') {
    return resolveSyncPriceColumnForSector(syncSource, sector);
  }
  return DEFAULT_SYNC_PRICE_COLUMN;
}

/**
 * Resuelve la columna "Precio Lista" efectiva para un artículo concreto según su lista (`item.sector`).
 */
export function resolveSyncPriceColumnForItem(
  item?: Pick<PriceListItem, 'sector'> | null,
  syncSource?: SyncPriceColumnSource
): SyncablePriceColumnKey {
  return resolveSyncPriceColumnFromSource(syncSource, item?.sector);
}

/**
 * Devuelve cuántas listas/rubros tienen una columna "Precio Lista" propia configurada.
 */
export function countCustomSyncPriceSectors(
  config?: Partial<PricingModuleConfig> | null
): number {
  if (!config?.sectorRules) return 0;
  return Object.values(config.sectorRules).filter((rule) =>
    isSyncablePriceColumn(rule?.syncPriceColumn)
  ).length;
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
 * Indica si la columna configurada como Precio Lista ya está expresada SIN IVA.
 */
export function isSyncPriceColumnNetWithoutIva(
  colKey?: SyncablePriceColumnKey | null
): boolean {
  const col = isSyncablePriceColumn(colKey) ? colKey : DEFAULT_SYNC_PRICE_COLUMN;
  return col === 'empSinIva' || col === 'mayorSinIva';
}

/**
 * Obtiene el valor numérico de la columna configurada como precio sincronizado
 * para un artículo de la Lista de Precios (respetando la columna propia de su lista si se pasa `config`).
 */
export function getSyncedItemPrice(
  item: PriceListItem,
  syncSource: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): number {
  const col = resolveSyncPriceColumnForItem(item, syncSource);
  const rawVal = Number(item?.[col] ?? 0);
  if (Number.isFinite(rawVal) && rawVal > 0) {
    return Math.round(rawVal);
  }
  return 0;
}

/**
 * Resuelve el "Precio Lista" efectivo de un artículo de cualquiera de las listas
 * (Rubros 1-7, Maipú, Transnet, Liquidaciones o Listas personalizadas), respetando primero
 * la columna sincronizada configurada para esa lista y usando promoLista/lista/publico como respaldo si vale 0.
 */
export function getEffectivePrecioLista(
  item: PriceListItem,
  syncSource: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN
): number {
  const synced = getSyncedItemPrice(item, syncSource);
  if (synced > 0) return synced;
  const fallbacks = [
    item?.promoLista,
    item?.lista,
    item?.publico,
    item?.lista1,
    item?.empresa,
    item?.empSinIva,
    item?.mayorSinIva,
  ];
  for (const candidate of fallbacks) {
    const n = Number(candidate ?? 0);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  return 0;
}

/**
 * Calcula el precio unitario SIN IVA para Carga_Empresas a partir del Precio Lista
 * oficial de la Lista de Precios (respetando la columna propia de la lista del artículo)
 * y la condición de IVA seleccionada:
 * - Si la columna sincronizada ya es sin IVA (`empSinIva` / `mayorSinIva`), se usa directo sin volver a dividir por 1.21.
 * - Si la columna sincronizada incluye IVA (`lista`, `lista1`, `publico`, `empresa`), se desglosa el IVA usando el multiplicador activo (por defecto 1.21) para que el Subtotal c/ IVA coincida exactamente con el Precio Lista.
 */
export function resolveEmpresaInvoiceUnitPriceSinIva(
  item: PriceListItem,
  syncSource: SyncPriceColumnSource = DEFAULT_SYNC_PRICE_COLUMN,
  ivaMultiplier = 1.21
): { precioLista: number; precioSinIva: number; isNetSource: boolean; resolvedColumn: SyncablePriceColumnKey } {
  const resolvedColumn = resolveSyncPriceColumnForItem(item, syncSource);
  const precioLista = getEffectivePrecioLista(item, resolvedColumn);
  const isNetSource = isSyncPriceColumnNetWithoutIva(resolvedColumn);
  if (precioLista <= 0) {
    return { precioLista: 0, precioSinIva: 0, isNetSource, resolvedColumn };
  }
  if (isNetSource) {
    return {
      precioLista,
      precioSinIva: Math.round(precioLista * 100) / 100,
      isNetSource,
      resolvedColumn,
    };
  }
  const divisor = Number.isFinite(ivaMultiplier) && ivaMultiplier > 0 ? ivaMultiplier : 1.21;
  const precioSinIva = Math.round((precioLista / divisor) * 100) / 100;
  return { precioLista, precioSinIva, isNetSource, resolvedColumn };
}
