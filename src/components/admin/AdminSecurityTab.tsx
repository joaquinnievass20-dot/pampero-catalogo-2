import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, Lock, Mail, KeyRound, Check, AlertCircle, Eye, EyeOff, Sparkles, RefreshCw, Trash2, Smartphone, Copy, Database, Download, Upload, AlertTriangle, X, FileSpreadsheet } from 'lucide-react';
import { clearCatalogBackup } from '../../utils/backupManager';
import { QRCodeSVG } from 'qrcode.react';
import { 
  generateRandomBase32Secret, 
  buildTotpUri, 
  verifyAndEnrollUserTotp, 
  disableUserTotp,
  FULL_BACKUP_COLLECTIONS,
  FullSystemBackupFile,
  exportFullSystemBackup,
  validateSystemBackupPayload,
  restoreFullSystemBackup,
  isMasterAdminSession,
} from '../../services/firebase';
import { UserSession } from '../../types';
import { BranchIdleTimeoutCard } from './BranchIdleTimeoutCard';
import { GoogleDriveBackupPanel } from './GoogleDriveBackupPanel';
import { buildBackupExcelArrayBuffer } from '../../utils/backupExportEngine';

interface AdminSecurityTabProps {
  triggerSaveNotice: () => void;
  userSession?: UserSession | null;
  onOpenDataReset?: () => void;
}

export const DEFAULT_ADMIN_EMAIL = 'admin@pampero.com';
export const DEFAULT_ADMIN_PASSWORD = 'Pampero2026';

export const AdminSecurityTab: React.FC<AdminSecurityTabProps> = ({ triggerSaveNotice, userSession, onOpenDataReset }) => {
  const [adminEmail, setAdminEmail] = useState(DEFAULT_ADMIN_EMAIL);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // MFA States
  const [isMfaEnrolled, setIsMfaEnrolled] = useState(false);
  const [isMfaEnrolling, setIsMfaEnrolling] = useState(false);
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaUri, setMfaUri] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [isSubmittingMfa, setIsSubmittingMfa] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaSuccess, setMfaSuccess] = useState<string | null>(null);
  const [mfaCopyFeedback, setMfaCopyFeedback] = useState(false);

  // Full System Backup & Restore States (Admin only)
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [backupProgressText, setBackupProgressText] = useState<string | null>(null);
  const [backupStatusMsg, setBackupStatusMsg] = useState<string | null>(null);
  const [backupErrorMsg, setBackupErrorMsg] = useState<string | null>(null);
  const [pendingRestoreBackup, setPendingRestoreBackup] = useState<FullSystemBackupFile | null>(null);
  const [restoreConfirmWord, setRestoreConfirmWord] = useState('');
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const isAdminUser = userSession?.role === 'admin';
  const isMasterOwner = isMasterAdminSession(userSession);
  const [revealAdminEmail, setRevealAdminEmail] = useState(false);
  const [confirmResetDefaults, setConfirmResetDefaults] = useState(false);
  const [confirmDisableMfa, setConfirmDisableMfa] = useState(false);

  const maskEmailDisplay = (email: string) => {
    const clean = String(email || '').trim();
    const parts = clean.split('@');
    if (parts.length !== 2) return '••••••••';
    const [local, domain] = parts;
    const prefix = local.slice(0, Math.min(3, local.length));
    return `${prefix}${'•'.repeat(Math.max(4, local.length - prefix.length))}@${domain}`;
  };

  // Load saved admin credentials and MFA status ONLY for Master Admin
  useEffect(() => {
    if (!isMasterOwner) return;
    try {
      const stored = localStorage.getItem('pampero_admin_credentials');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.email) setAdminEmail(parsed.email);
      } else if (userSession?.email) {
        setAdminEmail(userSession.email);
      }
      const adminMfa = localStorage.getItem('pampero_admin_mfa_enrolled');
      const adminSecret = localStorage.getItem('pampero_admin_totp_secret');
      if (adminMfa === 'true' || Boolean(adminSecret)) {
        setIsMfaEnrolled(true);
      }
    } catch {
      // ignore
    }
  }, [isMasterOwner, userSession?.email]);

  const handleSaveCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMasterOwner) {
      setErrorMessage('Solo el Administrador Maestro puede modificar las credenciales de acceso.');
      return;
    }
    setErrorMessage(null);
    setSuccessMessage(null);

    const emailClean = adminEmail.trim();
    if (!emailClean || !emailClean.includes('@')) {
      setErrorMessage('Por favor ingresá un correo electrónico válido para el administrador.');
      return;
    }

    // Get current stored password to verify if user enters one
    let storedPassword = DEFAULT_ADMIN_PASSWORD;
    try {
      const stored = localStorage.getItem('pampero_admin_credentials');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.password) storedPassword = parsed.password;
      }
    } catch {
      // ignore
    }

    // If changing password, validate
    if (newPassword.trim() !== '') {
      if (storedPassword && currentPassword !== storedPassword) {
        setErrorMessage('La contraseña actual ingresada es incorrecta.');
        return;
      }

      if (newPassword.length < 4) {
        setErrorMessage('La nueva contraseña debe tener al menos 4 caracteres.');
        return;
      }

      if (newPassword !== confirmPassword) {
        setErrorMessage('La nueva contraseña y su confirmación no coinciden.');
        return;
      }
    }

    const finalPassword = newPassword.trim() !== '' ? newPassword.trim() : storedPassword;

    const credentials = {
      email: emailClean,
      password: finalPassword,
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem('pampero_admin_credentials', JSON.stringify(credentials));
    if (finalPassword) {
      localStorage.setItem('pampero_admin_custom_password', finalPassword);
      localStorage.setItem('pampero_admin_pass', finalPassword);
    }

    setSuccessMessage('¡Credenciales de Administrador actualizadas con éxito! Ya podés ingresar con este mail y contraseña.');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    triggerSaveNotice();
  };

  const handleResetDefaults = () => {
    if (!isMasterOwner) return;
    localStorage.setItem('pampero_admin_credentials', JSON.stringify({
      email: DEFAULT_ADMIN_EMAIL,
      password: DEFAULT_ADMIN_PASSWORD,
      updatedAt: new Date().toISOString(),
    }));
    localStorage.removeItem('pampero_admin_custom_password');
    localStorage.removeItem('pampero_admin_pass');
    setAdminEmail(DEFAULT_ADMIN_EMAIL);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setConfirmResetDefaults(false);
    setSuccessMessage('Credenciales restablecidas.');
    triggerSaveNotice();
  };

  const handleStartEnrollment = () => {
    if (!isMasterOwner) return;
    const newSecret = generateRandomBase32Secret(16);
    const accountLabel = adminEmail || 'admin@pampero.com';
    const uri = buildTotpUri(accountLabel, newSecret, 'Pampero Gran Mendoza');
    setMfaSecret(newSecret);
    setMfaUri(uri);
    setMfaCode('');
    setMfaError(null);
    setMfaSuccess(null);
    setIsMfaEnrolling(true);
  };

  const handleCopySecret = () => {
    if (mfaSecret && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(mfaSecret);
      setMfaCopyFeedback(true);
      setTimeout(() => setMfaCopyFeedback(false), 2000);
    }
  };

  const handleConfirmEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    setMfaSuccess(null);
    setIsSubmittingMfa(true);

    const sessionObj: UserSession = userSession || {
      id: 'admin-master',
      email: adminEmail,
      role: 'admin',
    };

    try {
      const res = await verifyAndEnrollUserTotp(sessionObj, mfaSecret, mfaCode);
      if (res.success) {
        setIsMfaEnrolled(true);
        setIsMfaEnrolling(false);
        setMfaSuccess('¡Autenticador vinculado con éxito! Ya podés ingresar al Panel de Control con el código temporal de 6 dígitos de tu celular.');
        triggerSaveNotice();
      } else {
        setMfaError(res.error || 'Código incorrecto. Verificá los 6 dígitos generados por tu aplicación.');
      }
    } catch (err: any) {
      setMfaError(err?.message || 'Error al validar el código.');
    } finally {
      setIsSubmittingMfa(false);
    }
  };

  const handleDisableMfa = async () => {
    if (!isMasterOwner) return;
    const sessionObj: UserSession = userSession || {
      id: 'admin-master',
      email: adminEmail,
      role: 'admin',
    };
    try {
      await disableUserTotp(sessionObj);
      setIsMfaEnrolled(false);
      setIsMfaEnrolling(false);
      setConfirmDisableMfa(false);
      setMfaSecret('');
      setMfaUri('');
      setMfaCode('');
      setMfaSuccess('Autenticador desvinculado con éxito.');
      triggerSaveNotice();
    } catch (err: any) {
      setMfaError(err?.message || 'Error al desvincular autenticador.');
    }
  };

  if (!isMasterOwner) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <div className="bg-white p-6 rounded-xs border-2 border-red-200 shadow-xs space-y-3 text-center">
          <div className="w-12 h-12 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center">
            <Lock className="w-6 h-6 text-red-700" />
          </div>
          <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
            Sección Protegida — Solo Administrador Maestro
          </h3>
          <p className="text-xs text-[#6F6860] leading-relaxed">
            La configuración de correo administrador, contraseñas maestras, doble factor (2FA) y respaldos del sistema está restringida exclusivamente a la cuenta titular.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl mx-auto">
      {/* Header Banner */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DCD4C9] pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-[#18231C] text-[#F5F2EC] rounded-xs shrink-0 mt-0.5">
              <ShieldCheck className="w-6 h-6 text-[#B9522F]" />
            </div>
            <div>
              <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
                Seguridad & Acceso de Administrador
              </h3>
              <p className="text-xs text-[#6F6860] mt-0.5">
                Configurá el correo electrónico de gestión y la contraseña maestra para ingresar al Panel de Control de Pampero Gran Mendoza.
              </p>
            </div>
          </div>

          {confirmResetDefaults ? (
            <div className="self-start sm:self-auto flex items-center gap-1.5 bg-red-50 border border-red-300 px-2.5 py-1.5 rounded-xs">
              <span className="text-[11px] font-bold text-red-900">¿Restablecer?</span>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="px-2 py-0.5 bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
              >
                Sí
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetDefaults(false)}
                className="px-2 py-0.5 bg-white border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmResetDefaults(true)}
              className="self-start sm:self-auto px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[11px] font-bold uppercase tracking-wider text-[#18231C] rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#B9522F]" />
              Restablecer Valores
            </button>
          )}
        </div>

        {/* Current Status Badge */}
        <div className="mt-4 p-3.5 bg-[#F5F2EC] border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span className="text-xs font-bold text-[#18231C]">
              Administrador Maestro Activo:
            </span>
            <span className="text-xs font-mono font-semibold text-[#B9522F] bg-white px-2 py-0.5 rounded-xs border border-[#DCD4C9]">
              {revealAdminEmail ? adminEmail : maskEmailDisplay(adminEmail)}
            </span>
            <button
              type="button"
              onClick={() => setRevealAdminEmail((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-[#4A453F] hover:text-[#18231C] px-2 py-0.5 bg-white border border-[#DCD4C9] rounded-xs cursor-pointer"
            >
              {revealAdminEmail ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              {revealAdminEmail ? 'Ocultar' : 'Ver correo'}
            </button>
          </div>
          <span className="text-[11px] text-[#6F6860] flex items-center gap-1">
            <KeyRound className="w-3 h-3 text-[#B9522F]" /> Acceso exclusivo del titular · oculto para el resto del personal
          </span>
        </div>
      </div>

      {/* Tiempo de inactividad en Cuentas de Sucursal */}
      <BranchIdleTimeoutCard
        updatedBy={userSession?.email || adminEmail}
        onSaved={() => triggerSaveNotice()}
      />

      {/* Alerts */}
      {errorMessage && (
        <div className="p-3.5 bg-red-50 border-l-4 border-red-600 text-red-800 text-xs font-medium rounded-r-xs flex items-center gap-2 animate-fadeIn">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3.5 bg-emerald-50 border-l-4 border-emerald-600 text-emerald-800 text-xs font-medium rounded-r-xs flex items-center gap-2 animate-fadeIn">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Form */}
      <form onSubmit={handleSaveCredentials} className="bg-white p-5 sm:p-6 rounded-xs border border-[#DCD4C9] space-y-6 shadow-2xs">
        {/* Section 1: Email / Usuario */}
        <div>
          <h4 className="text-xs font-bold text-[#18231C] uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-[#B9522F]" />
            1. Correo Electrónico del Administrador
          </h4>
          <p className="text-[11px] text-[#6F6860] mb-3">
            Este correo es el usuario de acceso directo al panel de control y donde se reciben avisos de cotizaciones.
          </p>
          <div className="max-w-md">
            <input
              type={revealAdminEmail ? 'email' : 'password'}
              required
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              placeholder="correo@empresa.com"
              className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-medium text-[#18231C] focus:outline-none focus:border-[#B9522F] focus:bg-white transition-colors"
            />
            <p className="text-[10px] text-[#6F6860] mt-1">
              Tu mail configurado: <strong className="text-[#18231C]">{revealAdminEmail ? (adminEmail || DEFAULT_ADMIN_EMAIL) : maskEmailDisplay(adminEmail)}</strong>
            </p>
          </div>
        </div>

        <div className="border-t border-[#DCD4C9] pt-5">
          <h4 className="text-xs font-bold text-[#18231C] uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-[#B9522F]" />
            2. Cambiar Contraseña de Acceso
          </h4>
          <p className="text-[11px] text-[#6F6860] mb-4">
            Completá estos campos solo si deseás cambiar la contraseña actual. Si solo querés cambiar el mail, podés dejarlos en blanco.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Contraseña Actual */}
            <div>
              <label className="block text-[10px] uppercase font-bold text-[#4A453F] mb-1">
                Contraseña Actual
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Ingresá tu clave actual"
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#B9522F]"
                />
              </div>
            </div>

            {/* Nueva Contraseña */}
            <div>
              <label className="block text-[10px] uppercase font-bold text-[#4A453F] mb-1">
                Nueva Contraseña
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 4 caracteres"
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#B9522F]"
                />
              </div>
            </div>

            {/* Confirmar Nueva Contraseña */}
            <div>
              <label className="block text-[10px] uppercase font-bold text-[#4A453F] mb-1">
                Confirmar Nueva Contraseña
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repetir nueva clave"
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#B9522F]"
                />
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="text-[11px] text-[#6F6860] hover:text-[#18231C] flex items-center gap-1 font-medium"
            >
              {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showPassword ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
            </button>
            <span className="text-[10px] text-[#6F6860]">
              La contraseña se guarda encriptada localmente para tu sesión.
            </span>
          </div>
        </div>

        {/* Action Button */}
        <div className="border-t border-[#DCD4C9] pt-4 flex items-center justify-end gap-3">
          <button
            type="submit"
            className="px-6 py-2.5 bg-[#18231C] hover:bg-black text-[#F5F2EC] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4 text-emerald-400" />
            Guardar Nuevas Credenciales
          </button>
        </div>
      </form>

      {/* Apartado de Seguridad: Autenticación en Dos Pasos (MFA / TOTP) */}
      <div className="bg-white p-5 sm:p-6 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-5">
        <div className="flex items-start gap-3 border-b border-[#DCD4C9] pb-4">
          <div className="p-2.5 bg-[#18231C] text-[#F5F2EC] rounded-xs shrink-0 mt-0.5">
            <Smartphone className="w-6 h-6 text-[#B9522F]" />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
                Autenticación en Dos Pasos (Google Authenticator / Authy)
              </h3>
              {isMfaEnrolled ? (
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-xs bg-emerald-100 text-emerald-800 border border-emerald-300">
                  Activo
                </span>
              ) : (
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-xs bg-amber-100 text-amber-800 border border-amber-300">
                  No configurado
                </span>
              )}
            </div>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Protegé tu acceso como administrador. Podés generar un código QR para escanear en tu celular e ingresar con el token temporal de 6 dígitos.
            </p>
          </div>
        </div>

        {/* Alertas MFA */}
        {mfaError && (
          <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{mfaError}</span>
          </div>
        )}

        {mfaSuccess && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xs flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{mfaSuccess}</span>
          </div>
        )}

        {/* Estado: Ya enrolado */}
        {isMfaEnrolled && !isMfaEnrolling && (
          <div className="space-y-4">
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xs text-xs text-emerald-950">
              <p className="font-bold mb-1 flex items-center gap-1.5 text-emerald-800">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Autenticador Vinculado y Activo
              </p>
              <p>
                Tu cuenta administrativa tiene activo el doble factor de autenticación. Podés ingresar tanto con contraseña como seleccionando "Autenticador" en el inicio de sesión.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleStartEnrollment}
                className="px-4 py-2.5 bg-white border border-[#DCD4C9] hover:border-[#18231C] text-xs font-bold uppercase tracking-wider text-[#18231C] rounded-xs flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#B9522F]" />
                Re-vincular / Generar Nuevo QR
              </button>
              {confirmDisableMfa ? (
                <div className="inline-flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-300 rounded-xs text-xs">
                  <span className="font-bold text-red-900">¿Desvincular 2FA?</span>
                  <button
                    type="button"
                    onClick={handleDisableMfa}
                    className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisableMfa(false)}
                    className="px-2.5 py-1 bg-white border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDisableMfa(true)}
                  className="px-4 py-2.5 bg-white border border-red-200 hover:bg-red-50 text-xs font-bold uppercase tracking-wider text-red-600 rounded-xs transition-colors cursor-pointer"
                >
                  Desvincular 2FA
                </button>
              )}
            </div>
          </div>
        )}

        {/* Estado: No enrolado */}
        {!isMfaEnrolled && !isMfaEnrolling && (
          <div className="space-y-4">
            <p className="text-xs text-[#544E47] leading-relaxed">
              Hacé clic en el botón de abajo para generar tu código QR personal e imprimirlo en pantalla para vincularlo a tu celular.
            </p>
            <button
              type="button"
              onClick={handleStartEnrollment}
              className="px-6 py-3 bg-[#18231C] hover:bg-black text-[#F5F2EC] text-xs font-bold uppercase tracking-widest rounded-xs flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
            >
              <Smartphone className="w-4 h-4 text-amber-400" />
              <span>Vincular Autenticador (App)</span>
            </button>
          </div>
        )}

        {/* Estado: Proceso de enrolamiento con QR y validación */}
        {isMfaEnrolling && (
          <div className="space-y-5 bg-[#FAF8F5] border border-[#DCD4C9] p-5 sm:p-6 rounded-xs">
            <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-3">
              <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
                Enrolamiento de Autenticador
              </h4>
              <span className="text-[10px] text-[#6F6860]">Paso 1 de 2</span>
            </div>

            {/* Código QR */}
            <div className="text-center">
              <p className="text-xs text-[#544E47] mb-3">
                <strong>1.</strong> Escaneá este código QR con tu aplicación móvil (Google Authenticator o Authy):
              </p>
              <div className="inline-block p-4 bg-white border-2 border-[#18231C] rounded-xs shadow-md">
                <QRCodeSVG value={mfaUri} size={180} level="M" marginSize={1} />
              </div>
            </div>

            {/* Clave Secreta en texto plano */}
            <div className="space-y-1.5 max-w-md mx-auto">
              <p className="text-[11px] text-[#6F6860] font-semibold text-center">
                <strong>2.</strong> Clave secreta manual (por si falla la cámara):
              </p>
              <div className="flex items-center justify-between bg-white border border-[#DCD4C9] px-3.5 py-2.5 rounded-xs">
                <span className="font-mono text-xs font-black tracking-widest text-[#18231C] select-all">
                  {mfaSecret}
                </span>
                <button
                  type="button"
                  onClick={handleCopySecret}
                  className="text-xs text-[#B9522F] hover:text-[#18231C] font-bold flex items-center gap-1 cursor-pointer ml-3"
                  title="Copiar clave"
                >
                  {mfaCopyFeedback ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-600">¡Copiada!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Formulario de validación del primer código */}
            <form onSubmit={handleConfirmEnrollment} className="max-w-md mx-auto pt-3 border-t border-[#DCD4C9] space-y-3">
              <div>
                <label className="block text-[10px] uppercase tracking-[0.2em] font-bold text-[#4A453F] mb-1.5 text-center">
                  <strong>3.</strong> INGRESÁ EL PRIMER CÓDIGO DE 6 DÍGITOS GENERADO
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000 000"
                  autoComplete="one-time-code"
                  required
                  className="w-full px-4 py-3 bg-white border border-[#DCD4C9] rounded-xs text-center font-mono text-2xl tracking-[0.35em] text-[#18231C] font-black focus:outline-none focus:border-[#FDB813]"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsMfaEnrolling(false);
                    setMfaError(null);
                  }}
                  className="flex-1 py-2.5 border border-[#DCD4C9] bg-white text-xs font-bold uppercase tracking-wider text-[#6F6860] hover:text-[#18231C] rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingMfa || mfaCode.length !== 6}
                  className="flex-1 py-2.5 bg-[#18231C] hover:bg-black text-[#F5F2EC] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingMfa ? 'Validando...' : 'Confirmar y Sellar'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Copia de Seguridad Completa (Nube + Archivo .json) — Solo Admin */}
      {isAdminUser && (
        <div className="bg-white border-2 border-[#18231C] rounded-xs p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD4C9] pb-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
                  Copia de Seguridad Total del Sistema (Backup Completo)
                </h4>
                <p className="text-xs text-[#6F6860] mt-0.5">
                  Descargá en un solo archivo <code className="bg-[#FAF8F5] px-1 rounded text-[11px]">.json</code> todo el catálogo, Gestión, pedidos, visitas, tareas, proveedores, RRHH, costos y módulo Venta (Base_General, No_Ventas y Cta. Cte.).
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 bg-amber-50 border border-amber-300 text-amber-900 rounded-xs text-[10px] font-black uppercase tracking-wider shrink-0 self-start sm:self-center">
              Solo Administrador
            </span>
          </div>

          {backupProgressText && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs text-xs font-bold text-amber-950 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-amber-700 shrink-0" />
              <span>{backupProgressText}</span>
            </div>
          )}

          {backupStatusMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs text-xs font-bold text-emerald-900 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{backupStatusMsg}</span>
            </div>
          )}

          {backupErrorMsg && (
            <div className="p-3 bg-red-50 border border-red-300 rounded-xs text-xs font-bold text-red-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{backupErrorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isExportingBackup || isRestoringBackup}
              onClick={async () => {
                if (!isAdminUser) return;
                setBackupErrorMsg(null);
                setBackupStatusMsg(null);
                setIsExportingBackup(true);
                setBackupProgressText('Iniciando descarga completa de Cloud Firestore...');
                const res = await exportFullSystemBackup(
                  userSession?.email,
                  (label, idx, total) => {
                    setBackupProgressText(`Respaldando (${idx}/${total}): ${label}...`);
                  }
                );
                setBackupProgressText(null);
                setIsExportingBackup(false);

                if (!res.success || !res.backup) {
                  setBackupErrorMsg(res.error || 'No se pudo generar la copia de seguridad.');
                  return;
                }

                const now = new Date();
                const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
                const blob = new Blob([JSON.stringify(res.backup, null, 2)], {
                  type: 'application/json;charset=utf-8',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `pampero_backup_${stamp}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                setBackupStatusMsg(
                  `Copia de seguridad descargada con éxito: ${res.backup.totalDocuments} registros protegidos en ${Object.keys(res.backup.collections).length} tablas.`
                );
                triggerSaveNotice();
              }}
              className="px-5 py-2.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-2 cursor-pointer transition-all disabled:opacity-50 shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>
                {isExportingBackup ? 'Generando Copia...' : 'Descargar Copia Completa (.json)'}
              </span>
            </button>

            <button
              type="button"
              disabled={isExportingBackup || isRestoringBackup}
              onClick={async () => {
                if (!isAdminUser) return;
                setBackupErrorMsg(null);
                setBackupStatusMsg(null);
                setIsExportingBackup(true);
                setBackupProgressText('Recopilando todos los módulos para generar Excel (.xlsx)...');
                const res = await exportFullSystemBackup(
                  userSession?.email,
                  (label, idx, total) => {
                    setBackupProgressText(`Exportando a Excel (${idx}/${total}): ${label}...`);
                  }
                );
                setBackupProgressText(null);
                setIsExportingBackup(false);

                if (!res.success || !res.backup) {
                  setBackupErrorMsg(res.error || 'No se pudo generar el archivo Excel de respaldo.');
                  return;
                }

                const now = new Date();
                const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
                const excelBuffer = buildBackupExcelArrayBuffer(res.backup);
                const blob = new Blob([excelBuffer], {
                  type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `Pampero_Backup_Completo_${stamp}.xlsx`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                setBackupStatusMsg(
                  `Excel completo descargado con éxito: ${res.backup.totalDocuments} registros organizados por pestaña de cada módulo.`
                );
                triggerSaveNotice();
              }}
              className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-400 text-emerald-950 text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>Descargar Todo en Excel (.xlsx)</span>
            </button>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setBackupErrorMsg(null);
                setBackupStatusMsg(null);
                try {
                  const text = await file.text();
                  const parsed = JSON.parse(text);
                  const validated = validateSystemBackupPayload(parsed);
                  if (!validated) {
                    setBackupErrorMsg(
                      'El archivo seleccionado no es una copia de seguridad válida de Pampero Gran Mendoza o está vacío.'
                    );
                    return;
                  }
                  setRestoreConfirmWord('');
                  setPendingRestoreBackup(validated);
                } catch {
                  setBackupErrorMsg('No se pudo leer el archivo .json de copia de seguridad.');
                } finally {
                  if (restoreInputRef.current) restoreInputRef.current.value = '';
                }
              }}
            />

            <button
              type="button"
              disabled={isExportingBackup || isRestoringBackup}
              onClick={() => restoreInputRef.current?.click()}
              className="px-4 py-2.5 bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] hover:border-[#B9522F] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Upload className="w-4 h-4 text-[#B9522F]" />
              <span>Restaurar desde Archivo (.json)</span>
            </button>
          </div>

          <p className="text-[11px] text-[#6F6860] leading-relaxed">
            <strong>Importante:</strong> Guardá el archivo descargado en tu computadora o sincronizalo abajo con Google Drive al menos una vez por semana. La restauración vuelve a escribir los registros por ID sin afectar tus claves de acceso privadas.
          </p>

          <GoogleDriveBackupPanel
            userEmail={userSession?.email}
            triggerSaveNotice={triggerSaveNotice}
          />
        </div>
      )}

      {/* Acceso Exclusivo Propietario: Reiniciar Módulos desde Cero */}
      {isMasterAdminSession(userSession) && onOpenDataReset && (
        <div className="bg-white border-2 border-rose-500 rounded-xs p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-rose-700 text-white rounded-xs shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
                  Reiniciar Módulos desde Cero
                </h4>
                <span className="px-2 py-0.5 bg-[#18231C] text-[#FDB813] text-[10px] font-black uppercase rounded-xs">
                  Solo Propietario
                </span>
              </div>
              <p className="text-xs text-[#6F6860] mt-0.5 leading-relaxed">
                Elegí exactamente qué módulos y tablas querés vaciar (Gestión, Ventas, Costos, Precios, RRHH, Contactos o Chat) para arrancar con datos reales sin tocar tus cuentas ni tu catálogo.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenDataReset}
            className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider rounded-xs shrink-0 cursor-pointer transition-colors"
          >
            Elegir qué borrar
          </button>
        </div>
      )}

      {/* Herramienta de Mantenimiento y Caché Local */}
      <div className="bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-5">
        <h4 className="text-xs font-bold text-[#18231C] uppercase tracking-wider mb-1 flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-[#B9522F]" />
          Limpieza de Memoria Local del Navegador
        </h4>
        <p className="text-[12px] text-[#6F6860] mb-4 leading-relaxed">
          Si ves fotos o productos antiguos en este equipo (aún después de actualizar en Vercel o presionar Control + F5), 
          se debe a que el navegador retiene una copia en su memoria <code className="bg-[#EFE9DF] px-1 py-0.5 rounded text-[11px] text-[#18231C]">localStorage</code>. 
          Al hacer clic abajo se purga la copia local y se recarga todo limpio desde la nube.
        </p>
        <button
          type="button"
          onClick={() => {
            if (confirm('¿Deseás borrar la memoria local del catálogo en este navegador y recargar la página limpia?')) {
              clearCatalogBackup();
              try {
                localStorage.removeItem('pampero_catalog_products');
                localStorage.removeItem('pampero_products_backup');
                localStorage.removeItem('pampero_theme_config');
              } catch {}
              window.location.reload();
            }
          }}
          className="px-4 py-2 bg-white hover:bg-red-50 border border-red-300 text-red-700 text-xs font-semibold rounded-xs flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Trash2 className="w-4 h-4 text-red-600" />
          Purgar Caché Local y Forzar Recarga Limpia
        </button>
      </div>

      {/* Modal de Vista Previa y Confirmación de Restauración */}
      {pendingRestoreBackup && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-[#18231C] rounded-xs max-w-2xl w-full shadow-2xl overflow-hidden animate-fadeIn">
            <div className="bg-[#18231C] text-[#F5F2EC] px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-[#FDB813]" />
                <h4 className="font-bold text-xs uppercase tracking-wider">
                  Confirmar Restauración de Copia de Seguridad
                </h4>
              </div>
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => setPendingRestoreBackup(null)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs text-xs text-amber-950 space-y-1">
                <div>
                  <strong>Fecha del respaldo:</strong>{' '}
                  {pendingRestoreBackup.exportedAt
                    ? new Date(pendingRestoreBackup.exportedAt).toLocaleString('es-AR')
                    : 'No informada'}
                </div>
                <div>
                  <strong>Total de registros encontrados:</strong>{' '}
                  {pendingRestoreBackup.totalDocuments} documentos válidos
                </div>
              </div>

              <div className="border border-[#DCD4C9] rounded-xs overflow-hidden">
                <div className="bg-[#FAF8F5] px-3 py-2 text-[10px] font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9]">
                  Detalle por módulo a restaurar
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-[#DCD4C9] text-xs">
                  {FULL_BACKUP_COLLECTIONS.filter(
                    (c) => (pendingRestoreBackup.counts[c.key] || 0) > 0
                  ).map((col) => (
                    <div
                      key={col.key}
                      className="px-3 py-2 flex items-center justify-between"
                    >
                      <span>
                        <span className="text-[10px] font-black uppercase text-[#B9522F] mr-2">
                          [{col.group}]
                        </span>
                        <span className="font-semibold text-[#18231C]">{col.label}</span>
                      </span>
                      <span className="font-mono font-black text-[#18231C]">
                        {pendingRestoreBackup.counts[col.key]} reg.
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-[#18231C] uppercase tracking-wider">
                  Para confirmar la restauración en la nube, escribí{' '}
                  <code className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded">RESTAURAR</code>:
                </label>
                <input
                  type="text"
                  value={restoreConfirmWord}
                  onChange={(e) => setRestoreConfirmWord(e.target.value.toUpperCase())}
                  placeholder="RESTAURAR"
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold uppercase outline-none focus:border-[#18231C]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCD4C9]">
                <button
                  type="button"
                  disabled={isRestoringBackup}
                  onClick={() => setPendingRestoreBackup(null)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-white text-xs font-bold uppercase text-[#6F6860] rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isRestoringBackup || restoreConfirmWord.trim() !== 'RESTAURAR'}
                  onClick={async () => {
                    if (!isAdminUser || !pendingRestoreBackup) return;
                    setIsRestoringBackup(true);
                    setBackupProgressText('Restaurando registros en Cloud Firestore...');
                    const res = await restoreFullSystemBackup(
                      pendingRestoreBackup,
                      (colName, doneCount, total) => {
                        setBackupProgressText(
                          `Restaurando (${doneCount}/${total} documentos · ${colName})...`
                        );
                      }
                    );
                    setIsRestoringBackup(false);
                    setBackupProgressText(null);
                    setPendingRestoreBackup(null);

                    if (!res.success) {
                      setBackupErrorMsg(
                        res.error || 'Error restaurando algunos documentos del respaldo.'
                      );
                      return;
                    }
                    setBackupStatusMsg(
                      `✅ Restauración completada: ${res.restoredCount} registros sincronizados nuevamente en Cloud Firestore.`
                    );
                    triggerSaveNotice();
                  }}
                  className="px-5 py-2 bg-[#B9522F] hover:bg-[#9E3E1E] text-white text-xs font-black uppercase tracking-wider rounded-xs cursor-pointer disabled:opacity-40"
                >
                  {isRestoringBackup ? 'Restaurando...' : 'Confirmar y Restaurar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
