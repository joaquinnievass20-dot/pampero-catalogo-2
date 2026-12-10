import React, { useEffect, useState } from 'react';
import { Clock, Check, AlertCircle, ShieldCheck } from 'lucide-react';
import {
  MAX_OPERATOR_IDLE_TIMEOUT_SECONDS,
  MIN_OPERATOR_IDLE_TIMEOUT_SECONDS,
  OPERATOR_IDLE_TIMEOUT_PRESETS,
  clampOperatorIdleTimeoutSeconds,
  formatOperatorIdleTimeoutLabel,
  getOperatorIdleTimeoutSeconds,
} from '../../utils/branchOperatorTimeout';
import {
  saveBranchOperatorIdleTimeoutSeconds,
  subscribeToBranchOperatorSecurityConfig,
} from '../../services/firebase';

interface BranchIdleTimeoutCardProps {
  updatedBy?: string;
  onSaved?: (seconds: number) => void;
  compact?: boolean;
}

export const BranchIdleTimeoutCard: React.FC<BranchIdleTimeoutCardProps> = ({
  updatedBy,
  onSaved,
  compact = false,
}) => {
  const [activeSeconds, setActiveSeconds] = useState<number>(() => getOperatorIdleTimeoutSeconds());
  const [draftSeconds, setDraftSeconds] = useState<string>(() => String(getOperatorIdleTimeoutSeconds()));
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const unsub = subscribeToBranchOperatorSecurityConfig((sec) => {
      setActiveSeconds(sec);
      setDraftSeconds(String(sec));
    });
    return () => {
      try {
        unsub();
      } catch {}
    };
  }, []);

  const parsedDraft = Number(draftSeconds.trim());
  const isDraftValid =
    draftSeconds.trim() !== '' &&
    Number.isFinite(parsedDraft) &&
    parsedDraft >= MIN_OPERATOR_IDLE_TIMEOUT_SECONDS &&
    parsedDraft <= MAX_OPERATOR_IDLE_TIMEOUT_SECONDS;
  const normalizedDraft = clampOperatorIdleTimeoutSeconds(parsedDraft);
  const isDirty = isDraftValid && Math.round(parsedDraft) !== activeSeconds;

  const persistTimeout = async (targetSeconds: number) => {
    const clean = clampOperatorIdleTimeoutSeconds(targetSeconds);
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await saveBranchOperatorIdleTimeoutSeconds(clean, updatedBy);
      setActiveSeconds(res.seconds);
      setDraftSeconds(String(res.seconds));
      if (res.success) {
        setFeedback({
          kind: 'ok',
          text: `Listo: las sesiones de colaborador en cuentas de sucursal se cerrarán tras ${formatOperatorIdleTimeoutLabel(res.seconds)} sin actividad.`,
        });
        onSaved?.(res.seconds);
      } else {
        setFeedback({
          kind: 'err',
          text: res.error || 'No se pudo sincronizar el tiempo en la nube.',
        });
      }
    } catch (err: any) {
      setFeedback({
        kind: 'err',
        text: err?.message || 'Error al guardar el tiempo de inactividad.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraftValid) {
      setFeedback({
        kind: 'err',
        text: `Ingresá un valor entre ${MIN_OPERATOR_IDLE_TIMEOUT_SECONDS} y ${MAX_OPERATOR_IDLE_TIMEOUT_SECONDS} segundos.`,
      });
      return;
    }
    void persistTimeout(parsedDraft);
  };

  return (
    <div
      className={`bg-white border border-[#DCD4C9] rounded-xs shadow-2xs ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      } space-y-3.5`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0 mt-0.5">
            <Clock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-bold text-xs sm:text-sm uppercase tracking-wider text-[#18231C]">
                Tiempo de inactividad en Cuentas de Sucursal
              </h4>
              <span className="px-2 py-0.5 rounded-xs bg-teal-50 border border-teal-300 text-teal-900 text-[10px] font-black uppercase tracking-wider">
                Activo: {formatOperatorIdleTimeoutLabel(activeSeconds)}
              </span>
            </div>
            <p className="text-[11px] text-[#6F6860] mt-0.5 leading-snug">
              Definí cuántos segundos sin actividad pasan en una PC de sucursal antes de pedir nuevamente la clave del colaborador. Se sincroniza en tiempo real en todos los locales.
            </p>
          </div>
        </div>
      </div>

      {/* Presets rápidos */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] mr-1">
          Accesos rápidos:
        </span>
        {OPERATOR_IDLE_TIMEOUT_PRESETS.map((preset) => {
          const isSelected = activeSeconds === preset.seconds && Number(draftSeconds) === preset.seconds;
          return (
            <button
              key={preset.seconds}
              type="button"
              disabled={isSaving}
              onClick={() => void persistTimeout(preset.seconds)}
              className={`px-2.5 py-1 rounded-xs border text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                isSelected
                  ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                  : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:border-[#18231C] hover:bg-[#ECE5DC]'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Valor personalizado en segundos */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap items-end gap-2.5 pt-2 border-t border-[#ECE5DC]"
      >
        <div>
          <label
            htmlFor={compact ? 'branch-idle-timeout-sec-compact' : 'branch-idle-timeout-sec'}
            className="block text-[10px] font-bold uppercase tracking-wider text-[#4A453F] mb-1"
          >
            Tiempo personalizado (segundos)
          </label>
          <div className="flex items-center gap-2">
            <input
              id={compact ? 'branch-idle-timeout-sec-compact' : 'branch-idle-timeout-sec'}
              type="number"
              min={MIN_OPERATOR_IDLE_TIMEOUT_SECONDS}
              max={MAX_OPERATOR_IDLE_TIMEOUT_SECONDS}
              step={5}
              value={draftSeconds}
              onChange={(e) => {
                setDraftSeconds(e.target.value);
                if (feedback) setFeedback(null);
              }}
              disabled={isSaving}
              className="w-28 px-2.5 py-1.5 text-xs font-mono font-bold text-[#18231C] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] focus:bg-white tabular-nums"
            />
            <span className="text-[11px] text-[#6F6860] font-medium">
              {isDraftValid
                ? `(${formatOperatorIdleTimeoutLabel(normalizedDraft)})`
                : `Entre ${MIN_OPERATOR_IDLE_TIMEOUT_SECONDS} y ${MAX_OPERATOR_IDLE_TIMEOUT_SECONDS} seg`}
            </span>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving || !isDraftValid || !isDirty}
          className="px-4 py-1.5 bg-[#18231C] hover:bg-black text-[#F5F2EC] text-[11px] font-bold uppercase tracking-wider rounded-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-[#FDB813]" />
          <span>{isSaving ? 'Guardando...' : 'Guardar tiempo'}</span>
        </button>
      </form>

      {feedback && (
        <div
          className={`px-3 py-2 rounded-xs border text-[11px] font-semibold flex items-center gap-2 ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-red-50 border-red-300 text-red-800'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};
