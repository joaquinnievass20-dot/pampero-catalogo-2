import React, { useEffect, useState } from 'react';
import { Ban, Check, RotateCcw, X } from 'lucide-react';
import { validateRejectionReason } from '../../utils/crmRejection';

interface CRMRejectReasonModalProps {
  open: boolean;
  entityLabel: string;
  subjectName: string;
  isCurrentlyRejected: boolean;
  initialReason?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  onClose: () => void;
  onConfirmReject: (reason: string) => Promise<void> | void;
  onClearRejection?: () => Promise<void> | void;
}

const QUICK_REASONS = [
  'Precio fuera de presupuesto',
  'Eligió otro proveedor',
  'Plazo de entrega muy largo',
  'Sin respuesta / dejó de responder',
  'Compra postergada sin fecha',
  'Falta de stock / talles',
];

export const CRMRejectReasonModal: React.FC<CRMRejectReasonModalProps> = ({
  open,
  entityLabel,
  subjectName,
  isCurrentlyRejected,
  initialReason = '',
  rejectedBy,
  rejectedAt,
  onClose,
  onConfirmReject,
  onClearRejection,
}) => {
  const [reason, setReason] = useState(initialReason);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setReason(initialReason || '');
      setError('');
      setSaving(false);
    }
  }, [open, initialReason]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateRejectionReason(reason);
    if (!check.valid) {
      setError(check.error || 'Ingresá el detalle del rechazo.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await onConfirmReject(check.reason);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar el rechazo.');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!onClearRejection) return;
    setSaving(true);
    setError('');
    try {
      await onClearRejection();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo quitar el rechazo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[170] bg-black/60 flex items-center justify-center p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Marcar ${entityLabel} como rechazado`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white border-2 border-[#18231C] rounded-xs shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#18231C] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Ban className="w-4 h-4 text-red-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs font-black uppercase tracking-wider text-red-300">
                {isCurrentlyRejected ? `${entityLabel} Rechazado` : `Marcar ${entityLabel} como Rechazado`}
              </h3>
              <p className="text-[11px] text-[#E8E2D5] truncate">{subjectName}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Cerrar modal de rechazo"
            className="p-1 text-[#D4CFC3] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
          {isCurrentlyRejected && (rejectedBy || rejectedAt) && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-xs text-[11px] text-red-900">
              Marcado como rechazado
              {rejectedBy ? ` por ${rejectedBy}` : ''}
              {rejectedAt ? ` · ${rejectedAt.slice(0, 10)}` : ''}. Podés actualizar el motivo o quitar el rechazo.
            </div>
          )}

          <div>
            <label className="block text-[11px] font-black uppercase tracking-wider text-[#18231C] mb-1.5">
              Detalle del porqué se rechaza <span className="text-red-600">*</span>
            </label>
            <textarea
              rows={3}
              autoFocus
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              placeholder="Ej: El cliente eligió otra propuesta por precio / necesitaba entrega en 48 hs y no llegábamos..."
              className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-red-600 focus:bg-white text-[#18231C] resize-y"
            />
            {error && (
              <p className="mt-1 text-[11px] font-bold text-red-700" role="alert">
                {error}
              </p>
            )}
          </div>

          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] mb-1.5">
              Motivos frecuentes (clic para completar)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReason(preset);
                    setError('');
                  }}
                  className={`px-2 py-1 text-[10px] font-bold rounded-xs border cursor-pointer transition-colors ${
                    reason.trim() === preset
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:border-red-400 hover:bg-red-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[#ECE5DC] flex flex-wrap items-center justify-between gap-2">
            <div>
              {isCurrentlyRejected && onClearRejection && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleClear}
                  className="px-3 py-1.5 text-[11px] font-bold uppercase text-[#18231C] bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] hover:border-emerald-400 rounded-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Quitar rechazo</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="px-3 py-1.5 text-[11px] font-bold uppercase text-[#6F6860] hover:text-[#18231C] border border-[#DCD4C9] bg-white rounded-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saving ? 'Guardando...' : isCurrentlyRejected ? 'Actualizar motivo' : 'Confirmar rechazo'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
