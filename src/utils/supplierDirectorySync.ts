import { CRMContactRecord } from '../types';
import { fixUtf8Encoding } from './encodingUtils';
import { normalizeCompanyKey, normalizeCuitDigits } from './companyDirectorySync';

export interface DirectorySupplierCandidate {
  uid: string;
  source: 'custom' | 'colaborador' | 'cliente' | 'proveedor' | 'proveedor_precios';
  contactId?: string;
  supplierName: string;
  contactName?: string;
  activity?: string;
  cuit?: string;
  address?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  branch?: string;
  notes?: string;
  isCanonicalContact: boolean;
}

export const QUICK_SUPPLIER_RUBRO_PRESETS = [
  'Indumentaria / Textil',
  'Calzado / EPP',
  'Servicios / Alquiler',
  'Flete / Logística',
  'Taller / Bordado / Estampa',
  'Impuestos / Organismo',
  'Insumos / Librería',
] as const;

/**
 * Extrae el nombre canónico de proveedor de una entrada del directorio unificado.
 */
export function getEntryCanonicalSupplierName(entry: {
  companyOrOrg?: string;
  name?: string;
}): string {
  const org = fixUtf8Encoding(entry.companyOrOrg || '').trim();
  if (org) return org;
  return fixUtf8Encoding(entry.name || '').trim();
}

/**
 * Deduplica y normaliza la lista de proveedores provenientes del directorio unificado
 * (Contactos, Proveedores de Precios y Pedidos a Proveedor), priorizando siempre los registros
 * oficiales guardados en Contactos (`source === 'custom'`).
 */
export function buildDeduplicatedSupplierCandidates(
  entries: Array<{
    uid: string;
    source: 'custom' | 'colaborador' | 'cliente' | 'proveedor' | 'proveedor_precios';
    editableRecord?: CRMContactRecord;
    category: string;
    subCategory?: string;
    name: string;
    companyOrOrg?: string;
    phone?: string;
    whatsapp?: string;
    email?: string;
    cuitOrDni?: string;
    branch?: string;
    address?: string;
    notes?: string;
  }>
): DirectorySupplierCandidate[] {
  const byKey = new Map<string, DirectorySupplierCandidate>();

  const ordered = [...entries]
    .filter((e) => e.category === 'proveedor')
    .sort((a, b) => {
      const aScore = a.source === 'custom' ? 0 : a.source === 'proveedor_precios' ? 1 : 2;
      const bScore = b.source === 'custom' ? 0 : b.source === 'proveedor_precios' ? 1 : 2;
      if (aScore !== bScore) return aScore - bScore;
      return getEntryCanonicalSupplierName(a).localeCompare(
        getEntryCanonicalSupplierName(b),
        'es',
        { sensitivity: 'base' }
      );
    });

  for (const entry of ordered) {
    const supplierName = getEntryCanonicalSupplierName(entry);
    const key = normalizeCompanyKey(supplierName);
    if (!key) continue;

    const cleanName = fixUtf8Encoding(entry.name || '').trim();
    const contactName =
      entry.companyOrOrg && cleanName && normalizeCompanyKey(cleanName) !== key
        ? cleanName
        : undefined;

    const candidate: DirectorySupplierCandidate = {
      uid: entry.uid,
      source: entry.source,
      contactId: entry.editableRecord?.id,
      supplierName,
      contactName,
      activity: entry.subCategory ? fixUtf8Encoding(entry.subCategory) : undefined,
      cuit: entry.cuitOrDni?.trim() || undefined,
      address: entry.address ? fixUtf8Encoding(entry.address).trim() : undefined,
      phone: entry.phone?.trim() || undefined,
      whatsapp: entry.whatsapp?.trim() || undefined,
      email: entry.email?.trim() || undefined,
      branch: entry.branch,
      notes: entry.notes ? fixUtf8Encoding(entry.notes).trim() : undefined,
      isCanonicalContact: entry.source === 'custom',
    };

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, candidate);
    } else {
      byKey.set(key, {
        ...existing,
        contactName: existing.contactName || candidate.contactName,
        activity: existing.activity || candidate.activity,
        cuit: existing.cuit || candidate.cuit,
        address: existing.address || candidate.address,
        phone: existing.phone || candidate.phone,
        whatsapp: existing.whatsapp || candidate.whatsapp,
        email: existing.email || candidate.email,
        branch: existing.branch || candidate.branch,
        notes: existing.notes || candidate.notes,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isCanonicalContact !== b.isCanonicalContact) {
      return a.isCanonicalContact ? -1 : 1;
    }
    return a.supplierName.localeCompare(b.supplierName, 'es', { sensitivity: 'base' });
  });
}

/**
 * Busca coincidencia exacta de proveedor por CUIT (>= 8 dígitos) o por nombre normalizado.
 */
export function findExactSupplierCandidate(
  queryName: string | undefined | null,
  candidates: DirectorySupplierCandidate[],
  cuit?: string | undefined | null
): DirectorySupplierCandidate | null {
  const cuitDigits = normalizeCuitDigits(cuit);
  if (cuitDigits.length >= 8) {
    const byCuit = candidates.find(
      (c) => normalizeCuitDigits(c.cuit) === cuitDigits
    );
    if (byCuit) return byCuit;
  }

  const key = normalizeCompanyKey(queryName);
  if (!key) return null;

  const exactCanonical = candidates.find(
    (c) => c.isCanonicalContact && normalizeCompanyKey(c.supplierName) === key
  );
  if (exactCanonical) return exactCanonical;

  return candidates.find((c) => normalizeCompanyKey(c.supplierName) === key) || null;
}

/**
 * Filtra y rankea sugerencias del directorio para el selector de Proveedor en Facturas de Costos.
 */
export function searchSupplierCandidates(
  query: string | undefined | null,
  candidates: DirectorySupplierCandidate[],
  limit = 8
): DirectorySupplierCandidate[] {
  const raw = String(query || '').trim();
  if (!raw) {
    return candidates.slice(0, limit);
  }

  const qKey = normalizeCompanyKey(raw);
  const qRawLower = raw.toLowerCase();
  const qDigits = normalizeCuitDigits(raw);
  const qTokens = qKey.split(' ').filter((t) => t.length >= 2);

  const scored: Array<{ candidate: DirectorySupplierCandidate; score: number }> = [];

  for (const c of candidates) {
    const cKey = normalizeCompanyKey(c.supplierName);
    const cCuit = normalizeCuitDigits(c.cuit);
    const haystack = [c.supplierName, c.contactName, c.cuit, c.phone, c.email, c.activity]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    let score = 0;
    if (qKey && cKey === qKey) {
      score += 120;
    } else if (qKey && cKey.startsWith(qKey)) {
      score += 90;
    } else if (qKey && cKey.includes(qKey)) {
      score += 65;
    } else if (qDigits.length >= 4 && cCuit.includes(qDigits)) {
      score += 80;
    } else if (haystack.includes(qRawLower)) {
      score += 50;
    } else if (qTokens.length > 0) {
      const matchedTokens = qTokens.filter((tok) => cKey.includes(tok));
      if (matchedTokens.length > 0) {
        score += Math.round((matchedTokens.length / qTokens.length) * 45);
      }
    }

    if (score > 0) {
      if (c.isCanonicalContact) score += 12;
      scored.push({ candidate: c, score });
    }
  }

  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.candidate.supplierName.localeCompare(b.candidate.supplierName, 'es')
    )
    .slice(0, limit)
    .map((s) => s.candidate);
}

/**
 * Detecta posibles duplicados por nombre similar o CUIT al cargar un proveedor nuevo.
 */
export function findLikelyDuplicateSupplier(
  queryName: string | undefined | null,
  candidates: DirectorySupplierCandidate[],
  cuit?: string | undefined | null
): DirectorySupplierCandidate | null {
  const exact = findExactSupplierCandidate(queryName, candidates, cuit);
  if (exact) return exact;

  const qKey = normalizeCompanyKey(queryName);
  if (qKey.length < 3) return null;

  const qTokens = qKey.split(' ').filter((t) => t.length >= 3);
  if (qTokens.length === 0) return null;

  for (const c of candidates) {
    const cKey = normalizeCompanyKey(c.supplierName);
    if (!cKey) continue;
    if (
      (cKey.includes(qKey) && qKey.length >= 4) ||
      (qKey.includes(cKey) && cKey.length >= 4)
    ) {
      return c;
    }
    const cTokens = cKey.split(' ').filter((t) => t.length >= 3);
    if (cTokens.length > 0) {
      const common = qTokens.filter((t) => cTokens.includes(t));
      const ratio = common.length / Math.max(qTokens.length, cTokens.length);
      if (common.length >= 1 && ratio >= 0.6) {
        return c;
      }
    }
  }

  return null;
}

/**
 * Construye un registro limpio de CRMContactRecord (`category: 'proveedor'`) para guardar en Contactos.
 */
export function buildCanonicalSupplierContactPayload(params: {
  existingRecord?: CRMContactRecord | null;
  supplierName: string;
  contactName?: string;
  activity?: string;
  cuit?: string;
  address?: string;
  phone?: string;
  email?: string;
  branch?: string;
  notes?: string;
  actorName: string;
  nowIso?: string;
}): CRMContactRecord {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanSupplier = params.supplierName.trim().replace(/\s+/g, ' ');
  const cleanContact = (params.contactName || '').trim().replace(/\s+/g, ' ');
  const prev = params.existingRecord;

  return {
    id: prev?.id || '',
    category: 'proveedor',
    subCategory: (params.activity || '').trim() || prev?.subCategory || 'Proveedor',
    name: cleanSupplier,
    companyOrOrg: cleanSupplier,
    phone: (params.phone || '').trim() || prev?.phone || undefined,
    whatsapp: (params.phone || '').trim() || prev?.whatsapp || prev?.phone || undefined,
    email: (params.email || '').trim() || prev?.email || undefined,
    cuitOrDni: (params.cuit || '').trim() || prev?.cuitOrDni || undefined,
    branch: (params.branch || '').trim() || prev?.branch || 'Todas',
    address: (params.address || '').trim() || prev?.address || undefined,
    notes:
      [
        cleanContact ? `Contacto: ${cleanContact}` : '',
        (params.notes || '').trim(),
      ]
        .filter(Boolean)
        .join(' · ') ||
      prev?.notes ||
      undefined,
    createdBy: prev?.createdBy || params.actorName || 'Equipo Pampero',
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso,
  };
}
