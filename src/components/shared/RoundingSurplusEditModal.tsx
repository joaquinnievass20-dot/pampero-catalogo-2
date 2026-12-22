import React, { useEffect, useState } from 'react';
import { AlertCircle, Banknote, CheckCircle2, Save, X } from 'lucide-react';
import { formatARS } from '../../utils/salesHelpers';

export interface RoundingSurplusEditModalProps {
  isOpen: boolean;
  branchDisplayName: string;
  floorAmount: number;
  currentPettyCashBalance: number;
  currentSurplus: number;
  onClose: () => void;
  onSave: (targetSurplus: number, reason: string) => Promise<{ success: boolean; error?: string }>;
}

export const RoundingSurplusEditModal: React.FC<RoundingSurplusEditModalProps> = ({
  isOpen,
  branchDisplayName,
  floorAmount,
  currentPettyCashBalance,
  currentSurplus,
  onClose,
  onSave,
}) => {
  const [targetInput, setTargetInput] = useState<string>('0');
  const [reason, setReason] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setTargetInput(String(Math.round(currentSurplus * 100) / 100));
      setReason('');
      setErrorMsg(null);
    }
  }, [isOpen, currentSurplus, branchDisplayName]);

  if (!isOpen) return null;

  const parsedTarget = Number(targetInput.trim().replace(',', '.'));
  const isValidNumber = targetInput.trim() !== '' && Number.isFinite(parsedTarget);
  const diff = isValidNumber ? Math.round((parsedTarget - currentSurplus) * 100) / 100 : 0;
  const projectedTotalBalance = isValidNumber
    ? Math.round((currentPettyCashBalance + diff) * 100) / 100
    : currentPettyCashBalance;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!isValidNumber) {
      setErrorMsg('Ingresá un monto numérico válido para el sobrante real en caja.');
      return;
    }
    if (Math.abs(diff) < 0.01) {
      setErrorMsg('El monto ingresado es igual al sobrante actual. No hay diferencia para ajustar.');
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('Indicá brevemente el motivo del ajuste (ej: arqueo de caja, cambio entregado).');
      return;
    }

    setIsSaving(true);
    try {
      const res = await onSave(Math.round(parsedTarget * 100) / 100, reason.trim());
      if (!res.success) {
        setErrorMsg(res.error || 'No se pudo guardar el ajuste de sobrante.');
        return;
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rounding-surplus-modal-title"
    >
      <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-md w-full overflow-hidden">
        <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4 text-[#FDB813]" />
            <h3
              id="rounding-surplus-modal-title"
              className="font-black text-xs uppercase tracking-wider text-[#FDB813]"
            >
              Editar Sobrante en Caja · {branchDisplayName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor de sobrante"
            className="text-white/70 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          <p className="text-[11px] text-[#4A453F] leading-relaxed">
            Usá este ajuste si al contar el efectivo de <strong>{branchDisplayName}</strong> el sobrante acumulado por redondeo no coincide con la plata física real. El ajuste queda registrado en <strong>Caja Chica</strong> y actualiza la sumatoria del próximo cierre.
          </p>

          <div className="grid grid-cols-3 gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Fondo fijo</span>
              <span className="font-mono font-bold text-[#18231C] tabular-nums">
                {formatARS(floorAmount)}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Sobrante actual</span>
              <span
                className={`font-mono font-black tabular-nums ${
                  currentSurplus > 0
                    ? 'text-emerald-800'
                    : currentSurplus < 0
                    ? 'text-rose-700'
                    : 'text-[#18231C]'
                }`}
              >
                {formatARS(currentSurplus)}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Total caja</span>
              <span className="font-mono font-bold text-[#18231C] tabular-nums">
                {formatARS(currentPettyCashBalance)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="target-rounding-surplus-input"
                className="text-[11px] font-black uppercase tracking-wide text-[#18231C]"
              >
                Nuevo sobrante real en caja ($)
              </label>
              <button
                type="button"
                onClick={() => setTargetInput('0')}
                className="text-[10px] font-bold text-[#B9522F] hover:underline cursor-pointer"
              >
                Dejar en $0
              </button>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-2 text-xs font-black text-[#6F6860]">$</span>
              <input
                id="target-rounding-surplus-input"
                type="number"
                step="10"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                className="w-full pl-7 pr-3 py-2 text-sm font-black font-mono tabular-nums text-[#18231C] bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                placeholder="0"
                autoFocus
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="rounding-surplus-reason-input"
              className="text-[11px] font-black uppercase tracking-wide text-[#18231C] block"
            >
              Motivo del ajuste *
            </label>
            <input
              id="rounding-surplus-reason-input"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej: Arqueo de caja · faltaban $180 en cambio chico"
              className="w-full px-3 py-2 text-xs text-[#18231C] bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
            />
          </div>

          {isValidNumber && Math.abs(diff) >= 0.01 && (
            <div
              className={`p-2.5 rounded-xs border text-[11px] flex items-start gap-2 ${
                diff > 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              <div className="space-y-0.5">
                <span className="font-bold block">
                  Movimiento en Caja Chica: {diff > 0 ? 'Ingreso +' : 'Egreso −'}
                  {formatARS(Math.abs(diff))}
                </span>
                <span className="block text-[10px] opacity-90">
                  Nuevo saldo total en caja de {branchDisplayName}:{' '}
                  <strong className="font-mono">{formatARS(projectedTotalBalance)}</strong> (Sobrante:{' '}
                  <strong className="font-mono">{formatARS(parsedTarget)}</strong>)
                </span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 bg-red-50 border border-red-300 text-red-900 rounded-xs text-[11px] font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECE5DC]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-bold text-[#6F6860] border border-[#DCD4C9] rounded-xs hover:bg-[#FAF8F5] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || !isValidNumber || Math.abs(diff) < 0.01}
              className="px-4 py-2 text-xs font-black uppercase bg-[#18231C] hover:bg-black disabled:opacity-50 text-[#FDB813] rounded-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Guardando...' : 'Guardar Ajuste'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
