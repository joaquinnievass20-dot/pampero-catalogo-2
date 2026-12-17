import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../../types';
import {
  deleteSalesBatchesBulk,
  saveSalesBatchesBulk,
  saveSalesCuentaCorrienteBulk,
} from '../../services/firebase';
import { formatARS, getTodayIsoLocal, toSalesDisplayDate } from '../../utils/salesHelpers';
import {
  BaseGeneralImportDiagnostics,
  PaymentColumnOverrideKey,
  PaymentColumnOverrides,
  compareBaseGeneralWithExcel,
  parseBaseGeneralMatrix,
  pickBestBaseGeneralSheetName,
  planAddMissingBaseGeneralRowsFromExcel,
  planRepairBaseGeneralPaymentsFromExcel,
  planReplaceHistoricalPreserveLiveClosings,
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
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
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

interface LoadedExcelAuditFile {
  fileName: string;
  sheetName: string;
  allSheetNames: string[];
  rawMatrix: unknown[][];
}

const PAYMENT_FIELD_ROWS: Array<{
  key: PaymentColumnOverrideKey;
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
  const [loadedFile, setLoadedFile] = useState<LoadedExcelAuditFile | null>(null);
  const [columnOverrides, setColumnOverrides] = useState<PaymentColumnOverrides>({});
  const [showManualMapping, setShowManualMapping] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSuccess, setAuditSuccess] = useState<string | null>(null);
  const [isReadingExcel, setIsReadingExcel] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    null | 'repair' | 'add_missing' | 'replace_historical'
  >(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ label?: string; done: number; total: number } | null>(null);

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

  const parsedAudit = useMemo(() => {
    if (!loadedFile) return null;
    const parsed = parseBaseGeneralMatrix(loadedFile.rawMatrix, {
      createdBy: userEmail || 'Auditoría Excel',
      columnOverrides,
    });
    return {
      fileName: loadedFile.fileName,
      sheetName: loadedFile.sheetName,
      allSheetNames: loadedFile.allSheetNames,
      rows: parsed.rows,
      batches: parsed.batches,
      diagnostics: parsed.diagnostics,
    };
  }, [loadedFile, userEmail, columnOverrides]);

  // Recomputar comparación si cambian las filas en vivo o el mapeo manual de columnas
  const liveComparison = useMemo(() => {
    if (!parsedAudit) return null;
    return compareBaseGeneralWithExcel(allRows, parsedAudit.rows);
  }, [parsedAudit, allRows]);

  // Vista previa exacta del reemplazo seguro (SOLO histórico del Excel, conservando 100% de cierres nuevos)
  const replaceHistoricalPreview = useMemo(() => {
    if (!parsedAudit) return null;
    return planReplaceHistoricalPreserveLiveClosings(batches, parsedAudit.rows, {
      createdBy: userEmail || 'Auditoría Excel',
    });
  }, [parsedAudit, batches, userEmail]);

  // Mapa rápido de campo -> letras de columna detectadas/asignadas (ej: mercadoPago -> ["Col N", "Col O"])
  const fieldColBadges = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (!parsedAudit) return map;
    parsedAudit.diagnostics.columnMapping.forEach((m) => {
      const list = map[m.field] || [];
      list.push(`Col ${m.colLetter}`);
      map[m.field] = list;
    });
    return map;
  }, [parsedAudit]);

  const activeOverrideCount = useMemo(
    () => Object.keys(columnOverrides).filter((k) => columnOverrides[k as PaymentColumnOverrideKey] !== undefined).length,
    [columnOverrides]
  );

  if (!open) return null;

  const handleSelectExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAuditError(null);
    setAuditSuccess(null);
    setConfirmAction(null);
    setColumnOverrides({});
    setShowManualMapping(false);
    setIsReadingExcel(true);
    try {
      const buf = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: isCsv });
      const chosenSheet = pickBestBaseGeneralSheetName(wb.SheetNames);
      const ws = wb.Sheets[chosenSheet];
      const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
      if (raw.length < 2) {
        setAuditError('El archivo seleccionado no tiene suficientes filas para comparar.');
        return;
      }

      const previewParsed = parseBaseGeneralMatrix(raw, {
        createdBy: userEmail || 'Auditoría Excel',
      });

      if (previewParsed.rows.length === 0) {
        setAuditError(
          `No se detectaron filas válidas de ventas en la hoja "${chosenSheet}". Verificá que el Excel tenga columna FECHA y medios de pago.`
        );
        return;
      }

      setLoadedFile({
        fileName: file.name,
        sheetName: chosenSheet,
        allSheetNames: wb.SheetNames,
        rawMatrix: raw,
      });
    } catch (err: any) {
      setAuditError(`No se pudo leer el Excel: ${err?.message || String(err)}`);
    } finally {
      setIsReadingExcel(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleOverrideChange = (field: PaymentColumnOverrideKey, rawVal: string) => {
    setConfirmAction(null);
    setAuditError(null);
    setAuditSuccess(null);
    setColumnOverrides((prev) => {
      const next = { ...prev };
      if (rawVal === '__auto__') {
        delete next[field];
      } else if (rawVal === '__none__') {
        next[field] = null;
      } else {
        const parsedIdx = Number(rawVal);
        if (Number.isFinite(parsedIdx) && parsedIdx >= 0) {
          next[field] = parsedIdx;
        }
      }
      return next;
    });
  };

  const handleDownloadDiffReport = () => {
    if (!parsedAudit || !liveComparison) return;
    const summaryRows = PAYMENT_FIELD_ROWS.map((item) => ({
      'MEDIO DE PAGO': item.label,
      'COLUMNA EXCEL': (fieldColBadges[item.key] || []).join(' + ') || 'Sin columna',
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
    setSaveProgress(null);
    setAuditError(null);
    setAuditSuccess(null);
    try {
      const plan = planRepairBaseGeneralPaymentsFromExcel(batches, parsedAudit.rows);
      if (plan.repairedRowsCount === 0 || plan.batchesToUpdate.length === 0) {
        setAuditError('No se encontraron filas coincidentes con diferencias de medios de pago para reparar.');
        setConfirmAction(null);
        return;
      }

      setSaveProgress({ done: 0, total: plan.batchesToUpdate.length });
      const res = await saveSalesBatchesBulk(plan.batchesToUpdate, (done, total) => {
        setSaveProgress({ done, total });
      });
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
      setSaveProgress(null);
    }
  };

  const handleExecuteAddMissingRows = async () => {
    if (!isAdmin || !parsedAudit) return;
    setIsExecutingAction(true);
    setSaveProgress(null);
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

      setSaveProgress({ done: 0, total: plan.newBatches.length });
      const res = await saveSalesBatchesBulk(plan.newBatches, (done, total) => {
        setSaveProgress({ done, total });
      });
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
      setSaveProgress(null);
    }
  };

  const handleExecuteReplaceHistoricalOnly = async () => {
    if (!isAdmin || !parsedAudit) return;
    setIsExecutingAction(true);
    setSaveProgress(null);
    setAuditError(null);
    setAuditSuccess(null);
    try {
      const plan = planReplaceHistoricalPreserveLiveClosings(batches, parsedAudit.rows, {
        createdBy: userEmail || 'Auditoría Excel',
      });

      // FASE 1 (SEGURA): Guardar primero los nuevos lotes históricos limpios.
      // Si falla por cualquier motivo, NO se borra nada de lo existente.
      if (plan.newHistoricalBatches.length > 0) {
        setSaveProgress({
          label: 'Guardando histórico limpio',
          done: 0,
          total: plan.newHistoricalBatches.length,
        });
        const saveRes = await saveSalesBatchesBulk(plan.newHistoricalBatches, (done, total) => {
          setSaveProgress({ label: 'Guardando histórico limpio', done, total });
        });
        if (saveRes && saveRes.success === false) {
          setAuditError(
            `No se pudo guardar el histórico limpio (no se borró ningún dato existente): ${saveRes.error || 'Error desconocido'}`
          );
          return;
        }
      }

      // FASE 2: Solo una vez guardado el histórico limpio, eliminar los lotes históricos viejos (NUNCA los cierres nuevos).
      if (plan.historicalBatchIdsToDelete.length > 0) {
        setSaveProgress({
          label: 'Limpiando histórico viejo',
          done: 0,
          total: plan.historicalBatchIdsToDelete.length,
        });
        const delRes = await deleteSalesBatchesBulk(plan.historicalBatchIdsToDelete);
        if (delRes && delRes.success === false) {
          setAuditError(
            `Se subió el histórico nuevo, pero hubo un error limpiando lotes históricos viejos: ${delRes.error || 'Error desconocido'}`
          );
          return;
        }
      }

      // FASE 3: Sincronizar Cuenta_Corriente si hay facturas nuevas en cta cte
      let syncedCcCount = 0;
      if (plan.excelRowsToImport.some((r) => (Number(r.cuentaCorriente) || 0) > 0)) {
        const ccPlan = planSyncReceivablesFromBaseGeneral({
          allRows: plan.excelRowsToImport,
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

      const skippedSuffix =
        plan.skippedAlreadyInLiveCount > 0
          ? ` Se omitieron ${plan.skippedAlreadyInLiveCount.toLocaleString('es-AR')} fila(s) del Excel que ya estaban en tus cierres nuevos para evitar duplicados.`
          : '';
      const ccSuffix =
        syncedCcCount > 0
          ? ` Además se sincronizaron ${syncedCcCount} factura(s) en Cuenta_Corriente.`
          : '';
      const msg = `✅ Se reemplazó únicamente el histórico viejo (${plan.historicalRowsCount.toLocaleString('es-AR')} filas) con ${plan.excelRowsToImport.length.toLocaleString('es-AR')} filas limpias desde "${parsedAudit.fileName}", conservando intactos tus ${plan.preservedLiveBatchesCount.toLocaleString('es-AR')} cierres/facturas cargados en la página (${plan.preservedLiveRowsCount.toLocaleString('es-AR')} filas).${skippedSuffix}${ccSuffix}`;
      setConfirmAction(null);
      setAuditSuccess(msg);
      onRepairedNotice(msg);
    } catch (err: any) {
      setAuditError(`Error reemplazando histórico: ${err?.message || String(err)}`);
    } finally {
      setIsExecutingAction(false);
      setSaveProgress(null);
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
                <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-xs p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 font-black text-[#18231C]">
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
                    <div className="flex flex-wrap items-center gap-2">
                      {parsedAudit.diagnostics.detectedHeaders.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowManualMapping((v) => !v)}
                          aria-expanded={showManualMapping}
                          className={`px-2.5 py-1 border text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer ${
                            showManualMapping || activeOverrideCount > 0
                              ? 'bg-[#18231C] border-[#18231C] text-[#FDB813]'
                              : 'bg-white hover:bg-[#F3EFE6] border-[#D4CFC3] text-[#18231C]'
                          }`}
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>
                            Ajustar columnas del Excel
                            {activeOverrideCount > 0 ? ` (${activeOverrideCount})` : ''}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleDownloadDiffReport}
                        className="px-2.5 py-1 bg-white hover:bg-[#F3EFE6] border border-[#D4CFC3] text-[#18231C] text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Descargar Reporte (.xlsx)</span>
                      </button>
                    </div>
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

                  {/* Panel desplegable de ajuste manual de columnas del Excel */}
                  {showManualMapping && parsedAudit.diagnostics.detectedHeaders.length > 0 && (
                    <div className="bg-white border border-[#D4CFC3] rounded-xs p-3 space-y-2.5 mt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-[#18231C]">
                          Si alguna columna de tu Excel tiene otro nombre o se leyó corrida, elegila acá y la tabla se recalcula al instante:
                        </p>
                        {activeOverrideCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setColumnOverrides({})}
                            className="px-2 py-1 bg-[#FAF8F4] hover:bg-[#F3EFE6] border border-[#D4CFC3] text-[#18231C] text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restablecer automático</span>
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        {PAYMENT_FIELD_ROWS.map((item) => {
                          const overrideVal = columnOverrides[item.key];
                          const selectVal =
                            overrideVal === undefined
                              ? '__auto__'
                              : overrideVal === null
                              ? '__none__'
                              : String(overrideVal);
                          return (
                            <label
                              key={item.key}
                              className="flex flex-col gap-1 text-[10px] font-black uppercase text-[#575247]"
                            >
                              <span>{item.label}</span>
                              <select
                                value={selectVal}
                                disabled={isExecutingAction}
                                onChange={(e) => handleOverrideChange(item.key, e.target.value)}
                                className="px-2 py-1.5 bg-[#FAF8F4] border border-[#D4CFC3] rounded-xs text-[11px] font-bold text-[#18231C] normal-case"
                              >
                                <option value="__auto__">
                                  Automático ({(fieldColBadges[item.key] || []).join(', ') || 'Sin detectar'})
                                </option>
                                <option value="__none__">Sin asignar ($0)</option>
                                {parsedAudit.diagnostics.detectedHeaders.map((h) => (
                                  <option key={h.colIndex} value={String(h.colIndex)}>
                                    Col {h.colLetter} — {h.header}
                                  </option>
                                ))}
                              </select>
                            </label>
                          );
                        })}
                      </div>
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
                        const colBadges = fieldColBadges[item.key] || [];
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
                            <td className="px-3 py-2 font-bold">
                              <span>{item.label}</span>
                              {colBadges.length > 0 && (
                                <span
                                  className={`ml-2 px-1.5 py-0.5 rounded-xs text-[9px] font-black uppercase ${
                                    item.highlight
                                      ? 'bg-white/15 text-[#FDB813]'
                                      : 'bg-[#F3EFE6] text-[#575247]'
                                  }`}
                                >
                                  {colBadges.join(' + ')}
                                </span>
                              )}
                            </td>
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

                {/* Alerta clara cuando 0 filas pudieron emparejarse */}
                {liveComparison.matchedRowsCount === 0 && allRows.length > 0 && parsedAudit.rows.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-300 text-amber-950 rounded-xs text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-black uppercase text-[11px]">
                        0 filas coincidieron entre la página y el Excel
                      </p>
                      <p className="text-[11px]">
                        Si en tu importación anterior también quedaron desplazadas las columnas de <strong>Factura</strong>, <strong>Local</strong> o <strong>Fecha</strong>, la corrección fila por fila no puede emparejarlas. En ese caso, usá <strong>&ldquo;Reemplazar SOLO Histórico (conservar cierres nuevos)&rdquo;</strong> abajo: reconstruye limpio todo el Excel viejo sin perder ninguno de los cierres o facturas que ya cargaron en la página.
                      </p>
                    </div>
                  </div>
                )}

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
                            Elegí cómo corregir sin perder lo cargado en la página: <strong>Reemplazar SOLO Histórico</strong> cambia únicamente los lotes viejos importados del Excel y <strong>conserva intactos todos los cierres y facturas nuevos</strong> cargados en la página (evitando duplicados); <strong>Corregir Medios de Pago</strong> arregla fila por fila; y <strong>Agregar Faltantes</strong> suma solo facturas que no están.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {/* Botón Principal Seguro: Reemplazar SOLO histórico y conservar cierres nuevos */}
                        {replaceHistoricalPreview && confirmAction !== 'replace_historical' && (
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={() => setConfirmAction('replace_historical')}
                            className="px-3.5 py-2 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>
                              Reemplazar SOLO Histórico (conservar{' '}
                              {replaceHistoricalPreview.preservedLiveBatchesCount.toLocaleString('es-AR')} cierres nuevos)
                            </span>
                          </button>
                        )}

                        {/* Botón 2: Corregir solo Medios de Pago */}
                        {liveComparison.paymentMismatchRowsCount > 0 && confirmAction !== 'repair' && (
                          <button
                            type="button"
                            disabled={isExecutingAction}
                            onClick={() => setConfirmAction('repair')}
                            className="px-3.5 py-2 bg-white hover:bg-[#FAF8F4] border border-[#18231C] text-[#18231C] text-xs font-black uppercase tracking-wider rounded-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>
                              Corregir Medios de Pago ({liveComparison.paymentMismatchRowsCount.toLocaleString('es-AR')} filas)
                            </span>
                          </button>
                        )}

                        {/* Botón 3: Agregar solo Faltantes del Excel */}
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

                        {/* Botón 4: Reemplazar base completa (incluye cierres nuevos — solo si realmente se quiere borrar todo) */}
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
                          className="px-3 py-2 bg-white hover:bg-red-50 border border-red-300 text-red-800 text-[11px] font-bold uppercase tracking-wider rounded-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Replace className="w-3.5 h-3.5" />
                          <span>Borrar todo y reemplazar completa</span>
                        </button>
                      </div>

                      {/* Confirmación inline para Reemplazar SOLO Histórico (conservar cierres nuevos) */}
                      {confirmAction === 'replace_historical' && replaceHistoricalPreview && (
                        <div className="bg-white border-2 border-[#18231C] rounded-sm p-3.5 space-y-3">
                          <div className="space-y-1.5 text-[11px] text-[#18231C]">
                            <p className="font-black uppercase text-xs flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                              Resumen exacto antes de aplicar (sin perder cierres nuevos):
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                              <div className="bg-emerald-50 border border-emerald-300 rounded-xs px-2.5 py-2">
                                <p className="text-[10px] font-black uppercase text-emerald-900">
                                  Se CONSERVAN intactos
                                </p>
                                <p className="text-sm font-black text-emerald-950 tabular-nums">
                                  {replaceHistoricalPreview.preservedLiveBatchesCount.toLocaleString('es-AR')} cierres (
                                  {replaceHistoricalPreview.preservedLiveRowsCount.toLocaleString('es-AR')} filas)
                                </p>
                                <p className="text-[10px] text-emerald-900 mt-0.5">
                                  Público: {replaceHistoricalPreview.preservedPublicoCount} · Empresas:{' '}
                                  {replaceHistoricalPreview.preservedEmpresasCount}
                                  {replaceHistoricalPreview.preservedDateMin && replaceHistoricalPreview.preservedDateMax
                                    ? ` · ${toSalesDisplayDate(replaceHistoricalPreview.preservedDateMin)} al ${toSalesDisplayDate(replaceHistoricalPreview.preservedDateMax)}`
                                    : ''}
                                </p>
                              </div>
                              <div className="bg-amber-50 border border-amber-300 rounded-xs px-2.5 py-2">
                                <p className="text-[10px] font-black uppercase text-amber-900">
                                  Histórico viejo a reemplazar
                                </p>
                                <p className="text-sm font-black text-amber-950 tabular-nums">
                                  {replaceHistoricalPreview.historicalBatchesCount.toLocaleString('es-AR')} lotes (
                                  {replaceHistoricalPreview.historicalRowsCount.toLocaleString('es-AR')} filas)
                                </p>
                                <p className="text-[10px] text-amber-900 mt-0.5">
                                  Solo se borran después de confirmar el guardado del nuevo.
                                </p>
                              </div>
                              <div className="bg-[#FAF8F4] border border-[#D4CFC3] rounded-xs px-2.5 py-2">
                                <p className="text-[10px] font-black uppercase text-[#575247]">
                                  Histórico limpio desde Excel
                                </p>
                                <p className="text-sm font-black text-[#18231C] tabular-nums">
                                  {replaceHistoricalPreview.excelRowsToImport.length.toLocaleString('es-AR')} filas nuevas
                                </p>
                                <p className="text-[10px] text-[#575247] mt-0.5">
                                  {replaceHistoricalPreview.skippedAlreadyInLiveCount > 0
                                    ? `Omite ${replaceHistoricalPreview.skippedAlreadyInLiveCount.toLocaleString('es-AR')} ya presentes en cierres nuevos (0 duplicados).`
                                    : 'Listas en lotes seguros de 250 filas.'}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isExecutingAction}
                              onClick={handleExecuteReplaceHistoricalOnly}
                              className="px-3.5 py-2 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-[11px] font-black uppercase rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {isExecutingAction ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>
                                    {saveProgress
                                      ? `${saveProgress.label || 'Guardando'} (${saveProgress.done} de ${saveProgress.total})...`
                                      : 'Aplicando...'}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Sí, reemplazar solo histórico y conservar cierres nuevos</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isExecutingAction}
                              onClick={() => setConfirmAction(null)}
                              className="px-3 py-2 bg-[#FAF8F4] border border-[#D4CFC3] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Confirmación inline para Corregir Medios de Pago */}
                      {confirmAction === 'repair' && (
                        <div className="flex flex-wrap items-center gap-2 bg-white border border-amber-400 rounded-sm px-3 py-2">
                          <span className="text-[11px] font-bold text-[#18231C]">
                            ¿Confirmás corregir los medios de pago y columnas corridas de{' '}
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
                                <span>
                                  {saveProgress
                                    ? `Guardando lote ${saveProgress.done} de ${saveProgress.total}...`
                                    : 'Corrigiendo...'}
                                </span>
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
                                <span>
                                  {saveProgress
                                    ? `Guardando lote ${saveProgress.done} de ${saveProgress.total}...`
                                    : 'Agregando...'}
                                </span>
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
