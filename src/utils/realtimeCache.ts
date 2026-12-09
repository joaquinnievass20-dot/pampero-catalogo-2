/**
 * Utilidades de rendimiento y caché en memoria para suscripciones de Firestore
 * y escritura segura en localStorage sin bloquear el hilo principal ni exceder los 5 MB.
 */

interface SharedChannel<T> {
  listeners: Set<(data: T) => void>;
  hasValue: boolean;
  lastValue: T | undefined;
  unsubscribeSource: (() => void) | null;
  teardownTimer: ReturnType<typeof setTimeout> | null;
}

const sharedChannels = new Map<string, SharedChannel<any>>();

/**
 * Comparte UNA única suscripción de Firestore entre múltiples componentes montados
 * simultáneamente. Entrega al instante el último snapshot en memoria y mantiene
 * la conexión viva brevemente al cambiar de pantalla para evitar redescargas.
 */
export function subscribeShared<T>(
  channelKey: string,
  startSource: (emit: (data: T) => void) => () => void,
  onUpdate: (data: T) => void,
  graceMs = 4000
): () => void {
  let channel = sharedChannels.get(channelKey) as SharedChannel<T> | undefined;
  if (!channel) {
    channel = {
      listeners: new Set(),
      hasValue: false,
      lastValue: undefined,
      unsubscribeSource: null,
      teardownTimer: null,
    };
    sharedChannels.set(channelKey, channel);
  }

  if (channel.teardownTimer) {
    clearTimeout(channel.teardownTimer);
    channel.teardownTimer = null;
  }

  channel.listeners.add(onUpdate);

  // Entregar inmediatamente el valor cacheado en memoria si ya existe
  if (channel.hasValue) {
    try {
      onUpdate(channel.lastValue as T);
    } catch {}
  }

  // Iniciar la suscripción real de Firestore solo una vez
  if (!channel.unsubscribeSource) {
    const activeChannel = channel;
    const emit = (data: T) => {
      activeChannel.hasValue = true;
      activeChannel.lastValue = data;
      activeChannel.listeners.forEach((cb) => {
        try {
          cb(data);
        } catch {}
      });
    };
    try {
      activeChannel.unsubscribeSource = startSource(emit);
    } catch {
      activeChannel.unsubscribeSource = null;
    }
  }

  let unsubscribed = false;
  return () => {
    if (unsubscribed) return;
    unsubscribed = true;
    const ch = sharedChannels.get(channelKey) as SharedChannel<T> | undefined;
    if (!ch) return;
    ch.listeners.delete(onUpdate);

    if (ch.listeners.size === 0 && !ch.teardownTimer) {
      ch.teardownTimer = setTimeout(() => {
        const latest = sharedChannels.get(channelKey) as SharedChannel<T> | undefined;
        if (!latest || latest.listeners.size > 0) return;
        latest.teardownTimer = null;
        if (latest.unsubscribeSource) {
          try {
            latest.unsubscribeSource();
          } catch {}
          latest.unsubscribeSource = null;
        }
      }, graceMs);
    }
  };
}

// ==========================================
// Escritura asíncrona y acotada en localStorage
// ==========================================

const pendingWrites = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Guarda en localStorage de forma diferida (sin bloquear la UI) y con tope de tamaño
 * para evitar alcanzar el límite de ~5 MB del navegador (QuotaExceededError).
 */
export function scheduleSafeLocalStorageWrite(
  key: string,
  value: unknown,
  maxChars = 450_000,
  debounceMs = 600
): void {
  if (typeof window === 'undefined') return;

  const existing = pendingWrites.get(key);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    pendingWrites.delete(key);
    const run = () => {
      try {
        const serialized = JSON.stringify(value);
        if (serialized.length > maxChars) {
          // Si el caché creció demasiado, limpiar esa clave para no saturar los 5 MB
          try {
            localStorage.removeItem(key);
          } catch {}
          return;
        }
        localStorage.setItem(key, serialized);
      } catch {
        // Si QuotaExceededError ocurre igual, liberar cachés pesados prescindibles
        try {
          localStorage.removeItem(key);
        } catch {}
      }
    };

    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void })
      .requestIdleCallback;
    if (typeof ric === 'function') {
      ric(run, { timeout: 1500 });
    } else {
      run();
    }
  }, debounceMs);

  pendingWrites.set(key, timer);
}

/**
 * Limpieza segura al inicio de cachés pesados duplicados o sobredimensionados en localStorage.
 * Los datos reales viven en Cloud Firestore y se sincronizan en memoria al instante.
 * Nunca toca sesiones, carrito, tema ni configuración de usuario.
 */
const HEAVY_DISPOSABLE_CACHE_KEYS = [
  'pampero_products_backup', // Copia duplicada redundante del catálogo
  'pampero_sales_batches_v1', // Miles de filas Dragonfish (viven en Firestore)
  'pampero_sales_product_base_v1', // Miles de SKUs (viven en Firestore)
  'pampero_price_list_items_v1', // Lista masiva de precios (vive en Firestore)
  'pampero_crm_audit_logs',
];

let cleanupRan = false;
export function cleanupOversizedLocalStorageCaches(): void {
  if (cleanupRan || typeof window === 'undefined') return;
  cleanupRan = true;
  try {
    // 1. Siempre eliminar la copia duplicada legacy del catálogo
    localStorage.removeItem('pampero_products_backup');

    // 2. Eliminar cachés pesados si superan 350 KB para mantener localStorage liviano (< 1.5 MB total)
    HEAVY_DISPOSABLE_CACHE_KEYS.forEach((k) => {
      try {
        const raw = localStorage.getItem(k);
        if (raw && raw.length > 350_000) {
          localStorage.removeItem(k);
        }
      } catch {}
    });
  } catch {}
}
