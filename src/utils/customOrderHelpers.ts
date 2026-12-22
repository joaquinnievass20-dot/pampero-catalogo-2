/**
 * Applies a custom ordering and optional hidden-keys filter to any module's
 * tab/section list. Preserves any new/unlisted items at the end, and guarantees
 * at least one item remains visible if all were accidentally hidden.
 */
export function applyOrderedFilter<T>(
  items: T[],
  getKey: (item: T) => string,
  customOrder?: string[],
  hiddenKeys?: string[]
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const hiddenSet = new Set(Array.isArray(hiddenKeys) ? hiddenKeys : []);
  const filtered = items.filter((item) => !hiddenSet.has(getKey(item)));
  const working = filtered.length > 0 ? filtered : items;

  if (!Array.isArray(customOrder) || customOrder.length === 0) {
    return working;
  }

  const orderIndex = new Map<string, number>();
  customOrder.forEach((k, idx) => orderIndex.set(k, idx));

  return [...working].sort((a, b) => {
    const ia = orderIndex.has(getKey(a)) ? orderIndex.get(getKey(a))! : 9999;
    const ib = orderIndex.has(getKey(b)) ? orderIndex.get(getKey(b))! : 9999;
    if (ia !== ib) return ia - ib;
    return 0;
  });
}

export function buildSafeExternalUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '#';
  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function buildWhatsAppHref(rawValue?: string, fallbackPhone = '5492615276713'): string {
  const cleanFallback = String(fallbackPhone || '5492615276713').replace(/\D/g, '') || '5492615276713';
  const val = String(rawValue || '').trim();
  if (!val) return `https://wa.me/${cleanFallback}`;
  if (/^https?:\/\//i.test(val)) return val;
  // If user entered a phone number (mostly digits), link directly to it
  const digitsOnly = val.replace(/[\s\-()+]/g, '');
  if (/^\d{8,15}$/.test(digitsOnly)) {
    return `https://wa.me/${digitsOnly}`;
  }
  return `https://wa.me/${cleanFallback}?text=${encodeURIComponent(val)}`;
}

export const INTERNAL_MODULE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'hub', label: 'Hub Principal' },
  { value: 'dashboards', label: 'Centro de Tableros' },
  { value: 'sales', label: 'Módulo Venta' },
  { value: 'costs', label: 'Costos' },
  { value: 'finance', label: 'Finanzas' },
  { value: 'accounting', label: 'Contabilidad' },
  { value: 'crm', label: 'Gestión' },
  { value: 'pricing', label: 'Precios & Cotizaciones' },
  { value: 'contacts', label: 'Contactos & Directorio' },
  { value: 'rrhh', label: 'RRHH' },
  { value: 'admin', label: 'Panel de Control' },
  { value: 'catalog', label: 'Catálogo Público' },
];

export function dispatchInternalModuleNavigate(target: string): void {
  if (typeof window === 'undefined' || !target) return;
  window.dispatchEvent(new CustomEvent('pampero:navigate', { detail: { target } }));
}
