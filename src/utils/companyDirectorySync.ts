import {
  CRMContactRecord,
  CRMOrder,
  PriceQuoteRecord,
} from '../types';
import { fixUtf8Encoding } from './encodingUtils';
import {
  formatExpectedPaymentSummary,
  mapExpectedPaymentToCrmPaymentMethod,
} from './paymentMethodHelpers';

export interface DirectoryCompanyCandidate {
  uid: string;
  source: 'custom' | 'colaborador' | 'cliente' | 'proveedor' | 'proveedor_precios';
  contactId?: string;
  companyName: string;
  buyerName?: string;
  activity?: string;
  cuit?: string;
  address?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  branch?: string;
  isCanonicalContact: boolean;
}

const LEGAL_SUFFIX_REGEX =
  /\b(s\s*a\s*i\s*c\s*a?|s\s*a\s*c\s*i\s*f\s*i\s*a?|s\s*a\s*u|s\s*a\s*s|s\s*r\s*l|s\s*a|s\s*c\s*a|s\s*h|ltda|cia|compania|hnos|hermanos)\b/gi;

/**
 * Normaliza un nombre de empresa para comparación canónica y prevención de duplicados:
 * ignora tildes, mayúsculas, puntuación, espacios extras y siglas societarias (S.A., S.R.L., S.A.S.).
 */
export function normalizeCompanyKey(raw: string | undefined | null): string {
  const cleaned = fixUtf8Encoding(String(raw || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,;:/\\\-_()[\]"'`´]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const withoutLegal = cleaned
    .replace(LEGAL_SUFFIX_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return withoutLegal || cleaned;
}

/**
 * Normaliza un CUIT/CUIL a sus dígitos puros (11 dígitos en Argentina).
 */
export function normalizeCuitDigits(raw: string | undefined | null): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Extrae el nombre canónico de empresa de una entrada del directorio unificado.
 */
export function getEntryCanonicalCompanyName(entry: {
  companyOrOrg?: string;
  name?: string;
}): string {
  const org = fixUtf8Encoding(entry.companyOrOrg || '').trim();
  if (org) return org;
  const nm = fixUtf8Encoding(entry.name || '').trim();
  // En visitas del directorio unificado el formato suele ser "Empresa (Contacto)"
  const parenIdx = nm.indexOf(' (');
  if (parenIdx > 0 && nm.endsWith(')')) {
    return nm.slice(0, parenIdx).trim();
  }
  return nm;
}

/**
 * Deduplica y normaliza la lista de clientes/empresas provenientes del directorio unificado,
 * dando máxima prioridad a los registros oficiales guardados en Contactos (`source === 'custom'`).
 */
export function buildDeduplicatedCompanyCandidates(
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
  }>
): DirectoryCompanyCandidate[] {
  const byKey = new Map<string, DirectoryCompanyCandidate>();

  // Ordenar: custom contacts primero para que siempre prevalezca el nombre canónico oficial
  const ordered = [...entries]
    .filter((e) => e.category === 'cliente')
    .sort((a, b) => {
      const aScore = a.source === 'custom' ? 0 : 1;
      const bScore = b.source === 'custom' ? 0 : 1;
      if (aScore !== bScore) return aScore - bScore;
      return getEntryCanonicalCompanyName(a).localeCompare(getEntryCanonicalCompanyName(b), 'es', {
        sensitivity: 'base',
      });
    });

  for (const entry of ordered) {
    const companyName = getEntryCanonicalCompanyName(entry);
    const key = normalizeCompanyKey(companyName);
    if (!key) continue;

    const cleanName = fixUtf8Encoding(entry.name || '').trim();
    const buyerName =
      entry.companyOrOrg && cleanName && normalizeCompanyKey(cleanName) !== key
        ? cleanName
        : undefined;

    const candidate: DirectoryCompanyCandidate = {
      uid: entry.uid,
      source: entry.source,
      contactId: entry.editableRecord?.id,
      companyName,
      buyerName,
      activity: entry.subCategory ? fixUtf8Encoding(entry.subCategory) : undefined,
      cuit: entry.cuitOrDni?.trim() || undefined,
      address: entry.address ? fixUtf8Encoding(entry.address).trim() : undefined,
      phone: entry.phone?.trim() || undefined,
      whatsapp: entry.whatsapp?.trim() || undefined,
      email: entry.email?.trim() || undefined,
      branch: entry.branch,
      isCanonicalContact: entry.source === 'custom',
    };

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, candidate);
    } else {
      // Enriquecer campos faltantes sin pisar el nombre canónico de Contactos
      byKey.set(key, {
        ...existing,
        buyerName: existing.buyerName || candidate.buyerName,
        activity: existing.activity || candidate.activity,
        cuit: existing.cuit || candidate.cuit,
        address: existing.address || candidate.address,
        phone: existing.phone || candidate.phone,
        whatsapp: existing.whatsapp || candidate.whatsapp,
        email: existing.email || candidate.email,
        branch: existing.branch || candidate.branch,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isCanonicalContact !== b.isCanonicalContact) {
      return a.isCanonicalContact ? -1 : 1;
    }
    return a.companyName.localeCompare(b.companyName, 'es', { sensitivity: 'base' });
  });
}

/**
 * Busca coincidencia exacta por CUIT (si tiene >= 8 dígitos) o por clave canónica de empresa.
 */
export function findExactCompanyCandidate(
  queryName: string | undefined | null,
  candidates: DirectoryCompanyCandidate[],
  cuit?: string | undefined | null
): DirectoryCompanyCandidate | null {
  const cuitDigits = normalizeCuitDigits(cuit);
  if (cuitDigits.length >= 8) {
    const byCuit = candidates.find(
      (c) => normalizeCuitDigits(c.cuit) === cuitDigits
    );
    if (byCuit) return byCuit;
  }

  const key = normalizeCompanyKey(queryName);
  if (!key) return null;

  // Priorizar registro oficial en Contactos
  const exactCanonical = candidates.find(
    (c) => c.isCanonicalContact && normalizeCompanyKey(c.companyName) === key
  );
  if (exactCanonical) return exactCanonical;

  return candidates.find((c) => normalizeCompanyKey(c.companyName) === key) || null;
}

/**
 * Filtra y rankea sugerencias del directorio para el autocompletado de "Empresa / Razón Social".
 */
export function searchCompanyCandidates(
  query: string | undefined | null,
  candidates: DirectoryCompanyCandidate[],
  limit = 8
): DirectoryCompanyCandidate[] {
  const raw = String(query || '').trim();
  if (!raw) {
    return candidates.slice(0, limit);
  }

  const qKey = normalizeCompanyKey(raw);
  const qRawLower = raw.toLowerCase();
  const qDigits = normalizeCuitDigits(raw);
  const qTokens = qKey.split(' ').filter((t) => t.length >= 2);

  const scored: Array<{ candidate: DirectoryCompanyCandidate; score: number }> = [];

  for (const c of candidates) {
    const cKey = normalizeCompanyKey(c.companyName);
    const cCuit = normalizeCuitDigits(c.cuit);
    const haystack = [c.companyName, c.buyerName, c.cuit, c.phone, c.email, c.activity]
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
    .sort((a, b) => b.score - a.score || a.candidate.companyName.localeCompare(b.candidate.companyName, 'es'))
    .slice(0, limit)
    .map((s) => s.candidate);
}

/**
 * Detecta si el texto escrito se parece mucho a una empresa ya registrada (para avisar y evitar duplicados).
 */
export function findLikelyDuplicateCompany(
  queryName: string | undefined | null,
  candidates: DirectoryCompanyCandidate[],
  cuit?: string | undefined | null
): DirectoryCompanyCandidate | null {
  const exact = findExactCompanyCandidate(queryName, candidates, cuit);
  if (exact) return exact;

  const qKey = normalizeCompanyKey(queryName);
  if (qKey.length < 3) return null;

  const qTokens = qKey.split(' ').filter((t) => t.length >= 3);
  if (qTokens.length === 0) return null;

  for (const c of candidates) {
    const cKey = normalizeCompanyKey(c.companyName);
    if (!cKey) continue;
    // Uno contiene al otro con longitud relevante (ej: "Norton" vs "Bodega Norton")
    if (
      (cKey.includes(qKey) && qKey.length >= 4) ||
      (qKey.includes(cKey) && cKey.length >= 4)
    ) {
      return c;
    }
    // Coincidencia alta de tokens significativos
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
 * Construye un registro limpio de CRMContactRecord listo para guardar en Contactos (`crm_contacts`).
 */
export function buildCanonicalCompanyContactPayload(params: {
  existingRecord?: CRMContactRecord | null;
  companyName: string;
  buyerName?: string;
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
  const cleanCompany = params.companyName.trim().replace(/\s+/g, ' ');
  const cleanBuyer = (params.buyerName || '').trim().replace(/\s+/g, ' ');
  const prev = params.existingRecord;

  return {
    id: prev?.id || '',
    category: 'cliente',
    subCategory: (params.activity || '').trim() || prev?.subCategory || 'Empresa',
    name: cleanBuyer || prev?.name || cleanCompany,
    companyOrOrg: cleanCompany,
    phone: (params.phone || '').trim() || prev?.phone || undefined,
    whatsapp: (params.phone || '').trim() || prev?.whatsapp || prev?.phone || undefined,
    email: (params.email || '').trim() || prev?.email || undefined,
    cuitOrDni: (params.cuit || '').trim() || prev?.cuitOrDni || undefined,
    branch: (params.branch || '').trim() || prev?.branch || 'Todas',
    address: (params.address || '').trim() || prev?.address || undefined,
    notes: (params.notes || '').trim() || prev?.notes || undefined,
    logoSpec: prev?.logoSpec,
    createdBy: prev?.createdBy || params.actorName || 'Equipo Pampero',
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Encuentra la ficha de Gestión (`CRMOrder`) correspondiente a una cotización usando
 * vínculo directo (`linkedCrmOrderId` / `quoteId`) o coincidencia canónica del nombre de empresa.
 */
export function findMatchingCrmOrderForQuote(
  quote: Pick<PriceQuoteRecord, 'id' | 'quoteNumber' | 'linkedCrmOrderId' | 'companyName'>,
  orders: CRMOrder[]
): CRMOrder | null {
  if (!Array.isArray(orders) || orders.length === 0) return null;

  if (quote.linkedCrmOrderId) {
    const byLinked = orders.find((o) => o.id === quote.linkedCrmOrderId);
    if (byLinked) return byLinked;
  }

  const byQuoteId = orders.find((o) => o.quoteId && o.quoteId === quote.id);
  if (byQuoteId) return byQuoteId;

  const qNum = String(quote.quoteNumber || '').trim();
  if (qNum) {
    const byOrderNum = orders.find(
      (o) => String(o.orderNumber || '').replace(/^P-/i, '').trim() === qNum
    );
    if (byOrderNum) return byOrderNum;
  }

  const qKey = normalizeCompanyKey(quote.companyName);
  if (!qKey) return null;

  // Preferir fichas activas (no entregadas/canceladas/retiradas) con el mismo nombre canónico de empresa
  const activeMatches = orders.filter((o) => {
    const col = String(o.columnId || '').trim().toLowerCase();
    const isClosed =
      o.status === 'entregado' ||
      o.status === 'cancelado' ||
      col === 'retirado' ||
      col === 'entregado' ||
      col === 'cancelado';
    return !isClosed && normalizeCompanyKey(o.clientName) === qKey;
  });
  if (activeMatches.length > 0) {
    return activeMatches.sort((a, b) =>
      (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || '')
    )[0];
  }

  return null;
}

/**
 * Resuelve qué ficha destino debe preseleccionarse en el desplegable de Gestión Empresas.
 * Solo preselecciona una ficha existente si ya está explícitamente vinculada a ESTE presupuesto
 * (`quote.linkedCrmOrderId` o `order.quoteId === quote.id`). Si no, devuelve `'NEW'` para
 * evitar sobrescribir o pisar otra ficha de la misma empresa.
 */
export function resolveInitialTargetOrderIdForQuote(
  quote: Pick<PriceQuoteRecord, 'id' | 'linkedCrmOrderId'>,
  orders: CRMOrder[]
): string {
  if (quote.linkedCrmOrderId) {
    const byLink = orders.find((o) => o.id === quote.linkedCrmOrderId);
    if (byLink) return byLink.id;
  }
  if (quote.id) {
    const byQuoteId = orders.find((o) => o.quoteId === quote.id);
    if (byQuoteId) return byQuoteId.id;
  }
  return 'NEW';
}

/**
 * Devuelve únicamente las fichas activas de Gestión Empresas (no archivadas ni canceladas)
 * que coinciden con el nombre de empresa de la cotización (ignorando mayúsculas, tildes y siglas S.A./S.R.L./S.A.S.)
 * o la ficha ya vinculada explícitamente a la cotización.
 */
export function filterMatchingCrmOrdersForCompany(
  orders: CRMOrder[],
  targetCompany?: string | null,
  linkedOrderId?: string | null
): CRMOrder[] {
  const qKey = normalizeCompanyKey(targetCompany);
  const active = orders.filter((o) => !o.archivedToHistory && o.status !== 'cancelado');
  if (!qKey && !linkedOrderId) return [];

  return active
    .filter((o) => {
      if (linkedOrderId && o.id === linkedOrderId) return true;
      if (!qKey) return false;
      return normalizeCompanyKey(o.clientName) === qKey;
    })
    .sort((a, b) => {
      const aLinked = linkedOrderId && a.id === linkedOrderId ? 1 : 0;
      const bLinked = linkedOrderId && b.id === linkedOrderId ? 1 : 0;
      if (aLinked !== bLinked) return bLinked - aLinked;
      return (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || '');
    });
}

/**
 * Genera el payload de CRMOrder para vincular/crear automáticamente una ficha en Gestión Empresas
 * a partir de una cotización aprobada, usando siempre el nombre canónico de empresa.
 */
export function buildCrmOrderPayloadFromQuote(params: {
  quote: PriceQuoteRecord;
  existingOrder?: CRMOrder | null;
  pdfDataUrl: string;
  pdfFileName: string;
  actorName: string;
  fallbackBranch: string;
  nowIso?: string;
}): CRMOrder {
  const {
    quote,
    existingOrder,
    pdfDataUrl,
    pdfFileName,
    actorName,
    fallbackBranch,
    nowIso = new Date().toISOString(),
  } = params;

  const crmItems = (quote.items || []).map((it) => {
    const sizeEntries = Object.entries(it.sizes || {}).filter(([, c]) => Number(c) > 0);
    return {
      code: it.code,
      name: it.name,
      quantity: it.quantity,
      size: sizeEntries.length > 0 ? sizeEntries.map(([s, c]) => `${s}(${c})`).join(', ') : 'A confirmar',
      color: String(it.color || '').trim() || 'Estándar',
      unitPrice: Math.round((it.unitPrice || 0) + (it.logoUnitCost || 0)),
    };
  });

  const fmtArs = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
  const expectedPaySummary =
    quote.expectedPaymentMethod && quote.expectedPaymentMethod !== 'a_definir'
      ? formatExpectedPaymentSummary(quote.expectedPaymentMethod, quote.expectedPaymentNotes)
      : quote.expectedPaymentNotes?.trim()
        ? formatExpectedPaymentSummary('a_definir', quote.expectedPaymentNotes)
        : '';
  const obsDetails = [
    `Presupuesto #${quote.quoteNumber} (${quote.validityText || '15 días'})`,
    quote.companyCuit ? `CUIT: ${quote.companyCuit}` : '',
    quote.buyerName ? `Comprador: ${quote.buyerName}` : '',
    expectedPaySummary ? `Medio de pago previsto: ${expectedPaySummary}` : '',
    `Adelanto ${Math.round((quote.advancePct || 0) * 100)}%: ${fmtArs(quote.advanceAmount || 0)}`,
    quote.approvedBy ? `Aprobado por: ${quote.approvedBy}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const canonicalName = quote.companyName.trim().replace(/\s+/g, ' ');
  const mappedCrmPaymentMethod = mapExpectedPaymentToCrmPaymentMethod(quote.expectedPaymentMethod);

  if (existingOrder) {
    const tag = `[Cotización #${quote.quoteNumber} adjunta]`;
    const nextObs = existingOrder.observations
      ? existingOrder.observations.includes(tag)
        ? existingOrder.observations
        : `${existingOrder.observations}\n${tag}`
      : obsDetails;

    return {
      ...existingOrder,
      clientName: canonicalName || existingOrder.clientName,
      clientPhone: quote.companyPhone || existingOrder.clientPhone || '',
      clientEmail: quote.companyEmail || existingOrder.clientEmail || '',
      companyLocation: quote.companyAddress || existingOrder.companyLocation || '',
      quoteId: quote.id,
      totalUnits: quote.totalUnits,
      totalEstimated: quote.total,
      expectedPaymentMethod: quote.expectedPaymentMethod || existingOrder.expectedPaymentMethod,
      expectedPaymentNotes:
        quote.expectedPaymentNotes !== undefined
          ? quote.expectedPaymentNotes
          : existingOrder.expectedPaymentNotes,
      paymentMethod: existingOrder.paymentMethod || mappedCrmPaymentMethod || undefined,
      items: crmItems,
      quotePdfUrl: pdfDataUrl,
      quotePdfName: pdfFileName,
      quotePdfUploadedAt: nowIso,
      quotePdfUploadedBy: actorName,
      observations: nextObs,
      updatedAt: nowIso,
    };
  }

  // Al crear ficha nueva SIEMPRE generar un ID único fresco para jamás pisar otra ficha
  const freshId = `ORD-PQ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id: freshId,
    orderNumber: `P-${quote.quoteNumber}`,
    date: quote.dateIso,
    quoteId: quote.id,
    clientName: canonicalName,
    clientType: 'empresa',
    clientPhone: quote.companyPhone || '',
    clientEmail: quote.companyEmail || '',
    companyLocation: quote.companyAddress || '',
    channel: 'Web',
    status: 'cotizacion',
    columnId: 'cotizacion',
    seller: quote.createdBySeller || actorName || 'General',
    branch: quote.branch || fallbackBranch || 'Pampero Maipú',
    totalUnits: quote.totalUnits,
    totalEstimated: quote.total,
    expectedPaymentMethod: quote.expectedPaymentMethod,
    expectedPaymentNotes: quote.expectedPaymentNotes,
    paymentMethod: mappedCrmPaymentMethod || undefined,
    observations: obsDetails,
    items: crmItems,
    quotePdfUrl: pdfDataUrl,
    quotePdfName: pdfFileName,
    quotePdfUploadedAt: nowIso,
    quotePdfUploadedBy: actorName,
    updatedAt: nowIso,
  };
}
