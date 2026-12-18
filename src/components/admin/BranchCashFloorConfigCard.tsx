import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, AlertCircle, Save, Building2 } from 'lucide-react';
import { BranchCashFloorConfig, BranchLocation } from '../../types';
import {
  saveBranchCashFloorConfig,
  subscribeToBranchCashFloorConfig,
  subscribeToFirestoreBranches,
} from '../../services/firebase';
import {
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  normalizeBranchCashFloorConfig,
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

    const nextCfg: BranchCashFloorConfig = {
      autoWithdrawalEnabled: autoEnabled,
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
        message: 'Fondo fijo de caja chica guardado. Los retiros de cierre se calcularán automáticamente con estos montos.',
      });
      if (triggerSaveNotice) triggerSaveNotice();
      setTimeout(() => setFeedback(null), 4000);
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
            <span>Caja Chica · Efectivo Fijo por Local (Retiro Automático)</span>
          </h3>
          <p className="text-xs text-[#6F6860] mt-1">
            Definí cuánta plata debe quedar siempre en la caja de cada sucursal. Al cargar el cierre diario, el sistema calcula solo cuánto excede este monto y genera el retiro automáticamente para que el local únicamente tilde a quién se lo entrega.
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
                    step="100"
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
                  Efectivo fijo que siempre debe quedar en caja en {displayName}. Lo que sobre al cerrar se retira solo.
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[11px] text-[#6F6860]">
          Fórmula automática al cerrar caja: <strong className="text-[#18231C]">(Saldo Caja Chica + Efectivo del cierre) − Fondo Fijo</strong>. Si el resultado es mayor a $0, se crea el retiro en estado <em>Pendiente en local</em>.
        </p>

        <button
          type="submit"
          disabled={isSaving}
          className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{isSaving ? 'Guardando...' : 'Guardar Fondo Fijo por Local'}</span>
        </button>
      </div>
    </form>
  );
};
