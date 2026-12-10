import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, ShieldCheck, UserCheck, Eye, EyeOff, Clock, X, AlertCircle, CalendarClock } from 'lucide-react';
import { BranchLocation, UserSession } from '../types';
import {
  getActiveOperatorLastActivity,
  getActivePcOperator,
  getOperatorIdleTimeoutMs,
  isBranchAccountSession,
  OPERATOR_AUTH_REQUEST_EVENT,
  OPERATOR_EXPIRED_EVENT,
  OperatorAuthRequestDetail,
  setActivePcOperator,
  touchActivePcOperatorActivity,
  useBranchOperatorIdleTimeoutSeconds,
  useIndividualCollaborators,
} from '../utils/staffHelpers';
import {
  subscribeToBranchOperatorSecurityConfig,
  subscribeToFirestoreBranches,
  verifyStaffPasswordByNameOrEmail,
} from '../services/firebase';
import { formatOperatorIdleTimeoutLabel } from '../utils/branchOperatorTimeout';
import {
  getBranchScheduledCollaborators,
  resolveBranchSessionLocation,
} from '../utils/rrhhBranches';
import { getTodayIsoLocal } from '../utils/salesHelpers';
import { fixUtf8Encoding } from '../utils/encodingUtils';

interface BranchOperatorAuthModalProps {
  userSession: UserSession | null;
}

export const BranchOperatorAuthModal: React.FC<BranchOperatorAuthModalProps> = ({ userSession }) => {
  const { collaborators, employees, legajos, activeOperator } = useIndividualCollaborators();
  const idleTimeoutSeconds = useBranchOperatorIdleTimeoutSeconds();
  const isBranchAccount = Boolean(userSession && isBranchAccountSession(userSession, employees));

  const [branches, setBranches] = useState<BranchLocation[]>([]);
  const [pendingRequest, setPendingRequest] = useState<OperatorAuthRequestDetail | null>(null);
  const [selectedCollaborator, setSelectedCollaborator] = useState<string>('');
  const [showAllCollaborators, setShowAllCollaborators] = useState<boolean>(false);
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [expiredNotice, setExpiredNotice] = useState<boolean>(false);

  const pendingQueueRef = useRef<OperatorAuthRequestDetail[]>([]);
  const lastTouchRef = useRef<number>(0);

  // Mantener sincronizado en vivo el tiempo de inactividad configurado en Panel de Control
  useEffect(() => {
    const unsub = subscribeToBranchOperatorSecurityConfig(() => {});
    return () => {
      try {
        unsub();
      } catch {}
    };
  }, []);

  useEffect(() => {
    if (!isBranchAccount) return;
    const unsub = subscribeToFirestoreBranches((list) => {
      if (Array.isArray(list)) setBranches(list);
    });
    return () => {
      try {
        unsub();
      } catch {}
    };
  }, [isBranchAccount]);

  const todayIso = getTodayIsoLocal();
  const currentBranchName = useMemo(
    () => resolveBranchSessionLocation(userSession, employees, branches),
    [userSession, employees, branches]
  );

  const roster = useMemo(
    () =>
      getBranchScheduledCollaborators({
        branchName: currentBranchName,
        dateStr: todayIso,
        employees,
        legajos,
        allCollaborators: collaborators,
        branches,
      }),
    [currentBranchName, todayIso, employees, legajos, collaborators, branches]
  );

  const hasScheduledToday = roster.scheduledAtBranch.length > 0;
  const includeOthers = showAllCollaborators || !hasScheduledToday;

  const visibleSelectableNames = useMemo(() => {
    const names = [
      ...roster.scheduledAtBranch.map((c) => c.name),
      ...roster.adminsAndManagers.map((c) => c.name),
      ...(includeOthers ? roster.otherCollaborators : []),
    ];
    return Array.from(new Set(names));
  }, [roster, includeOthers]);

  // If account switches to a non-branch account, resolve any pending requests and clear stale operator
  useEffect(() => {
    if (!isBranchAccount) {
      if (getActivePcOperator()) {
        setActivePcOperator('');
      }
      if (pendingRequest) {
        pendingRequest.resolve(null);
        setPendingRequest(null);
      }
      pendingQueueRef.current.forEach((req) => req.resolve(null));
      pendingQueueRef.current = [];
      setExpiredNotice(false);
    }
  }, [isBranchAccount, pendingRequest]);

  // Listen for auth unlock requests across the whole app
  useEffect(() => {
    const handleAuthRequest = (e: Event) => {
      const customEv = e as CustomEvent<OperatorAuthRequestDetail>;
      const detail = customEv.detail;
      if (!detail) return;

      if (!isBranchAccount) {
        detail.resolve(null);
        return;
      }

      if (pendingRequest) {
        pendingQueueRef.current.push(detail);
        return;
      }

      setPendingRequest(detail);
      setShowAllCollaborators(false);
      const preferred = fixUtf8Encoding(detail.preferredCollaborator || activeOperator || '').trim();
      const preferredInScheduled =
        preferred &&
        (roster.scheduledAtBranch.some((c) => c.name === preferred) ||
          roster.adminsAndManagers.some((c) => c.name === preferred));
      const fallbackDefault =
        roster.scheduledAtBranch[0]?.name ||
        roster.adminsAndManagers[0]?.name ||
        collaborators[0] ||
        '';
      setSelectedCollaborator(preferredInScheduled ? preferred : fallbackDefault);
      setPassword('');
      setShowPassword(false);
      setErrorMsg('');
    };

    window.addEventListener(OPERATOR_AUTH_REQUEST_EVENT, handleAuthRequest as EventListener);
    return () => {
      window.removeEventListener(OPERATOR_AUTH_REQUEST_EVENT, handleAuthRequest as EventListener);
    };
  }, [isBranchAccount, pendingRequest, activeOperator, collaborators, roster]);

  // Ensure a default collaborator is pre-selected once roster loads
  useEffect(() => {
    if (pendingRequest && (!selectedCollaborator || !visibleSelectableNames.includes(selectedCollaborator)) && visibleSelectableNames.length > 0) {
      setSelectedCollaborator(visibleSelectableNames[0]);
    }
  }, [pendingRequest, selectedCollaborator, visibleSelectableNames]);

  // Global activity tracking + configurable inactivity auto-lock (ONLY for branch accounts)
  useEffect(() => {
    if (!isBranchAccount) return;

    const recordActivity = () => {
      const current = getActivePcOperator();
      if (!current) return;
      const now = Date.now();
      const last = getActiveOperatorLastActivity();
      if (last && now - last >= getOperatorIdleTimeoutMs()) {
        setActivePcOperator('');
        window.dispatchEvent(new CustomEvent(OPERATOR_EXPIRED_EVENT));
        setExpiredNotice(true);
        return;
      }
      if (now - lastTouchRef.current >= 2000) {
        lastTouchRef.current = now;
        touchActivePcOperatorActivity();
      }
    };

    const checkExpiry = () => {
      const current = getActivePcOperator();
      if (!current) return;
      const last = getActiveOperatorLastActivity();
      if (!last || Date.now() - last >= getOperatorIdleTimeoutMs()) {
        setActivePcOperator('');
        window.dispatchEvent(new CustomEvent(OPERATOR_EXPIRED_EVENT));
        setExpiredNotice(true);
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    activityEvents.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);

    const interval = window.setInterval(checkExpiry, 1000);

    return () => {
      activityEvents.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
      window.clearInterval(interval);
    };
  }, [isBranchAccount, idleTimeoutSeconds]);

  // Clear expired notice once someone logs in again
  useEffect(() => {
    if (activeOperator) {
      setExpiredNotice(false);
    }
  }, [activeOperator]);

  if (!isBranchAccount) return null;

  const resolveAllPending = (verifiedName: string | null) => {
    if (pendingRequest) {
      pendingRequest.resolve(verifiedName);
    }
    while (pendingQueueRef.current.length > 0) {
      const next = pendingQueueRef.current.shift();
      next?.resolve(verifiedName);
    }
    setPendingRequest(null);
    setPassword('');
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCollaborator.trim()) {
      setErrorMsg('Seleccioná tu usuario de colaborador.');
      return;
    }
    if (!password) {
      setErrorMsg('Ingresá tu contraseña personal.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg('');
    try {
      const res = await verifyStaffPasswordByNameOrEmail(selectedCollaborator, password);
      if (!res.success) {
        setErrorMsg(res.error || 'Contraseña incorrecta.');
        return;
      }
      const verified = fixUtf8Encoding(res.verifiedName || selectedCollaborator).trim();
      setActivePcOperator(verified);
      setExpiredNotice(false);
      resolveAllPending(verified);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al validar la contraseña.');
    } finally {
      setIsVerifying(false);
    }
  };

  const branchDisplayName = fixUtf8Encoding(
    currentBranchName || userSession?.name || userSession?.clientData?.fullName || userSession?.email || 'Sucursal'
  );

  return (
    <>
      {expiredNotice && !pendingRequest && (
        <div className="fixed bottom-4 right-4 z-[9990] max-w-sm bg-amber-50 border border-amber-300 shadow-lg rounded-sm p-3 flex items-start gap-2.5 animate-fadeIn">
          <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
              Sesión de colaborador cerrada por inactividad
            </p>
            <p className="text-[11px] text-amber-800 mt-0.5">
              Pasaron {formatOperatorIdleTimeoutLabel(idleTimeoutSeconds)} sin actividad. La cuenta del local sigue abierta; validá tu contraseña para continuar operando.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setExpiredNotice(false)}
            className="p-1 text-amber-700 hover:text-amber-950 rounded-xs"
            title="Cerrar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {pendingRequest && (
        <div className="fixed inset-0 z-[9999] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCD4C9] rounded-sm shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-[#18231C] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xs bg-[#FDB813] text-[#18231C] flex items-center justify-center">
                  <ShieldCheck className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider">
                    Identificación de Colaborador
                  </h3>
                  <p className="text-[11px] text-[#DCD4C9]">
                    Cuenta de sucursal: {branchDisplayName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => resolveAllPending(null)}
                disabled={isVerifying}
                className="p-1 text-white/70 hover:text-white rounded-xs"
                title="Cancelar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {pendingRequest.reason && (
                <div className="bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-3 py-2.5 text-[11px] text-[#4A453F] flex items-start gap-2">
                  <UserCheck className="w-4 h-4 text-[#18231C] shrink-0 mt-0.5" />
                  <span>{pendingRequest.reason}</span>
                </div>
              )}

              {/* Sincronización en vivo con Horarios RRHH del local */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xs px-3 py-2 text-[11px] text-emerald-950 flex items-start gap-2">
                <CalendarClock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-bold block">
                    {hasScheduledToday
                      ? `Sincronizado con Horarios RRHH · ${roster.scheduledAtBranch.length} en turno hoy en ${branchDisplayName}`
                      : `Sin turnos RRHH cargados hoy para ${branchDisplayName}`}
                  </span>
                  <span className="text-[10px] text-emerald-800 block mt-0.5">
                    {hasScheduledToday
                      ? 'Se muestran primero los colaboradores asignados hoy a este local y los encargados.'
                      : 'Se habilitó la lista completa para no bloquear la operación.'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6F6860] mb-1">
                  Colaborador *
                </label>
                <select
                  value={selectedCollaborator}
                  onChange={(e) => {
                    setSelectedCollaborator(e.target.value);
                    setErrorMsg('');
                  }}
                  disabled={isVerifying}
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] font-semibold outline-none focus:border-[#18231C]"
                >
                  <option value="">-- Seleccionar colaborador --</option>
                  {roster.scheduledAtBranch.length > 0 && (
                    <optgroup label={`En turno hoy en ${branchDisplayName} (RRHH)`}>
                      {roster.scheduledAtBranch.map((c) => (
                        <option key={`sched_${c.name}`} value={c.name}>
                          {c.name}{c.shiftLabel ? ` (${c.shiftLabel})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {roster.adminsAndManagers.length > 0 && (
                    <optgroup label="Administración / Encargados">
                      {roster.adminsAndManagers.map((c) => (
                        <option key={`adm_${c.name}`} value={c.name}>
                          {c.name}{c.roleLabel ? ` · ${c.roleLabel}` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {includeOthers && roster.otherCollaborators.length > 0 && (
                    <optgroup label="Otros colaboradores (reemplazo / fuera de turno)">
                      {roster.otherCollaborators.map((name) => (
                        <option key={`oth_${name}`} value={name}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                {hasScheduledToday && roster.otherCollaborators.length > 0 && (
                  <label className="mt-2 flex items-center gap-2 text-[11px] text-[#6F6860] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showAllCollaborators}
                      onChange={(e) => setShowAllCollaborators(e.target.checked)}
                      className="rounded-xs accent-[#18231C]"
                    />
                    <span>Mostrar resto del equipo (reemplazo o cambio de turno)</span>
                  </label>
                )}

                {collaborators.length === 0 && (
                  <p className="text-[10px] text-amber-700 mt-1">
                    No hay colaboradores individuales cargados en Panel de Control → Usuarios &amp; Clientes.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6F6860] mb-1">
                  Contraseña del colaborador *
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-[#8A8279] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorMsg('');
                    }}
                    placeholder="Tu contraseña personal de usuario"
                    autoFocus
                    disabled={isVerifying}
                    className="w-full pl-9 pr-9 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none focus:border-[#18231C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8279] hover:text-[#18231C]"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[10px] text-[#8A8279] mt-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Permanece activo mientras operás y se cierra automáticamente tras {formatOperatorIdleTimeoutLabel(idleTimeoutSeconds)} sin actividad.
                </p>
              </div>

              {errorMsg && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xs text-[11px] font-medium flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE5DF]">
                <button
                  type="button"
                  onClick={() => resolveAllPending(null)}
                  disabled={isVerifying}
                  className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-[#6F6860] hover:text-[#18231C] border border-[#DCD4C9] rounded-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isVerifying || !selectedCollaborator || !password}
                  className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider bg-[#18231C] text-white hover:bg-[#25362B] disabled:opacity-50 rounded-xs flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#FDB813]" />
                  {isVerifying ? 'Verificando...' : 'Validar y Continuar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
