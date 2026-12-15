import React, { useEffect, useState } from 'react';
import {
  EmployeeAccount,
  SalesCashWithdrawalRecord,
  UserSession,
} from '../../types';
import { formatARS } from '../../utils/salesHelpers';
import {
  applyWithdrawalEdit,
  buildConfirmedWithdrawals,
  canUserConfirmWithdrawal,
  getActorWithdrawalRoleLabel,
  getCurrentActorEmail,
  getWithdrawalStatus,
  hasWithdrawalBeenEdited,
} from '../../utils/withdrawalHelpers';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
} from '../../utils/staffHelpers';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
  Pencil,
  ShieldCheck,
  X,
} from 'lucide-react';

const STAGE_LABEL: Record<string, string> = {
  pendiente_entrega: 'Pendiente en local',
  entregado: 'En revisión / Entrega',
  confirmado: 'Confirmado',
};

const QUICK_REASONS_LOCAL = [
  'Error de tipeo al cargar',
  'Reconteo antes de entregar',
  'Ajuste de billetes en sobre',
];

const QUICK_REASONS_REVIEWER = [
  'Error de tipeo en local',
  'Diferencia en conteo de sobre',
  'Faltante detectado al recibir',
  'Sobrante detectado al recibir',
];

export const WithdrawalEditedBadge: React.FC<{
  withdrawal: SalesCashWithdrawalRecord;
  showOriginalInline?: boolean;
}> = ({ withdrawal, showOriginalInline = true }) => {
  if (!hasWithdrawalBeenEdited(withdrawal)) return null;
  const orig =
    typeof withdrawal.originalAmount === 'number'
      ? withdrawal.originalAmount
      : withdrawal.editHistory?.[0]?.previousAmount;
  const count = withdrawal.editHistory?.length || 1;
  return (
    <div className="inline-flex flex-col items-end gap-0.5 mt-0.5">
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-amber-100 border border-amber-300 text-amber-950 text-[9px] font-black uppercase tracking-wider"
        title={
          orig !== undefined
            ? `Monto original cargado: ${formatARS(orig)} (${count} ${count === 1 ? 'corrección' : 'correcciones'})`
            : `${count} ${count === 1 ? 'corrección registrada' : 'correcciones registradas'}`
        }
      >
        <History className="w-2.5 h-2.5 text-amber-800 shrink-0" />
        <span>Corregido{count > 1 ? ` (${count})` : ''}</span>
      </span>
      {showOriginalInline && orig !== undefined && orig !== Number(withdrawal.amount) && (
        <span className="text-[10px] font-mono text-[#6F6860] line-through">
          Orig: {formatARS(orig)}
        </span>
      )}
    </div>
  );
};

export const WithdrawalHistoryTimeline: React.FC<{
  withdrawal: SalesCashWithdrawalRecord;
}> = ({ withdrawal }) => {
  const history = Array.isArray(withdrawal.editHistory) ? withdrawal.editHistory : [];
  if (history.length === 0 && !hasWithdrawalBeenEdited(withdrawal)) return null;

  const orig =
    typeof withdrawal.originalAmount === 'number'
      ? withdrawal.originalAmount
      : history[0]?.previousAmount ?? withdrawal.amount;

  return (
    <div className="p-3 bg-amber-50/70 border border-amber-300 rounded-xs space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-amber-200/80">
        <span className="font-black uppercase text-[10px] tracking-wider text-amber-950 flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-amber-800" />
          <span>Historial de Correcciones ({history.length})</span>
        </span>
        <span className="text-[10px] font-mono text-amber-900">
          Original cargado: <strong>{formatARS(orig)}</strong>
        </span>
      </div>

      <div className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
        {history.map((entry) => {
          const diff = entry.newAmount - entry.previousAmount;
          const amountChanged = diff !== 0;
          return (
            <div
              key={entry.id}
              className="p-2 bg-white border border-amber-200 rounded-xs space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  {amountChanged ? (
                    <>
                      <span className="text-[#6F6860] line-through">
                        {formatARS(entry.previousAmount)}
                      </span>
                      <ArrowRight className="w-3 h-3 text-amber-700" />
                      <span className="font-black text-[#18231C]">
                        {formatARS(entry.newAmount)}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1 py-0.2 rounded-xs ${
                          diff < 0
                            ? 'bg-red-50 text-red-700'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {diff > 0 ? `+${formatARS(diff)}` : formatARS(diff)}
                      </span>
                    </>
                  ) : (
                    <span className="px-1.5 py-0.5 bg-amber-100 text-amber-950 font-sans font-bold text-[10px] uppercase rounded-xs">
                      Cambio de entrega · {formatARS(entry.newAmount)}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-mono text-[#6F6860]">
                  {entry.editedFecha} · {entry.editedHora}
                </span>
              </div>

              {entry.previousConcept !== undefined &&
                entry.newConcept !== undefined &&
                entry.previousConcept !== entry.newConcept && (
                  <div className="text-[10px] text-[#4A453F]">
                    Concepto: <span className="line-through">{entry.previousConcept}</span> →{' '}
                    <strong>{entry.newConcept}</strong>
                  </div>
                )}

              <div className="text-[11px] text-[#18231C]">
                <span className="font-semibold">Motivo:</span> {entry.reason}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#6F6860]">
                <span>
                  Por <strong className="text-[#18231C]">{entry.editedBy}</strong> ({entry.editedByRole})
                </span>
                <span className="px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  Etapa: {STAGE_LABEL[entry.stage] || entry.stage}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface WithdrawalEditModalProps {
  withdrawal: SalesCashWithdrawalRecord | null;
  mode: 'edit' | 'confirm';
  defaultAdjustOnConfirm?: boolean;
  onClose: () => void;
  userSession: UserSession;
  activeOperator: string | null;
  employees: EmployeeAccount[];
  onSaveRecord: (
    updated: SalesCashWithdrawalRecord,
    auditDescription: string
  ) => Promise<{ success: boolean; error?: string }>;
}

export const WithdrawalEditModal: React.FC<WithdrawalEditModalProps> = ({
  withdrawal,
  mode,
  defaultAdjustOnConfirm = false,
  onClose,
  userSession,
  activeOperator,
  employees,
  onSaveRecord,
}) => {
  const [adjustOnConfirm, setAdjustOnConfirm] = useState<boolean>(defaultAdjustOnConfirm);
  const [amountInput, setAmountInput] = useState<string>('');
  const [conceptInput, setConceptInput] = useState<string>('');
  const [reasonInput, setReasonInput] = useState<string>('');
  const [confirmNote, setConfirmNote] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!withdrawal) return;
    setAdjustOnConfirm(mode === 'confirm' ? Boolean(defaultAdjustOnConfirm) : false);
    setAmountInput(String(withdrawal.amount ?? ''));
    setConceptInput(withdrawal.concept || 'Retiro de caja principal');
    setReasonInput('');
    setConfirmNote(withdrawal.confirmationNote || '');
    setErrorMsg(null);
    setSaving(false);
  }, [withdrawal, mode, defaultAdjustOnConfirm]);

  if (!withdrawal) return null;

  const status = getWithdrawalStatus(withdrawal);
  const isEditingFields = mode === 'edit' || adjustOnConfirm;
  const parsedNewAmount = Number(String(amountInput).replace(/\./g, '').replace(',', '.'));
  const currentAmount = Number(withdrawal.amount) || 0;
  const amountDiff =
    Number.isFinite(parsedNewAmount) && parsedNewAmount > 0
      ? parsedNewAmount - currentAmount
      : 0;

  const quickReasons =
    status === 'pendiente_entrega' && mode === 'edit'
      ? QUICK_REASONS_LOCAL
      : QUICK_REASONS_REVIEWER;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isEditingFields) {
      if (!Number.isFinite(parsedNewAmount) || parsedNewAmount <= 0) {
        setErrorMsg('Ingresá un monto válido mayor a $0.');
        return;
      }
      if (reasonInput.trim().length < 3) {
        setErrorMsg('Ingresá el motivo de la corrección (mínimo 3 caracteres).');
        return;
      }
      if (
        mode === 'edit' &&
        parsedNewAmount === currentAmount &&
        (conceptInput.trim() || withdrawal.concept) === withdrawal.concept
      ) {
        setErrorMsg('Modificá el monto o el concepto antes de guardar.');
        return;
      }
      if (mode === 'confirm' && adjustOnConfirm && parsedNewAmount === currentAmount) {
        setErrorMsg('El monto corregido es igual al declarado. Destildá la corrección si el monto coincide.');
        return;
      }
    }

    const promptText =
      mode === 'confirm'
        ? adjustOnConfirm
          ? 'Validá tu usuario para corregir el monto y confirmar la recepción de este retiro.'
          : 'Validá tu usuario para confirmar que recibiste este retiro de efectivo.'
        : 'Validá tu usuario para registrar esta corrección en el historial del retiro.';

    const auth = await ensureBranchOperatorSession(userSession, employees, promptText);
    if (!auth.ok) return;

    const effectiveOperator = auth.operatorName || activeOperator;
    const actorName =
      auth.operatorName || resolveActorDisplayName(userSession, effectiveOperator, employees);
    const actorEmail = getCurrentActorEmail(userSession, effectiveOperator, employees);
    const actorRole = getActorWithdrawalRoleLabel(userSession, effectiveOperator, employees);

    if (
      mode === 'confirm' &&
      !canUserConfirmWithdrawal(withdrawal, userSession, effectiveOperator, employees)
    ) {
      setErrorMsg(
        `Solo ${withdrawal.deliveredTo || 'la persona a la que se le entregó'} puede confirmar la recepción de este retiro.`
      );
      return;
    }

    setSaving(true);
    try {
      let nextRecord: SalesCashWithdrawalRecord = withdrawal;
      let auditMsg = '';

      if (isEditingFields) {
        const editRes = applyWithdrawalEdit(withdrawal, {
          newAmount: parsedNewAmount,
          newConcept: mode === 'edit' ? conceptInput : undefined,
          reason: reasonInput.trim(),
          editedBy: actorName,
          editedByRole: actorRole,
        });
        if (!editRes.ok || !editRes.record) {
          setErrorMsg(editRes.error || 'No se pudo aplicar la corrección.');
          return;
        }
        nextRecord = editRes.record;
        auditMsg = `${actorName} (${actorRole}) corrigió retiro de ${withdrawal.local} (${withdrawal.fecha}) de ${formatARS(currentAmount)} a ${formatARS(parsedNewAmount)}. Motivo: ${reasonInput.trim()}`;
      }

      if (mode === 'confirm') {
        const confirmedList = buildConfirmedWithdrawals(
          [nextRecord],
          actorName,
          actorEmail,
          confirmNote
        );
        nextRecord = confirmedList[0];
        auditMsg = adjustOnConfirm
          ? `${actorName} corrigió de ${formatARS(currentAmount)} a ${formatARS(parsedNewAmount)} (Motivo: ${reasonInput.trim()}) y confirmó la recepción del retiro (${withdrawal.local} · ${withdrawal.fecha}).`
          : `${actorName} confirmó la recepción del retiro de ${formatARS(nextRecord.amount)} (${withdrawal.local} · ${withdrawal.fecha}).`;
      }

      const res = await onSaveRecord(nextRecord, auditMsg);
      if (!res.success) {
        setErrorMsg(res.error || 'No se pudo guardar el cambio. Intentá nuevamente.');
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="withdrawal-edit-modal-title"
    >
      <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between gap-2 text-white shrink-0">
          <div className="flex items-center gap-2">
            {mode === 'confirm' ? (
              <ShieldCheck className="w-4 h-4 text-[#FDB813] shrink-0" />
            ) : (
              <Pencil className="w-4 h-4 text-[#FDB813] shrink-0" />
            )}
            <h3
              id="withdrawal-edit-modal-title"
              className="font-bold text-xs uppercase tracking-wider text-[#FDB813]"
            >
              {mode === 'confirm'
                ? 'Revisar y Confirmar Recepción'
                : status === 'pendiente_entrega'
                ? 'Modificar Retiro Antes de Entregar'
                : 'Corregir Retiro de Efectivo'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="text-white/70 hover:text-white cursor-pointer p-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 overflow-y-auto space-y-3.5 text-xs flex-1">
          {/* Resumen del retiro */}
          <div className="grid grid-cols-2 gap-2 p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Local y Fecha</span>
              <span className="font-bold text-[#18231C]">
                {withdrawal.local} · <span className="font-mono">{withdrawal.fecha}</span>
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Apartado por</span>
              <span className="font-bold text-[#18231C]">
                {withdrawal.createdBy || withdrawal.responsible}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                {mode === 'confirm' ? 'Monto declarado' : 'Monto actual'}
              </span>
              <span className="font-mono font-black text-sm text-[#18231C]">
                {formatARS(currentAmount)}
              </span>
              {typeof withdrawal.originalAmount === 'number' &&
                withdrawal.originalAmount !== currentAmount && (
                  <span className="block text-[10px] font-mono text-[#6F6860]">
                    Original cargado: {formatARS(withdrawal.originalAmount)}
                  </span>
                )}
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Estado actual</span>
              <span className="font-bold text-[#18231C]">
                {STAGE_LABEL[status] || status}
              </span>
            </div>
          </div>

          {/* Aviso de trazabilidad */}
          <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xs text-[11px] text-amber-950 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              {mode === 'confirm'
                ? 'Si el dinero físico recibido coincide, confirmá directo. Si hubo un error en el monto cargado, tildá la opción de abajo para corregirlo dejando rastro en el historial.'
                : status === 'pendiente_entrega'
                ? 'Podés ajustar este retiro antes de entregarlo. El monto original, tu usuario y el motivo quedarán guardados en el historial del comprobante.'
                : 'El monto original cargado por el local nunca se borra. Esta corrección queda registrada con tu usuario, fecha y motivo en el historial.'}
            </span>
          </div>

          {/* Toggle en modo Confirmar */}
          {mode === 'confirm' && (
            <label className="flex items-center gap-2.5 p-2.5 bg-white border border-[#DCD4C9] hover:border-[#18231C] rounded-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={adjustOnConfirm}
                onChange={(e) => {
                  setAdjustOnConfirm(e.target.checked);
                  setErrorMsg(null);
                }}
                className="accent-[#18231C] w-4 h-4 cursor-pointer"
              />
              <div>
                <span className="font-bold text-[#18231C] block">
                  El monto recibido es distinto — corregir monto al confirmar
                </span>
                <span className="text-[10px] text-[#6F6860]">
                  Permite asentar el importe real contado sin borrar el monto original del local.
                </span>
              </div>
            </label>
          )}

          {/* Campos de edición */}
          {isEditingFields && (
            <div className="space-y-3 p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
              <div>
                <label
                  htmlFor="withdrawal-edit-amount"
                  className="block text-[10px] font-black uppercase text-[#18231C] mb-1"
                >
                  {mode === 'confirm' ? 'Monto real recibido ($) *' : 'Nuevo monto ($) *'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="withdrawal-edit-amount"
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Ej: 150000"
                    className="flex-1 px-3 py-2 text-sm font-mono font-bold border border-[#DCD4C9] focus:border-[#18231C] rounded-xs bg-white text-[#18231C] outline-none"
                  />
                  {amountDiff !== 0 && (
                    <span
                      className={`px-2 py-1.5 rounded-xs font-mono text-[11px] font-black whitespace-nowrap border ${
                        amountDiff < 0
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {amountDiff > 0 ? `+${formatARS(amountDiff)}` : formatARS(amountDiff)}
                    </span>
                  )}
                </div>
              </div>

              {mode === 'edit' && (
                <div>
                  <label
                    htmlFor="withdrawal-edit-concept"
                    className="block text-[10px] font-black uppercase text-[#18231C] mb-1"
                  >
                    Concepto / Descripción del retiro
                  </label>
                  <input
                    id="withdrawal-edit-concept"
                    type="text"
                    value={conceptInput}
                    onChange={(e) => setConceptInput(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-[#DCD4C9] focus:border-[#18231C] rounded-xs bg-white text-[#18231C] outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="withdrawal-edit-reason"
                  className="block text-[10px] font-black uppercase text-[#18231C] mb-1"
                >
                  Motivo de la corrección *
                </label>
                <input
                  id="withdrawal-edit-reason"
                  type="text"
                  required
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="Ej: Error de tipeo en local, faltante de $2.000 en sobre..."
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] focus:border-[#18231C] rounded-xs bg-white text-[#18231C] outline-none"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {quickReasons.map((qr) => (
                    <button
                      key={qr}
                      type="button"
                      onClick={() => setReasonInput(qr)}
                      className="px-2 py-0.5 text-[10px] font-semibold bg-white hover:bg-amber-50 border border-[#DCD4C9] hover:border-amber-400 text-[#4A453F] hover:text-[#18231C] rounded-xs cursor-pointer transition-colors"
                    >
                      {qr}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Nota opcional de confirmación */}
          {mode === 'confirm' && (
            <div>
              <label
                htmlFor="withdrawal-confirm-note"
                className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1"
              >
                Observación de recepción (opcional)
              </label>
              <input
                id="withdrawal-confirm-note"
                type="text"
                value={confirmNote}
                onChange={(e) => setConfirmNote(e.target.value)}
                placeholder="Ej: Recibido en mano en caja central"
                className="w-full px-3 py-1.5 text-xs border border-[#DCD4C9] focus:border-[#18231C] rounded-xs bg-white text-[#18231C] outline-none"
              />
            </div>
          )}

          {/* Historial previo si ya fue editado */}
          <WithdrawalHistoryTimeline withdrawal={withdrawal} />

          {errorMsg && (
            <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 rounded-xs font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECE5DC]">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] border border-[#DCD4C9] rounded-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`px-4 py-2 text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                mode === 'confirm'
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                  : 'bg-[#18231C] hover:bg-black text-[#FDB813]'
              }`}
            >
              {mode === 'confirm' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Pencil className="w-3.5 h-3.5" />
              )}
              <span>
                {saving
                  ? 'Guardando...'
                  : mode === 'confirm'
                  ? adjustOnConfirm
                    ? 'Corregir y Confirmar'
                    : 'Confirmar Recepción'
                  : 'Guardar Corrección'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
