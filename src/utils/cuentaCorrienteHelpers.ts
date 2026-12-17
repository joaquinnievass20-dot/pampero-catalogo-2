import {
  CRMOrder,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../types';
import {
  classifySalesPaymentBucket,
  formatSalesMesAnioPago,
  SalesPaymentBucket,
  toSalesDisplayDate,
} from './salesHelpers';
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

export const getSettledComprobanteSet = (
  historialCobros: SalesHistorialCobroRecord[]
): Set<string> => {
  const set = new Set<string>();
  (historialCobros || []).forEach((h) => {
    if (!isVoidedHistoryRecord(h)) {
      const k = normalizeComprobanteKey(h.comprobante);
      if (k) set.add(k);
    }
  });
  return set;
};

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export interface SettleCuentaCorrientePlan {
  batchesToUpdate: SalesBatchRecord[];
  settledHistory: SalesHistorialCobroRecord[];
  settledCCIds: string[];
  updatedCrmOrders: CRMOrder[];
  matchedBaseRowsCount: number;
  matchedInvoicesCount: number;
  unmatchedComprobantes: string[];
  invalidPaymentRows: Array<{ id: string; comprobante: string; medioPago: string }>;
  settledBucketTotals: Record<Exclude<SalesPaymentBucket, 'cuentaCorriente'>, number>;
}

/**
 * Planifica de forma pura la liquidación/ejecución de cobros de Cuenta Corriente:
 * - Usa classifySalesPaymentBucket (NUNCA manda MP/Transferencia/desconocidos a Crédito).
 * - Empareja comprobantes normalizados contra Base_General y fichas Gestión.
 * - Reporta explícitamente si alguna factura no encontró filas pendientes en Base_General.
 */
export const planSettleCuentaCorrientePayments = (params: {
  toSettle: SalesCuentaCorrienteRecord[];
  batches: SalesBatchRecord[];
  crmOrders?: CRMOrder[];
  actorName: string;
  now?: Date;
}): SettleCuentaCorrientePlan => {
  const { toSettle, batches, crmOrders = [], actorName, now = new Date() } = params;
  const nowIso = now.toISOString();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const settledHistory: SalesHistorialCobroRecord[] = [];
  const settledCCIds: string[] = [];
  const modifiedBatchesMap = new Map<string, SalesBatchRecord>();
  const modifiedCrmOrdersMap = new Map<string, CRMOrder>();
  const unmatchedComprobantes: string[] = [];
  const invalidPaymentRows: Array<{ id: string; comprobante: string; medioPago: string }> = [];
  const settledBucketTotals: Record<Exclude<SalesPaymentBucket, 'cuentaCorriente'>, number> = {
    efectivo: 0,
    debito: 0,
    credito: 0,
    mercadoPago: 0,
    modo: 0,
    cheque: 0,
  };

  let matchedBaseRowsCount = 0;
  let matchedInvoicesCount = 0;

  (toSettle || []).forEach((ccRow, idx) => {
    const rawMethod = String(ccRow.medioPago || '').trim();
    const bucket = classifySalesPaymentBucket(rawMethod);
    if (!bucket || bucket === 'cuentaCorriente') {
      invalidPaymentRows.push({
        id: ccRow.id,
        comprobante: ccRow.comprobante,
        medioPago: rawMethod,
      });
      return;
    }

    const compKey = normalizeComprobanteKey(ccRow.comprobante);
    const payMethodLabel = rawMethod.toUpperCase() === 'MP' ? 'MERCADO PAGO' : rawMethod.toUpperCase();
    const payIso =
      ccRow.fechaPagoIso && /^\d{4}-\d{2}-\d{2}$/.test(ccRow.fechaPagoIso)
        ? ccRow.fechaPagoIso
        : todayIso;
    const payDisplay = toSalesDisplayDate(payIso);
    const mesAnioPago = formatSalesMesAnioPago(payIso);

    let invoiceMatchedRows = 0;

    (batches || []).forEach((b) => {
      const targetBatch = modifiedBatchesMap.get(b.id) || b;
      let changed = false;
      const nextRows = (targetBatch.rows || []).map((r) => {
        if (compKey && normalizeComprobanteKey(r.factura) === compKey) {
          const ccAmount = Number(r.cuentaCorriente) || 0;
          if (ccAmount > 0) {
            changed = true;
            invoiceMatchedRows += 1;
            const nextRow: SalesGeneralRow = {
              ...r,
              cuentaCorriente: 0,
              efectivo: bucket === 'efectivo' ? round2((Number(r.efectivo) || 0) + ccAmount) : Number(r.efectivo) || 0,
              debito: bucket === 'debito' ? round2((Number(r.debito) || 0) + ccAmount) : Number(r.debito) || 0,
              credito: bucket === 'credito' ? round2((Number(r.credito) || 0) + ccAmount) : Number(r.credito) || 0,
              mercadoPago:
                bucket === 'mercadoPago'
                  ? round2((Number(r.mercadoPago) || 0) + ccAmount)
                  : Number(r.mercadoPago) || 0,
              modo: bucket === 'modo' ? round2((Number(r.modo) || 0) + ccAmount) : Number(r.modo) || 0,
              cheque: bucket === 'cheque' ? round2((Number(r.cheque) || 0) + ccAmount) : Number(r.cheque) || 0,
              paymentDateIso: payIso,
              fechaPago: payDisplay,
              mesAnioPago,
            };
            return nextRow;
          }
        }
        return r;
      });

      if (changed) {
        modifiedBatchesMap.set(b.id, {
          ...targetBatch,
          rows: nextRows,
          updatedAt: nowIso,
        });
      }
    });

    if (invoiceMatchedRows > 0) {
      matchedInvoicesCount += 1;
      matchedBaseRowsCount += invoiceMatchedRows;
    } else if (compKey) {
      unmatchedComprobantes.push(ccRow.comprobante);
    }

    settledBucketTotals[bucket] = round2(settledBucketTotals[bucket] + (Number(ccRow.montoDeuda) || 0));

    settledHistory.push({
      id: `hcc-${now.getTime()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      cuit: ccRow.cuit || '-',
      cliente: ccRow.cliente,
      fechaFactura: ccRow.fechaFactura,
      fechaFacturaIso: ccRow.fechaFacturaIso,
      comprobante: ccRow.comprobante,
      origen: ccRow.origen,
      monto: round2(Number(ccRow.montoDeuda) || 0),
      fechaPago: payDisplay,
      fechaPagoIso: payIso,
      medioPago: payMethodLabel,
      recordType: 'cobro',
      observaciones: ccRow.observaciones || '',
      settledBy: actorName || 'Administrador',
      settledAt: nowIso,
    });
    settledCCIds.push(ccRow.id);

    // Sincronizar cobro liquidado con Ficha Gestión vinculada
    const matchedOrd =
      (ccRow.linkedCrmOrderId
        ? crmOrders.find((o) => o.id === ccRow.linkedCrmOrderId)
        : undefined) ||
      crmOrders.find(
        (o) =>
          Array.isArray(o.linkedSalesInvoices) &&
          o.linkedSalesInvoices.some((inv) => normalizeComprobanteKey(inv.comprobante) === compKey)
      );

    if (matchedOrd) {
      const baseOrd = modifiedCrmOrdersMap.get(matchedOrd.id) || matchedOrd;
      const paidDelta = Math.max(0, Number(ccRow.montoDeuda) || 0);
      const nextAmountPaid = round2((Number(baseOrd.amountPaid) || 0) + paidDelta);
      const refTotal = Math.max(
        Number(baseOrd.totalInvoiced) || 0,
        Number(baseOrd.totalEstimated) || 0
      );
      const nextPaymentStatus: 'pendiente' | 'parcial' | 'total' =
        nextAmountPaid <= 0
          ? 'pendiente'
          : (refTotal > 0 && nextAmountPaid >= refTotal) || refTotal === 0
          ? 'total'
          : 'parcial';

      const nextLinkedInvoices = Array.isArray(baseOrd.linkedSalesInvoices)
        ? baseOrd.linkedSalesInvoices.map((inv) =>
            normalizeComprobanteKey(inv.comprobante) === compKey
              ? {
                  ...inv,
                  amountPaidNow: round2((Number(inv.amountPaidNow) || 0) + paidDelta),
                  paymentMethod: payMethodLabel || inv.paymentMethod,
                }
              : inv
          )
        : baseOrd.linkedSalesInvoices;

      modifiedCrmOrdersMap.set(matchedOrd.id, {
        ...baseOrd,
        amountPaid: nextAmountPaid,
        paymentStatus: nextPaymentStatus,
        paidAt: nowIso,
        paymentMethod: payMethodLabel || baseOrd.paymentMethod || 'Transferencia',
        linkedSalesInvoices: nextLinkedInvoices,
        updatedAt: nowIso,
      });
    }
  });

  return {
    batchesToUpdate: Array.from(modifiedBatchesMap.values()),
    settledHistory,
    settledCCIds,
    updatedCrmOrders: Array.from(modifiedCrmOrdersMap.values()),
    matchedBaseRowsCount,
    matchedInvoicesCount,
    unmatchedComprobantes,
    invalidPaymentRows,
    settledBucketTotals,
  };
};

export interface SyncReceivablesPlan {
  toAdd: SalesCuentaCorrienteRecord[];
  alreadySettledStillInBase: Array<{ comprobante: string; cliente: string; monto: number }>;
  activeWithoutBaseDebt: SalesCuentaCorrienteRecord[];
  baseGeneralCcTotal: number;
  activeCcTotal: number;
}

/**
 * Compara Base_General contra Cuenta_Corriente e Historial_Cobros para:
 * 1) Traer facturas impagas faltantes sin duplicar ni resucitar facturas ya cobradas/anuladas.
 * 2) Detectar inconsistencias (facturas ya cobradas que siguen con saldo en Base_General o deudas sin respaldo).
 */
export const planSyncReceivablesFromBaseGeneral = (params: {
  allRows: SalesGeneralRow[];
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  now?: Date;
}): SyncReceivablesPlan => {
  const { allRows, cuentaCorriente, historialCobros, now = new Date() } = params;
  const nowIso = now.toISOString();
  const existingComps = new Set(
    (cuentaCorriente || []).map((c) => normalizeComprobanteKey(c.comprobante)).filter(Boolean)
  );
  const voidedComps = getVoidedComprobanteSet(historialCobros || []);
  const settledComps = getSettledComprobanteSet(historialCobros || []);

  const debtsByComp = new Map<
    string,
    {
      rawComprobante: string;
      cliente: string;
      fecha: string;
      fechaIso: string;
      origen: 'Salón' | 'Empresa';
      monto: number;
    }
  >();

  let baseGeneralCcTotal = 0;

  (allRows || []).forEach((r) => {
    const comp = String(r.factura || '').trim();
    const montoCC = Number(r.cuentaCorriente) || 0;
    if (montoCC > 0) {
      baseGeneralCcTotal += montoCC;
    }
    if (comp && montoCC > 0) {
      const key = normalizeComprobanteKey(comp);
      if (voidedComps.has(key)) return;
      const cur = debtsByComp.get(key) || {
        rawComprobante: comp,
        cliente: r.cliente || 'Consumidor Final',
        fecha: r.fecha || toSalesDisplayDate(r.dateIso),
        fechaIso: r.dateIso,
        origen: r.tipoCliente || 'Salón',
        monto: 0,
      };
      cur.monto += montoCC;
      debtsByComp.set(key, cur);
    }
  });

  const toAdd: SalesCuentaCorrienteRecord[] = [];
  const alreadySettledStillInBase: Array<{ comprobante: string; cliente: string; monto: number }> = [];

  let addIdx = 0;
  debtsByComp.forEach((val, key) => {
    if (existingComps.has(key)) return;
    if (settledComps.has(key)) {
      alreadySettledStillInBase.push({
        comprobante: val.rawComprobante,
        cliente: val.cliente,
        monto: round2(val.monto),
      });
      return;
    }
    addIdx += 1;
    toAdd.push({
      id: `cc-imp-${now.getTime()}-${addIdx}-${Math.random().toString(36).slice(2, 6)}`,
      cuit: '-',
      cliente: val.cliente,
      fechaFactura: val.fecha,
      fechaFacturaIso: val.fechaIso,
      comprobante: val.rawComprobante,
      origen: val.origen,
      montoDeuda: round2(val.monto),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });

  const activeWithoutBaseDebt = (cuentaCorriente || []).filter((cc) => {
    const key = normalizeComprobanteKey(cc.comprobante);
    if (!key) return true;
    const hit = debtsByComp.get(key);
    return !hit || hit.monto <= 0;
  });

  const activeCcTotal = round2(
    (cuentaCorriente || []).reduce((sum, c) => sum + (Number(c.montoDeuda) || 0), 0)
  );

  return {
    toAdd,
    alreadySettledStillInBase,
    activeWithoutBaseDebt,
    baseGeneralCcTotal: round2(baseGeneralCcTotal),
    activeCcTotal,
  };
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

type SettledPaymentBucket = Exclude<SalesPaymentBucket, 'cuentaCorriente'>;

const BUCKET_LABELS: Record<SalesPaymentBucket, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  mercadoPago: 'Mercado Pago / Transf.',
  modo: 'MODO',
  cuentaCorriente: 'Cuenta Corriente',
  cheque: 'Cheque',
};

const describeRowPaymentBuckets = (r: SalesGeneralRow): string => {
  const parts: string[] = [];
  if (Math.abs(Number(r.efectivo) || 0) > 0.01) parts.push('Efectivo');
  if (Math.abs(Number(r.debito) || 0) > 0.01) parts.push('Débito');
  if (Math.abs(Number(r.credito) || 0) > 0.01) parts.push('Crédito');
  if (Math.abs(Number(r.mercadoPago) || 0) > 0.01) parts.push('Mercado Pago');
  if (Math.abs(Number(r.modo) || 0) > 0.01) parts.push('MODO');
  if (Math.abs(Number(r.cuentaCorriente) || 0) > 0.01) parts.push('Cuenta Corriente');
  if (Math.abs(Number(r.cheque) || 0) > 0.01) parts.push('Cheque');
  return parts.length > 0 ? parts.join(' + ') : 'Sin medio ($0)';
};

export interface ReconciledInvoicePreview {
  comprobante: string;
  cliente: string;
  fechaPago: string;
  historialMedioPago: string;
  expectedBucketLabel: string;
  baseGeneralCurrentLabel: string;
  rowsCount: number;
  monto: number;
}

export interface ReconcileHistorialToBasePlan {
  batchesToUpdate: SalesBatchRecord[];
  mismatchedInvoices: ReconciledInvoicePreview[];
  mismatchedInvoicesCount: number;
  mismatchedRowsCount: number;
  totalAmountAffected: number;
}

/**
 * Reconcilia de forma pura y quirúrgica Base_General contra Historial_Cobros:
 * Detecta facturas ya cobradas (no anuladas) en Historial_Cobros que al volver a Base_General
 * quedaron mal asignadas (ej. Mercado Pago/Transferencia guardado en Crédito, o todavía en Cuenta Corriente,
 * o sin fecha de pago), y genera los lotes corregidos sin borrar ni tocar ningún otro comprobante.
 */
export const planReconcileBaseGeneralFromHistorialCobros = (params: {
  batches: SalesBatchRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  now?: Date;
}): ReconcileHistorialToBasePlan => {
  const { batches, historialCobros, now = new Date() } = params;
  const nowIso = now.toISOString();

  // 1. Agrupar cobros válidos (no anulados) de Historial_Cobros por comprobante normalizado
  const settledByComp = new Map<
    string,
    {
      comprobante: string;
      cliente: string;
      payIso: string;
      payDisplay: string;
      rawMethods: string[];
      bucketWeights: Partial<Record<SettledPaymentBucket, number>>;
      totalHistAmount: number;
    }
  >();

  (historialCobros || []).forEach((h) => {
    if (isVoidedHistoryRecord(h)) return;
    const compKey = normalizeComprobanteKey(h.comprobante);
    if (!compKey) return;
    const bucket = classifySalesPaymentBucket(h.medioPago);
    if (!bucket || bucket === 'cuentaCorriente') return;

    const existing = settledByComp.get(compKey) || {
      comprobante: h.comprobante,
      cliente: h.cliente || 'Consumidor Final',
      payIso: '',
      payDisplay: '',
      rawMethods: [],
      bucketWeights: {},
      totalHistAmount: 0,
    };

    const amt = Math.max(0.01, Math.abs(Number(h.monto) || 0));
    existing.bucketWeights[bucket] = (existing.bucketWeights[bucket] || 0) + amt;
    existing.totalHistAmount += amt;

    const methodLabel = String(h.medioPago || '').trim().toUpperCase();
    if (methodLabel && !existing.rawMethods.includes(methodLabel)) {
      existing.rawMethods.push(methodLabel);
    }

    const isoCandidate =
      h.fechaPagoIso && /^\d{4}-\d{2}-\d{2}$/.test(h.fechaPagoIso) ? h.fechaPagoIso : '';
    if (isoCandidate && (!existing.payIso || isoCandidate > existing.payIso)) {
      existing.payIso = isoCandidate;
      existing.payDisplay = h.fechaPago || toSalesDisplayDate(isoCandidate);
    } else if (!existing.payDisplay && h.fechaPago) {
      existing.payDisplay = h.fechaPago;
    }

    settledByComp.set(compKey, existing);
  });

  if (settledByComp.size === 0) {
    return {
      batchesToUpdate: [],
      mismatchedInvoices: [],
      mismatchedInvoicesCount: 0,
      mismatchedRowsCount: 0,
      totalAmountAffected: 0,
    };
  }

  const modifiedBatchesMap = new Map<string, SalesBatchRecord>();
  const invoicePreviewMap = new Map<
    string,
    {
      comprobante: string;
      cliente: string;
      fechaPago: string;
      historialMedioPago: string;
      expectedBucketLabel: string;
      currentLabels: Set<string>;
      rowsCount: number;
      monto: number;
    }
  >();

  let mismatchedRowsCount = 0;
  let totalAmountAffected = 0;

  (batches || []).forEach((b) => {
    let batchChanged = false;
    const nextRows = (b.rows || []).map((r) => {
      const compKey = normalizeComprobanteKey(r.factura);
      if (!compKey) return r;
      const settled = settledByComp.get(compKey);
      if (!settled) return r;

      const curEf = Number(r.efectivo) || 0;
      const curDb = Number(r.debito) || 0;
      const curCr = Number(r.credito) || 0;
      const curMp = Number(r.mercadoPago) || 0;
      const curMd = Number(r.modo) || 0;
      const curCc = Number(r.cuentaCorriente) || 0;
      const curCh = Number(r.cheque) || 0;
      const sumBuckets = round2(curEf + curDb + curCr + curMp + curMd + curCc + curCh);
      const rowAmount = round2(Number(r.total) || sumBuckets);
      if (Math.abs(rowAmount) <= 0.01) return r;

      const bucketEntries = Object.entries(settled.bucketWeights) as Array<[SettledPaymentBucket, number]>;
      const expected: Record<SettledPaymentBucket, number> = {
        efectivo: 0,
        debito: 0,
        credito: 0,
        mercadoPago: 0,
        modo: 0,
        cheque: 0,
      };

      if (bucketEntries.length === 1) {
        expected[bucketEntries[0][0]] = rowAmount;
      } else {
        const totalWeight = settled.totalHistAmount || 1;
        let allocated = 0;
        bucketEntries.forEach(([bk, weight], idx) => {
          if (idx === bucketEntries.length - 1) {
            expected[bk] = round2(rowAmount - allocated);
          } else {
            const share = round2((rowAmount * weight) / totalWeight);
            expected[bk] = share;
            allocated = round2(allocated + share);
          }
        });
      }

      const paymentDiffers =
        Math.abs(curCc) > 1 ||
        Math.abs(curEf - expected.efectivo) > 1 ||
        Math.abs(curDb - expected.debito) > 1 ||
        Math.abs(curCr - expected.credito) > 1 ||
        Math.abs(curMp - expected.mercadoPago) > 1 ||
        Math.abs(curMd - expected.modo) > 1 ||
        Math.abs(curCh - expected.cheque) > 1;

      const hasValidFechaPago = Boolean(
        r.fechaPago && r.fechaPago.trim() !== '' && r.fechaPago.trim() !== '-'
      );
      const missingPayDate = Boolean(settled.payIso && !r.paymentDateIso && !hasValidFechaPago);

      if (!paymentDiffers && !missingPayDate) {
        return r;
      }

      batchChanged = true;
      mismatchedRowsCount += 1;
      totalAmountAffected += rowAmount;

      const curLabel = describeRowPaymentBuckets(r);
      const expectedLabel = bucketEntries.map(([bk]) => BUCKET_LABELS[bk]).join(' + ');

      const preview = invoicePreviewMap.get(compKey) || {
        comprobante: r.factura || settled.comprobante,
        cliente: r.cliente || settled.cliente,
        fechaPago: settled.payDisplay || r.fechaPago || '-',
        historialMedioPago: settled.rawMethods.join(' + '),
        expectedBucketLabel: expectedLabel,
        currentLabels: new Set<string>(),
        rowsCount: 0,
        monto: 0,
      };
      preview.currentLabels.add(curLabel);
      preview.rowsCount += 1;
      preview.monto = round2(preview.monto + rowAmount);
      invoicePreviewMap.set(compKey, preview);

      const finalPayIso = settled.payIso || r.paymentDateIso || r.dateIso;
      const finalPayDisplay = settled.payDisplay || (finalPayIso ? toSalesDisplayDate(finalPayIso) : '');

      return {
        ...r,
        efectivo: expected.efectivo,
        debito: expected.debito,
        credito: expected.credito,
        mercadoPago: expected.mercadoPago,
        modo: expected.modo,
        cuentaCorriente: 0,
        cheque: expected.cheque,
        total: rowAmount,
        ...(finalPayIso
          ? {
              paymentDateIso: finalPayIso,
              fechaPago: finalPayDisplay,
              mesAnioPago: formatSalesMesAnioPago(finalPayIso),
            }
          : {}),
      };
    });

    if (batchChanged) {
      modifiedBatchesMap.set(b.id, {
        ...b,
        rows: nextRows,
        updatedAt: nowIso,
      });
    }
  });

  const mismatchedInvoices: ReconciledInvoicePreview[] = Array.from(invoicePreviewMap.values())
    .map((p) => ({
      comprobante: p.comprobante,
      cliente: p.cliente,
      fechaPago: p.fechaPago,
      historialMedioPago: p.historialMedioPago,
      expectedBucketLabel: p.expectedBucketLabel,
      baseGeneralCurrentLabel: Array.from(p.currentLabels).join(' / '),
      rowsCount: p.rowsCount,
      monto: p.monto,
    }))
    .sort((a, b) => b.monto - a.monto);

  return {
    batchesToUpdate: Array.from(modifiedBatchesMap.values()),
    mismatchedInvoices,
    mismatchedInvoicesCount: mismatchedInvoices.length,
    mismatchedRowsCount,
    totalAmountAffected: round2(totalAmountAffected),
  };
};

