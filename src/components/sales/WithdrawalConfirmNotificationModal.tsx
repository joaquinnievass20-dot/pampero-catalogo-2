import React, { useMemo, useState } from 'react';
import { EmployeeAccount, SalesCashWithdrawalRecord, UserSession } from '../../types';
import { saveSalesCashWithdrawalsBulk } from '../../services/firebase';
import { formatARS } from '../../utils/salesHelpers';
import {
  buildConfirmedWithdrawals,
  canUserConfirmWithdrawal,
  getCurrentActorEmail,
} from '../../utils/withdrawalHelpers';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
} from '../../utils/staffHelpers';
import {
  Banknote,
  CheckCircle2,
  Pencil,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  WithdrawalEditedBadge,
  WithdrawalEditModal,
} from './WithdrawalEditModal';

interface WithdrawalConfirmNotificationModalProps {
  open: boolean;
  onClose: () => void;
  pendingWithdrawals: SalesCashWithdrawalRecord[];
  userSession: UserSession;
  activeOperator: string | null;
  employees: EmployeeAccount[];
}

export const WithdrawalConfirmNotificationModal: React.FC<
  WithdrawalConfirmNotificationModalProps
> = ({
  open,
  onClose,
  pendingWithdrawals,
  userSession,
  activeOperator,
  employees,
}) => {
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reviewingItem, setReviewingItem] = useState<SalesCashWithdrawalRecord | null>(null);

  const groupedBatches = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        deliveredBy: string;
        deliveredFecha: string;
        deliveredHora: string;
        locals: string[];
        items: SalesCashWithdrawalRecord[];
        total: number;
      }
    >();

    pendingWithdrawals.forEach((w) => {
      const key = w.handoverBatchId || w.id;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          deliveredBy: w.deliveredBy || w.createdBy || 'Local',
          deliveredFecha: w.deliveredFecha || w.fecha,
          deliveredHora: w.deliveredHora || w.hora,
          locals: [w.local],
          items: [w],
          total: Number(w.amount) || 0,
        });
      } else {
        existing.items.push(w);
        existing.total += Number(w.amount) || 0;
        if (!existing.locals.includes(w.local)) existing.locals.push(w.local);
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      (b.items[0]?.deliveredAtIso || '').localeCompare(a.items[0]?.deliveredAtIso || '')
    );
  }, [pendingWithdrawals]);

  const grandTotal = useMemo(
    () => pendingWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [pendingWithdrawals]
  );

  if (!open) return null;

  const confirmItems = async (items: SalesCashWithdrawalRecord[], key: string) => {
    if (items.length === 0) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu usuario para confirmar que recibiste este efectivo.'
    );
    if (!auth.ok) return;

    const effectiveOperator = auth.operatorName || activeOperator;
    const unauthorized = items.find(
      (w) => !canUserConfirmWithdrawal(w, userSession, effectiveOperator, employees)
    );
    if (unauthorized) {
      setFeedback(
        `Solo ${unauthorized.deliveredTo || 'la persona a la que se le entregó'} puede confirmar la recepción de este retiro.`
      );
      return;
    }

    const actorName = auth.operatorName || resolveActorDisplayName(userSession, effectiveOperator, employees);
    const actorEmail = getCurrentActorEmail(userSession, effectiveOperator, employees);
    const total = items.reduce((s, w) => s + (Number(w.amount) || 0), 0);

    setConfirmingKey(key);
    try {
      const updated = buildConfirmedWithdrawals(items, actorName, actorEmail);
      const res = await saveSalesCashWithdrawalsBulk(
        updated,
        `${actorName} confirmó la recepción de ${items.length} retiro(s) por ${formatARS(total)}.`
      );
      if (res.success) {
        setFeedback(`Confirmado por ${actorName} (${items.length} retiro(s) · ${formatARS(total)}).`);
        if (items.length >= pendingWithdrawals.length) {
          setTimeout(() => {
            setFeedback(null);
            onClose();
          }, 900);
        }
      }
    } finally {
      setConfirmingKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        <div className="bg-[#18231C] px-5 py-3.5 flex items-center justify-between gap-3 text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <Banknote className="w-5 h-5 text-[#FDB813] shrink-0" />
            <div>
              <h3 className="font-display font-bold text-sm uppercase tracking-wider text-[#FDB813]">
                Retiros de Efectivo Entregados — Confirmar Recepción
              </h3>
              <p className="text-[11px] text-[#DCD4C9]">
                Confirmá los retiros que te entregaron desde los locales para dejar registrado el comprobante.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/70 hover:text-white cursor-pointer p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
          {feedback && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-400 text-emerald-950 rounded-xs font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {pendingWithdrawals.length === 0 ? (
            <div className="py-10 text-center text-[#6F6860] space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <p className="font-bold text-[#18231C]">¡No tenés retiros pendientes de confirmación!</p>
            </div>
          ) : (
            groupedBatches.map((group) => (
              <div
                key={group.key}
                className="border border-[#DCD4C9] rounded-xs overflow-hidden bg-[#FAF8F5]"
              >
                <div className="px-3.5 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black uppercase text-[#18231C] text-xs">
                      {group.locals.join(' · ')} ({group.items.length}{' '}
                      {group.items.length === 1 ? 'retiro' : 'retiros'})
                    </span>
                    <span className="block text-[11px] text-[#6F6860]">
                      Entregado por <strong>{group.deliveredBy}</strong> el{' '}
                      <strong className="font-mono">
                        {group.deliveredFecha} · {group.deliveredHora}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-black text-sm text-[#18231C] tabular-nums">
                      {formatARS(group.total)}
                    </span>
                    <button
                      type="button"
                      disabled={confirmingKey !== null}
                      onClick={() => confirmItems(group.items, group.key)}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {confirmingKey === group.key
                          ? 'Confirmando...'
                          : group.items.length > 1
                          ? 'Confirmar Lote'
                          : 'Confirmar Recepción'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[#ECE5DC] bg-white">
                  {group.items.map((w) => (
                    <div
                      key={w.id}
                      className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-[#18231C]">{w.concept}</span>
                        <span className="block text-[10px] text-[#6F6860] font-mono">
                          Sacado de caja: {w.fecha} · {w.hora} · {w.local}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span className="font-mono font-bold text-[#18231C] tabular-nums block">
                            {formatARS(w.amount)}
                          </span>
                          <WithdrawalEditedBadge withdrawal={w} />
                        </div>
                        <button
                          type="button"
                          disabled={confirmingKey !== null}
                          onClick={() => setReviewingItem(w)}
                          className="px-2 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-xs text-[10px] font-bold uppercase cursor-pointer inline-flex items-center gap-1"
                          title="Corregir monto recibido y confirmar dejando historial"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Corregir</span>
                        </button>
                        {group.items.length > 1 && (
                          <button
                            type="button"
                            disabled={confirmingKey !== null}
                            onClick={() => confirmItems([w], w.id)}
                            className="px-2 py-1 bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] hover:border-emerald-400 text-[#18231C] hover:text-emerald-900 rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                          >
                            Confirmar uno
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-5 py-3 bg-[#FAF8F5] border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-[#6F6860]">
            Total pendiente a tu nombre:{' '}
            <strong className="font-mono text-[#18231C] text-sm">
              {formatARS(grandTotal)}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            {pendingWithdrawals.length > 1 && (
              <button
                type="button"
                disabled={confirmingKey !== null}
                onClick={() => confirmItems(pendingWithdrawals, '__ALL__')}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {confirmingKey === '__ALL__'
                    ? 'Confirmando...'
                    : `Confirmar Todos (${pendingWithdrawals.length})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>

      <WithdrawalEditModal
        withdrawal={reviewingItem}
        mode="confirm"
        defaultAdjustOnConfirm={true}
        onClose={() => setReviewingItem(null)}
        userSession={userSession}
        activeOperator={activeOperator}
        employees={employees}
        onSaveRecord={async (updated, auditDescription) => {
          const res = await saveSalesCashWithdrawalsBulk([updated], auditDescription);
          if (res.success) {
            setFeedback(auditDescription);
            if (pendingWithdrawals.length <= 1) {
              setTimeout(() => {
                setFeedback(null);
                onClose();
              }, 900);
            }
          }
          return res;
        }}
      />
    </div>
  );
};
