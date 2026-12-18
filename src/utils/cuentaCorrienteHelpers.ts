import {
  CRMOrder,
  SalesBatchRecord,
  SalesClientType,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../types';
import {
  classifySalesPaymentBucket,
  formatSalesMesAnioPago,
  parseArgentineNumber,
  SALES_CC_PAYMENT_METHODS,
  SalesPaymentBucket,
  toSalesDisplayDate,
} from './salesHelpers';
import { planBatchUpdatesForRowDeletion } from './salesBaseTableHelpers';

export const normalizeComprobanteKey = (raw?: string): string =>
  String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

const stripAccentsUpper = (value?: string): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

export interface ComprobanteStructuralKey {
  exactKey: string;
  familyKey: string; // e.g. F|A|1|74, FEN|A|9|260, FCV|B|1|2659, R||1|4062
  looseInvoiceKey: string; // e.g. FACT|A|1|74 (permite cruzar F/FA/FCV cuando el origen coincide)
}

/**
 * Extrae claves canónicas de comprobante que absorben variaciones reales de carga:
 * - `F A 0001-00000043`, `F A 00001 00000061`, `FA Nº 00001 00000074`, `FA 0002-00000004`,
 * - `FA Nº 00002 0000005` (sin cero adelante), `F  A 001_00001_00000049` (con prefijo 001_),
 * - `"F A 0001-00000064\t"` (comillas + tab final).
 */
export const extractComprobanteStructuralKey = (raw?: string): ComprobanteStructuralKey => {
  const cleanedRaw = String(raw || '')
    .replace(/["'`]/g, '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim();
  const exactKey = normalizeComprobanteKey(cleanedRaw);
  if (!exactKey) {
    return { exactKey: '', familyKey: '', looseInvoiceKey: '' };
  }

  const norm = stripAccentsUpper(cleanedRaw)
    .replace(/\bN[O°º.]*\b/g, ' ')
    .replace(/[_/]+/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Detectar familia de documento
  let family = 'F';
  if (/^FEN\b/.test(norm)) family = 'FEN';
  else if (/^FCV\b/.test(norm)) family = 'FCV';
  else if (/^NC\b/.test(norm)) family = 'NC';
  else if (/^ND\b/.test(norm)) family = 'ND';
  else if (/^(REM|REC|R)\b/.test(norm)) family = 'R';
  else if (/^(F|FA|FB|FC|FAC|FCE)\b/.test(norm)) family = 'F';

  // Detectar letra A / B / C (soporta "FA", "FB", "F A", "FCV B", "FEN A")
  let letter = '';
  const mergedLetterMatch = norm.match(/^(?:F|FA|FB|FC|FAC|FCE|FCV|FEN|NC|ND)\s*([ABC])\b/);
  if (mergedLetterMatch) {
    letter = mergedLetterMatch[1];
  } else if (/^FA\b/.test(norm)) {
    letter = 'A';
  } else if (/^FB\b/.test(norm)) {
    letter = 'B';
  } else if (/^FC\b/.test(norm)) {
    letter = 'C';
  }

  // Extraer bloques numéricos; si hay 3 (ej. 001_00001_00000049), usar los últimos 2 (ptoVta + numero)
  const digitGroups = norm.match(/\d+/g) || [];
  let ptoVta = 0;
  let num = 0;
  if (digitGroups.length >= 2) {
    ptoVta = parseInt(digitGroups[digitGroups.length - 2], 10) || 0;
    num = parseInt(digitGroups[digitGroups.length - 1], 10) || 0;
  } else if (digitGroups.length === 1) {
    num = parseInt(digitGroups[0], 10) || 0;
  }

  if (num <= 0) {
    return { exactKey, familyKey: exactKey, looseInvoiceKey: exactKey };
  }

  const familyKey = `${family}|${letter}|${ptoVta}|${num}`;
  const looseFamily =
    family === 'FEN' || family === 'R' || family === 'NC' || family === 'ND' ? family : 'FACT';
  const looseInvoiceKey = `${looseFamily}|${letter}|${ptoVta}|${num}`;
  return { exactKey, familyKey, looseInvoiceKey };
};

/**
 * Normaliza medios de pago cargados/importados (ej. "MP", "DÉBITO", "crédito", "transf")
 * al valor exacto del selector SALES_CC_PAYMENT_METHODS para evitar desplegables en blanco.
 */
export const normalizeCuentaCorrientePaymentMethodInput = (raw?: string): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const norm = stripAccentsUpper(trimmed).replace(/\s+/g, ' ');

  const exactOption = (SALES_CC_PAYMENT_METHODS as readonly string[]).find((opt) => opt === norm);
  if (exactOption) return exactOption;

  if (
    norm === 'MP' ||
    norm === 'M.P' ||
    norm === 'M.P.' ||
    norm === 'MERCADOPAGO' ||
    norm === 'MERCADO PAGO'
  ) {
    return 'MERCADO PAGO';
  }
  if (
    norm === 'TRANSFERENCIA' ||
    norm === 'TRANSF' ||
    norm === 'TRANSF.' ||
    norm === 'CBU' ||
    norm === 'ALIAS'
  ) {
    return 'TRANSFERENCIA';
  }
  if (norm === 'DEBITO' || norm === 'TARJETA DEBITO') return 'DEBITO';
  if (norm === 'CREDITO' || norm === 'TARJETA CREDITO') return 'CREDITO';
  if (norm === 'EFECTIVO' || norm === 'PESOS' || norm === 'CONTADO') return 'EFECTIVO';
  if (norm === 'MODO' || norm === 'MD') return 'MODO';
  if (norm === 'CHEQUE' || norm === 'CHQ' || norm === 'ECHEQ') return 'CHEQUE';

  return trimmed;
};

const tryParseDateToIso = (raw?: string): string => {
  const txt = String(raw || '').trim();
  if (!txt || txt === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(txt)) return txt.slice(0, 10);
  const m = txt.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
};

const getRowComprobanteText = (row: SalesGeneralRow, batch?: SalesBatchRecord): string =>
  String(row.factura || batch?.comprobante || '').trim();

export const doComprobantesStructurallyMatch = (
  aComp?: string,
  bComp?: string,
  aOrigen?: SalesClientType,
  bOrigen?: SalesClientType
): boolean => {
  const ka = extractComprobanteStructuralKey(aComp);
  const kb = extractComprobanteStructuralKey(bComp);
  if (!ka.exactKey || !kb.exactKey) return false;
  if (ka.exactKey === kb.exactKey) return true;
  if (ka.familyKey && ka.familyKey === kb.familyKey) {
    if (aOrigen && bOrigen && aOrigen !== bOrigen) return false;
    return true;
  }
  if (
    ka.looseInvoiceKey &&
    ka.looseInvoiceKey === kb.looseInvoiceKey &&
    aOrigen &&
    bOrigen &&
    aOrigen === bOrigen
  ) {
    return true;
  }
  return false;
};

interface MatchedBatchRowRef {
  batchId: string;
  rowIdx: number;
  row: SalesGeneralRow;
  rowKey: ComprobanteStructuralKey;
}

const findMatchingBatchRowsForInvoice = (
  batches: SalesBatchRecord[],
  target: {
    comprobante?: string;
    origen?: SalesClientType;
    fechaFacturaIso?: string;
    cliente?: string;
  }
): MatchedBatchRowRef[] => {
  const targetKey = extractComprobanteStructuralKey(target.comprobante);
  if (!targetKey.exactKey) return [];

  const tier1a: MatchedBatchRowRef[] = []; // exactKey + same origen
  const tier1b: MatchedBatchRowRef[] = []; // exactKey (any origen)
  const tier2a: MatchedBatchRowRef[] = []; // familyKey + same origen
  const tier2b: MatchedBatchRowRef[] = []; // familyKey (any origen)
  const tier3: MatchedBatchRowRef[] = []; // looseInvoiceKey + STRICT same origen

  (batches || []).forEach((b) => {
    (b.rows || []).forEach((row, rowIdx) => {
      const compText = getRowComprobanteText(row, b);
      if (!compText) return;
      const rowKey = extractComprobanteStructuralKey(compText);
      if (!rowKey.exactKey) return;

      const sameOrigen = Boolean(target.origen && row.tipoCliente && row.tipoCliente === target.origen);
      const origenCompatible = !target.origen || !row.tipoCliente || row.tipoCliente === target.origen;
      const ref: MatchedBatchRowRef = { batchId: b.id, rowIdx, row, rowKey };

      if (rowKey.exactKey === targetKey.exactKey) {
        if (origenCompatible) tier1a.push(ref);
        else tier1b.push(ref);
      } else if (rowKey.familyKey && rowKey.familyKey === targetKey.familyKey) {
        if (origenCompatible) tier2a.push(ref);
        else tier2b.push(ref);
      } else if (
        rowKey.looseInvoiceKey &&
        rowKey.looseInvoiceKey === targetKey.looseInvoiceKey &&
        sameOrigen
      ) {
        tier3.push(ref);
      }
    });
  });

  let chosen =
    tier1a.length > 0
      ? tier1a
      : tier1b.length > 0
      ? tier1b
      : tier2a.length > 0
      ? tier2a
      : tier2b.length > 0
      ? tier2b
      : tier3;

  // Si hubo colisión entre facturas distintas en niveles estructurales, desambiguar por fecha/cliente
  if (chosen.length > 1 && chosen !== tier1a && chosen !== tier1b) {
    const distinctExactKeys = new Set(chosen.map((c) => c.rowKey.exactKey));
    const distinctDates = new Set(chosen.map((c) => tryParseDateToIso(c.row.dateIso || c.row.fecha)).filter(Boolean));
    if (distinctExactKeys.size > 1 || distinctDates.size > 1) {
      const targetDateIso = tryParseDateToIso(target.fechaFacturaIso);
      if (targetDateIso) {
        const byDate = chosen.filter(
          (c) => tryParseDateToIso(c.row.dateIso || c.row.fecha) === targetDateIso
        );
        if (byDate.length > 0) chosen = byDate;
      }
      const normClient = stripAccentsUpper(target.cliente);
      if (normClient && normClient !== 'CONSUMIDOR FINAL') {
        const byClient = chosen.filter((c) => {
          const rc = stripAccentsUpper(c.row.cliente);
          return rc && (rc === normClient || rc.includes(normClient) || normClient.includes(rc));
        });
        if (byClient.length > 0) chosen = byClient;
      }
    }
  }

  return chosen;
};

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

const hasValidDisplayDate = (raw?: string): boolean => {
  const txt = String(raw || '').trim();
  return Boolean(txt && txt !== '-');
};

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
 * - Empareja comprobantes estructuralmente (absorbe diferencias de espacios, ceros, Nº, guiones y batch.comprobante).
 * - Actualiza todas las filas de la factura (incluyendo filas $0/bonificadas y recuperación de filas sin saldo CC asignado)
 *   recalculando `total` y aplicando la fecha/mes de pago exacta.
 * - Reporta explícitamente si alguna factura no encontró filas en Base_General.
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

  const updateRowInBatch = (batchId: string, rowIdx: number, nextRow: SalesGeneralRow) => {
    const baseBatch =
      modifiedBatchesMap.get(batchId) || (batches || []).find((b) => b.id === batchId);
    if (!baseBatch) return;
    const nextRows = [...(baseBatch.rows || [])];
    nextRows[rowIdx] = nextRow;
    modifiedBatchesMap.set(batchId, {
      ...baseBatch,
      rows: nextRows,
      updatedAt: nowIso,
    });
  };

  (toSettle || []).forEach((ccRow, idx) => {
    const rawMethod = normalizeCuentaCorrientePaymentMethodInput(ccRow.medioPago);
    const bucket = classifySalesPaymentBucket(rawMethod);
    if (!bucket || bucket === 'cuentaCorriente') {
      invalidPaymentRows.push({
        id: ccRow.id,
        comprobante: ccRow.comprobante,
        medioPago: String(ccRow.medioPago || '').trim(),
      });
      return;
    }

    const compKey = normalizeComprobanteKey(ccRow.comprobante);
    const payMethodLabel = rawMethod.toUpperCase() === 'MP' ? 'MERCADO PAGO' : rawMethod.toUpperCase();
    const payIso = tryParseDateToIso(ccRow.fechaPagoIso) || todayIso;
    const payDisplay = toSalesDisplayDate(payIso);
    const mesAnioPago = formatSalesMesAnioPago(payIso);

    const workingBatches = (batches || []).map((b) => modifiedBatchesMap.get(b.id) || b);
    const matchedRefs = findMatchingBatchRowsForInvoice(workingBatches, {
      comprobante: ccRow.comprobante,
      origen: ccRow.origen,
      fechaFacturaIso: ccRow.fechaFacturaIso || ccRow.fechaFactura,
      cliente: ccRow.cliente,
    });

    let invoiceMatchedRows = 0;

    if (matchedRefs.length > 0) {
      const hasPositiveCC = matchedRefs.some(
        ({ row }) => parseArgentineNumber(row.cuentaCorriente) > 0.005
      );

      if (hasPositiveCC) {
        // Caso normal: al menos una fila tiene saldo en Cuenta Corriente
        matchedRefs.forEach(({ batchId, rowIdx, row }) => {
          const curEf = parseArgentineNumber(row.efectivo);
          const curDb = parseArgentineNumber(row.debito);
          const curCr = parseArgentineNumber(row.credito);
          const curMp = parseArgentineNumber(row.mercadoPago);
          const curMd = parseArgentineNumber(row.modo);
          const curCc = parseArgentineNumber(row.cuentaCorriente);
          const curCh = parseArgentineNumber(row.cheque);

          if (curCc > 0.005) {
            const nextEf = bucket === 'efectivo' ? round2(curEf + curCc) : round2(curEf);
            const nextDb = bucket === 'debito' ? round2(curDb + curCc) : round2(curDb);
            const nextCr = bucket === 'credito' ? round2(curCr + curCc) : round2(curCr);
            const nextMp = bucket === 'mercadoPago' ? round2(curMp + curCc) : round2(curMp);
            const nextMd = bucket === 'modo' ? round2(curMd + curCc) : round2(curMd);
            const nextCh = bucket === 'cheque' ? round2(curCh + curCc) : round2(curCh);
            const nextTotal = round2(nextEf + nextDb + nextCr + nextMp + nextMd + nextCh);

            updateRowInBatch(batchId, rowIdx, {
              ...row,
              cuentaCorriente: 0,
              efectivo: nextEf,
              debito: nextDb,
              credito: nextCr,
              mercadoPago: nextMp,
              modo: nextMd,
              cheque: nextCh,
              total: nextTotal,
              paymentDateIso: payIso,
              fechaPago: payDisplay,
              mesAnioPago,
            });
            invoiceMatchedRows += 1;
          } else {
            // Fila hermana $0 (ej. bonificación Dragonfish o ítem secundario cuya deuda estaba en fila 1):
            // estampar fecha de pago sin inventar dinero ni tocar filas que ya tengan otro cobro real.
            const sumNonCc = round2(curEf + curDb + curCr + curMp + curMd + curCh);
            if (Math.abs(sumNonCc) <= 0.005) {
              updateRowInBatch(batchId, rowIdx, {
                ...row,
                cuentaCorriente: 0,
                paymentDateIso: payIso,
                fechaPago: payDisplay,
                mesAnioPago,
              });
              invoiceMatchedRows += 1;
            }
          }
        });
      } else {
        // Caso recuperación: la factura existe en Base_General pero ninguna fila tenía saldo > 0 en cuentaCorriente
        const hasUnassignedMoneyRow = matchedRefs.some(({ row }) => {
          const sumBuckets = round2(
            parseArgentineNumber(row.efectivo) +
              parseArgentineNumber(row.debito) +
              parseArgentineNumber(row.credito) +
              parseArgentineNumber(row.mercadoPago) +
              parseArgentineNumber(row.modo) +
              parseArgentineNumber(row.cuentaCorriente) +
              parseArgentineNumber(row.cheque)
          );
          const rowTotal = parseArgentineNumber(row.total);
          const lineCalc = round2(
            parseArgentineNumber(row.cantidad) * parseArgentineNumber(row.precioUnitario)
          );
          return Math.abs(sumBuckets) <= 0.005 && (rowTotal > 0.005 || lineCalc > 0.005);
        });

        const allMissingPayDate = matchedRefs.every(
          ({ row }) => !tryParseDateToIso(row.paymentDateIso) && !hasValidDisplayDate(row.fechaPago)
        );

        if (hasUnassignedMoneyRow || allMissingPayDate) {
          matchedRefs.forEach(({ batchId, rowIdx, row }) => {
            const sumBuckets = round2(
              parseArgentineNumber(row.efectivo) +
                parseArgentineNumber(row.debito) +
                parseArgentineNumber(row.credito) +
                parseArgentineNumber(row.mercadoPago) +
                parseArgentineNumber(row.modo) +
                parseArgentineNumber(row.cuentaCorriente) +
                parseArgentineNumber(row.cheque)
            );
            const rowTotal = parseArgentineNumber(row.total);
            const lineCalc = round2(
              parseArgentineNumber(row.cantidad) * parseArgentineNumber(row.precioUnitario)
            );

            let targetAmount = 0;
            if (hasUnassignedMoneyRow && Math.abs(sumBuckets) <= 0.005) {
              targetAmount = round2(rowTotal > 0.005 ? rowTotal : lineCalc);
            } else if (allMissingPayDate) {
              targetAmount = round2(rowTotal > 0.005 ? rowTotal : sumBuckets);
            }

            if (targetAmount > 0.005) {
              updateRowInBatch(batchId, rowIdx, {
                ...row,
                efectivo: bucket === 'efectivo' ? targetAmount : 0,
                debito: bucket === 'debito' ? targetAmount : 0,
                credito: bucket === 'credito' ? targetAmount : 0,
                mercadoPago: bucket === 'mercadoPago' ? targetAmount : 0,
                modo: bucket === 'modo' ? targetAmount : 0,
                cuentaCorriente: 0,
                cheque: bucket === 'cheque' ? targetAmount : 0,
                total: targetAmount,
                paymentDateIso: payIso,
                fechaPago: payDisplay,
                mesAnioPago,
              });
              invoiceMatchedRows += 1;
            } else if (Math.abs(sumBuckets) <= 0.005) {
              updateRowInBatch(batchId, rowIdx, {
                ...row,
                cuentaCorriente: 0,
                paymentDateIso: payIso,
                fechaPago: payDisplay,
                mesAnioPago,
              });
              invoiceMatchedRows += 1;
            }
          });
        }
      }
    }

    if (invoiceMatchedRows > 0) {
      matchedInvoicesCount += 1;
      matchedBaseRowsCount += invoiceMatchedRows;
    } else if (compKey) {
      unmatchedComprobantes.push(ccRow.comprobante);
    }

    const debtAmount = round2(parseArgentineNumber(ccRow.montoDeuda));
    settledBucketTotals[bucket] = round2(settledBucketTotals[bucket] + debtAmount);

    settledHistory.push({
      id: `hcc-${now.getTime()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      cuit: ccRow.cuit || '-',
      cliente: ccRow.cliente,
      fechaFactura: ccRow.fechaFactura,
      fechaFacturaIso: ccRow.fechaFacturaIso,
      comprobante: ccRow.comprobante,
      origen: ccRow.origen,
      monto: debtAmount,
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
          o.linkedSalesInvoices.some((inv) =>
            doComprobantesStructurallyMatch(inv.comprobante, ccRow.comprobante)
          )
      );

    if (matchedOrd) {
      const baseOrd = modifiedCrmOrdersMap.get(matchedOrd.id) || matchedOrd;
      const paidDelta = Math.max(0, debtAmount);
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
            doComprobantesStructurallyMatch(inv.comprobante, ccRow.comprobante)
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

const buildStructuralComprobanteMembership = (
  items: Array<{ comprobante?: string; origen?: SalesClientType }>
) => {
  const exactSet = new Set<string>();
  const familyOrigSet = new Set<string>();
  const familySet = new Set<string>();
  const looseOrigSet = new Set<string>();

  items.forEach((it) => {
    const k = extractComprobanteStructuralKey(it.comprobante);
    if (!k.exactKey) return;
    exactSet.add(k.exactKey);
    if (k.familyKey) {
      familySet.add(k.familyKey);
      if (it.origen) familyOrigSet.add(`${k.familyKey}|${it.origen}`);
    }
    if (k.looseInvoiceKey && it.origen) {
      looseOrigSet.add(`${k.looseInvoiceKey}|${it.origen}`);
    }
  });

  return {
    has: (comp?: string, origen?: SalesClientType): boolean => {
      const k = extractComprobanteStructuralKey(comp);
      if (!k.exactKey) return false;
      if (exactSet.has(k.exactKey)) return true;
      if (k.familyKey && origen && familyOrigSet.has(`${k.familyKey}|${origen}`)) return true;
      if (k.familyKey && !origen && familySet.has(k.familyKey)) return true;
      if (k.looseInvoiceKey && origen && looseOrigSet.has(`${k.looseInvoiceKey}|${origen}`)) return true;
      return false;
    },
  };
};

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

  const existingMember = buildStructuralComprobanteMembership(cuentaCorriente || []);
  const voidedMember = buildStructuralComprobanteMembership(
    (historialCobros || []).filter((h) => isVoidedHistoryRecord(h))
  );
  const settledMember = buildStructuralComprobanteMembership(
    (historialCobros || []).filter((h) => !isVoidedHistoryRecord(h))
  );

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
    const montoCC = parseArgentineNumber(r.cuentaCorriente);
    if (montoCC > 0) {
      baseGeneralCcTotal += montoCC;
    }
    if (comp && montoCC > 0) {
      const origen: SalesClientType = r.tipoCliente || 'Salón';
      if (voidedMember.has(comp, origen)) return;
      const sk = extractComprobanteStructuralKey(comp);
      const groupKey = `${sk.familyKey || sk.exactKey}|${origen}`;
      const cur = debtsByComp.get(groupKey) || {
        rawComprobante: comp,
        cliente: r.cliente || 'Consumidor Final',
        fecha: r.fecha || toSalesDisplayDate(r.dateIso),
        fechaIso: r.dateIso,
        origen,
        monto: 0,
      };
      cur.monto += montoCC;
      debtsByComp.set(groupKey, cur);
    }
  });

  const toAdd: SalesCuentaCorrienteRecord[] = [];
  const alreadySettledStillInBase: Array<{ comprobante: string; cliente: string; monto: number }> = [];

  let addIdx = 0;
  debtsByComp.forEach((val) => {
    if (existingMember.has(val.rawComprobante, val.origen)) return;
    if (settledMember.has(val.rawComprobante, val.origen)) {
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

  const baseDebtMember = buildStructuralComprobanteMembership(
    Array.from(debtsByComp.values())
      .filter((d) => d.monto > 0)
      .map((d) => ({ comprobante: d.rawComprobante, origen: d.origen }))
  );

  const activeWithoutBaseDebt = (cuentaCorriente || []).filter((cc) => {
    if (!normalizeComprobanteKey(cc.comprobante)) return true;
    return !baseDebtMember.has(cc.comprobante, cc.origen);
  });

  const activeCcTotal = round2(
    (cuentaCorriente || []).reduce((sum, c) => sum + parseArgentineNumber(c.montoDeuda), 0)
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

  // 1. Encontrar todas las filas de Base_General pertenecientes a esta factura (matching estructural)
  const matchedRefs = findMatchingBatchRowsForInvoice(batches || [], {
    comprobante: ccRow.comprobante,
    origen: ccRow.origen,
    fechaFacturaIso: ccRow.fechaFacturaIso || ccRow.fechaFactura,
    cliente: ccRow.cliente,
  });
  const matchingRowIds = new Set<string>(matchedRefs.map((m) => m.row.id));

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
    monto: round2(parseArgentineNumber(ccRow.montoDeuda)),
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
        ord.linkedSalesInvoices.some((inv) =>
          doComprobantesStructurallyMatch(inv.comprobante, ccRow.comprobante)
        );

      if (!hasById && !hasLinkedInv) return;

      const remainingInvoices = Array.isArray(ord.linkedSalesInvoices)
        ? ord.linkedSalesInvoices.filter(
            (inv) => !doComprobantesStructurallyMatch(inv.comprobante, ccRow.comprobante)
          )
        : ord.linkedSalesInvoices;

      const currentInvoiced = Number(ord.totalInvoiced) || 0;
      const voidedAmount = Math.max(0, parseArgentineNumber(ccRow.montoDeuda));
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
  if (Math.abs(parseArgentineNumber(r.efectivo)) > 0.01) parts.push('Efectivo');
  if (Math.abs(parseArgentineNumber(r.debito)) > 0.01) parts.push('Débito');
  if (Math.abs(parseArgentineNumber(r.credito)) > 0.01) parts.push('Crédito');
  if (Math.abs(parseArgentineNumber(r.mercadoPago)) > 0.01) parts.push('Mercado Pago');
  if (Math.abs(parseArgentineNumber(r.modo)) > 0.01) parts.push('MODO');
  if (Math.abs(parseArgentineNumber(r.cuentaCorriente)) > 0.01) parts.push('Cuenta Corriente');
  if (Math.abs(parseArgentineNumber(r.cheque)) > 0.01) parts.push('Cheque');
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

interface SettledHistorialAgg {
  aggKey: string;
  comprobante: string;
  origen?: SalesClientType;
  cliente: string;
  payIso: string;
  payDisplay: string;
  rawMethods: string[];
  bucketWeights: Partial<Record<SettledPaymentBucket, number>>;
  totalHistAmount: number;
}

/**
 * Reconcilia de forma pura y quirúrgica Base_General contra Historial_Cobros:
 * Detecta facturas ya cobradas (no anuladas) en Historial_Cobros que al volver a Base_General
 * quedaron mal asignadas (ej. Mercado Pago/Transferencia guardado en Crédito, o todavía en Cuenta Corriente,
 * o sin/con fecha de pago incorrecta), usando matching estructural de comprobantes sin tocar ningún otro cierre.
 */
export const planReconcileBaseGeneralFromHistorialCobros = (params: {
  batches: SalesBatchRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  now?: Date;
}): ReconcileHistorialToBasePlan => {
  const { batches, historialCobros, now = new Date() } = params;
  const nowIso = now.toISOString();

  // 1. Agrupar cobros válidos (no anulados) de Historial_Cobros por clave estructural + origen
  const settledByAggKey = new Map<string, SettledHistorialAgg>();

  (historialCobros || []).forEach((h) => {
    if (isVoidedHistoryRecord(h)) return;
    const sk = extractComprobanteStructuralKey(h.comprobante);
    if (!sk.exactKey) return;
    const bucket = classifySalesPaymentBucket(h.medioPago);
    if (!bucket || bucket === 'cuentaCorriente') return;

    const aggKey = `${sk.familyKey || sk.exactKey}|${h.origen || ''}`;
    const existing = settledByAggKey.get(aggKey) || {
      aggKey,
      comprobante: h.comprobante,
      origen: h.origen,
      cliente: h.cliente || 'Consumidor Final',
      payIso: '',
      payDisplay: '',
      rawMethods: [],
      bucketWeights: {},
      totalHistAmount: 0,
    };

    const amt = Math.max(0.01, Math.abs(parseArgentineNumber(h.monto)));
    existing.bucketWeights[bucket] = (existing.bucketWeights[bucket] || 0) + amt;
    existing.totalHistAmount += amt;

    const methodLabel = normalizeCuentaCorrientePaymentMethodInput(h.medioPago).toUpperCase();
    if (methodLabel && !existing.rawMethods.includes(methodLabel)) {
      existing.rawMethods.push(methodLabel);
    }

    const isoCandidate = tryParseDateToIso(h.fechaPagoIso) || tryParseDateToIso(h.fechaPago);
    if (isoCandidate && (!existing.payIso || isoCandidate > existing.payIso)) {
      existing.payIso = isoCandidate;
      existing.payDisplay = hasValidDisplayDate(h.fechaPago)
        ? String(h.fechaPago).trim()
        : toSalesDisplayDate(isoCandidate);
    } else if (!existing.payDisplay && hasValidDisplayDate(h.fechaPago)) {
      existing.payDisplay = String(h.fechaPago).trim();
    }

    settledByAggKey.set(aggKey, existing);
  });

  if (settledByAggKey.size === 0) {
    return {
      batchesToUpdate: [],
      mismatchedInvoices: [],
      mismatchedInvoicesCount: 0,
      mismatchedRowsCount: 0,
      totalAmountAffected: 0,
    };
  }

  // Construir índices de búsqueda estructural por niveles
  const byExactAndOrigen = new Map<string, SettledHistorialAgg>();
  const byExact = new Map<string, SettledHistorialAgg>();
  const byFamilyAndOrigen = new Map<string, SettledHistorialAgg>();
  const byFamily = new Map<string, SettledHistorialAgg>();
  const byLooseAndOrigen = new Map<string, SettledHistorialAgg>();

  settledByAggKey.forEach((entry) => {
    const sk = extractComprobanteStructuralKey(entry.comprobante);
    if (sk.exactKey) {
      if (entry.origen && !byExactAndOrigen.has(`${sk.exactKey}|${entry.origen}`)) {
        byExactAndOrigen.set(`${sk.exactKey}|${entry.origen}`, entry);
      }
      if (!byExact.has(sk.exactKey)) byExact.set(sk.exactKey, entry);
    }
    if (sk.familyKey) {
      if (entry.origen && !byFamilyAndOrigen.has(`${sk.familyKey}|${entry.origen}`)) {
        byFamilyAndOrigen.set(`${sk.familyKey}|${entry.origen}`, entry);
      }
      if (!byFamily.has(sk.familyKey)) byFamily.set(sk.familyKey, entry);
    }
    if (sk.looseInvoiceKey && entry.origen) {
      const lk = `${sk.looseInvoiceKey}|${entry.origen}`;
      if (!byLooseAndOrigen.has(lk)) byLooseAndOrigen.set(lk, entry);
    }
  });

  const lookupSettled = (compText: string, origen?: SalesClientType): SettledHistorialAgg | null => {
    const sk = extractComprobanteStructuralKey(compText);
    if (!sk.exactKey) return null;
    if (origen) {
      const exactOrig = byExactAndOrigen.get(`${sk.exactKey}|${origen}`);
      if (exactOrig) return exactOrig;
    }
    const exact = byExact.get(sk.exactKey);
    if (exact && (!origen || !exact.origen || exact.origen === origen)) return exact;

    if (sk.familyKey && origen) {
      const famOrig = byFamilyAndOrigen.get(`${sk.familyKey}|${origen}`);
      if (famOrig) return famOrig;
    }
    if (sk.familyKey) {
      const fam = byFamily.get(sk.familyKey);
      if (fam && (!origen || !fam.origen || fam.origen === origen)) return fam;
    }
    if (sk.looseInvoiceKey && origen) {
      const looseOrig = byLooseAndOrigen.get(`${sk.looseInvoiceKey}|${origen}`);
      if (looseOrig) return looseOrig;
    }
    return exact || null;
  };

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
      const compText = getRowComprobanteText(r, b);
      if (!compText) return r;
      const settled = lookupSettled(compText, r.tipoCliente);
      if (!settled) return r;

      const curEf = parseArgentineNumber(r.efectivo);
      const curDb = parseArgentineNumber(r.debito);
      const curCr = parseArgentineNumber(r.credito);
      const curMp = parseArgentineNumber(r.mercadoPago);
      const curMd = parseArgentineNumber(r.modo);
      const curCc = parseArgentineNumber(r.cuentaCorriente);
      const curCh = parseArgentineNumber(r.cheque);
      const sumBuckets = round2(curEf + curDb + curCr + curMp + curMd + curCc + curCh);
      const rowAmount = round2(parseArgentineNumber(r.total) || sumBuckets);

      const rowPayIso =
        tryParseDateToIso(r.paymentDateIso) || tryParseDateToIso(r.fechaPago);
      const dateDiffers = Boolean(settled.payIso && rowPayIso !== settled.payIso);

      // Filas $0 bonificadas: solo actualizar fecha si falta/difiere
      if (Math.abs(rowAmount) <= 0.01) {
        if (!dateDiffers || !settled.payIso) return r;
        batchChanged = true;
        mismatchedRowsCount += 1;
        return {
          ...r,
          cuentaCorriente: 0,
          paymentDateIso: settled.payIso,
          fechaPago: settled.payDisplay || toSalesDisplayDate(settled.payIso),
          mesAnioPago: formatSalesMesAnioPago(settled.payIso),
        };
      }

      const bucketEntries = Object.entries(settled.bucketWeights) as Array<
        [SettledPaymentBucket, number]
      >;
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

      if (!paymentDiffers && !dateDiffers) {
        return r;
      }

      batchChanged = true;
      mismatchedRowsCount += 1;
      totalAmountAffected += rowAmount;

      const curLabel = describeRowPaymentBuckets(r);
      const expectedLabel = bucketEntries.map(([bk]) => BUCKET_LABELS[bk]).join(' + ');

      const preview = invoicePreviewMap.get(settled.aggKey) || {
        comprobante: r.factura || settled.comprobante,
        cliente: r.cliente || settled.cliente,
        fechaPago: settled.payDisplay || r.fechaPago || '-',
        historialMedioPago: settled.rawMethods.join(' + '),
        expectedBucketLabel: expectedLabel,
        currentLabels: new Set<string>(),
        rowsCount: 0,
        monto: 0,
      };
      preview.currentLabels.add(
        !paymentDiffers && dateDiffers
          ? `${curLabel} (Fecha: ${r.fechaPago || '-'})`
          : curLabel
      );
      preview.rowsCount += 1;
      preview.monto = round2(preview.monto + rowAmount);
      invoicePreviewMap.set(settled.aggKey, preview);

      const finalPayIso = settled.payIso || rowPayIso || tryParseDateToIso(r.dateIso);
      const finalPayDisplay =
        settled.payDisplay || (finalPayIso ? toSalesDisplayDate(finalPayIso) : '');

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
