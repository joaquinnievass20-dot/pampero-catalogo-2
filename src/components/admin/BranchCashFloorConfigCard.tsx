import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, AlertCircle, Save, Building2, Coins } from 'lucide-react';
import { BranchCashFloorConfig, BranchLocation } from '../../types';
import {
  saveBranchCashFloorConfig,
  subscribeToBranchCashFloorConfig,
  subscribeToFirestoreBranches,
} from '../../services/firebase';
import {
  ALLOWED_ROUNDING_STEPS,
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  DEFAULT_WITHDRAWAL_ROUNDING_STEP,
  normalizeBranchCashFloorConfig,
  sanitizeRoundingStep,
} from '../../utils/autoWithdrawalHelpers';
import { formatARS, formatSalesLocalDisplay, normalizeSalesLocal } from '../../utils/salesHelpers';
import { getConfiguredBranchNames } from '../../utils/rrhhBranches';

interface BranchCashFloorConfigCardProps {
  branches?: BranchLocation[];
  updatedBy?: string;
  triggerSaveNotice?: () => void;
  compact?: boolean;
}

export const BranchCashFloorConfigCard: React.FC<BranchCashFloorConfigCardProps> = ({
  branches = [],
  updatedBy,
  triggerSaveNotice,
  compact = false,
}) => {
  const [liveBranches, setLiveBranches] = useState<BranchLocation[]>(branches);
  const [config, setConfig] = useState<BranchCashFloorConfig>(DEFAULT_BRANCH_CASH_FLOOR_CONFIG);
  const [draftFloors, setDraftFloors] = useState<Record<string, string>>({});
  const [autoEnabled, setAutoEnabled] = useState<boolean>(true);
  const [roundToThousands, setRoundToThousands] = useState<boolean>(true);
  const [roundingStep, setRoundingStep] = useState<number>(DEFAULT_WITHDRAWAL_ROUNDING_STEP);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    const unsubBranches = subscribeToFirestoreBranches((list) => {
      if (Array.isArray(list) && list.length > 0) setLiveBranches(list);
    });
    const unsubConfig = subscribeToBranchCashFloorConfig((remote) => {
      if (remote) {
        const norm = normalizeBranchCashFloorConfig(remote);
        setConfig(norm);
        setAutoEnabled(norm.autoWithdrawalEnabled);
        setRoundToThousands(norm.roundWithdrawalsToThousands !== false);
        setRoundingStep(sanitizeRoundingStep(norm.roundingStep));
      }
    });
    return () => {
      unsubBranches();
      unsubConfig();
    };
  }, []);

  const branchList = useMemo(() => {
    const src = liveBranches.length > 0 ? liveBranches : branches;
    const displayNames = getConfiguredBranchNames(src);
    const orderedKeys: string[] = [];
    const seen = new Set<string>();

    const addKey = (raw: string) => {
      const k = normalizeSalesLocal(raw);
      if (!k || seen.has(k)) return;
      seen.add(k);
      orderedKeys.push(k);
    };

    ['CIUDAD', 'LUJAN DE CUYO', 'MAIPU'].forEach(addKey);
    displayNames.forEach(addKey);
    Object.keys(config.floorsByBranch || {}).forEach(addKey);

    return orderedKeys.map((normKey) => ({
      normKey,
      displayName: formatSalesLocalDisplay(normKey, displayNames),
    }));
  }, [liveBranches, branches, config.floorsByBranch]);

  useEffect(() => {
    const nextDraft: Record<string, string> = {};
    branchList.forEach(({ normKey }) => {
      const val = config.floorsByBranch[normKey];
      nextDraft[normKey] = typeof val === 'number' && Number.isFinite(val) ? String(val) : '0';
    });
    setDraftFloors(nextDraft);
  }, [branchList, config.floorsByBranch]);

  const sampleRaw = 50680;
  const sampleRounded = roundToThousands
    ? Math.floor(sampleRaw / roundingStep) * roundingStep
    : sampleRaw;
  const sampleRemainder = sampleRaw - sampleRemainderSafe(sampleRounded, sampleRaw);

  function sampleRemainderSafe(rounded: number, raw: number): number {
    return Math.min(raw, Math.max(0, rounded));
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedFloors: Record<string, number> = {};
    for (const { normKey } of branchList) {
      const raw = (draftFloors[normKey] ?? '0').trim().replace(/\./g, '').replace(',', '.');
      const num = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        setFeedback({
          type: 'error',
          message: `Ingresá un monto válido (mayor o igual a $0) para ${normKey}.`,
        });
        return;
      }
      parsedFloors[normKey] = Math.round(num * 100) / 100;
    }

    const cleanStep = sanitizeRoundingStep(roundingStep);
    const nextCfg: BranchCashFloorConfig = {
      autoWithdrawalEnabled: autoEnabled,
      roundWithdrawalsToThousands: roundToThousands,
      roundingStep: cleanStep,
      floorsByBranch: parsedFloors,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || 'Administrador',
    };

    setIsSaving(true);
    try {
      const res = await saveBranchCashFloorConfig(nextCfg);
      if (!res.success) {
        setFeedback({
          type: 'error',
          message: `No se pudo guardar la configuración: ${res.error || 'Error de conexión'}`,
        });
        return;
      }
      setConfig(nextCfg);
      setFeedback({
        type: 'success',
        message: roundToThousands
          ? `Configuración guardada. Los retiros saldrán redondos en múltiplos de ${formatARS(cleanStep)} y el vuelto quedará acumulado en la caja del local.`
          : 'Fondo fijo de caja chica guardado con retiros por monto exacto.',
      });
      if (triggerSaveNotice) triggerSaveNotice();
      setTimeout(() => setFeedback(null), 4500);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className={`bg-white border border-[#DCD4C9] rounded-xs shadow-2xs ${compact ? 'p-4' : 'p-5'} space-y-4`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#ECE5DC] pb-3.5">
        <div>
          <h3 className="text-sm font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
            <Banknote className="w-4 h-4 text-[#B9522F]" />
            <span>Caja Chica · Efectivo Fijo y Redondeo de Cierres</span>
          </h3>
          <p className="text-xs text-[#6F6860] mt-1">
            Definí cuánta plata debe quedar siempre en la caja de cada sucursal y si los retiros de cierre deben redondearse a miles para evitar billetes chicos ($100/$200/$500).
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs cursor-pointer shrink-0 select-none">
          <input
            type="checkbox"
            checked={autoEnabled}
            onChange={(e) => setAutoEnabled(e.target.checked)}
            className="w-4 h-4 accent-[#18231C] cursor-pointer"
          />
          <span className="text-xs font-bold text-[#18231C]">Retiro automático activo</span>
        </label>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xs border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Bloque de Redondeo en Miles */}
      <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <label className="inline-flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={roundToThousands}
              onChange={(e) => setRoundToThousands(e.target.checked)}
              className="w-4 h-4 mt-0.5 accent-[#18231C] cursor-pointer"
            />
            <div>
              <span className="text-xs font-black text-[#18231C] flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5 text-[#B9522F]" />
                <span>Redondear retiros de cierre a miles (vuelto automático a caja del local)</span>
              </span>
              <span className="text-[11px] text-[#6F6860] block mt-0.5">
                El retiro a separar siempre sale redondo para usar billetes grandes. El resto chico queda en la caja de cada local y se suma automáticamente al cierre siguiente para que la sumatoria cierre al centavo.
              </span>
            </div>
          </label>

          {roundToThousands && (
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="cash-rounding-step-select"
                className="text-[10px] font-black uppercase tracking-wide text-[#6F6860]"
              >
                Múltiplo:
              </label>
              <select
                id="cash-rounding-step-select"
                value={roundingStep}
                onChange={(e) => setRoundingStep(sanitizeRoundingStep(e.target.value))}
                className="px-2.5 py-1.5 text-xs font-black font-mono text-[#18231C] bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] cursor-pointer"
              >
                {ALLOWED_ROUNDING_STEPS.map((step) => (
                  <option key={step} value={step}>
                    {formatARS(step)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="px-3 py-2 bg-white border border-[#ECE5DC] rounded-xs text-[11px] text-[#4A453F] flex flex-wrap items-center justify-between gap-2">
          <span>
            Ejemplo con cierre de <strong className="font-mono text-[#18231C]">{formatARS(sampleRaw)}</strong>:{' '}
            {roundToThousands ? (
              <>
                Separar en sobre{' '}
                <strong className="font-mono text-emerald-900">{formatARS(sampleRounded)}</strong> y{' '}
                <strong className="font-mono text-[#B9522F]">{formatARS(sampleRemainder)}</strong> van a la caja del local (editable por arqueo).
              </>
            ) : (
              <>
                Separar exacto <strong className="font-mono text-[#18231C]">{formatARS(sampleRaw)}</strong> sin redondeo.
              </>
            )}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {branchList.map(({ normKey, displayName }) => {
          const currentSaved = config.floorsByBranch[normKey] ?? 0;
          return (
            <div
              key={normKey}
              className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-start justify-between gap-2 min-h-[2rem]">
                <label
                  htmlFor={`cash-floor-${normKey}`}
                  className="text-xs font-black uppercase tracking-wide text-[#18231C] flex items-start gap-1.5 leading-tight"
                >
                  <Building2 className="w-3.5 h-3.5 text-[#B9522F] shrink-0 mt-0.5" />
                  <span>{displayName}</span>
                </label>
                <span className="text-[10px] font-bold text-[#6F6860] tabular-nums shrink-0 whitespace-nowrap">
                  Actual: {formatARS(currentSaved)}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs font-black text-[#6F6860]">$</span>
                  <input
                    id={`cash-floor-${normKey}`}
                    type="number"
                    min={0}
                    step="1000"
                    value={draftFloors[normKey] ?? '0'}
                    onChange={(e) =>
                      setDraftFloors((prev) => ({
                        ...prev,
                        [normKey]: e.target.value,
                      }))
                    }
                    placeholder="0"
                    className="w-full pl-7 pr-3 py-2 text-sm font-black font-mono tabular-nums text-[#18231C] bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                  />
                </div>

                <p className="text-[10px] text-[#6F6860] leading-snug">
                  Efectivo fijo base que siempre queda en {displayName}. El excedente se separa redondo y el vuelto queda sumado en caja.
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[11px] text-[#6F6860]">
          Fórmula al cerrar caja: <strong className="text-[#18231C]">(Saldo Caja + Efectivo cierre) − Fondo Fijo</strong>
          {roundToThousands ? (
            <>
              {' '}→ redondeado hacia abajo en <strong className="text-[#18231C]">{formatARS(roundingStep)}</strong>.
            </>
          ) : (
            '.'
          )}
        </p>

        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{isSaving ? 'Guardando...' : 'Guardar Configuración de Caja'}</span>
        </button>
      </div>
    </form>
  );
};
