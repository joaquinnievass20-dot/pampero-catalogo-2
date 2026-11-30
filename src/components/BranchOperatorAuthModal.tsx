import React, { useEffect, useRef, useState } from 'react';
import { Lock, ShieldCheck, UserCheck, Eye, EyeOff, Clock, X, AlertCircle } from 'lucide-react';
import { UserSession } from '../types';
import {
  getActiveOperatorLastActivity,
  getActivePcOperator,
  isBranchAccountSession,
  OPERATOR_AUTH_REQUEST_EVENT,
  OPERATOR_EXPIRED_EVENT,
  OPERATOR_IDLE_TIMEOUT_MS,
  OperatorAuthRequestDetail,
  setActivePcOperator,
  touchActivePcOperatorActivity,
  useIndividualCollaborators,
} from '../utils/staffHelpers';
import { verifyStaffPasswordByNameOrEmail } from '../services/firebase';
import { fixUtf8Encoding } from '../utils/encodingUtils';

interface BranchOperatorAuthModalProps {
  userSession: UserSession | null;
}

export const BranchOperatorAuthModal: React.FC<BranchOperatorAuthModalProps> = ({ userSession }) => {
  const { collaborators, employees, activeOperator, remainingSeconds } = useIndividualCollaborators();
  const isBranchAccount = Boolean(userSession && isBranchAccountSession(userSession, employees));

  const [pendingRequest, setPendingRequest] = useState<OperatorAuthRequestDetail | null>(null);
  const [selectedCollaborator, setSelectedCollaborator] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [expiredNotice, setExpiredNotice] = useState<boolean>(false);

  const pendingQueueRef = useRef<OperatorAuthRequestDetail[]>([]);
  const lastTouchRef = useRef<number>(0);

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
      setSelectedCollaborator(
        fixUtf8Encoding(detail.preferredCollaborator || activeOperator || collaborators[0] || '').trim()
      );
      setPassword('');
      setShowPassword(false);
      setErrorMsg('');
    };

    window.addEventListener(OPERATOR_AUTH_REQUEST_EVENT, handleAuthRequest as EventListener);
    return () => {
      window.removeEventListener(OPERATOR_AUTH_REQUEST_EVENT, handleAuthRequest as EventListener);
    };
  }, [isBranchAccount, pendingRequest, activeOperator, collaborators]);

  // Ensure a default collaborator is pre-selected once list loads
  useEffect(() => {
    if (pendingRequest && !selectedCollaborator && collaborators.length > 0) {
      setSelectedCollaborator(collaborators[0]);
    }
  }, [pendingRequest, selectedCollaborator, collaborators]);

  // Global activity tracking + 2-minute inactivity auto-lock (ONLY for branch accounts)
  useEffect(() => {
    if (!isBranchAccount) return;

    const recordActivity = () => {
      const current = getActivePcOperator();
      if (!current) return;
      const now = Date.now();
      const last = getActiveOperatorLastActivity();
      if (last && now - last >= OPERATOR_IDLE_TIMEOUT_MS) {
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
      if (!last || Date.now() - last >= OPERATOR_IDLE_TIMEOUT_MS) {
        setActivePcOperator('');
        window.dispatchEvent(new CustomEvent(OPERATOR_EXPIRED_EVENT));
        setExpiredNotice(true);
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    activityEvents.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);

    const interval = window.setInterval(checkExpiry, 2000);

    return () => {
      activityEvents.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
      window.clearInterval(interval);
    };
  }, [isBranchAccount]);

  // Clear expired notice once someone logs in again
  useEffect(() => {
    if (activeOperator && remainingSeconds > 0) {
      setExpiredNotice(false);
    }
  }, [activeOperator, remainingSeconds]);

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
    userSession?.name || userSession?.clientData?.fullName || userSession?.email || 'Sucursal'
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
              Pasaron 2 minutos sin actividad. La cuenta del local sigue abierta; validá tu contraseña para continuar operando.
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
                  {collaborators.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                {collaborators.length === 0 && (
                  <p className="text-[10px] text-amber-700 mt-1">
                    No hay colaboradores individuales cargados en Panel de Control → Colaboradores.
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
                  Permanece activo mientras operás y se cierra automáticamente tras 2 minutos sin actividad.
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
