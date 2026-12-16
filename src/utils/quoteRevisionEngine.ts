import {
  CRMOrder,
  PriceQuoteLineItem,
  PriceQuoteRecord,
  PriceQuoteRevisionChange,
  PriceQuoteRevisionEntry,
  PriceQuoteStatus,
  PricingSectorRule,
} from '../types';
import { recalculateQuoteTotals } from './pricingEngine';
import { normalizeCompanyKey } from './companyDirectorySync';
import {
  formatExpectedPaymentSummary,
  mapExpectedPaymentToCrmPaymentMethod,
} from './paymentMethodHelpers';

export function isQuoteStatusApproved(status?: PriceQuoteStatus): boolean {
  return status === 'aprobada' || status === 'enviada' || status === 'crm_enviada';
}

function formatMoneySimple(val: number): string {
  return `$${Math.round(Number(val) || 0).toLocaleString('es-AR')}`;
}

function lineKey(item: PriceQuoteLineItem, idx: number): string {
  const code = String(item.code || '').trim().toUpperCase();
  const name = String(item.name || '').trim().toUpperCase();
  if (code && code !== 'MANUAL') return `CODE:${code}`;
  if (item.id) return `ID:${item.id}`;
  return `IDX:${name || idx}`;
}

/**
 * Calcula un diff estructurado y profesional entre la versión anterior y la nueva de una cotización.
 */
export function computeQuoteRevisionDiff(
  prev: PriceQuoteRecord,
  next: PriceQuoteRecord
): PriceQuoteRevisionChange[] {
  const changes: PriceQuoteRevisionChange[] = [];

  const prevMap = new Map<string, PriceQuoteLineItem>();
  (prev.items || []).forEach((it, idx) => prevMap.set(lineKey(it, idx), it));

  const nextMap = new Map<string, PriceQuoteLineItem>();
  (next.items || []).forEach((it, idx) => nextMap.set(lineKey(it, idx), it));

  // 1. Ítems agregados o modificados
  nextMap.forEach((nItem, key) => {
    const pItem = prevMap.get(key);
    if (!pItem) {
      changes.push({
        type: 'added',
        code: nItem.code,
        name: nItem.name,
        newQty: nItem.quantity,
        newUnitPrice: nItem.unitPrice + (nItem.logoUnitCost || 0),
        summary: `Sumó ${nItem.quantity} u. de ${nItem.name} (${nItem.code})`,
      });
      return;
    }

    if (Number(pItem.quantity || 0) !== Number(nItem.quantity || 0)) {
      const delta = Number(nItem.quantity || 0) - Number(pItem.quantity || 0);
      const sign = delta > 0 ? `+${delta}` : `${delta}`;
      changes.push({
        type: 'qty_changed',
        code: nItem.code,
        name: nItem.name,
        oldQty: pItem.quantity,
        newQty: nItem.quantity,
        summary: `${nItem.name} (${nItem.code}): ${pItem.quantity} → ${nItem.quantity} u. (${sign})`,
      });
    }

    const oldPrice = Math.round((pItem.unitPrice || 0) + (pItem.logoUnitCost || 0));
    const newPrice = Math.round((nItem.unitPrice || 0) + (nItem.logoUnitCost || 0));
    if (oldPrice !== newPrice) {
      changes.push({
        type: 'price_changed',
        code: nItem.code,
        name: nItem.name,
        oldUnitPrice: oldPrice,
        newUnitPrice: newPrice,
        summary: `Precio unit. ${nItem.name}: ${formatMoneySimple(oldPrice)} → ${formatMoneySimple(newPrice)}`,
      });
    }
  });

  // 2. Ítems quitados
  prevMap.forEach((pItem, key) => {
    if (!nextMap.has(key)) {
      changes.push({
        type: 'removed',
        code: pItem.code,
        name: pItem.name,
        oldQty: pItem.quantity,
        oldUnitPrice: pItem.unitPrice + (pItem.logoUnitCost || 0),
        summary: `Quitó ${pItem.quantity} u. de ${pItem.name} (${pItem.code})`,
      });
    }
  });

  // 3. Condiciones comerciales / IVA / modo de precio / validez
  const condDiffs: string[] = [];
  if (prev.priceMode !== next.priceMode) {
    condDiffs.push(`modo de precio (${prev.priceMode} → ${next.priceMode})`);
  }
  if (Boolean(prev.applyIva) !== Boolean(next.applyIva)) {
    condDiffs.push(next.applyIva ? 'activó IVA' : 'quitó IVA');
  }
  if (Number(prev.advancePct || 0) !== Number(next.advancePct || 0)) {
    condDiffs.push(
      `adelanto ${Math.round((prev.advancePct || 0) * 100)}% → ${Math.round((next.advancePct || 0) * 100)}%`
    );
  }
  if ((prev.validityText || '').trim() !== (next.validityText || '').trim()) {
    condDiffs.push(`validez "${prev.validityText || '-'}" → "${next.validityText || '-'}"`);
  }
  if ((prev.commercialAgreement || '').trim() !== (next.commercialAgreement || '').trim()) {
    condDiffs.push('acuerdo comercial actualizado');
  }
  const prevPayMethod = prev.expectedPaymentMethod || 'a_definir';
  const nextPayMethod = next.expectedPaymentMethod || 'a_definir';
  const prevPayNotes = (prev.expectedPaymentNotes || '').trim();
  const nextPayNotes = (next.expectedPaymentNotes || '').trim();
  if (prevPayMethod !== nextPayMethod || prevPayNotes !== nextPayNotes) {
    condDiffs.push(
      `medio de pago (${formatExpectedPaymentSummary(prevPayMethod, prevPayNotes)} → ${formatExpectedPaymentSummary(nextPayMethod, nextPayNotes)})`
    );
  }
  if ((prev.conditionsText || '').trim() !== (next.conditionsText || '').trim()) {
    condDiffs.push('condiciones actualizadas');
  }

  if (condDiffs.length > 0) {
    changes.push({
      type: 'conditions_changed',
      summary: `Condiciones: ${condDiffs.join(', ')}`,
    });
  }

  return changes;
}

export interface BuildRevisionParams {
  previousQuote: PriceQuoteRecord;
  updatedDraft: PriceQuoteRecord;
  sectorRules?: Record<string, PricingSectorRule>;
  editedBy: string;
  source: 'cotizador' | 'ficha_empresa';
  reason?: string;
  isApprover: boolean;
  overrideStatus?: PriceQuoteStatus;
  nowIso?: string;
}

/**
 * Recalcula totales, detecta si hubo cambios reales respecto a la versión guardada,
 * genera la nueva entrada de historial (v2, v3, ...) y aplica regla de re-aprobación si corresponde.
 */
export function buildUpdatedQuoteWithRevision(params: BuildRevisionParams): {
  quote: PriceQuoteRecord;
  revisionEntry: PriceQuoteRevisionEntry | null;
  requiresReapproval: boolean;
} {
  const {
    previousQuote,
    updatedDraft,
    sectorRules,
    editedBy,
    source,
    reason,
    isApprover,
    overrideStatus,
    nowIso = new Date().toISOString(),
  } = params;

  const recalculated = recalculateQuoteTotals(updatedDraft, sectorRules);
  const changes = computeQuoteRevisionDiff(previousQuote, recalculated);

  const prevVersion = Math.max(1, Number(previousQuote.revisionNumber) || 1);
  const existingHistory = Array.isArray(previousQuote.revisionHistory)
    ? previousQuote.revisionHistory
    : [];

  if (changes.length === 0) {
    const finalStatus = overrideStatus || recalculated.status || previousQuote.status || 'borrador';
    return {
      quote: {
        ...recalculated,
        status: finalStatus,
        revisionNumber: prevVersion,
        revisionHistory: existingHistory,
        updatedAt: nowIso,
      },
      revisionEntry: null,
      requiresReapproval: false,
    };
  }

  const wasApproved = isQuoteStatusApproved(previousQuote.status);
  const requiresReapproval = wasApproved && !isApprover;

  let nextStatus: PriceQuoteStatus =
    overrideStatus || recalculated.status || previousQuote.status || 'borrador';

  if (requiresReapproval) {
    nextStatus = 'pendiente_aprobacion';
  } else if (!isApprover && isQuoteStatusApproved(nextStatus) && !wasApproved) {
    nextStatus = 'borrador';
  }

  const nextVersion = prevVersion + 1;
  const revisionEntry: PriceQuoteRevisionEntry = {
    id: `REV-${nextVersion}-${Date.now()}`,
    version: nextVersion,
    editedAt: nowIso,
    editedBy: editedBy.trim() || 'Equipo Pampero',
    source,
    reason: reason?.trim() || undefined,
    previousStatus: previousQuote.status,
    newStatus: nextStatus,
    previousUnits: Number(previousQuote.totalUnits) || 0,
    newUnits: Number(recalculated.totalUnits) || 0,
    previousTotal: Number(previousQuote.total) || 0,
    newTotal: Number(recalculated.total) || 0,
    changes,
  };

  const nextQuote: PriceQuoteRecord = {
    ...recalculated,
    status: nextStatus,
    revisionNumber: nextVersion,
    revisionHistory: [revisionEntry, ...existingHistory].slice(0, 50),
    ...(requiresReapproval
      ? {
          approvalRequestedAt: nowIso,
          approvalRequestedBy: editedBy.trim() || 'Equipo Pampero',
          approvedAt: undefined,
          approvedBy: undefined,
        }
      : {}),
    updatedAt: nowIso,
  };

  return {
    quote: nextQuote,
    revisionEntry,
    requiresReapproval,
  };
}

/**
 * Construye los ítems de CRMOrder y el registro de observación sincronizados con la cotización revisada.
 */
export function syncCRMOrderFromRevisedQuote(
  order: CRMOrder,
  revisedQuote: PriceQuoteRecord,
  revisionEntry: PriceQuoteRevisionEntry | null,
  actorName: string,
  nowIso = new Date().toISOString()
): CRMOrder {
  const crmItems = (revisedQuote.items || []).map((it) => {
    const sizeEntries = Object.entries(it.sizes || {}).filter(([, c]) => Number(c) > 0);
    return {
      code: it.code,
      name: it.name,
      quantity: it.quantity,
      size: sizeEntries.length > 0 ? sizeEntries.map(([s, c]) => `${s}(${c})`).join(', ') : 'A confirmar',
      color: 'Estándar',
      unitPrice: Math.round((it.unitPrice || 0) + (it.logoUnitCost || 0)),
    };
  });

  const versionLabel = `v${revisedQuote.revisionNumber || 1}`;
  const summaryLines = revisionEntry
    ? revisionEntry.changes.slice(0, 4).map((c) => `• ${c.summary}`).join(' | ')
    : '';
  const obsLine = `[Cotización #${revisedQuote.quoteNumber} actualizada a ${versionLabel} · ${revisedQuote.totalUnits} u. · ${formatMoneySimple(revisedQuote.total)}${revisionEntry?.reason ? ` · Motivo: ${revisionEntry.reason}` : ''}${summaryLines ? ` · ${summaryLines}` : ''}]`;

  const prevHistory = Array.isArray(order.observationHistory) ? order.observationHistory : [];
  const nextObsEntry = {
    id: `OBS-QREV-${Date.now()}`,
    observationDate: nowIso.slice(0, 10),
    text: obsLine,
    author: actorName.trim() || 'Equipo Pampero',
    createdAt: nowIso,
  };

  const mappedCrmPay = mapExpectedPaymentToCrmPaymentMethod(revisedQuote.expectedPaymentMethod);

  return {
    ...order,
    quoteId: revisedQuote.id,
    totalUnits: revisedQuote.totalUnits,
    totalEstimated: revisedQuote.total,
    expectedPaymentMethod: revisedQuote.expectedPaymentMethod ?? order.expectedPaymentMethod,
    expectedPaymentNotes:
      revisedQuote.expectedPaymentNotes !== undefined
        ? revisedQuote.expectedPaymentNotes
        : order.expectedPaymentNotes,
    paymentMethod: order.paymentMethod || mappedCrmPay || undefined,
    items: crmItems,
    observations: order.observations ? `${order.observations}\n${obsLine}` : obsLine,
    observationDate: nowIso.slice(0, 10),
    observationHistory: [nextObsEntry, ...prevHistory],
    updatedAt: nowIso,
  };
}

/**
 * Encuentra la cotización vinculada a un pedido de Ficha de Empresa.
 */
export function findLinkedQuoteForOrder(
  order: CRMOrder | null | undefined,
  quotes: PriceQuoteRecord[]
): PriceQuoteRecord | null {
  if (!order || !Array.isArray(quotes) || quotes.length === 0) return null;
  if (order.quoteId) {
    const byId = quotes.find((q) => q.id === order.quoteId);
    if (byId) return byId;
  }
  const byLinkedOrder = quotes.find((q) => q.linkedCrmOrderId === order.id);
  if (byLinkedOrder) return byLinkedOrder;
  const ordNum = String(order.orderNumber || '').replace(/^P-/i, '').trim();
  if (ordNum) {
    const byNum = quotes.find((q) => String(q.quoteNumber || '').trim() === ordNum);
    if (byNum) return byNum;
  }
  const orderCompanyKey = normalizeCompanyKey(order.clientName);
  if (orderCompanyKey) {
    const matchingApproved = quotes
      .filter(
        (q) =>
          isQuoteStatusApproved(q.status) &&
          (!q.linkedCrmOrderId || q.linkedCrmOrderId === order.id) &&
          normalizeCompanyKey(q.companyName) === orderCompanyKey
      )
      .sort((a, b) => (b.updatedAt || b.dateIso || '').localeCompare(a.updatedAt || a.dateIso || ''));
    if (matchingApproved.length > 0) return matchingApproved[0];
  }
  return null;
}
