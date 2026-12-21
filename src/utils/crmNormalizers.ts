import { CRMOrder, LeadVisit, SupplierOrder } from '../types';
import { fixUtf8Encoding, sanitizeObjectEncoding } from './encodingUtils';
import { resolveConfiguredBranchName } from './rrhhBranches';

export function excelSerialToIsoDate(serial: number): string {
  if (!isFinite(serial) || serial < 20000 || serial > 80000) return '';
  try {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
    const d = new Date(utcMs);
    if (isNaN(d.getTime())) return '';
    const y = d.getUTCFullYear();
    if (y < 1990 || y > 2100) return '';
    return d.toISOString().split('T')[0];
  } catch {
    return '';
  }
}

export function normalizeCRMDateValue(val: any, fallbackIso = ''): string {
  if (val === null || val === undefined || val === '') return fallbackIso;
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return fallbackIso;
    const y = val.getFullYear();
    return y >= 1990 && y <= 2100 ? val.toISOString().split('T')[0] : fallbackIso;
  }
  if (typeof val === 'number') {
    const fromSerial = excelSerialToIsoDate(val);
    return fromSerial || fallbackIso;
  }
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    try {
      const d = val.toDate();
      if (d instanceof Date && !isNaN(d.getTime()) && d.getFullYear() >= 1990 && d.getFullYear() <= 2100) {
        return d.toISOString().split('T')[0];
      }
    } catch {}
    return fallbackIso;
  }

  const s = fixUtf8Encoding(String(val)).trim();
  if (!s) return fallbackIso;

  // Guard against corrupt strings saved from Excel serials like "46295" or "46295-01" or "46295.0"
  const serialMatch = s.match(/^(\d{5})(?:[-/.]\d+)?$/);
  if (serialMatch) {
    const conv = excelSerialToIsoDate(Number(serialMatch[1]));
    if (conv) return conv;
  }

  // Standard YYYY-MM-DD or ISO datetime
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${isoMatch[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or D/M/YY
  const slashMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]);
    let year = Number(slashMatch[3]);
    if (slashMatch[3].length === 2) year += 2000;
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Numeric float string
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const conv = excelSerialToIsoDate(Math.floor(Number(s)));
    if (conv) return conv;
  }

  const parsed = new Date(s);
  if (!isNaN(parsed.getTime()) && parsed.getFullYear() >= 1990 && parsed.getFullYear() <= 2100) {
    return parsed.toISOString().split('T')[0];
  }

  return fallbackIso;
}

export function safeCellString(val: any): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? '' : val.toISOString().split('T')[0];
  }
  if (typeof val === 'number') {
    if (!isFinite(val)) return '';
    return Number.isInteger(val) ? String(val) : String(val);
  }
  if (typeof val === 'boolean') {
    return val ? 'SI' : 'NO';
  }
  if (typeof val === 'object') {
    if (typeof val.toDate === 'function') {
      try {
        const d = val.toDate();
        return d instanceof Date && !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
      } catch {
        return '';
      }
    }
    return '';
  }
  return fixUtf8Encoding(String(val)).trim();
}

export function safeCellNumber(val: any): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  let str = safeCellString(val).replace(/\$/g, '').trim();
  if (!str) return 0;
  if (str.includes('.') && str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes('.') && !str.includes(',')) {
    const parts = str.split('.');
    if (parts[parts.length - 1].length === 3) {
      str = str.replace(/\./g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  str = str.replace(/[^0-9.-]/g, '');
  const n = parseFloat(str);
  return isFinite(n) ? n : 0;
}

export function sanitizeFirestoreDocId(raw: any, prefix: string, fallbackSeed?: string | number): string {
  const cleaned = safeCellString(raw)
    .replace(/[/\\?#\[\]]+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 120)
    .trim();

  if (cleaned && cleaned !== '.' && cleaned !== '..') {
    return cleaned;
  }
  const seed = fallbackSeed !== undefined ? `${fallbackSeed}-` : '';
  return `${prefix}-${Date.now()}-${seed}${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeLeadVisit(raw: any, indexFallback?: number): LeadVisit {
  const sanitized = raw && typeof raw === 'object' ? sanitizeObjectEncoding(raw) : {};
  const id = sanitizeFirestoreDocId(sanitized.id, 'vis', indexFallback);
  const col = safeCellString(
    sanitized.columnId || sanitized.step || sanitized.kanbanStep || sanitized.status
  );

  // Map status/column cleanly
  let resolvedStep = col || 'primer_contacto';
  if (resolvedStep === 'programada') resolvedStep = 'primer_contacto';
  else if (resolvedStep === 'realizada') resolvedStep = 'reunion';
  else if (resolvedStep === 'presupuesto_enviado') resolvedStep = 'previo_cotizacion';
  else if (resolvedStep === 'cerrada') resolvedStep = 'convertida';

  const statusValue =
    resolvedStep === 'convertida'
      ? 'cerrada'
      : resolvedStep === 'previo_cotizacion'
      ? 'presupuesto_enviado'
      : resolvedStep === 'reunion'
      ? 'realizada'
      : 'programada';

  const rawUnits = sanitized.estimatedUnits;
  const parsedUnits =
    rawUnits !== undefined && rawUnits !== null && rawUnits !== ''
      ? Math.max(0, Math.round(safeCellNumber(rawUnits)))
      : undefined;

  const todayIso = new Date().toISOString().split('T')[0];

  return {
    ...sanitized,
    id,
    trackingCode: safeCellString(sanitized.trackingCode) || undefined,
    date: normalizeCRMDateValue(sanitized.date, '') || normalizeCRMDateValue(sanitized.createdAt, todayIso),
    companyName: safeCellString(sanitized.companyName) || 'Empresa',
    contactName: safeCellString(sanitized.contactName),
    phone: safeCellString(sanitized.phone),
    email: safeCellString(sanitized.email),
    companyLocation: safeCellString(sanitized.companyLocation) || undefined,
    locationUrl: safeCellString(sanitized.locationUrl) || undefined,
    seller: safeCellString(sanitized.seller) || 'Sin asignar',
    secondaryCollaborator: safeCellString(sanitized.secondaryCollaborator) || undefined,
    registeredByBranchAccount: safeCellString(sanitized.registeredByBranchAccount) || undefined,
    branch: resolveConfiguredBranchName(safeCellString(sanitized.branch) || 'Pampero Maipú', undefined, false),
    status: (safeCellString(sanitized.status) || statusValue) as any,
    columnId: safeCellString(sanitized.columnId) || resolvedStep,
    step: safeCellString(sanitized.step) || resolvedStep,
    kanbanStep: safeCellString(sanitized.kanbanStep) || resolvedStep,
    objective: safeCellString(sanitized.objective),
    nextStep: safeCellString(sanitized.nextStep),
    nextStepDate: normalizeCRMDateValue(sanitized.nextStepDate, ''),
    estimatedUnits: parsedUnits,
    notes: safeCellString(sanitized.notes),
    observationDate: normalizeCRMDateValue(sanitized.observationDate, '') || undefined,
    reminderDate: normalizeCRMDateValue(sanitized.reminderDate, '') || undefined,
    reminderTime: safeCellString(sanitized.reminderTime) || undefined,
    reminderNote: safeCellString(sanitized.reminderNote) || undefined,
    observationHistory: Array.isArray(sanitized.observationHistory) ? sanitized.observationHistory : undefined,
    originVisitId: safeCellString(sanitized.originVisitId) || undefined,
    archivedToHistory: typeof sanitized.archivedToHistory === 'boolean' ? sanitized.archivedToHistory : undefined,
    archivedAt: safeCellString(sanitized.archivedAt) || undefined,
    promotedOrderId: safeCellString(sanitized.promotedOrderId) || undefined,
    promotedAt: safeCellString(sanitized.promotedAt) || undefined,
    restoredFromHistory: typeof sanitized.restoredFromHistory === 'boolean' ? sanitized.restoredFromHistory : undefined,
    rejected: typeof sanitized.rejected === 'boolean' ? sanitized.rejected : undefined,
    rejectionReason: safeCellString(sanitized.rejectionReason) || undefined,
    rejectedAt: safeCellString(sanitized.rejectedAt) || undefined,
    rejectedBy: safeCellString(sanitized.rejectedBy) || undefined,
    createdAt: safeCellString(sanitized.createdAt) || new Date().toISOString(),
    updatedAt: safeCellString(sanitized.updatedAt) || new Date().toISOString(),
  } as LeadVisit;
}

export function normalizeClientApprovalStatus(
  val: any
): 'pendiente' | 'aprobada' | 'rechazada' | undefined {
  const s = safeCellString(val).toLowerCase();
  if (!s) return undefined;
  if (s === 'aprobada' || s === 'approved' || s === 'aceptada' || s === 'accepted') return 'aprobada';
  if (s === 'rechazada' || s === 'rejected' || s === 'no_aceptada') return 'rechazada';
  if (s === 'pendiente' || s === 'pending') return 'pendiente';
  return undefined;
}

export function normalizeCRMOrder(raw: any, indexFallback?: number): CRMOrder {
  const sanitized = raw && typeof raw === 'object' ? sanitizeObjectEncoding(raw) : {};
  const id = sanitizeFirestoreDocId(sanitized.id, 'ord', indexFallback);
  const statusStr = safeCellString(sanitized.status || sanitized.columnId || 'cotizacion') || 'cotizacion';
  const todayIso = new Date().toISOString().split('T')[0];

  return {
    ...sanitized,
    id,
    orderNumber: safeCellString(sanitized.orderNumber) || safeCellString(sanitized.trackingCode) || id,
    trackingCode: safeCellString(sanitized.trackingCode) || undefined,
    originVisitId: safeCellString(sanitized.originVisitId) || undefined,
    quoteId: safeCellString(sanitized.quoteId) || undefined,
    userId: safeCellString(sanitized.userId) || undefined,
    date: normalizeCRMDateValue(sanitized.date, '') || normalizeCRMDateValue(sanitized.createdAt, todayIso),
    createdAt: safeCellString(sanitized.createdAt) || undefined,
    clientName: safeCellString(sanitized.clientName) || 'Cliente',
    clientPhone: safeCellString(sanitized.clientPhone),
    clientEmail: safeCellString(sanitized.clientEmail),
    clientType: sanitized.clientType === 'consumidor_final' ? 'consumidor_final' : 'empresa',
    nearestBranch: safeCellString(sanitized.nearestBranch) || undefined,
    companyLocation: safeCellString(sanitized.companyLocation) || undefined,
    locationUrl: safeCellString(sanitized.locationUrl) || undefined,
    channel: sanitized.channel || undefined,
    status: statusStr as any,
    columnId: safeCellString(sanitized.columnId) || statusStr,
    seller: safeCellString(sanitized.seller) || 'Sin asignar',
    secondaryCollaborator: safeCellString(sanitized.secondaryCollaborator) || undefined,
    registeredByBranchAccount: safeCellString(sanitized.registeredByBranchAccount) || undefined,
    branch: resolveConfiguredBranchName(safeCellString(sanitized.branch) || 'Pampero Maipú', undefined, false),
    totalUnits: Math.max(0, Math.round(safeCellNumber(sanitized.totalUnits))),
    totalEstimated: Math.max(0, Math.round(safeCellNumber(sanitized.totalEstimated))),
    totalInvoiced:
      sanitized.totalInvoiced !== undefined && sanitized.totalInvoiced !== null && sanitized.totalInvoiced !== ''
        ? Math.max(0, Math.round(safeCellNumber(sanitized.totalInvoiced)))
        : undefined,
    billingStatus:
      sanitized.billingStatus === 'facturado_total' ||
      sanitized.billingStatus === 'facturado_parcial' ||
      sanitized.billingStatus === 'sin_facturar'
        ? sanitized.billingStatus
        : undefined,
    quotePdfUrl: safeCellString(sanitized.quotePdfUrl) || undefined,
    quotePdfName: safeCellString(sanitized.quotePdfName) || undefined,
    quotePdfUploadedAt: safeCellString(sanitized.quotePdfUploadedAt) || undefined,
    quotePdfUploadedBy: safeCellString(sanitized.quotePdfUploadedBy) || undefined,
    invoicePdfUrl: safeCellString(sanitized.invoicePdfUrl) || undefined,
    invoicePdfName: safeCellString(sanitized.invoicePdfName) || undefined,
    invoicePdfUploadedAt: safeCellString(sanitized.invoicePdfUploadedAt) || undefined,
    invoicePdfUploadedBy: safeCellString(sanitized.invoicePdfUploadedBy) || undefined,
    prepTags: Array.isArray(sanitized.prepTags) ? sanitized.prepTags : undefined,
    blockReason: safeCellString(sanitized.blockReason) || undefined,
    clientApprovalStatus: normalizeClientApprovalStatus(sanitized.clientApprovalStatus),
    clientApprovalDate: safeCellString(sanitized.clientApprovalDate) || undefined,
    clientRejectionReason: safeCellString(sanitized.clientRejectionReason) || undefined,
    clientRejectionDate: safeCellString(sanitized.clientRejectionDate) || undefined,
    rejected:
      typeof sanitized.rejected === 'boolean'
        ? sanitized.rejected
        : normalizeClientApprovalStatus(sanitized.clientApprovalStatus) === 'rechazada'
          ? true
          : undefined,
    rejectionReason:
      safeCellString(sanitized.rejectionReason) ||
      safeCellString(sanitized.clientRejectionReason) ||
      undefined,
    rejectedAt:
      safeCellString(sanitized.rejectedAt) ||
      safeCellString(sanitized.clientRejectionDate) ||
      undefined,
    rejectedBy: safeCellString(sanitized.rejectedBy) || undefined,
    observations: safeCellString(sanitized.observations),
    observationDate: normalizeCRMDateValue(sanitized.observationDate, '') || undefined,
    reminderDate: normalizeCRMDateValue(sanitized.reminderDate, '') || undefined,
    reminderTime: safeCellString(sanitized.reminderTime) || undefined,
    reminderNote: safeCellString(sanitized.reminderNote) || undefined,
    observationHistory: Array.isArray(sanitized.observationHistory) ? sanitized.observationHistory : undefined,
    shortages: Array.isArray(sanitized.shortages) ? sanitized.shortages : undefined,
    archivedToHistory: typeof sanitized.archivedToHistory === 'boolean' ? sanitized.archivedToHistory : undefined,
    archivedAt: safeCellString(sanitized.archivedAt) || undefined,
    retiredAt: safeCellString(sanitized.retiredAt) || undefined,
    updatedAt: safeCellString(sanitized.updatedAt) || new Date().toISOString(),
  } as CRMOrder;
}

export function normalizeSupplierOrder(raw: any, indexFallback?: number): SupplierOrder {
  const sanitized = raw && typeof raw === 'object' ? sanitizeObjectEncoding(raw) : {};
  const id = sanitizeFirestoreDocId(sanitized.id, 'sup', indexFallback);
  const statusStr = (safeCellString(sanitized.status) || 'borrador') as any;
  const todayIso = new Date().toISOString().split('T')[0];

  return {
    ...sanitized,
    id,
    orderNumber: safeCellString(sanitized.orderNumber) || `PROV-${id.slice(-4)}`,
    supplierName: safeCellString(sanitized.supplierName) || 'Macata',
    orderDate: normalizeCRMDateValue(sanitized.orderDate, todayIso),
    estimatedArrivalDate: normalizeCRMDateValue(sanitized.estimatedArrivalDate, ''),
    actualArrivalDate: normalizeCRMDateValue(sanitized.actualArrivalDate, '') || undefined,
    status: statusStr,
    itemsCount: Math.max(0, Math.round(safeCellNumber(sanitized.itemsCount))),
    receivedItemsCount:
      sanitized.receivedItemsCount !== undefined && sanitized.receivedItemsCount !== null && sanitized.receivedItemsCount !== ''
        ? Math.max(0, Math.round(safeCellNumber(sanitized.receivedItemsCount)))
        : undefined,
    shortageIds: Array.isArray(sanitized.shortageIds) ? sanitized.shortageIds : undefined,
    totalAmount: Math.max(0, Math.round(safeCellNumber(sanitized.totalAmount))),
    itemsDescription: safeCellString(sanitized.itemsDescription),
    trackingNumber: safeCellString(sanitized.trackingNumber) || undefined,
    branchDestination: resolveConfiguredBranchName(safeCellString(sanitized.branchDestination) || 'Pampero Maipú', undefined, false),
    responsibleStaff: safeCellString(sanitized.responsibleStaff) || 'Itatí',
    notes: safeCellString(sanitized.notes),
    createdAt: safeCellString(sanitized.createdAt) || new Date().toISOString(),
    updatedAt: safeCellString(sanitized.updatedAt) || new Date().toISOString(),
  } as SupplierOrder;
}
