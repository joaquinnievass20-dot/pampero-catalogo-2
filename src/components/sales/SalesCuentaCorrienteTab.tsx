import React, { useEffect, useMemo, useState } from 'react';
import {
  CRMOrder,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
  UserSession,
} from '../../types';
import {
  deleteSalesBatchesBulk,
  deleteSalesCuentaCorriente,
  saveCRMOrder,
  saveSalesBatchesBulk,
  saveSalesCuentaCorriente,
  saveSalesCuentaCorrienteBulk,
  saveSalesHistorialCobrosBulk,
  subscribeToCRMOrders,
} from '../../services/firebase';
import {
  formatARS,
  formatSalesMesAnioPago,
  getTodayIsoLocal,
  SALES_CC_PAYMENT_METHODS,
  toSalesDisplayDate,
} from '../../utils/salesHelpers';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import {
  getVoidedComprobanteSet,
  isVoidedHistoryRecord,
  normalizeComprobanteKey,
  planVoidCuentaCorrienteInvoice,
} from '../../utils/cuentaCorrienteHelpers';
import {
  Ban,
  CheckCircle2,
  Download,
  History,
  Landmark,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface SalesCuentaCorrienteTabProps {
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  batches: SalesBatchRecord[];
  allRows: SalesGeneralRow[];
  userSession: UserSession;
}

const HIGHLIGHT_CLASSES: Record<string, string> = {
  none: 'bg-white',
  yellow: 'bg-yellow-100',
  orange: 'bg-orange-200/80',
  red: 'bg-rose-200/75',
  cyan: 'bg-cyan-100',
  green: 'bg-emerald-200/75',
};

export const SalesCuentaCorrienteTab: React.FC<SalesCuentaCorrienteTabProps> = ({
  cuentaCorriente,
  historialCobros,
  batches,
  allRows,
  userSession,
}) => {
  const { employees, activeOperator } = useIndividualCollaborators();
  const [subView, setSubView] = useState<'activas' | 'historial'>('activas');
  const [historyFilter, setHistoryFilter] = useState<'todas' | 'cobradas' | 'anuladas'>('todas');
  const [search, setSearch] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [voidTarget, setVoidTarget] = useState<SalesCuentaCorrienteRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');

  useEffect(() => {
    const unsub = subscribeToCRMOrders((list) => setCrmOrders(list));
    return () => unsub();
  }, []);

  const filteredActive = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return cuentaCorriente;
    return cuentaCorriente.filter(
      (c) =>
        (c.cliente || '').toLowerCase().includes(q) ||
        (c.comprobante || '').toLowerCase().includes(q) ||
        (c.cuit || '').toLowerCase().includes(q) ||
        (c.observaciones || '').toLowerCase().includes(q)
    );
  }, [cuentaCorriente, search]);

  const historyStats = useMemo(() => {
    let cobradasCount = 0;
    let anuladasCount = 0;
    let totalCobrado = 0;
    historialCobros.forEach((h) => {
      if (isVoidedHistoryRecord(h)) {
        anuladasCount += 1;
      } else {
        cobradasCount += 1;
        totalCobrado += Number(h.monto) || 0;
      }
    });
    return { cobradasCount, anuladasCount, totalCobrado };
  }, [historialCobros]);

  const filteredHistory = useMemo(() => {
    const q = search.toLowerCase().trim();
    return historialCobros.filter((h) => {
      const voided = isVoidedHistoryRecord(h);
      if (historyFilter === 'cobradas' && voided) return false;
      if (historyFilter === 'anuladas' && !voided) return false;
      if (!q) return true;
      return (
        (h.cliente || '').toLowerCase().includes(q) ||
        (h.comprobante || '').toLowerCase().includes(q) ||
        (h.cuit || '').toLowerCase().includes(q) ||
        (h.observaciones || '').toLowerCase().includes(q)
      );
    });
  }, [historialCobros, search, historyFilter]);

  const totalDebt = useMemo(
    () => cuentaCorriente.reduce((s, c) => s + (Number(c.montoDeuda) || 0), 0),
    [cuentaCorriente]
  );

  const readyToSettleCount = useMemo(
    () => cuentaCorriente.filter((c) => Boolean(c.medioPago && c.medioPago.trim())).length,
    [cuentaCorriente]
  );

  const voidTargetMatchingBaseRowsCount = useMemo(() => {
    if (!voidTarget) return 0;
    const compKey = normalizeComprobanteKey(voidTarget.comprobante);
    if (!compKey) return 0;
    return allRows.filter((r) => normalizeComprobanteKey(r.factura) === compKey).length;
  }, [voidTarget, allRows]);

  const handleFieldChange = async (
    item: SalesCuentaCorrienteRecord,
    patch: Partial<SalesCuentaCorrienteRecord>
  ) => {
    await saveSalesCuentaCorriente({
      ...item,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  // Lógica exacta de importarHistorialCC()
  const handleImportarHistorialCC = async () => {
    setIsWorking(true);
    setNotice(null);
    try {
      const existingComps = new Set(
        cuentaCorriente.map((c) => normalizeComprobanteKey(c.comprobante))
      );
      const voidedComps = getVoidedComprobanteSet(historialCobros);

      const debtsByComp = new Map<
        string,
        { cliente: string; fecha: string; fechaIso: string; origen: 'Salón' | 'Empresa'; monto: number }
      >();

      allRows.forEach((r) => {
        const comp = String(r.factura || '').trim();
        const montoCC = Number(r.cuentaCorriente) || 0;
        if (comp && montoCC > 0) {
          const key = normalizeComprobanteKey(comp);
          if (voidedComps.has(key)) return;
          const cur = debtsByComp.get(key) || {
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
      debtsByComp.forEach((val, key) => {
        if (!existingComps.has(key)) {
          toAdd.push({
            id: `cc-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            cuit: '-',
            cliente: val.cliente,
            fechaFactura: val.fecha,
            fechaFacturaIso: val.fechaIso,
            comprobante: key,
            origen: val.origen,
            montoDeuda: Math.round(val.monto * 100) / 100,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      });

      if (toAdd.length > 0) {
        await saveSalesCuentaCorrienteBulk(toAdd);
        setNotice(`✅ Búsqueda finalizada. Se agregaron ${toAdd.length} facturas con deuda desde Base_General.`);
      } else {
        setNotice('🔍 Búsqueda finalizada. No se encontraron deudas nuevas en Base_General.');
      }
    } finally {
      setIsWorking(false);
    }
  };

  // Lógica exacta de saldarCuentasCorrientes() ("LIQUIDAR COBROS")
  const handleLiquidarCobros = async () => {
    const toSettle = cuentaCorriente.filter((c) => Boolean(c.medioPago && c.medioPago.trim()));
    if (toSettle.length === 0) {
      setNotice('⚠️ Seleccioná al menos un MEDIO DE PAGO en las filas que querés liquidar.');
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para liquidar los cobros de Cuenta Corriente.'
    );
    if (!auth.ok) return;
    const verifiedSettler = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsWorking(true);
    setNotice(null);
    try {
      const todayIso = getTodayIsoLocal();
      const settledHistory: SalesHistorialCobroRecord[] = [];
      const settledCCIds: string[] = [];
      const modifiedBatchesMap = new Map<string, SalesBatchRecord>();
      const modifiedCrmOrdersMap = new Map<string, CRMOrder>();

      toSettle.forEach((ccRow) => {
        const compKey = String(ccRow.comprobante || '').trim().toUpperCase();
        const payMethod = String(ccRow.medioPago || '').trim().toUpperCase();
        const payIso = ccRow.fechaPagoIso && /^\d{4}-\d{2}-\d{2}$/.test(ccRow.fechaPagoIso)
          ? ccRow.fechaPagoIso
          : todayIso;
        const payDisplay = toSalesDisplayDate(payIso);
        const mesAnioPago = formatSalesMesAnioPago(payIso);

        // Determinar destino en Base_General igual al Apps Script
        const m_ef = payMethod.includes('EFECTIVO') || payMethod.includes('PESOS');
        const m_db = payMethod.includes('DEBITO') || payMethod.includes('DÉBITO');
        const m_ch = payMethod.includes('CHEQUE') || payMethod.includes('CHQ');
        const m_mp = payMethod.includes('MERCADO') || payMethod === 'MP';
        const m_md = payMethod.includes('MODO') || payMethod === 'MD';

        batches.forEach((b) => {
          const targetBatch = modifiedBatchesMap.get(b.id) || b;
          let changed = false;
          const nextRows = (targetBatch.rows || []).map((r) => {
            if (String(r.factura || '').trim().toUpperCase() === compKey) {
              const ccAmount = Number(r.cuentaCorriente) || 0;
              if (ccAmount > 0) {
                changed = true;
                return {
                  ...r,
                  cuentaCorriente: 0,
                  efectivo: m_ef ? r.efectivo + ccAmount : r.efectivo,
                  debito: m_db ? r.debito + ccAmount : r.debito,
                  mercadoPago: m_mp ? r.mercadoPago + ccAmount : r.mercadoPago,
                  modo: m_md ? r.modo + ccAmount : r.modo,
                  cheque: m_ch ? r.cheque + ccAmount : r.cheque,
                  credito: !m_ef && !m_db && !m_mp && !m_md && !m_ch ? r.credito + ccAmount : r.credito,
                  paymentDateIso: payIso,
                  fechaPago: payDisplay,
                  mesAnioPago,
                };
              }
            }
            return r;
          });

          if (changed) {
            modifiedBatchesMap.set(b.id, {
              ...targetBatch,
              rows: nextRows,
              updatedAt: new Date().toISOString(),
            });
          }
        });

        settledHistory.push({
          id: `hcc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          cuit: ccRow.cuit || '-',
          cliente: ccRow.cliente,
          fechaFactura: ccRow.fechaFactura,
          fechaFacturaIso: ccRow.fechaFacturaIso,
          comprobante: ccRow.comprobante,
          origen: ccRow.origen,
          monto: ccRow.montoDeuda,
          fechaPago: payDisplay,
          fechaPagoIso: payIso,
          medioPago: payMethod,
          observaciones: ccRow.observaciones || '',
          settledBy: verifiedSettler,
          settledAt: new Date().toISOString(),
        });
        settledCCIds.push(ccRow.id);

        // Sincronizar cobro liquidado con Ficha CRM vinculada
        const matchedOrd =
          (ccRow.linkedCrmOrderId
            ? crmOrders.find((o) => o.id === ccRow.linkedCrmOrderId)
            : undefined) ||
          crmOrders.find(
            (o) =>
              Array.isArray(o.linkedSalesInvoices) &&
              o.linkedSalesInvoices.some(
                (inv) => String(inv.comprobante || '').trim().toUpperCase() === compKey
              )
          );
        if (matchedOrd) {
          const baseOrd = modifiedCrmOrdersMap.get(matchedOrd.id) || matchedOrd;
          const paidDelta = Math.max(0, Number(ccRow.montoDeuda) || 0);
          const nextAmountPaid = Math.round(((Number(baseOrd.amountPaid) || 0) + paidDelta) * 100) / 100;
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
                String(inv.comprobante || '').trim().toUpperCase() === compKey
                  ? {
                      ...inv,
                      montoPagado: Math.round(((Number(inv.montoPagado) || 0) + paidDelta) * 100) / 100,
                    }
                  : inv
              )
            : baseOrd.linkedSalesInvoices;

          modifiedCrmOrdersMap.set(matchedOrd.id, {
            ...baseOrd,
            amountPaid: nextAmountPaid,
            paymentStatus: nextPaymentStatus,
            paidAt: new Date().toISOString(),
            paymentMethod: ccRow.medioPago || baseOrd.paymentMethod || 'Transferencia',
            linkedSalesInvoices: nextLinkedInvoices,
            updatedAt: new Date().toISOString(),
          });
        }
      });

      if (modifiedBatchesMap.size > 0) {
        await saveSalesBatchesBulk(Array.from(modifiedBatchesMap.values()));
      }
      if (settledHistory.length > 0) {
        await saveSalesHistorialCobrosBulk(settledHistory);
      }
      if (modifiedCrmOrdersMap.size > 0) {
        await Promise.all(
          Array.from(modifiedCrmOrdersMap.values()).map((ord) => saveCRMOrder(ord))
        );
      }
      for (const id of settledCCIds) {
        await deleteSalesCuentaCorriente(id);
      }

      setNotice(
        `✅ ¡COBRO LIQUIDADO! Se procesaron ${settledHistory.length} comprobantes, se actualizó Base_General y pasaron a Historial_Cobros.` +
          (modifiedCrmOrdersMap.size > 0
            ? ` Además se actualizaron los pagos en ${modifiedCrmOrdersMap.size} ficha(s) de Gestión CRM.`
            : '')
      );
    } finally {
      setIsWorking(false);
    }
  };

  // Anular factura rechazada: quita de Cuenta Corriente, borra sus filas de Base_General y deja registro ANULADA en Historial
  const handleConfirmVoidInvoice = async () => {
    if (!voidTarget) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para anular esta factura de Cuenta Corriente y Base_General.'
    );
    if (!auth.ok) return;
    const verifiedActor =
      auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsWorking(true);
    setNotice(null);
    try {
      const plan = planVoidCuentaCorrienteInvoice({
        ccRow: voidTarget,
        batches,
        crmOrders,
        actorName: verifiedActor,
        reason: voidReason,
      });

      if (plan.batchesToUpdate.length > 0) {
        await saveSalesBatchesBulk(plan.batchesToUpdate);
      }
      if (plan.batchIdsToDelete.length > 0) {
        await deleteSalesBatchesBulk(plan.batchIdsToDelete);
      }
      await saveSalesHistorialCobrosBulk([plan.historyRecord]);
      if (plan.updatedCrmOrders.length > 0) {
        await Promise.all(plan.updatedCrmOrders.map((ord) => saveCRMOrder(ord)));
      }
      await deleteSalesCuentaCorriente(voidTarget.id);

      setNotice(
        `Factura ${voidTarget.comprobante} marcada como ANULADA. Se quitó de Cuenta Corriente` +
          (plan.removedBaseGeneralRows > 0
            ? ` y se eliminaron ${plan.removedBaseGeneralRows} fila(s) de Base_General.`
            : '.')
      );
      setVoidTarget(null);
      setVoidReason('');
    } finally {
      setIsWorking(false);
    }
  };

  const handleExportExcel = () => {
    const data =
      subView === 'activas'
        ? filteredActive.map((c) => ({
            CUIT: c.cuit,
            CLIENTE: c.cliente,
            'FECHA DE FACT': c.fechaFactura,
            COMPROBANTE: c.comprobante,
            ORIGEN: c.origen,
            'MONTO DEUDA': c.montoDeuda,
            'FECHA DE PAGO': c.fechaPagoIso ? toSalesDisplayDate(c.fechaPagoIso) : '',
            'MEDIO DE PAGO': c.medioPago || '',
            OBSERVACIONES: c.observaciones || '',
          }))
        : filteredHistory.map((h) => ({
            ESTADO: isVoidedHistoryRecord(h) ? 'ANULADA' : 'COBRADA',
            CUIT: h.cuit,
            Cliente: h.cliente,
            'Fecha Factura': h.fechaFactura,
            Comprobante: h.comprobante,
            Origen: h.origen,
            Monto: isVoidedHistoryRecord(h) ? 0 : h.monto,
            'Monto Original': h.monto,
            'Fecha Movimiento': h.fechaPago,
            'Medio de Pago': h.medioPago,
            Observaciones: h.observaciones || '',
          }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, subView === 'activas' ? 'Cuenta_Corriente' : 'Historial_Cobros');
    XLSX.writeFile(wb, `${subView === 'activas' ? 'Cuenta_Corriente' : 'Historial_Cobros'}_${getTodayIsoLocal()}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white p-3.5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSubView('activas')}
            className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase border cursor-pointer flex items-center gap-1.5 ${
              subView === 'activas'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>Cuenta_Corriente ({cuentaCorriente.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('historial')}
            className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase border cursor-pointer flex items-center gap-1.5 ${
              subView === 'historial'
                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Historial_Cobros ({historialCobros.length})</span>
          </button>

          {subView === 'activas' ? (
            <span className="px-2.5 py-1 bg-amber-50 border border-amber-300 rounded-xs text-xs font-black text-[#18231C]">
              Deuda Activa Total: {formatARS(totalDebt)}
            </span>
          ) : (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2.5 py-1 bg-emerald-50 border border-emerald-300 rounded-xs text-xs font-black text-emerald-950">
                Cobrado: {formatARS(historyStats.totalCobrado)}
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { key: 'todas', label: `Todas (${historialCobros.length})` },
                    { key: 'cobradas', label: `Cobradas (${historyStats.cobradasCount})` },
                    { key: 'anuladas', label: `Anuladas (${historyStats.anuladasCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setHistoryFilter(tab.key)}
                    className={`px-2 py-1 rounded-xs text-[10px] font-bold uppercase border cursor-pointer ${
                      historyFilter === tab.key
                        ? tab.key === 'anuladas'
                          ? 'bg-rose-700 text-white border-rose-700'
                          : 'bg-[#18231C] text-white border-[#18231C]'
                        : 'bg-white text-[#5C534A] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, CUIT, factura..."
              className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] w-56"
            />
          </div>

          {subView === 'activas' && (
            <>
              <button
                type="button"
                disabled={isWorking}
                onClick={handleImportarHistorialCC}
                className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
                title="Escanear Base_General por comprobantes con saldo en Cta Cte que falten acá"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isWorking ? 'animate-spin' : ''}`} />
                <span>Importar Historial CC</span>
              </button>

              <button
                type="button"
                disabled={isWorking || readyToSettleCount === 0}
                onClick={handleLiquidarCobros}
                className="px-4 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border-2 border-[#18231C] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>LIQUIDAR COBROS {readyToSettleCount > 0 ? `(${readyToSettleCount})` : ''}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-[11px] font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-bold">
          {notice}
        </div>
      )}

      {/* Tabla */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        {subView === 'activas' ? (
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] text-[10px] font-black uppercase text-[#18231C] sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-2.5">CUIT</th>
                  <th className="py-2.5 px-2.5">CLIENTE</th>
                  <th className="py-2.5 px-2.5">FECHA DE FACT</th>
                  <th className="py-2.5 px-2.5">COMPROBANTE</th>
                  <th className="py-2.5 px-2.5">ORIGEN</th>
                  <th className="py-2.5 px-2.5 text-right">MONTO DEUDA</th>
                  <th className="py-2.5 px-2.5">FECHA DE PAGO</th>
                  <th className="py-2.5 px-2.5">MEDIO DE PAGO</th>
                  <th className="py-2.5 px-2.5">OBSERVACIONES</th>
                  <th className="py-2.5 px-2 text-center">ESTADO</th>
                  <th className="py-2.5 px-2 text-center">ANULAR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCD4C9]">
                {filteredActive.map((item) => {
                  const rowBg = HIGHLIGHT_CLASSES[item.highlightColor || 'none'] || 'bg-white';
                  return (
                    <tr key={item.id} className={`${rowBg} hover:brightness-95 transition-colors`}>
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{item.cuit || '-'}</td>
                      <td className="py-1.5 px-2.5 font-bold text-[#18231C] max-w-[200px] truncate">{item.cliente}</td>
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{item.fechaFactura}</td>
                      <td className="py-1.5 px-2.5 font-mono font-semibold whitespace-nowrap">{item.comprobante}</td>
                      <td className="py-1.5 px-2.5">{item.origen}</td>
                      <td className="py-1.5 px-2.5 text-right font-black text-[#18231C] tabular-nums whitespace-nowrap">
                        {formatARS(item.montoDeuda)}
                      </td>
                      <td className="py-1 px-2">
                        <input
                          type="date"
                          value={item.fechaPagoIso || ''}
                          onChange={(e) => handleFieldChange(item, { fechaPagoIso: e.target.value })}
                          className="px-2 py-1 text-[11px] border border-[#DCD4C9] rounded-xs bg-white outline-none"
                        />
                      </td>
                      <td className="py-1 px-2">
                        <select
                          value={item.medioPago || ''}
                          onChange={(e) => handleFieldChange(item, { medioPago: e.target.value })}
                          className={`px-2 py-1 text-[11px] font-bold border rounded-xs outline-none cursor-pointer ${
                            item.medioPago
                              ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                              : 'bg-white border-[#DCD4C9] text-[#6F6860]'
                          }`}
                        >
                          <option value="">Elegir medio...</option>
                          {SALES_CC_PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1 px-2 min-w-[180px]">
                        <input
                          type="text"
                          defaultValue={item.observaciones || ''}
                          onBlur={(e) => {
                            if (e.target.value !== (item.observaciones || '')) {
                              handleFieldChange(item, { observaciones: e.target.value });
                            }
                          }}
                          placeholder="Ej: pagó 50%, reclamar..."
                          className="w-full px-2 py-1 text-[11px] border border-[#DCD4C9] rounded-xs bg-white/90 outline-none"
                        />
                      </td>
                      <td className="py-1 px-2">
                        <select
                          value={item.highlightColor || 'none'}
                          onChange={(e) =>
                            handleFieldChange(item, {
                              highlightColor: e.target.value as SalesCuentaCorrienteRecord['highlightColor'],
                            })
                          }
                          className="px-1.5 py-1 text-[10px] border border-[#DCD4C9] rounded-xs bg-white outline-none cursor-pointer"
                        >
                          <option value="none">Normal</option>
                          <option value="yellow">Seña 50% / OP</option>
                          <option value="orange">Revisar</option>
                          <option value="red">Reclamar</option>
                          <option value="green">Listo</option>
                          <option value="cyan">Nota</option>
                        </select>
                      </td>
                      <td className="py-1 px-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={() => {
                            setVoidTarget(item);
                            setVoidReason('');
                          }}
                          aria-label={`Anular factura ${item.comprobante}`}
                          title="Anular factura rechazada (la quita de Cuenta Corriente y Base_General)"
                          className="inline-flex items-center gap-1 px-2 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 rounded-xs text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Anular</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredActive.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-xs text-[#6F6860]">
                      No hay cuentas corrientes pendientes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-emerald-50 border-b-2 border-emerald-700 text-[10px] font-black uppercase text-emerald-950 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-3">CUIT</th>
                  <th className="py-2.5 px-3">Cliente</th>
                  <th className="py-2.5 px-3">Fecha Factura</th>
                  <th className="py-2.5 px-3">Comprobante</th>
                  <th className="py-2.5 px-3">Origen</th>
                  <th className="py-2.5 px-3 text-right">Monto</th>
                  <th className="py-2.5 px-3">Fecha Mov.</th>
                  <th className="py-2.5 px-3">Medio / Motivo</th>
                  <th className="py-2.5 px-3">Observaciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {filteredHistory.map((h) => {
                  const voided = isVoidedHistoryRecord(h);
                  return (
                    <tr
                      key={h.id}
                      className={voided ? 'bg-rose-50/50 hover:bg-rose-50/80' : 'hover:bg-emerald-50/30'}
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        {voided ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-rose-100 border border-rose-300 text-rose-900 rounded-xs text-[9px] font-black uppercase">
                            <Ban className="w-2.5 h-2.5" />
                            Anulada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xs text-[9px] font-black uppercase">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Cobrada
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono">{h.cuit || '-'}</td>
                      <td className="py-2 px-3 font-bold text-[#18231C]">{h.cliente}</td>
                      <td className="py-2 px-3 font-mono">{h.fechaFactura}</td>
                      <td className="py-2 px-3 font-mono font-semibold">{h.comprobante}</td>
                      <td className="py-2 px-3">{h.origen}</td>
                      <td
                        className={`py-2 px-3 text-right font-black tabular-nums ${
                          voided ? 'text-rose-700 line-through opacity-75' : 'text-emerald-800'
                        }`}
                      >
                        {formatARS(h.monto)}
                      </td>
                      <td className="py-2 px-3 font-mono">{h.fechaPago}</td>
                      <td className={`py-2 px-3 font-bold ${voided ? 'text-rose-800' : ''}`}>
                        {voided ? 'ANULADA' : h.medioPago}
                      </td>
                      <td className="py-2 px-3 text-[#6F6860]">{h.observaciones || '-'}</td>
                    </tr>
                  );
                })}
                {filteredHistory.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-xs text-[#6F6860]">
                      Todavía no hay registros en esta vista del historial.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de Confirmación: Anular Factura de Cuenta Corriente */}
      {voidTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => !isWorking && setVoidTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Anular factura de Cuenta Corriente"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="bg-rose-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-200" />
                <h4 className="text-xs font-black uppercase tracking-wider">
                  Anular Factura de Cuenta Corriente
                </h4>
              </div>
              <button
                type="button"
                disabled={isWorking}
                onClick={() => setVoidTarget(null)}
                aria-label="Cerrar modal de anulación"
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-[#18231C]">{voidTarget.cliente}</span>
                  <span className="font-mono font-black text-rose-800">
                    {formatARS(voidTarget.montoDeuda)}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[#5C534A]">
                  Comprobante: <strong>{voidTarget.comprobante}</strong> · Fecha: {voidTarget.fechaFactura}
                </div>
              </div>

              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-950 rounded-xs text-[11px] leading-relaxed">
                Al confirmar, esta factura <strong>se quitará de Cuenta Corriente</strong> y{' '}
                <strong>
                  se eliminarán{' '}
                  {voidTargetMatchingBaseRowsCount > 0
                    ? `${voidTargetMatchingBaseRowsCount} fila(s)`
                    : 'sus filas coincidentes'}{' '}
                  de Base_General
                </strong>
                . Quedará registrada únicamente como <strong>ANULADA</strong> en Historial_Cobros (sin sumar deuda ni ventas).
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#18231C] mb-1">
                  Motivo de anulación (opcional)
                </label>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Ej: Factura rechazada por el cliente / Error de carga"
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-rose-700"
                />
              </div>

              <div className="pt-2 border-t border-[#ECE5DC] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setVoidTarget(null)}
                  className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-bold rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={handleConfirmVoidInvoice}
                  className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-black uppercase rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{isWorking ? 'Anulando...' : 'Confirmar Anulación'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
