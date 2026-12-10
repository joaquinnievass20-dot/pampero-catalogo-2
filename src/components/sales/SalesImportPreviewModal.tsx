import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Layers,
  Loader2,
  Replace,
  X,
} from 'lucide-react';

export type SalesImportMode = 'append' | 'replace';

export interface SalesImportPreviewModalProps {
  open: boolean;
  fileName: string;
  baseLabel: string;
  columns: string[];
  previewRows: string[][];
  totalCount: number;
  existingCount: number;
  canReplaceAll: boolean;
  replaceWarningNote?: string;
  isConfirming: boolean;
  onConfirm: (mode: SalesImportMode) => void;
  onCancel: () => void;
}

export const SalesImportPreviewModal: React.FC<SalesImportPreviewModalProps> = ({
  open,
  fileName,
  baseLabel,
  columns,
  previewRows,
  totalCount,
  existingCount,
  canReplaceAll,
  replaceWarningNote,
  isConfirming,
  onConfirm,
  onCancel,
}) => {
  const [mode, setMode] = useState<SalesImportMode>('append');

  useEffect(() => {
    if (open) {
      setMode('append');
    }
  }, [open, fileName, baseLabel]);

  if (!open) return null;

  const displayedCount = previewRows.length;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-import-preview-title"
    >
      <div className="w-full max-w-5xl bg-white border border-[#D4CFC3] rounded-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-[#18231C] text-white px-5 py-4 flex items-center justify-between gap-4 border-b border-[#2B3D32]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-sm bg-[#FDB813] text-[#18231C] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#FDB813]">
                Vista Previa de Importación · {baseLabel}
              </p>
              <h3
                id="sales-import-preview-title"
                className="text-sm font-black tracking-tight text-white truncate"
                title={fileName}
              >
                {fileName}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isConfirming}
            className="p-1.5 rounded-sm text-[#D4CFC3] hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40"
            aria-label="Cerrar vista previa"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 bg-[#FAF8F4]">
          {/* Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-[#E5E0D5] rounded-sm px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B6559]">
                Registros detectados
              </p>
              <p className="text-lg font-black text-[#18231C] tabular-nums">
                {totalCount.toLocaleString('es-AR')}
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D5] rounded-sm px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B6559]">
                Registros actuales en {baseLabel}
              </p>
              <p className="text-lg font-black text-[#18231C] tabular-nums">
                {existingCount.toLocaleString('es-AR')}
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D5] rounded-sm px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B6559]">
                Muestra previa
              </p>
              <p className="text-sm font-extrabold text-[#18231C] mt-0.5">
                Mostrando {displayedCount} de {totalCount.toLocaleString('es-AR')} filas
              </p>
            </div>
          </div>

          {/* Preview Table */}
          <div className="bg-white border border-[#E5E0D5] rounded-sm overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F3EFE6] border-b border-[#E5E0D5] flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-[#18231C]">
                Verificá que las columnas coincidan antes de guardar
              </span>
              <span className="text-[10px] font-bold text-[#6B6559]">
                Primeras {displayedCount} filas
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF8F4] border-b border-[#E5E0D5]">
                    <th className="px-2.5 py-2 text-[10px] font-black uppercase tracking-wider text-[#6B6559] w-8">
                      #
                    </th>
                    {columns.map((col, idx) => (
                      <th
                        key={`${col}-${idx}`}
                        className="px-2.5 py-2 text-[10px] font-black uppercase tracking-wider text-[#18231C] whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEAE0]">
                  {previewRows.map((row, rowIdx) => (
                    <tr key={rowIdx} className="hover:bg-[#FAF8F4]">
                      <td className="px-2.5 py-2 text-[10px] font-bold text-[#6B6559] tabular-nums">
                        {rowIdx + 1}
                      </td>
                      {columns.map((_, colIdx) => {
                        const val = row[colIdx] ?? '';
                        return (
                          <td
                            key={colIdx}
                            className="px-2.5 py-2 text-[11px] text-[#18231C] max-w-[190px] truncate"
                            title={val}
                          >
                            {val !== '' ? (
                              val
                            ) : (
                              <span className="text-[#9E9789] italic">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Import Mode Selector */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-black uppercase tracking-wider text-[#18231C]">
              ¿Cómo querés cargar estos datos?
            </p>
            <div className={`grid grid-cols-1 ${canReplaceAll ? 'sm:grid-cols-2' : ''} gap-3`}>
              <label
                className={`cursor-pointer rounded-sm border p-3.5 transition-colors flex items-start gap-3 ${
                  mode === 'append'
                    ? 'bg-emerald-50/70 border-emerald-600 ring-1 ring-emerald-600/30'
                    : 'bg-white border-[#D4CFC3] hover:border-[#18231C]/40'
                }`}
              >
                <input
                  type="radio"
                  name="sales-import-mode"
                  value="append"
                  checked={mode === 'append'}
                  onChange={() => setMode('append')}
                  disabled={isConfirming}
                  className="mt-0.5 accent-emerald-700"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="text-xs font-black uppercase tracking-wide text-[#18231C]">
                      Sumar a lo existente
                    </span>
                  </div>
                  <p className="text-[11px] text-[#575247] mt-1 leading-snug">
                    Mantiene los {existingCount.toLocaleString('es-AR')} registros actuales y agrega los{' '}
                    {totalCount.toLocaleString('es-AR')} registros de este archivo.
                  </p>
                </div>
              </label>

              {canReplaceAll && (
                <label
                  className={`cursor-pointer rounded-sm border p-3.5 transition-colors flex items-start gap-3 ${
                    mode === 'replace'
                      ? 'bg-red-50/80 border-red-600 ring-1 ring-red-600/30'
                      : 'bg-white border-[#D4CFC3] hover:border-red-400'
                  }`}
                >
                  <input
                    type="radio"
                    name="sales-import-mode"
                    value="replace"
                    checked={mode === 'replace'}
                    onChange={() => setMode('replace')}
                    disabled={isConfirming}
                    className="mt-0.5 accent-red-700"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Replace className="w-3.5 h-3.5 text-red-700 shrink-0" />
                      <span className="text-xs font-black uppercase tracking-wide text-red-900">
                        Reemplazar base completa
                      </span>
                    </div>
                    <p className="text-[11px] text-red-800/90 mt-1 leading-snug">
                      Borra los {existingCount.toLocaleString('es-AR')} registros actuales de {baseLabel} y deja solo los{' '}
                      {totalCount.toLocaleString('es-AR')} de este archivo.
                    </p>
                  </div>
                </label>
              )}
            </div>

            {mode === 'replace' && canReplaceAll && (
              <div className="flex items-start gap-2.5 bg-red-50 border border-red-300 rounded-sm px-3.5 py-2.5 text-red-900">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-snug">
                  <strong className="font-black uppercase">Atención:</strong> Se eliminarán primero los{' '}
                  <strong>{existingCount.toLocaleString('es-AR')}</strong> registros actuales en {baseLabel} y luego se
                  cargarán los <strong>{totalCount.toLocaleString('es-AR')}</strong> del Excel. Esta acción no se puede
                  deshacer.
                  {replaceWarningNote && <span className="block mt-1 font-semibold">{replaceWarningNote}</span>}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-[#E5E0D5] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isConfirming}
            className="px-4 py-2 rounded-sm border border-[#D4CFC3] bg-white hover:bg-[#FAF8F4] text-xs font-bold uppercase tracking-wider text-[#18231C] transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm(mode)}
            disabled={isConfirming || totalCount === 0}
            className={`px-4 py-2 rounded-sm text-xs font-black uppercase tracking-wider transition-colors flex items-center gap-2 disabled:opacity-50 ${
              mode === 'replace'
                ? 'bg-red-700 hover:bg-red-800 text-white'
                : 'bg-[#18231C] hover:bg-[#24362B] text-[#FDB813]'
            }`}
          >
            {isConfirming ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Guardando...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {mode === 'replace'
                    ? `Reemplazar y Cargar (${totalCount.toLocaleString('es-AR')})`
                    : `Confirmar Importación (${totalCount.toLocaleString('es-AR')})`}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
