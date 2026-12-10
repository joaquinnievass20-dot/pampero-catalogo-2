import { fixUtf8Encoding } from './encodingUtils';

export const DEFAULT_SUPPLIER_NAMES = [
  'Macata',
  'Pampero Central',
  'Calzado Confort',
  'Otro',
] as const;

export const cleanSupplierDisplay = (raw?: string): string => {
  const cleaned = fixUtf8Encoding(String(raw || ''))
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Sin Proveedor';
};

/**
 * Clave normalizada insensible a mayúsculas, minúsculas, tildes y espacios múltiples.
 * Ej: "PAMPERO", "pampero", "Pampero " -> "pampero".
 */
export const normalizeSupplierKey = (raw?: string): string => {
  const cleaned = cleanSupplierDisplay(raw);
  return cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
};

export const suppliersMatch = (a?: string, b?: string): boolean => {
  return normalizeSupplierKey(a) === normalizeSupplierKey(b);
};

const labelQualityScore = (label: string, preferredKeys: Map<string, string>): number => {
  const key = normalizeSupplierKey(label);
  if (preferredKeys.has(key) && preferredKeys.get(key) === label) return 100;
  const hasUpper = /[A-ZÁÉÍÓÚÑ]/.test(label);
  const hasLower = /[a-záéíóúñ]/.test(label);
  // Preferimos Title/Mixed Case ("Pampero Central") sobre todo MAYÚSCULAS ("PAMPERO CENTRAL") o todo minúsculas ("pampero central")
  if (hasUpper && hasLower) return 60;
  if (hasUpper) return 30;
  return 10;
};

/**
 * Deduplica nombres de proveedores sin distinguir mayúsculas/minúsculas/tildes,
 * conservando una única etiqueta legible por proveedor.
 */
export const dedupeSupplierNames = (
  names: Array<string | undefined | null>,
  preferredDefaults: readonly string[] = DEFAULT_SUPPLIER_NAMES
): string[] => {
  const preferredByKey = new Map<string, string>();
  preferredDefaults.forEach((def) => {
    const clean = cleanSupplierDisplay(def);
    if (clean === 'Sin Proveedor') return;
    preferredByKey.set(normalizeSupplierKey(clean), clean);
  });

  const bestByKey = new Map<string, { label: string; score: number }>();

  const consider = (raw?: string | null) => {
    if (!raw || !String(raw).trim()) return;
    const label = cleanSupplierDisplay(raw);
    if (label === 'Sin Proveedor') return;
    const key = normalizeSupplierKey(label);
    const preferred = preferredByKey.get(key);
    const candidate = preferred || label;
    const score = labelQualityScore(candidate, preferredByKey);
    const prev = bestByKey.get(key);
    if (!prev || score > prev.score) {
      bestByKey.set(key, { label: candidate, score });
    }
  };

  preferredDefaults.forEach((d) => consider(d));
  names.forEach((n) => consider(n));

  return Array.from(bestByKey.values()).map((v) => v.label);
};

/**
 * Si el proveedor ingresado ya existe (con distintas mayúsculas/minúsculas o tildes),
 * devuelve la versión canónica existente para evitar duplicados al guardar.
 */
export const resolveCanonicalSupplierName = (
  raw: string | undefined,
  knownSuppliers: readonly string[],
  fallback = 'Macata'
): string => {
  const cleaned = cleanSupplierDisplay(raw);
  if (!raw || !String(raw).trim() || cleaned === 'Sin Proveedor') {
    return fallback;
  }
  const key = normalizeSupplierKey(cleaned);
  const hit = knownSuppliers.find((s) => normalizeSupplierKey(s) === key);
  return hit ? cleanSupplierDisplay(hit) : cleaned;
};

/**
 * Agrupa faltantes por proveedor sin distinguir mayúsculas/minúsculas/tildes ni espacios extra.
 * Devuelve tuplas [etiquetaCanónica, items[]] ordenadas de mayor a menor cantidad.
 */
export const groupShortagesBySupplierNormalized = <T extends { supplier?: string }>(
  items: T[],
  knownSuppliers: readonly string[] = DEFAULT_SUPPLIER_NAMES
): Array<[string, T[]]> => {
  const preferredByKey = new Map<string, string>();
  knownSuppliers.forEach((s) => {
    const clean = cleanSupplierDisplay(s);
    if (clean !== 'Sin Proveedor') {
      preferredByKey.set(normalizeSupplierKey(clean), clean);
    }
  });

  const groups = new Map<
    string,
    { label: string; labelScore: number; items: T[] }
  >();

  items.forEach((item) => {
    const rawLabel = cleanSupplierDisplay(item.supplier);
    const key = normalizeSupplierKey(rawLabel);
    const preferred = preferredByKey.get(key);
    const candidateLabel = preferred || rawLabel;
    const score = labelQualityScore(candidateLabel, preferredByKey);

    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { label: candidateLabel, labelScore: score, items: [item] });
    } else {
      existing.items.push(item);
      if (score > existing.labelScore) {
        existing.label = candidateLabel;
        existing.labelScore = score;
      }
    }
  });

  return Array.from(groups.values())
    .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'es'))
    .map((g) => [g.label, g.items]);
};
