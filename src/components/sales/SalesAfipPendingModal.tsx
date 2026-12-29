import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { SalesPendingAfipInvoice } from '../../types';
import {
  AfipParseResult,
  AfipPendingMode,
  buildSupplierAfipMatchKey,
  getAfipInvoiceMatchKey,
  mergeAfipPendingInvoices,
  parseAfipComprobantesRows,
  parseAfipComprobantesText,
} from '../../utils/afipPendingInvoices';
import { formatARS } from '../../utils/salesHelpers';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface SalesAfipPendingModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingInvoices: SalesPendingAfipInvoice[];
  loadedComprobanteKeys: Set<string>;
  actorName: string;
  onSaveInvoices: (nextList: SalesPendingAfipInvoice[]) => Promise<void>;
  onSelectInvoice: (invoice: SalesPendingAfipInvoice) => void;
  mode?: AfipPendingMode;
}

export const SalesAfipPendingModal: React.FC<SalesAfipPendingModalProps> = ({
  isOpen,
  onClose,
  existingInvoices,
  loadedComprobanteKeys,
  actorName,
  onSaveInvoices,
  onSelectInvoice,
  mode = 'emitidos',
}) => {
  const resolvedMode: AfipPendingMode = mode === 'recibidos' ? 'recibidos' : 'emitidos';
  const isRecibidos = resolvedMode === 'recibidos';
  const afipReportLabel = isRecibidos ? 'Mis Comprobantes Recibidos' : 'Mis Comprobantes Emitidos';
  const modalTitle = isRecibidos
    ? 'Pre-carga de Facturas de Proveedores (Pendientes)'
    : 'Facturas Pendientes para Carga Empresas';
  const entityColLabel = isRecibidos ? 'Proveedor / CUIT' : 'Razón Social / CUIT';
  const targetDbLabel = isRecibidos ? 'Facturas de Proveedores' : 'Base General';
  const denomHeaderHint = isRecibidos ? 'Denominación Emisor' : 'Denominación Receptor';

  const isInvoiceAlreadyLoaded = (inv: SalesPendingAfipInvoice): boolean => {
    const k = getAfipInvoiceMatchKey(inv, resolvedMode);
    if (k && loadedComprobanteKeys.has(k)) return true;
    if (isRecibidos) {
      const noCuitKey = buildSupplierAfipMatchKey({ comprobanteOrNumber: inv.comprobante });
      if (noCuitKey && loadedComprobanteKeys.has(noCuitKey)) return true;
    }
    return false;
  };
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'import' | 'manage'>('import');
  const [pastedText, setPastedText] = useState<string>('');
  const [parseResult, setParseResult] = useState<AfipParseResult | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [manageFilter, setManageFilter] = useState<'pendiente' | 'cargada' | 'descartada'>('pendiente');

  const previewMerge = useMemo(() => {
    if (!parseResult || parseResult.invoices.length === 0) return null;
    return mergeAfipPendingInvoices(existingInvoices, parseResult.invoices, loadedComprobanteKeys, resolvedMode);
  }, [parseResult, existingInvoices, loadedComprobanteKeys, resolvedMode]);

  const counts = useMemo(() => {
    let pending = 0;
    let loaded = 0;
    let discarded = 0;
    for (const inv of existingInvoices) {
      const effectiveStatus =
        inv.status === 'pendiente' && isInvoiceAlreadyLoaded(inv) ? 'cargada' : inv.status;
      if (effectiveStatus === 'pendiente') pending += 1;
      else if (effectiveStatus === 'cargada') loaded += 1;
      else discarded += 1;
    }
    return { pending, loaded, discarded };
  }, [existingInvoices, loadedComprobanteKeys, mode]);

  const filteredManageList = useMemo(() => {
    return existingInvoices.filter((inv) => {
      const effectiveStatus =
        inv.status === 'pendiente' && isInvoiceAlreadyLoaded(inv) ? 'cargada' : inv.status;
      return effectiveStatus === manageFilter;
    });
  }, [existingInvoices, loadedComprobanteKeys, manageFilter, mode]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setErrorMsg('El archivo no contiene hojas legibles.');
        return;
      }
      const sheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: true,
        defval: '',
      }) as unknown[][];
      const parsed = parseAfipComprobantesRows(rows, actorName, undefined, resolvedMode);
      if (!parsed.headerDetected || parsed.invoices.length === 0) {
        setErrorMsg(
          `No se detectó el encabezado de "${afipReportLabel}" (Fecha, Tipo, Punto de Venta, Número Desde, ${denomHeaderHint}). Revisá el archivo.`
        );
        setParseResult(null);
        return;
      }
      setParseResult(parsed);
      setSourceLabel(file.name);
    } catch (err: any) {
      setErrorMsg(`No se pudo leer el archivo: ${err?.message || 'formato inválido'}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAnalyzePastedText = () => {
    setErrorMsg(null);
    if (!pastedText.trim()) {
      setErrorMsg(`Pegá las filas copiadas desde Excel o desde ${afipReportLabel} (ARCA).`);
      return;
    }
    const parsed = parseAfipComprobantesText(pastedText, actorName, undefined, resolvedMode);
    if (!parsed.headerDetected || parsed.invoices.length === 0) {
      setErrorMsg(
        `No se detectaron comprobantes válidos. Asegurate de incluir la fila de encabezados (Fecha, Tipo, Punto de Venta, Número Desde, ${denomHeaderHint}, Imp. Total).`
      );
      setParseResult(null);
      return;
    }
    setParseResult(parsed);
    setSourceLabel('Texto pegado desde Excel / ARCA');
  };

  const handleConfirmImport = async () => {
    if (!previewMerge) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      // Guardar solo pendientes y descartadas (las ya cargadas salen de la pre-carga para facilitar el control)
      const activeOnly = previewMerge.merged.filter((inv) => inv.status !== 'cargada');
      await onSaveInvoices(activeOnly);
      setParseResult(null);
      setPastedText('');
      setSourceLabel('');
      setActiveSubTab('manage');
      setManageFilter('pendiente');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al guardar la lista de facturas pendientes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateSingleStatus = async (
    id: string,
    nextStatus: 'pendiente' | 'cargada' | 'descartada'
  ) => {
    setIsSaving(true);
    try {
      const next = existingInvoices.map((inv) =>
        inv.id === id
          ? {
              ...inv,
              status: nextStatus,
              ...(nextStatus === 'cargada'
                ? { loadedAt: new Date().toISOString(), loadedBy: actorName }
                : {}),
            }
          : inv
      );
      await onSaveInvoices(next);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSingle = async (id: string) => {
    setIsSaving(true);
    try {
      await onSaveInvoices(existingInvoices.filter((inv) => inv.id !== id));
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearNonPending = async () => {
    setIsSaving(true);
    try {
      const remaining = existingInvoices.filter(
        (inv) => inv.status === 'pendiente' && !isInvoiceAlreadyLoaded(inv)
      );
      await onSaveInvoices(remaining);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Importar y gestionar facturas pendientes de AFIP / ARCA"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border-2 border-[#18231C] rounded-xs shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#18231C] px-5 py-3.5 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#FDB813] shrink-0" />
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-[#FDB813] block">
                {afipReportLabel} · ARCA / AFIP
              </span>
              <h3 className="text-sm font-black uppercase tracking-wide">
                {modalTitle}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar importador de facturas AFIP"
            className="text-white/75 hover:text-white cursor-pointer p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-5 pt-3 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('import')}
              className={`px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-t-xs border-t border-x cursor-pointer ${
                activeSubTab === 'import'
                  ? 'bg-white text-[#18231C] border-[#DCD4C9] -mb-px'
                  : 'bg-transparent text-[#6F6860] border-transparent hover:text-[#18231C]'
              }`}
            >
              Subir Excel / Pegar Listado
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('manage')}
              className={`px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-t-xs border-t border-x cursor-pointer flex items-center gap-1.5 ${
                activeSubTab === 'manage'
                  ? 'bg-white text-[#18231C] border-[#DCD4C9] -mb-px'
                  : 'bg-transparent text-[#6F6860] border-transparent hover:text-[#18231C]'
              }`}
            >
              <span>Pre-carga Pendiente</span>
              <span className="px-1.5 py-0.5 bg-[#18231C] text-[#FDB813] text-[10px] font-mono rounded-xs">
                {counts.pending}
              </span>
            </button>
          </div>
          <span className="text-[11px] text-[#6F6860] pb-2">
            Al registrar una factura sale automáticamente de esta pre-carga · Se cruza con {targetDbLabel}
          </span>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-300 text-red-900 rounded-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {activeSubTab === 'import' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Opción 1: Subir archivo Excel / CSV */}
                <div className="p-4 bg-[#FAF8F5] border-2 border-dashed border-[#DCD4C9] hover:border-[#18231C] rounded-xs flex flex-col justify-between gap-3 transition-colors">
                  <div className="space-y-1">
                    <div className="text-xs font-black uppercase text-[#18231C] flex items-center gap-1.5">
                      <Upload className="w-4 h-4 text-[#B9522F]" />
                      <span>Opción 1: Subir Excel / CSV de ARCA</span>
                    </div>
                    <p className="text-[11px] text-[#5C534A]">
                      Descargá <strong>{afipReportLabel}</strong> en Excel (.xlsx, .xls) o CSV y subilo tal cual sale de AFIP/ARCA.
                    </p>
                  </div>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleFileChange}
                      className="hidden"
                      id={`afip-excel-upload-input-${mode}`}
                    />
                    <label
                      htmlFor={`afip-excel-upload-input-${mode}`}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Elegir archivo Excel / CSV</span>
                    </label>
                  </div>
                </div>

                {/* Opción 2: Pegar filas desde Excel */}
                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                  <div className="text-xs font-black uppercase text-[#18231C] flex items-center gap-1.5">
                    <ClipboardPaste className="w-4 h-4 text-[#B9522F]" />
                    <span>Opción 2: Copiar y pegar desde Excel</span>
                  </div>
                  <textarea
                    rows={4}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder={`Pegá aquí las filas copiadas de ${afipReportLabel} (incluyendo encabezados: Fecha, Tipo, Punto de Venta, Número Desde, ${denomHeaderHint}, Imp. Total)...`}
                    className="w-full p-2.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] outline-none focus:border-[#18231C]"
                  />
                  <button
                    type="button"
                    onClick={handleAnalyzePastedText}
                    className="px-3.5 py-2 bg-white hover:bg-[#ECE5DC] border border-[#18231C] text-[#18231C] text-[11px] font-black uppercase tracking-wider rounded-xs cursor-pointer"
                  >
                    Leer filas pegadas
                  </button>
                </div>
              </div>

              {/* Preview de importación */}
              {parseResult && previewMerge && (
                <div className="border-2 border-[#18231C] rounded-xs overflow-hidden">
                  <div className="px-4 py-3 bg-[#18231C] text-white flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813] block">
                        Vista previa lista para importar · {sourceLabel}
                      </span>
                      <div className="text-xs font-bold flex flex-wrap items-center gap-3 mt-0.5">
                        <span className="text-emerald-300">
                          +{previewMerge.addedPendingCount} nuevas pendientes
                        </span>
                        <span className="text-amber-300">
                          {previewMerge.autoMarkedLoadedCount} ya cargadas en {targetDbLabel} (se omiten)
                        </span>
                        {previewMerge.duplicateSkippedCount > 0 && (
                          <span className="text-neutral-300">
                            {previewMerge.duplicateSkippedCount} ya estaban en el listado
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setParseResult(null);
                          setSourceLabel('');
                        }}
                        className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[11px] font-bold cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={handleConfirmImport}
                        className="px-4 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{isSaving ? 'Guardando...' : 'Confirmar y habilitar en desplegable'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#5C534A] sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Fecha</th>
                          <th className="px-3 py-2">Comprobante</th>
                          <th className="px-3 py-2">{entityColLabel}</th>
                          <th className="px-3 py-2 text-right">Neto</th>
                          <th className="px-3 py-2 text-right">IVA</th>
                          <th className="px-3 py-2 text-right">Total AFIP</th>
                          <th className="px-3 py-2 text-center">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE5DC]">
                        {parseResult.invoices.map((inv) => {
                          const alreadyLoaded = isInvoiceAlreadyLoaded(inv);
                          return (
                            <tr key={inv.id} className={inv.isCreditNote ? 'bg-amber-50/40' : 'bg-white'}>
                              <td className="px-3 py-2 font-mono">{inv.fechaDisplay}</td>
                              <td className="px-3 py-2 font-mono font-bold text-[#18231C]">
                                {inv.comprobante}
                                {inv.isCreditNote && (
                                  <span className="ml-1.5 px-1 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-black rounded-xs">
                                    NC
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-bold text-[#18231C]">{inv.razonSocial}</div>
                                <div className="text-[10px] font-mono text-[#6F6860]">{inv.cuitFormatted}</div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {formatARS(inv.netoGravadoTotal)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {formatARS(inv.totalIva)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#18231C]">
                                {formatARS(inv.impTotal)}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {alreadyLoaded ? (
                                  <span className="px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold rounded-xs">
                                    Ya cargada
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-bold rounded-xs">
                                    Pendiente
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xs border border-[#DCD4C9] overflow-hidden bg-[#FAF8F5]">
                  {(
                    [
                      { key: 'pendiente', label: `Pendientes (${counts.pending})` },
                      { key: 'cargada', label: `Cargadas (${counts.loaded})` },
                      { key: 'descartada', label: `Descartadas (${counts.discarded})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setManageFilter(tab.key)}
                      className={`px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                        manageFilter === tab.key
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'text-[#5C534A] hover:bg-[#ECE5DC]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {(counts.loaded > 0 || counts.discarded > 0) && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleClearNonPending}
                    className="px-2.5 py-1.5 bg-white hover:bg-red-50 border border-[#DCD4C9] hover:border-red-300 text-[#6F6860] hover:text-red-700 text-[11px] font-bold rounded-xs cursor-pointer"
                  >
                    Limpiar cargadas y descartadas
                  </button>
                )}
              </div>

              {filteredManageList.length === 0 ? (
                <div className="p-8 text-center text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  No hay comprobantes en esta vista.
                </div>
              ) : (
                <div className="border border-[#DCD4C9] rounded-xs overflow-hidden max-h-[52vh] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#5C534A] sticky top-0">
                      <tr>
                        <th className="px-3 py-2">Fecha</th>
                        <th className="px-3 py-2">Comprobante</th>
                        <th className="px-3 py-2">{entityColLabel}</th>
                        <th className="px-3 py-2 text-right">Total AFIP</th>
                        <th className="px-3 py-2 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {filteredManageList.map((inv) => (
                        <tr key={inv.id} className="hover:bg-[#FAF8F5]">
                          <td className="px-3 py-2 font-mono">{inv.fechaDisplay}</td>
                          <td className="px-3 py-2 font-mono font-bold text-[#18231C]">
                            {inv.comprobante}
                            {inv.isCreditNote && (
                              <span className="ml-1.5 px-1 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-black rounded-xs">
                                NC
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-bold text-[#18231C]">{inv.razonSocial}</div>
                            <div className="text-[10px] font-mono text-[#6F6860]">{inv.cuitFormatted}</div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#18231C]">
                            {formatARS(inv.impTotal)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {manageFilter === 'pendiente' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSelectInvoice(inv);
                                      onClose();
                                    }}
                                    className="px-2 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] text-[10px] font-bold rounded-xs cursor-pointer"
                                  >
                                    Cargar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleUpdateSingleStatus(inv.id, 'descartada')}
                                    className="px-2 py-1 bg-white hover:bg-amber-50 border border-[#DCD4C9] text-[#5C534A] text-[10px] font-semibold rounded-xs cursor-pointer"
                                  >
                                    Descartar
                                  </button>
                                </>
                              )}
                              {manageFilter !== 'pendiente' && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleUpdateSingleStatus(inv.id, 'pendiente')}
                                  title="Volver a dejar como pendiente"
                                  className="px-2 py-1 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold rounded-xs inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reabrir</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleDeleteSingle(inv.id)}
                                title="Eliminar del listado"
                                className="p-1 text-[#8C827A] hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
