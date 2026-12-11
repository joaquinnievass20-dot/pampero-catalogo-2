import {
  CRMOrder,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesHistorialCobroRecord,
} from '../types';
import { getTodayIsoLocal, toSalesDisplayDate } from './salesHelpers';
import { planBatchUpdatesForRowDeletion } from './salesBaseTableHelpers';

export const normalizeComprobanteKey = (raw?: string): string =>
  String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

export const isVoidedHistoryRecord = (record?: SalesHistorialCobroRecord | null): boolean => {
  if (!record) return false;
  if (record.recordType === 'anulada') return true;
  return String(record.medioPago || '').trim().toUpperCase() === 'ANULADA';
};

export const getVoidedComprobanteSet = (
  historialCobros: SalesHistorialCobroRecord[]
): Set<string> => {
  const set = new Set<string>();
  (historialCobros || []).forEach((h) => {
    if (isVoidedHistoryRecord(h)) {
      const k = normalizeComprobanteKey(h.comprobante);
      if (k) set.add(k);
    }
  });
  return set;
};

export interface VoidCuentaCorrientePlan {
  historyRecord: SalesHistorialCobroRecord;
  batchesToUpdate: SalesBatchRecord[];
  batchIdsToDelete: string[];
  removedBaseGeneralRows: number;
  updatedCrmOrders: CRMOrder[];
}

/**
 * Planifica de forma pura y determinística la anulación de una factura en Cuenta Corriente:
 * 1) Crea el registro ANULADA en Historial_Cobros (sin computar como dinero cobrado).
 * 2) Elimina TODAS las filas de esa factura en Base_General (conservando el resto de filas del mismo lote,
 *    y marcando para borrado únicamente los lotes que queden vacíos).
 * 3) Desvincula la factura de cualquier ficha CRM enlazada y recalcula `totalInvoiced` sin quedar en negativo.
 */
export const planVoidCuentaCorrienteInvoice = (params: {
  ccRow: SalesCuentaCorrienteRecord;
  batches: SalesBatchRecord[];
  crmOrders?: CRMOrder[];
  actorName: string;
  reason?: string;
  now?: Date;
}): VoidCuentaCorrientePlan => {
  const { ccRow, batches, crmOrders = [], actorName, reason = '', now = new Date() } = params;
  const compKey = normalizeComprobanteKey(ccRow.comprobante);
  const nowIso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todayDisplay = toSalesDisplayDate(todayIso);
  const cleanReason = reason.trim();

  // 1. Encontrar todas las filas de Base_General pertenecientes a esta factura
  const matchingRowIds = new Set<string>();
  if (compKey) {
    (batches || []).forEach((b) => {
      (b.rows || []).forEach((r) => {
        if (normalizeComprobanteKey(r.factura) === compKey) {
          matchingRowIds.add(r.id);
        }
      });
    });
  }

  const batchPlan = planBatchUpdatesForRowDeletion(batches || [], matchingRowIds, now);

  // 2. Registro histórico marcado explícitamente como ANULADA
  const baseObs = [
    ccRow.observaciones?.trim(),
    cleanReason ? `Motivo anulación: ${cleanReason}` : 'Factura anulada / rechazada',
  ]
    .filter(Boolean)
    .join(' · ');

  const historyRecord: SalesHistorialCobroRecord = {
    id: `hcc-anul-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    cuit: ccRow.cuit || '-',
    cliente: ccRow.cliente,
    fechaFactura: ccRow.fechaFactura,
    fechaFacturaIso: ccRow.fechaFacturaIso,
    comprobante: ccRow.comprobante,
    origen: ccRow.origen,
    monto: ccRow.montoDeuda,
    fechaPago: todayDisplay,
    fechaPagoIso: todayIso,
    medioPago: 'ANULADA',
    recordType: 'anulada',
    voidReason: cleanReason || 'Factura rechazada / anulada',
    observaciones: baseObs,
    settledBy: actorName || 'Administrador',
    settledAt: nowIso,
  };

  // 3. Desvincular la factura de cualquier pedido CRM enlazado
  const updatedCrmOrders: CRMOrder[] = [];
  if (compKey && crmOrders.length > 0) {
    crmOrders.forEach((ord) => {
      const hasById = Boolean(ccRow.linkedCrmOrderId && ord.id === ccRow.linkedCrmOrderId);
      const hasLinkedInv =
        Array.isArray(ord.linkedSalesInvoices) &&
        ord.linkedSalesInvoices.some((inv) => normalizeComprobanteKey(inv.comprobante) === compKey);

      if (!hasById && !hasLinkedInv) return;

      const remainingInvoices = Array.isArray(ord.linkedSalesInvoices)
        ? ord.linkedSalesInvoices.filter((inv) => normalizeComprobanteKey(inv.comprobante) !== compKey)
        : ord.linkedSalesInvoices;

      const currentInvoiced = Number(ord.totalInvoiced) || 0;
      const voidedAmount = Math.max(0, Number(ccRow.montoDeuda) || 0);
      const nextTotalInvoiced =
        currentInvoiced > 0
          ? Math.max(0, Math.round((currentInvoiced - voidedAmount) * 100) / 100)
          : currentInvoiced;

      updatedCrmOrders.push({
        ...ord,
        linkedSalesInvoices: remainingInvoices,
        totalInvoiced: nextTotalInvoiced,
        updatedAt: nowIso,
      });
    });
  }

  return {
    historyRecord,
    batchesToUpdate: batchPlan.batchesToUpdate,
    batchIdsToDelete: batchPlan.batchIdsToDelete,
    removedBaseGeneralRows: batchPlan.deletedRowCount,
    updatedCrmOrders,
  };
};
