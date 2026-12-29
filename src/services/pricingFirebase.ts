import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, getFirebaseDb, recordAuditLog, saveSalesBaseProducto } from './firebase';
import {
  PriceListItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  PricingSupplier,
  SalesBaseProductoItem,
  SyncablePriceColumnKey,
} from '../types';
import {
  DEFAULT_PRICING_APPEARANCE,
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  isSyncablePriceColumn,
  resolveQuoteSheetHeader,
  resolveQuoteSizeMatricesConfig,
  resolveSyncPriceColumn,
  SyncPriceColumnSource,
} from '../utils/pricingEngine';
import { priceListItemToSalesBaseItem } from '../utils/salesHelpers';
import { sanitizeObjectEncoding } from '../utils/encodingUtils';
import { scheduleSafeLocalStorageWrite, subscribeShared } from '../utils/realtimeCache';

const PRICE_LIST_ITEMS_LS_KEY = 'pampero_price_list_items_v1';
const SALES_PRODUCT_BASE_LS_KEY = 'pampero_sales_product_base_v1';
const PRICE_SUPPLIERS_LS_KEY = 'pampero_price_suppliers_v1';
const PRICE_QUOTES_LS_KEY = 'pampero_price_quotes_v1';
const PRICING_CONFIG_LS_KEY = 'pampero_pricing_module_config_v1';

function readCachedPricingSyncSource(): SyncPriceColumnSource {
  try {
    const raw = localStorage.getItem(PRICING_CONFIG_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as Partial<PricingModuleConfig>;
      }
    }
  } catch {}
  return resolveSyncPriceColumn(null);
}

export async function syncPriceListItemsToSalesBase(
  changedItems: PriceListItem[],
  syncSource?: SyncPriceColumnSource
): Promise<void> {
  if (!Array.isArray(changedItems) || changedItems.length === 0) return;
  try {
    const activeSyncSource = syncSource ?? readCachedPricingSyncSource();
    let existing: SalesBaseProductoItem[] = [];
    try {
      const raw = localStorage.getItem(SALES_PRODUCT_BASE_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) existing = parsed;
      }
    } catch {}

    const mergedMap = new Map<string, SalesBaseProductoItem>();
    existing.forEach((bp) => {
      const code = String(bp.code || '').trim();
      if (code) mergedMap.set(code.toUpperCase(), bp);
    });

    changedItems.forEach((item) => {
      const mapped = priceListItemToSalesBaseItem(item, activeSyncSource);
      if (!mapped.code) return;
      const key = mapped.code.toUpperCase();
      const prev = mergedMap.get(key);
      mergedMap.set(key, {
        ...prev,
        ...mapped,
      });
    });

    await saveSalesBaseProducto(Array.from(mergedMap.values()));
  } catch (err) {
    console.warn('[SYNC PRECIOS -> BASE_PRODUCTO] Aviso:', err);
  }
}

export async function syncFullPriceListToSalesBase(
  priceListItems: PriceListItem[],
  currentBaseProducto: SalesBaseProductoItem[] = [],
  syncSource?: SyncPriceColumnSource
): Promise<{ success: boolean; syncedCount: number; totalCount: number; error?: string }> {
  const activeSyncSource = syncSource ?? readCachedPricingSyncSource();
  const mergedMap = new Map<string, SalesBaseProductoItem>();
  (currentBaseProducto || []).forEach((bp) => {
    const code = String(bp.code || '').trim();
    if (code) mergedMap.set(code.toUpperCase(), bp);
  });

  let syncedCount = 0;
  (priceListItems || []).forEach((item) => {
    const mapped = priceListItemToSalesBaseItem(item, activeSyncSource);
    if (!mapped.code) return;
    const key = mapped.code.toUpperCase();
    const prev = mergedMap.get(key);
    mergedMap.set(key, {
      ...prev,
      ...mapped,
    });
    syncedCount++;
  });

  const mergedList = Array.from(mergedMap.values());
  const res = await saveSalesBaseProducto(mergedList);
  return {
    success: res.success,
    syncedCount,
    totalCount: mergedList.length,
    error: res.error,
  };
}

// ==========================================
// 1. ARTÍCULOS DE LISTA DE PRECIOS (price_list_items)
// ==========================================

export function subscribeToPriceListItems(
  onUpdate: (items: PriceListItem[]) => void
): () => void {
  return subscribeShared<PriceListItem[]>(
    'firestore:price_list_items',
    (emit) => {
      try {
        const raw = localStorage.getItem(PRICE_LIST_ITEMS_LS_KEY);
        if (raw && raw.length <= 400_000) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            emit(parsed.map(sanitizeObjectEncoding));
          }
        }
      } catch {}

      const firestoreDb = db || getFirebaseDb();
      if (!firestoreDb) return () => {};

      try {
        return onSnapshot(
          collection(firestoreDb, 'price_list_items'),
          (snap) => {
            const list: PriceListItem[] = snap.docs
              .map((d) =>
                sanitizeObjectEncoding({
                  ...(d.data() as PriceListItem),
                  id: d.id,
                })
              )
              .sort((a, b) => (a.code || '').localeCompare(b.code || '', 'es', { numeric: true }));
            scheduleSafeLocalStorageWrite(PRICE_LIST_ITEMS_LS_KEY, list, 350_000, 1000);
            emit(list);
          },
          (err) => console.warn('[FIREBASE PRECIOS] PriceList listener notice:', err?.message || err)
        );
      } catch {
        return () => {};
      }
    },
    onUpdate
  );
}

export async function savePriceListItem(
  item: PriceListItem
): Promise<{ success: boolean; id: string; error?: string }> {
  const docId =
    item.id ||
    `PLI-${item.sector}-${(item.code || 'ITEM').replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}`;
  const payload: PriceListItem = sanitizeObjectEncoding({
    ...item,
    id: docId,
    updatedAt: new Date().toISOString(),
  });

  try {
    const local: PriceListItem[] = JSON.parse(
      localStorage.getItem(PRICE_LIST_ITEMS_LS_KEY) || '[]'
    );
    const updated = [payload, ...local.filter((i) => i.id !== docId)];
    localStorage.setItem(PRICE_LIST_ITEMS_LS_KEY, JSON.stringify(updated));
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) {
    return { success: true, id: docId };
  }

  try {
    const cleaned = JSON.parse(
      JSON.stringify(payload, (_k, v) => (v === undefined ? null : v))
    );
    await setDoc(doc(firestoreDb, 'price_list_items', docId), cleaned, { merge: true });
    recordAuditLog({
      module: 'Precios & Cotizador',
      action: item.id ? 'Editar Artículo de Precio' : 'Crear Artículo de Precio',
      details: `${payload.code || docId} · ${payload.name || 'Artículo'} (${payload.sector}) — Público: $${Math.round(Number(payload.publico || payload.lista || payload.costo || 0)).toLocaleString('es-AR')}.`,
      targetId: docId,
    }).catch(() => {});
    return { success: true, id: docId };
  } catch (err: any) {
    console.warn('[FIREBASE PRECIOS] Error guardando artículo:', err?.message || err);
    return { success: false, id: docId, error: err?.message || String(err) };
  }
}

export async function savePriceListItemsBatch(
  items: PriceListItem[],
  auditDetail?: string
): Promise<{ success: boolean; count: number; error?: string }> {
  if (!Array.isArray(items) || items.length === 0) {
    return { success: true, count: 0 };
  }
  const nowIso = new Date().toISOString();
  const normalized = items.map((it, idx) =>
    sanitizeObjectEncoding({
      ...it,
      id:
        it.id ||
        `PLI-${it.sector}-${(it.code || `R${idx}`).replace(/[^a-zA-Z0-9_-]/g, '_')}-${idx}`,
      updatedAt: nowIso,
    })
  );

  try {
    const local: PriceListItem[] = JSON.parse(
      localStorage.getItem(PRICE_LIST_ITEMS_LS_KEY) || '[]'
    );
    const map = new Map<string, PriceListItem>();
    local.forEach((x) => map.set(x.id, x));
    normalized.forEach((x) => map.set(x.id, x));
    localStorage.setItem(PRICE_LIST_ITEMS_LS_KEY, JSON.stringify(Array.from(map.values())));
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) {
    return { success: true, count: normalized.length };
  }

  try {
    const BATCH_SIZE = 400;
    const commits: Promise<void>[] = [];
    for (let i = 0; i < normalized.length; i += BATCH_SIZE) {
      const slice = normalized.slice(i, i + BATCH_SIZE);
      const wb = writeBatch(firestoreDb);
      slice.forEach((row) => {
        const cleaned = JSON.parse(
          JSON.stringify(row, (_k, v) => (v === undefined ? null : v))
        );
        wb.set(doc(firestoreDb, 'price_list_items', row.id), cleaned, { merge: true });
      });
      commits.push(wb.commit());
    }
    await Promise.all(commits);

    if (auditDetail) {
      recordAuditLog({
        module: 'Precios & Cotizador',
        action: 'Actualización en Lote',
        details: auditDetail,
      }).catch(() => {});
    }
    return { success: true, count: normalized.length };
  } catch (err: any) {
    console.warn('[FIREBASE PRECIOS] Error batch save:', err?.message || err);
    return { success: false, count: 0, error: err?.message || String(err) };
  }
}

export async function deletePriceListItem(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const local: PriceListItem[] = JSON.parse(
      localStorage.getItem(PRICE_LIST_ITEMS_LS_KEY) || '[]'
    );
    localStorage.setItem(
      PRICE_LIST_ITEMS_LS_KEY,
      JSON.stringify(local.filter((i) => i.id !== id))
    );
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return { success: true };

  try {
    await deleteDoc(doc(firestoreDb, 'price_list_items', id));
    recordAuditLog({
      module: 'Precios & Cotizador',
      action: 'Eliminar Artículo de Precio',
      details: `Artículo eliminado de lista de precios (ID: ${id}).`,
      targetId: id,
    }).catch(() => {});
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ==========================================
// 2. PROVEEDORES DE PRECIOS (price_suppliers)
// ==========================================

export function subscribeToPriceSuppliers(
  onUpdate: (suppliers: PricingSupplier[]) => void
): () => void {
  return subscribeShared<PricingSupplier[]>(
    'firestore:price_suppliers',
    (emit) => {
      try {
        const raw = localStorage.getItem(PRICE_SUPPLIERS_LS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            emit(parsed.map(sanitizeObjectEncoding));
          }
        }
      } catch {}

      const firestoreDb = db || getFirebaseDb();
      if (!firestoreDb) return () => {};

      try {
        return onSnapshot(
          collection(firestoreDb, 'price_suppliers'),
          (snap) => {
            const list: PricingSupplier[] = snap.docs
              .map((d) =>
                sanitizeObjectEncoding({
                  ...(d.data() as PricingSupplier),
                  id: d.id,
                })
              )
              .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
            scheduleSafeLocalStorageWrite(PRICE_SUPPLIERS_LS_KEY, list, 350_000, 800);
            emit(list);
          },
          (err) => console.warn('[FIREBASE PRECIOS] Suppliers listener notice:', err?.message || err)
        );
      } catch {
        return () => {};
      }
    },
    onUpdate
  );
}

export async function savePriceSupplier(
  supplier: PricingSupplier
): Promise<{ success: boolean; id: string; error?: string }> {
  const docId =
    supplier.id ||
    `SUP-${(supplier.name || 'PROV').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 20)}-${Date.now()}`;
  const payload: PricingSupplier = sanitizeObjectEncoding({
    ...supplier,
    id: docId,
    createdAt: supplier.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  try {
    const local: PricingSupplier[] = JSON.parse(
      localStorage.getItem(PRICE_SUPPLIERS_LS_KEY) || '[]'
    );
    const updated = [payload, ...local.filter((s) => s.id !== docId)].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'es')
    );
    localStorage.setItem(PRICE_SUPPLIERS_LS_KEY, JSON.stringify(updated));
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return { success: true, id: docId };

  try {
    const cleaned = JSON.parse(
      JSON.stringify(payload, (_k, v) => (v === undefined ? null : v))
    );
    await setDoc(doc(firestoreDb, 'price_suppliers', docId), cleaned, { merge: true });
    recordAuditLog({
      module: 'Precios & Cotizador',
      action: supplier.id ? 'Editar Proveedor' : 'Crear Proveedor',
      details: `Proveedor "${payload.name}" guardado.`,
      targetId: docId,
    }).catch(() => {});
    return { success: true, id: docId };
  } catch (err: any) {
    return { success: false, id: docId, error: err?.message || String(err) };
  }
}

export async function deletePriceSupplier(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const local: PricingSupplier[] = JSON.parse(
      localStorage.getItem(PRICE_SUPPLIERS_LS_KEY) || '[]'
    );
    localStorage.setItem(
      PRICE_SUPPLIERS_LS_KEY,
      JSON.stringify(local.filter((s) => s.id !== id))
    );
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return { success: true };

  try {
    await deleteDoc(doc(firestoreDb, 'price_suppliers', id));
    recordAuditLog({
      module: 'Precios & Cotizador',
      action: 'Eliminar Proveedor',
      details: `Proveedor de precios eliminado (ID: ${id}).`,
      targetId: id,
    }).catch(() => {});
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ==========================================
// 3. PRESUPUESTOS & COTIZACIONES (price_quotes)
// ==========================================

export function subscribeToPriceQuotes(
  onUpdate: (quotes: PriceQuoteRecord[]) => void
): () => void {
  return subscribeShared<PriceQuoteRecord[]>(
    'firestore:price_quotes',
    (emit) => {
      try {
        const raw = localStorage.getItem(PRICE_QUOTES_LS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            emit(parsed.map(sanitizeObjectEncoding));
          }
        }
      } catch {}

      const firestoreDb = db || getFirebaseDb();
      if (!firestoreDb) return () => {};

      try {
        return onSnapshot(
          collection(firestoreDb, 'price_quotes'),
          (snap) => {
            const list: PriceQuoteRecord[] = snap.docs
              .map((d) =>
                sanitizeObjectEncoding({
                  ...(d.data() as PriceQuoteRecord),
                  id: d.id,
                })
              )
              .sort((a, b) => (b.createdAt || b.dateIso || '').localeCompare(a.createdAt || a.dateIso || ''));
            scheduleSafeLocalStorageWrite(PRICE_QUOTES_LS_KEY, list, 350_000, 800);
            emit(list);
          },
          (err) => console.warn('[FIREBASE PRECIOS] Quotes listener notice:', err?.message || err)
        );
      } catch {
        return () => {};
      }
    },
    onUpdate
  );
}

export async function savePriceQuote(
  quote: PriceQuoteRecord
): Promise<{ success: boolean; id: string; error?: string }> {
  const docId = quote.id || `PQ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const payload: PriceQuoteRecord = sanitizeObjectEncoding({
    ...quote,
    id: docId,
    createdAt: quote.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  try {
    const local: PriceQuoteRecord[] = JSON.parse(
      localStorage.getItem(PRICE_QUOTES_LS_KEY) || '[]'
    );
    const updated = [payload, ...local.filter((q) => q.id !== docId)].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    localStorage.setItem(PRICE_QUOTES_LS_KEY, JSON.stringify(updated));
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return { success: true, id: docId };

  try {
    const cleaned = JSON.parse(
      JSON.stringify(payload, (_k, v) => (v === undefined ? null : v))
    );
    await setDoc(doc(firestoreDb, 'price_quotes', docId), cleaned, { merge: true });
    const auditAction =
      payload.status === 'pendiente_aprobacion'
        ? 'Solicitar Aprobación Presupuesto'
        : payload.status === 'aprobada'
          ? 'Aprobar Presupuesto'
          : payload.status === 'observada'
            ? 'Observar Presupuesto'
            : 'Guardar Presupuesto';
    recordAuditLog({
      module: 'Cotizador Empresarial',
      action: auditAction,
      details: `Presupuesto #${payload.quoteNumber} para ${payload.companyName || 'Cliente'} (${payload.totalUnits} u. · $${Math.round(payload.total).toLocaleString('es-AR')})${payload.approvalNotes ? ` · Control: ${payload.approvalNotes}` : ''}.`,
      targetId: docId,
    }).catch(() => {});
    return { success: true, id: docId };
  } catch (err: any) {
    return { success: false, id: docId, error: err?.message || String(err) };
  }
}

export async function deletePriceQuote(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const local: PriceQuoteRecord[] = JSON.parse(
      localStorage.getItem(PRICE_QUOTES_LS_KEY) || '[]'
    );
    localStorage.setItem(
      PRICE_QUOTES_LS_KEY,
      JSON.stringify(local.filter((q) => q.id !== id))
    );
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return { success: true };

  try {
    await deleteDoc(doc(firestoreDb, 'price_quotes', id));
    recordAuditLog({
      module: 'Cotizador Empresarial',
      action: 'Eliminar Presupuesto',
      details: `Presupuesto eliminado (ID: ${id}).`,
      targetId: id,
    }).catch(() => {});
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ==========================================
// 4. CONFIGURACIÓN & APARIENCIA MÓDULO PRECIOS
// ==========================================

export function mergePricingModuleConfig(
  raw?: Partial<PricingModuleConfig> | null
): PricingModuleConfig {
  const mergedRules: Record<string, typeof DEFAULT_SECTOR_RULES[keyof typeof DEFAULT_SECTOR_RULES]> = {
    ...DEFAULT_SECTOR_RULES,
  };
  if (raw?.sectorRules) {
    Object.keys(raw.sectorRules).forEach((k) => {
      const ruleVal = raw.sectorRules?.[k];
      if (ruleVal) {
        const mergedRule = {
          ...(DEFAULT_SECTOR_RULES[k] || {}),
          ...ruleVal,
        };
        if (mergedRule.syncPriceColumn !== undefined && !isSyncablePriceColumn(mergedRule.syncPriceColumn)) {
          delete mergedRule.syncPriceColumn;
        }
        mergedRules[k] = mergedRule;
      }
    });
  }
  const rawLabels = raw?.appearance?.tabLabels || {};
  const normalizedTabLabels: Record<string, string> = {
    ...DEFAULT_PRICING_APPEARANCE.tabLabels,
    ...rawLabels,
  };
  if (
    rawLabels.listas === '2. Listas de Precios' ||
    rawLabels.listas === '2. Listas de Precios (Consulta)'
  ) {
    normalizedTabLabels.listas = DEFAULT_PRICING_APPEARANCE.tabLabels.listas;
  }
  if (rawLabels.cotizador === '1. Cotizador & Presupuestos') {
    normalizedTabLabels.cotizador = DEFAULT_PRICING_APPEARANCE.tabLabels.cotizador;
  }
  return {
    ...DEFAULT_PRICING_MODULE_CONFIG,
    ...(raw || {}),
    sectorRules: mergedRules,
    sectorOrder: Array.isArray(raw?.sectorOrder) ? raw.sectorOrder : DEFAULT_PRICING_MODULE_CONFIG.sectorOrder,
    hiddenSectors: Array.isArray(raw?.hiddenSectors) ? raw.hiddenSectors : [],
    hiddenColumns: Array.isArray(raw?.hiddenColumns) ? raw.hiddenColumns : [],
    syncPriceColumn: resolveSyncPriceColumn(raw),
    quoteSizeMatrices: resolveQuoteSizeMatricesConfig(raw),
    quoteSheetHeader: resolveQuoteSheetHeader(raw),
    appearance: {
      ...DEFAULT_PRICING_APPEARANCE,
      ...(raw?.appearance || {}),
      tabLabels: normalizedTabLabels,
    },
  };
}

export function subscribeToPricingModuleConfig(
  onUpdate: (cfg: PricingModuleConfig) => void
): () => void {
  try {
    const raw = localStorage.getItem(PRICING_CONFIG_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        onUpdate(mergePricingModuleConfig(parsed));
      }
    }
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return () => {};

  try {
    return onSnapshot(
      doc(firestoreDb, 'store_config', 'pricing_module_config'),
      (snap) => {
        if (!snap.exists()) return;
        const merged = mergePricingModuleConfig(snap.data() as Partial<PricingModuleConfig>);
        try {
          localStorage.setItem(PRICING_CONFIG_LS_KEY, JSON.stringify(merged));
        } catch {}
        onUpdate(merged);
      },
      (err) => console.warn('[FIREBASE PRECIOS] Config listener notice:', err?.message || err)
    );
  } catch {
    return () => {};
  }
}

export async function savePricingModuleConfig(
  cfg: PricingModuleConfig
): Promise<{ success: boolean; error?: string }> {
  const payload = {
    ...cfg,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(PRICING_CONFIG_LS_KEY, JSON.stringify(payload));
  } catch {}

  const firestoreDb = db || getFirebaseDb();
  if (!firestoreDb) return { success: true };

  try {
    const cleaned = JSON.parse(
      JSON.stringify(payload, (_k, v) => (v === undefined ? null : v))
    );
    await setDoc(doc(firestoreDb, 'store_config', 'pricing_module_config'), cleaned, {
      merge: true,
    });
    recordAuditLog({
      module: 'Precios & Cotizador',
      action: 'Configuración de Precios',
      details: 'Se actualizó la configuración de sectores, columnas o apariencia del módulo Precios.',
    }).catch(() => {});
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}
