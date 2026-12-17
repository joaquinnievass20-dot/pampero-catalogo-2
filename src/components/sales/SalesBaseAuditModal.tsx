import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../../types';
import { saveSalesBatchesBulk, saveSalesCuentaCorrienteBulk } from '../../services/firebase';
import { formatARS, getTodayIsoLocal } from '../../utils/salesHelpers';
import {
  BaseGeneralExcelComparison,
  BaseGeneralImportDiagnostics,
  compareBaseGeneralWithExcel,
  parseBaseGeneralMatrix,
  pickBestBaseGeneralSheetName,
  planAddMissingBaseGeneralRowsFromExcel,
  planRepairBaseGeneralPaymentsFromExcel,
  summarizeBaseGeneralPayments,
} from '../../utils/salesBaseMaintenance';
import { planSyncReceivablesFromBaseGeneral } from '../../utils/cuentaCorrienteHelpers';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  PlusCircle,
  Replace,
  ShieldCheck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';

export interface SalesBaseAuditReplacePayload {
  fileName: string;
  sheetName: string;
  rows: SalesGeneralRow[];
  batches: SalesBatchRecord[];
  diagnostics: BaseGeneralImportDiagnostics;
}

export interface SalesBaseAuditModalProps {
  open: boolean;
  batches: SalesBatchRecord[];
  allRows: SalesGeneralRow[];
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  isAdmin: boolean;
  userEmail: string;
  onClose: () => void;
  onRepairedNotice: (message: string) => void;
  onOpenReplaceImport: (payload: SalesBaseAuditReplacePayload) => void;
}

interface ParsedExcelAuditState {
  fileName: string;
  sheetName: string;
  allSheetNames: string[];
  rows: SalesGeneralRow[];
  batches: SalesBatchRecord[];
  diagnostics: BaseGeneralImportDiagnostics;
  comparison: BaseGeneralExcelComparison;
}

const PAYMENT_FIELD_ROWS: Array<{
  key: keyof BaseGeneralExcelComparison['deltas'];
  label: string;
  highlight?: boolean;
}> = [
  { key: 'efectivo', label: 'Efectivo' },
  { key: 'debito', label: 'Débito' },
  { key: 'credito', label: 'Crédito' },
  { key: 'mercadoPago', label: 'Mercado Pago / Transf.' },
  { key: 'modo', label: 'MODO' },
  { key: 'cuentaCorriente', label: 'Cuenta Corriente' },
  { key: 'cheque', label: 'Cheque' },
  { key: 'total', label: 'TOTAL GENERAL', highlight: true },
];

export const SalesBaseAuditModal: React.FC<SalesBaseAuditModalProps> = ({
  open,
  batches,
  allRows,
  cuentaCorriente,
  historialCobros,
  isAdmin,
  userEmail,
  onClose,
  onRepairedNotice,
  onOpenReplaceImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedAudit, setParsedAudit] = useState<ParsedExcelAuditState | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSuccess, setAuditSuccess] = useState<string | null>(null);
  const [isReadingExcel, setIsReadingExcel] = useState(false);
  const [confirmAction, setConfirmAction] = useState<null | 'repair' | 'add_missing'>(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);

  const currentTotals = useMemo(() => summarizeBaseGeneralPayments(allRows), [allRows]);

  const ccSyncInfo = useMemo(
    () =>
      planSyncReceivablesFromBaseGeneral({
        allRows,
        cuentaCorriente,
        historialCobros,
      }),
    [allRows, cuentaCorriente, historialCobros]
  );

  // Recomputar comparación si cambian las filas en vivo luego de una reparación
  const liveComparison = useMemo(() => {
    if (!parsedAudit) return null;
    return compareBaseGeneralWithExcel(allRows, parsedAudit.rows);
  }, [parsedAudit, allRows]);

  if (!open) return null;

  const handleSelectExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAuditError(null);
    setAuditSuccess(null);
    setConfirmAction(null);
    setIsReadingExcel(true);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: !isCsv, raw: isCsv });
      const chosenSheet = pickBestBaseGeneralSheetName(wb.SheetNames);
      const ws = wb.Sheets[chosenSheet];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
      if (raw.length < 2) {
        setAuditError('El archivo seleccionado no tiene suficientes filas para comparar.');
        return;
      }

      const parsed = parseBaseGeneralMatrix(raw, {
        createdBy: userEmail || 'Auditoría Excel',
      });

      if (parsed.rows.length === 0) {
        setAuditError(
          `No se detectaron filas válidas de ventas en la hoja "${chosenSheet}". Verificá que el Excel tenga columna FECHA y medios de pago.`
        );
        return;
      }

      const comparison = compareBaseGeneralWithExcel(allRows, parsed.rows);
      setParsedAudit({
        fileName: file.name,
        sheetName: chosenSheet,
        allSheetNames: wb.SheetNames,
        rows: parsed.rows,
        batches: parsed.batches,
        diagnostics: parsed.diagnostics,
        comparison,
      });
    } catch (err: any) {
      setAuditError(`No se pudo leer el Excel: ${err?.message || String(err)}`);
    } finally {
      setIsReadingExcel(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadDiffReport = () => {
    if (!parsedAudit || !liveComparison) return;
    const summaryRows = PAYMENT_FIELD_ROWS.map((item) => ({
      'MEDIO DE PAGO': item.label,
      'EN PÁGINA': liveComparison.pageTotals[item.key],
      'EN EXCEL': liveComparison.excelTotals[item.key],
      'DIFERENCIA (PÁGINA - EXCEL)': liveComparison.deltas[item.key],
      ESTADO: Math.abs(liveComparison.deltas[item.key]) <= 1 ? 'OK' : 'DIFERENCIA',
    }));

    const detailRows = liveComparison.sampleMismatches.map((m) => ({
      FECHA: m.fecha,
      LOCAL: m.local,
      FACTURA: m.factura,
      CLIENTE: m.cliente,
      CÓDIGO: m.codigo,
      DETALLE: m.detalle,
      'MEDIO EN PÁGINA': m.pagePaymentsLabel,
      'MEDIO EN EXCEL': m.excelPaymentsLabel,
      'TOTAL PÁGINA': m.pageTotal,
      'TOTAL EXCEL': m.excelTotal,
    }));

    const missingRows = liveComparison.sampleOnlyInExcel.map((m) => ({
      FECHA: m.fecha,
      LOCAL: m.local,
      FACTURA: m.factura,
      CLIENTE: m.cliente,
      DETALLE: m.detalle,
      'MEDIO EN EXCEL': m.paymentsLabel,
      TOTAL: m.total,
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumen_Medios');
    if (detailRows.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'Filas_Diferentes');
    }
    if (missingRows.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(missingRows), 'Faltan_en_Pagina');
    }
    XLSX.writeFile(wb, `Auditoria_Base_General_${getTodayIsoLocal()}.xlsx`);
  };

  const handleExecuteRepairPayments = async () => {
    if (!isAdmin || !parsedAudit) return;
    setIsExecutingAction(true);
    setAuditError(null);
    setAuditSuccess(null);
    try {
      const plan = planRepairBaseGeneralPaymentsFromExcel(batches, parsedAudit.rows);
      if (plan.repairedRowsCount === 0 || plan.batchesToUpdate.length === 0) {
        setAuditError('No se encontraron filas coincidentes con diferencias de medios de pago para reparar.');
        setConfirmAction(null);
        return;
      }

      const res = await saveSalesBatchesBulk(plan.batchesToUpdate);
      if (res && res.success === false) {
        setAuditError(
          `No se pudieron guardar los cambios en Firestore: ${res.error || 'Error desconocido'}`
        );
        return;
      }

      const msg = `✅ Se corrigieron los medios de pago de ${plan.repairedRowsCount.toLocaleString('es-AR')} fila(s) en ${plan.batchesToUpdate.length} lote(s) usando "${parsedAudit.fileName}", sin tocar los cierres nuevos.`;
      setConfirmAction(null);
      setAuditSuccess(msg);
      onRepairedNotice(msg);
    } catch (err: any) {
      setAuditError(`Error aplicando corrección: ${err?.message || String(err)}`);
    } finally {
      setIsExecutingAction(false);
    }
  };

  const handleExecuteAddMissingRows = async () => {
    if (!isAdmin || !parsedAudit) return;
    setIsExecutingAction(true);
    setAuditError(null);
    setAuditSuccess(null);
    try {
      const plan = planAddMissingBaseGeneralRowsFromExcel(allRows, parsedAudit.rows, {
        createdBy: userEmail || 'Auditoría Excel',
      });
      if (plan.missingRows.length === 0 || plan.newBatches.length === 0) {
        setAuditError('No hay filas faltantes para agregar desde este Excel.');
        setConfirmAction(null);
        return;
      }

      const res = await saveSalesBatchesBulk(plan.newBatches);
      if (res && res.success === false) {
        setAuditError(
          `No se pudieron agregar las filas faltantes en Firestore: ${res.error || 'Error desconocido'}`
        );
        return;
      }

      let syncedCcCount = 0;
      const hasMissingCc = plan.missingRows.some((r) => (Number(r.cuentaCorriente) || 0) > 0);
      if (hasMissingCc) {
        const ccPlan = planSyncReceivablesFromBaseGeneral({
          allRows: plan.missingRows,
          cuentaCorriente,
          historialCobros,
        });
        if (ccPlan.toAdd.length > 0) {
          const ccRes = await saveSalesCuentaCorrienteBulk(ccPlan.toAdd);
          if (!ccRes || ccRes.success !== false) {
            syncedCcCount = ccPlan.toAdd.length;
          }
        }
      }

      const ccSuffix =
        syncedCcCount > 0
          ? ` Además se sincronizaron ${syncedCcCount} factura(s) pendiente(s) en Cuenta_Corriente.`
          : '';
      const msg = `✅ Se agregaron ${plan.missingRows.length.toLocaleString('es-AR')} fila(s) faltante(s) (${plan.missingInvoicesCount.toLocaleString('es-AR')} comprobantes · ${formatARS(plan.missingTotal)}) desde "${parsedAudit.fileName}", sin duplicar ni borrar cierres existentes.${ccSuffix}`;
      setConfirmAction(null);
      setAuditSuccess(msg);
      onRepairedNotice(msg);
    } catch (err: any) {
      setAuditError(`Error agregando filas faltantes: ${err?.message || String(err)}`);
    } finally {
      setIsExecutingAction(false);
    }
  };

  const paymentMappings = (parsedAudit?.diagnostics.columnMapping || []).filter((m) =>
    [
      'efectivo',
      'debito',
      'credito',
      'mercadoPago',
      'modo',
      'cuentaCorriente',
      'cheque',
      'medioPagoSingle',
      'total',
    ].includes(m.field)
  );

  const hasPaymentDeltas = Boolean(
    liveComparison &&
      PAYMENT_FIELD_ROWS.some((item) => Math.abs(liveComparison.deltas[item.key]) > 1)
  );

  const ccDelta = Math.round((ccSyncInfo.baseGeneralCcTotal - ccSyncInfo.activeCcTotal) * 100) / 100;

  return (
    <div
      className="fixed inset-0 z-[125] flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-audit-modal-title"
    >
      <div className="w-full max-w-5xl bg-white border border-[#D4CFC3] rounded-md shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-[#18231C] text-white px-5 py-4 flex items-center justify-between gap-4 border-b border-[#2B3D32]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-sm bg-[#FDB813] text-[#18231C] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#FDB813]">
                Control de Integridad · Base_General vs Excel
              </p>
              <h3
                id="sales-audit-modal-title"
                className="text-sm font-black tracking-tight text-white"
              >
                Auditar Medios de Pago y Comparar contra Excel
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isExecutingAction}
            className="p-1.5 rounded-sm text-[#D4CFC3] hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer"
            aria-label="Cerrar auditoría"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 bg-[#FAF8F4]">
          {/* Paso 1: Foto actual de Base_General */}
          <div className="bg-white border border-[#E5E0D5] rounded-sm p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-[#6B6559]">
                  1. Estado actual en la página (Base_General)
                </p>
                <p className="text-xs font-bold text-[#18231C]">
                  {currentTotals.rowsCount.toLocaleString('es-AR')} filas ·{' '}
                  {currentTotals.invoicesCount.toLocaleString('es-AR')} comprobantes
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                {currentTotals.mismatchRowsCount === 0 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-900">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    Todas las filas cuadran con TOTAL
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-amber-50 border border-amber-300 text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                    {currentTotals.mismatchRowsCount.toLocaleString('es-AR')} fila(s) donde suma de pagos ≠ Total
                  </span>
                )}
                {Math.abs(ccDelta) <= 1 && ccSyncInfo.toAdd.length === 0 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-900">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    Cta. Cte. sincronizada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-amber-50 border border-amber-300 text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                    Cta. Cte.: Base {formatARS(ccSyncInfo.baseGeneralCcTotal)} vs Pendiente{' '}
                    {formatARS(ccSyncInfo.activeCcTotal)}
                    {ccSyncInfo.toAdd.length > 0 ? ` (${ccSyncInfo.toAdd.length} faltan sincronizar)` : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {[
                { label: 'Efectivo', val: currentTotals.efectivo },
                { label: 'Débito', val: currentTotals.debito },
                { label: 'Crédito', val: currentTotals.credito },
                { label: 'Mercado Pago', val: currentTotals.mercadoPago },
                { label: 'MODO', val: currentTotals.modo },
                { label: 'Cta. Cte.', val: currentTotals.cuentaCorriente },
                { label: 'Cheque', val: currentTotals.cheque },
                { label: 'TOTAL', val: currentTotals.total, dark: true },
              ].map((card) => (
                <div
                  key={card.label}
                  className={`rounded-xs border px-2.5 py-2 ${
                    card.dark
                      ? 'bg-[#18231C] border-[#18231C] text-white'
                      : 'bg-[#FAF8F4] border-[#E5E0D5] text-[#18231C]'
                  }`}
                >
                  <p
                    className={`text-[9px] font-black uppercase tracking-wider ${
                      card.dark ? 'text-[#FDB813]' : 'text-[#6B6559]'
                    }`}
                  >
                    {card.label}
                  </p>
                  <p className="text-xs font-black tabular-nums mt-0.5 truncate" title={formatARS(card.val)}>
                    {formatARS(card.val)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Paso 2: Subir Excel en modo solo lectura */}
          <div className="bg-white border border-[#E5E0D5] rounded-sm p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-[#6B6559]">
                  2. Comparar contra tu Excel original (Solo Lectura — no modifica nada)
                </p>
                <p className="text-xs text-[#575247] mt-0.5">
                  Subí tu planilla Excel para verificar exactamente qué medios de pago coinciden y cuáles quedaron corridos (ej. Mercado Pago en Crédito).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleSelectExcelFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isReadingExcel || isExecutingAction}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isReadingExcel ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Leyendo Excel...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>{parsedAudit ? 'Comparar otro Excel' : 'Elegir Excel para Comparar'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {auditError && (
              <div className="p-3 bg-red-50 border border-red-300 text-red-900 rounded-xs text-xs font-bold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>{auditError}</span>
              </div>
            )}

            {auditSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-bold flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{auditSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAuditSuccess(null)}
                  className="text-emerald-800 hover:text-emerald-950 cursor-pointer shrink-0"
                  aria-label="Cerrar mensaje"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {parsedAudit && liveComparison && (
              <div className="space-y-4 pt-2 border-t border-[#EEEAE0]">
                {/* Info de archivo + mapeo de encabezados detectado */}
                <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-xs p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-black text-[#18231C]">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>{parsedAudit.fileName}</span>
                      <span className="px-2 py-0.5 bg-white border border-[#D4CFC3] rounded-xs text-[10px] font-bold text-[#575247]">
                        Hoja: {parsedAudit.sheetName}
                      </span>
                      <span className="px-2 py-0.5 bg-white border border-[#D4CFC3] rounded-xs text-[10px] font-bold text-[#575247]">
                        {parsedAudit.diagnostics.usedHeaderMapping
                          ? `Encabezados detectados (fila ${parsedAudit.diagnostics.headerRowIndex + 1})`
                          : 'Orden posicional clásico'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadDiffReport}
                      className="px-2.5 py-1 bg-white hover:bg-[#F3EFE6] border border-[#D4CFC3] text-[#18231C] text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Descargar Reporte (.xlsx)</span>
                    </button>
                  </div>

                  {paymentMappings.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] font-black uppercase text-[#6B6559] mr-1">
                        Columnas leídas:
                      </span>
                      {paymentMappings.map((m) => (
                        <span
                          key={`${m.field}-${m.colIndex}`}
                          className="px-2 py-0.5 bg-white border border-[#D4CFC3] rounded-xs text-[10px] font-bold text-[#18231C]"
                        >
                          {m.label} ← <span className="text-emerald-800">Col {m.colLetter}</span> (&ldquo;{m.excelHeader}&rdquo;)
                        </span>
                      ))}
                    </div>
                  )}

                  {parsedAudit.diagnostics.warnings.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {parsedAudit.diagnostics.warnings.map((w, i) => (
                        <p key={i} className="text-[11px] font-bold text-amber-900 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                {/* Tabla comparativa de totales por medio de pago */}
                <div className="overflow-x-auto border border-[#E5E0D5] rounded-xs">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F3EFE6] border-b border-[#E5E0D5] text-[10px] font-black uppercase tracking-wider text-[#18231C]">
                        <th className="px-3 py-2">Medio de Pago</th>
                        <th className="px-3 py-2 text-right">En Página (Actual)</th>
                        <th className="px-3 py-2 text-right">En Excel (Referencia)</th>
                        <th className="px-3 py-2 text-right">Diferencia</th>
                        <th className="px-3 py-2 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEEAE0]">
                      {PAYMENT_FIELD_ROWS.map((item) => {
                        const pageVal = liveComparison.pageTotals[item.key];
                        const excelVal = liveComparison.excelTotals[item.key];
                        const delta = liveComparison.deltas[item.key];
                        const isDiff = Math.abs(delta) > 1;
                        return (
                          <tr
                            key={item.key}
                            className={
                              item.highlight
                                ? 'bg-[#18231C] text-white font-black'
                                : isDiff
                                ? 'bg-red-50/60'
                                : 'bg-white'
                            }
                          >
                            <td className="px-3 py-2 font-bold">{item.label}</td>
                            <td className="px-3 py-2 text-right tabular-nums font-bold">
                              {formatARS(pageVal)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums font-bold">
                              {formatARS(excelVal)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right tabular-nums font-black ${
                                item.highlight
                                  ? isDiff
                                    ? 'text-[#FDB813]'
                                    : 'text-emerald-300'
                                  : isDiff
                                  ? 'text-red-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {delta > 0 ? `+${formatARS(delta)}` : formatARS(delta)}
                            </td>
                            <td className="px-3 py-2 text-center">
                              {isDiff ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-red-100 text-red-900 text-[10px] font-black uppercase">
                                  <AlertTriangle className="w-3 h-3" />
                                  Diferencia
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-emerald-100 text-emerald-900 text-[10px] font-black uppercase">
                                  <CheckCircle2 className="w-3 h-3" />
                                  OK
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Resumen de emparejamiento por fila */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-xs px-3 py-2">
                    <p className="text-[10px] font-bold uppercase text-[#6B6559]">Filas coincidentes</p>
                    <p className="text-base font-black text-[#18231C] tabular-nums">
                      {liveComparison.matchedRowsCount.toLocaleString('es-AR')}
                    </p>
                  </div>
                  <div
                    className={`rounded-xs border px-3 py-2 ${
                      liveComparison.paymentMismatchRowsCount > 0
                        ? 'bg-red-50 border-red-300'
                        : 'bg-emerald-50 border-emerald-300'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase text-[#6B6559]">
                      Con medio de pago distinto
                    </p>
                    <p
                      className={`text-base font-black tabular-nums ${
                        liveComparison.paymentMismatchRowsCount > 0 ? 'text-red-800' : 'text-emerald-800'
                      }`}
                    >
                      {liveComparison.paymentMismatchRowsCount.toLocaleString('es-AR')}
                    </p>
                  </div>
                  <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-xs px-3 py-2">
                    <p className="text-[10px] font-bold uppercase text-[#6B6559]">
                      Solo en Página (cierres nuevos)
                    </p>
                    <p className="text-base font-black text-[#18231C] tabular-nums">
                      {liveComparison.onlyInPageCount.toLocaleString('es-AR')}
                    </p>
                  </div>
                  <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-xs px-3 py-2">
                    <p className="text-[10px] font-bold uppercase text-[#6B6559]">
                      Solo en Excel (faltan subir)
                    </p>
                    <p className="text-base font-black text-[#18231C] tabular-nums">
                      {liveComparison.onlyInExcelCount.toLocaleString('es-AR')}
                    </p>
                  </div>
                </div>

                {/* Muestra de filas con medio de pago distinto */}
                {liveComparison.sampleMismatches.length > 0 && (
                  <div className="border border-red-200 rounded-xs overflow-hidden">
                    <div className="px-3 py-2 bg-red-50 border-b border-red-200 flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-red-900">
                        Ejemplo de filas con medio de pago distinto (mostrando {liveComparison.sampleMismatches.length} de{' '}
                        {liveComparison.paymentMismatchRowsCount.toLocaleString('es-AR')})
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-52 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead className="sticky top-0 bg-[#FAF8F4] border-b border-[#E5E0D5] text-[10px] font-black uppercase text-[#575247]">
                          <tr>
                            <th className="px-2.5 py-1.5">Fecha</th>
                            <th className="px-2.5 py-1.5">Local</th>
                            <th className="px-2.5 py-1.5">Factura</th>
                            <th className="px-2.5 py-1.5">Cliente</th>
                            <th className="px-2.5 py-1.5">En Página (Mal)</th>
                            <th className="px-2.5 py-1.5">En Excel (Correcto)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEEAE0] bg-white">
                          {liveComparison.sampleMismatches.map((m) => (
                            <tr key={m.key} className="hover:bg-red-50/30">
                              <td className="px-2.5 py-1.5 whitespace-nowrap tabular-nums">{m.fecha}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{m.local}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap font-bold">{m.factura}</td>
                              <td className="px-2.5 py-1.5 max-w-[160px] truncate" title={m.cliente}>
                                {m.cliente}
                              </td>
                              <td className="px-2.5 py-1.5 font-bold text-red-700 whitespace-nowrap">
                                {m.pagePaymentsLabel}
                              </td>
                              <td className="px-2.5 py-1.5 font-bold text-emerald-800 whitespace-nowrap">
                                {m.excelPaymentsLabel}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Muestra de filas faltantes (Solo en Excel) */}
                {liveComparison.sampleOnlyInExcel.length > 0 && (
                  <div className="border border-blue-200 rounded-xs overflow-hidden">
                    <div className="px-3 py-2 bg-blue-50 border-b border-blue-200 flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-blue-950">
                        Filas que están en el Excel y faltan en la página (mostrando{' '}
                        {liveComparison.sampleOnlyInExcel.length} de{' '}
                        {liveComparison.onlyInExcelCount.toLocaleString('es-AR')})
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-48 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead className="sticky top-0 bg-[#FAF8F4] border-b border-[#E5E0D5] text-[10px] font-black uppercase text-[#575247]">
                          <tr>
                            <th className="px-2.5 py-1.5">Fecha</th>
                            <th className="px-2.5 py-1.5">Local</th>
                            <th className="px-2.5 py-1.5">Factura</th>
                            <th className="px-2.5 py-1.5">Cliente</th>
                            <th className="px-2.5 py-1.5">Detalle</th>
                            <th className="px-2.5 py-1.5">Medio en Excel</th>
                            <th className="px-2.5 py-1.5 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEEAE0] bg-white">
                          {liveComparison.sampleOnlyInExcel.map((m) => (
                            <tr key={m.key} className="hover:bg-blue-50/30">
                              <td className="px-2.5 py-1.5 whitespace-nowrap tabular-nums">{m.fecha}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{m.local}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap font-bold">{m.factura}</td>
                              <td className="px-2.5 py-1.5 max-w-[150px] truncate" title={m.cliente}>
                                {m.cliente}
                              </td>
                              <td className="px-2.5 py-1.5 max-w-[160px] truncate" title={m.detalle}>
                                {m.detalle || '—'}
                              </td>
                              <td className="px-2.5 py-1.5 font-bold text-blue-900 whitespace-nowrap">
                                {m.paymentsLabel}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-black tabular-nums whitespace-nowrap">
                                {formatARS(m.total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Acciones seguras de reparación / agregado para Admin */}
                {isAdmin &&
                  (liveComparison.paymentMismatchRowsCount > 0 ||
                    hasPaymentDeltas ||
                    liveComparison.onlyInExcelCount > 0) && (
                    <div className="bg-amber-50 border border-amber-300 rounded-sm p-3.5 space-y-3">
                      <div className="flex items-start gap-2">
                        <Wrench className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-950 leading-snug">
                          <strong className="font-black uppercase">¿Qué acción querés aplicar en Base_General?</strong>
                          <p className="mt-0.5 text-[11px]">
                            Tenés acciones separadas para trabajar con total control: <strong>Corregir Medios de Pago</strong> arregla solo las filas que ya existen en la página, <strong>Agregar Faltantes del Excel</strong> suma solo las facturas que faltan (sin duplicar ni tocar tus cierres nuevos), o podés <strong>Reemplazar Base_General completa</strong>.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {/* Botón 1: Corregir solo Medios de Pago */}
                        {liveComparison.paymentMismatchRowsCount > 0 && confirmAction !== 'repair' && (
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={() => setConfirmAction('repair')}
                            className="px-3.5 py-2 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>
                              Corregir Medios de Pago ({liveComparison.paymentMismatchRowsCount.toLocaleString('es-AR')} filas)
                            </span>
                          </button>
                        )}

                        {/* Botón 2: Agregar solo Faltantes del Excel */}
                        {liveComparison.onlyInExcelCount > 0 && confirmAction !== 'add_missing' && (
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={() => setConfirmAction('add_missing')}
                            className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider rounded-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            <span>
                              Agregar Faltantes del Excel ({liveComparison.onlyInExcelCount.toLocaleString('es-AR')} filas)
                            </span>
                          </button>
                        )}

                        {/* Botón 3: Reemplazar base completa */}
                        <button
                          type="button"
                          disabled={isExecutingAction}
                          onClick={() => {
                            onOpenReplaceImport({
                              fileName: parsedAudit.fileName,
                              sheetName: parsedAudit.sheetName,
                              rows: parsedAudit.rows,
                              batches: parsedAudit.batches,
                              diagnostics: parsedAudit.diagnostics,
                            });
                          }}
                          className="px-3.5 py-2 bg-white hover:bg-red-50 border border-red-300 text-red-800 text-xs font-black uppercase tracking-wider rounded-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <Replace className="w-3.5 h-3.5" />
                          <span>Reemplazar Base_General completa</span>
                        </button>
                      </div>

                      {/* Confirmación inline para Corregir Medios de Pago */}
                      {confirmAction === 'repair' && (
                        <div className="flex flex-wrap items-center gap-2 bg-white border border-amber-400 rounded-sm px-3 py-2">
                          <span className="text-[11px] font-bold text-[#18231C]">
                            ¿Confirmás corregir únicamente los medios de pago de{' '}
                            <strong>{liveComparison.paymentMismatchRowsCount.toLocaleString('es-AR')}</strong> fila(s) existentes?
                          </span>
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={handleExecuteRepairPayments}
                            className="px-3 py-1.5 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-[11px] font-black uppercase rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isExecutingAction ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Corrigiendo...</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Sí, corregir medios</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={() => setConfirmAction(null)}
                            className="px-2.5 py-1.5 bg-[#FAF8F4] border border-[#D4CFC3] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}

                      {/* Confirmación inline para Agregar Faltantes del Excel */}
                      {confirmAction === 'add_missing' && (
                        <div className="flex flex-wrap items-center gap-2 bg-white border border-emerald-400 rounded-sm px-3 py-2">
                          <span className="text-[11px] font-bold text-[#18231C]">
                            ¿Confirmás agregar las{' '}
                            <strong>{liveComparison.onlyInExcelCount.toLocaleString('es-AR')}</strong> fila(s) que están en el Excel y faltan en Base_General? (No duplica ni borra nada existente; si alguna tiene Cuenta Corriente, también se sincroniza).
                          </span>
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={handleExecuteAddMissingRows}
                            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-black uppercase rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isExecutingAction ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Agregando...</span>
                              </>
                            ) : (
                              <>
                                <PlusCircle className="w-3 h-3" />
                                <span>Sí, agregar faltantes</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={() => setConfirmAction(null)}
                            className="px-2.5 py-1.5 bg-[#FAF8F4] border border-[#D4CFC3] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                {liveComparison.paymentMismatchRowsCount === 0 &&
                  liveComparison.onlyInExcelCount === 0 &&
                  !hasPaymentDeltas && (
                    <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-bold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        ¡Excelente! Los totales, filas y medios de pago de la página coinciden 100% con este Excel.
                      </span>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-[#E5E0D5] flex items-center justify-end">
          <button
            type="button"
            disabled={isExecutingAction}
            onClick={onClose}
            className="px-4 py-2 rounded-sm border border-[#D4CFC3] bg-white hover:bg-[#FAF8F4] text-xs font-bold uppercase tracking-wider text-[#18231C] cursor-pointer disabled:opacity-50"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
