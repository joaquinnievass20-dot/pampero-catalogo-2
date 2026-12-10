import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';

export interface SalesBaseCleanupOption {
  id: string;
  title: string;
  description: string;
  count: number;
  countLabel?: string;
  tone: 'amber' | 'red';
  disabled?: boolean;
  disabledReason?: string;
  onExecute: () => Promise<void>;
}

export interface SalesBaseCleanupModalProps {
  open: boolean;
  baseLabel: string;
  isBusy: boolean;
  options: SalesBaseCleanupOption[];
  footerNote?: string;
  onClose: () => void;
}

export const SalesBaseCleanupModal: React.FC<SalesBaseCleanupModalProps> = ({
  open,
  baseLabel,
  isBusy,
  options,
  footerNote,
  onClose,
}) => {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmingId(null);
    }
  }, [open, baseLabel]);

  if (!open) return null;

  const handleConfirmExecute = async (opt: SalesBaseCleanupOption) => {
    await opt.onExecute();
    setConfirmingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-base-cleanup-title"
    >
      <div className="w-full max-w-2xl bg-white border border-[#D4CFC3] rounded-md shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="bg-[#18231C] text-white px-5 py-4 flex items-center justify-between gap-4 border-b border-[#2B3D32]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-sm bg-red-600 text-white flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#FDB813]">
                Solo Administrador · Limpieza de Base
              </p>
              <h3
                id="sales-base-cleanup-title"
                className="text-sm font-black tracking-tight text-white truncate"
              >
                Limpiar / Borrar registros de {baseLabel}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="p-1.5 rounded-sm text-[#D4CFC3] hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40"
            aria-label="Cerrar limpieza de base"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-3 bg-[#FAF8F4]">
          {options.map((opt) => {
            const isDisabled = Boolean(opt.disabled || opt.count <= 0);
            const isConfirming = confirmingId === opt.id;
            const unitLabel = opt.countLabel || (opt.count === 1 ? 'registro' : 'registros');

            const toneBorder =
              opt.tone === 'red'
                ? 'border-red-300 bg-white'
                : 'border-amber-300 bg-white';
            const badgeStyle =
              opt.tone === 'red'
                ? 'bg-red-100 text-red-900 border-red-200'
                : 'bg-amber-100 text-amber-900 border-amber-200';
            const buttonStyle =
              opt.tone === 'red'
                ? 'bg-red-700 hover:bg-red-800 text-white'
                : 'bg-amber-600 hover:bg-amber-700 text-white';

            return (
              <div
                key={opt.id}
                className={`rounded-sm border p-4 transition-colors ${
                  isDisabled ? 'border-[#E5E0D5] bg-[#F5F2EB] opacity-70' : toneBorder
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-black uppercase tracking-wide text-[#18231C]">
                        {opt.title}
                      </h4>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-sm border tabular-nums ${
                          isDisabled
                            ? 'bg-[#EAE5DA] text-[#6B6559] border-[#DCD6C8]'
                            : badgeStyle
                        }`}
                      >
                        {opt.count.toLocaleString('es-AR')} {unitLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[#575247] leading-snug">
                      {isDisabled && opt.disabledReason ? opt.disabledReason : opt.description}
                    </p>
                  </div>

                  {!isConfirming && (
                    <button
                      type="button"
                      disabled={isDisabled || isBusy}
                      onClick={() => setConfirmingId(opt.id)}
                      className={`shrink-0 px-3 py-1.5 rounded-sm text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        isDisabled
                          ? 'bg-[#DDD8CC] text-[#6B6559]'
                          : buttonStyle
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Borrar</span>
                    </button>
                  )}
                </div>

                {/* 2-step inline confirmation (no window.confirm) */}
                {isConfirming && !isDisabled && (
                  <div className="mt-3 pt-3 border-t border-red-200 bg-red-50/80 -mx-4 -mb-4 px-4 py-3 rounded-b-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start gap-2 text-red-900">
                      <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                      <p className="text-xs font-bold leading-snug">
                        ¿Seguro? Esta acción borra{' '}
                        <span className="font-black">
                          {opt.count.toLocaleString('es-AR')} {unitLabel}
                        </span>{' '}
                        de forma definitiva y no se puede deshacer.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 justify-end">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmingId(null)}
                        className="px-3 py-1.5 rounded-sm border border-[#D4CFC3] bg-white hover:bg-[#FAF8F4] text-[11px] font-bold uppercase tracking-wider text-[#18231C] disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleConfirmExecute(opt)}
                        className="px-3 py-1.5 rounded-sm bg-red-700 hover:bg-red-800 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Borrando...</span>
                          </>
                        ) : (
                          <>
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Sí, borrar definitivamente</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {footerNote && (
            <div className="bg-[#F3EFE6] border border-[#E5E0D5] rounded-sm px-3.5 py-2.5 text-[11px] text-[#575247] leading-snug">
              <strong className="font-black text-[#18231C]">Nota:</strong> {footerNote}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-[#E5E0D5] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="px-4 py-2 rounded-sm border border-[#D4CFC3] bg-white hover:bg-[#FAF8F4] text-xs font-bold uppercase tracking-wider text-[#18231C] transition-colors disabled:opacity-50"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
