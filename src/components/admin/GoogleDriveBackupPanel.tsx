import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { exportFullSystemBackup } from '../../services/firebase';
import {
  DEFAULT_BACKUP_DRIVE_EMAIL,
  ParsedGoogleWorkspaceAuthError,
  clearGoogleWorkspaceToken,
  disconnectGoogleWorkspace,
  getGoogleWorkspaceAccessToken,
  initGoogleWorkspaceAuth,
  parseGoogleWorkspaceAuthError,
  signInGoogleWorkspace,
} from '../../services/googleWorkspaceAuth';
import {
  GoogleDriveSyncOptions,
  GoogleDriveSyncProgress,
  GoogleDriveSyncResult,
  GoogleWorkspaceAuthExpiredError,
  syncFullBackupToGoogleDrive,
} from '../../services/googleDriveBackupSync';

interface GoogleDriveBackupPanelProps {
  userEmail?: string;
  triggerSaveNotice: () => void;
}

const LAST_SYNC_META_KEY = 'pampero_google_drive_last_sync_v1';

function loadLastSyncResult(): GoogleDriveSyncResult | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleDriveSyncResult;
    return parsed && parsed.syncedAt ? parsed : null;
  } catch {
    return null;
  }
}

function saveLastSyncResult(result: GoogleDriveSyncResult): void {
  try {
    localStorage.setItem(LAST_SYNC_META_KEY, JSON.stringify(result));
  } catch {}
}

export const GoogleDriveBackupPanel: React.FC<GoogleDriveBackupPanelProps> = ({
  userEmail,
  triggerSaveNotice,
}) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [connectedEmail, setConnectedEmail] = useState<string | null>(null);
  const [hasActiveToken, setHasActiveToken] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<ParsedGoogleWorkspaceAuthError | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const [options, setOptions] = useState<GoogleDriveSyncOptions>({
    syncMasterSheet: true,
    uploadExcelSnapshot: true,
    uploadJsonSnapshot: true,
    syncMediaFiles: true,
  });

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [progress, setProgress] = useState<GoogleDriveSyncProgress | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<GoogleDriveSyncResult | null>(() => loadLastSyncResult());

  useEffect(() => {
    const unsubscribe = initGoogleWorkspaceAuth(
      (user) => {
        setConnectedEmail(user.email || null);
        setHasActiveToken(true);
        setIsCheckingAuth(false);
      },
      (userWithoutToken) => {
        setConnectedEmail(userWithoutToken?.email || null);
        setHasActiveToken(false);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleConnectGoogle = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setSyncError(null);
    try {
      const res = await signInGoogleWorkspace(DEFAULT_BACKUP_DRIVE_EMAIL);
      setConnectedEmail(res.user.email || DEFAULT_BACKUP_DRIVE_EMAIL);
      setHasActiveToken(true);
    } catch (err: any) {
      console.error('[GOOGLE WORKSPACE] Sign-in error:', err);
      setAuthNotice(parseGoogleWorkspaceAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleWorkspace();
    setConnectedEmail(null);
    setHasActiveToken(false);
    setAuthNotice(null);
  };

  const anyOptionSelected =
    options.syncMasterSheet ||
    options.uploadExcelSnapshot ||
    options.uploadJsonSnapshot ||
    options.syncMediaFiles;

  const isRecommendedAccount =
    connectedEmail?.toLowerCase().trim() === DEFAULT_BACKUP_DRIVE_EMAIL.toLowerCase();

  const handleExecuteSync = async () => {
    setShowConfirmModal(false);
    const accessToken = getGoogleWorkspaceAccessToken();
    if (!accessToken || !connectedEmail) {
      setHasActiveToken(false);
      setSyncError('Tu conexión con Google Drive expiró. Volvé a conectar tu cuenta para sincronizar.');
      return;
    }

    setIsSyncing(true);
    setSyncError(null);
    setProgress({
      stage: 'Leyendo base principal',
      detail: 'Recolectando datos de todos los módulos desde la nube...',
      percent: 5,
    });

    try {
      const backupRes = await exportFullSystemBackup(userEmail, (label, idx, total) => {
        const pct = 5 + Math.round((idx / Math.max(total, 1)) * 15);
        setProgress({
          stage: 'Leyendo base principal',
          detail: `Leyendo módulo (${idx}/${total}): ${label}...`,
          percent: pct,
        });
      });

      if (!backupRes.success || !backupRes.backup) {
        setSyncError(backupRes.error || 'No se pudo leer la base principal para sincronizar.');
        return;
      }

      const result = await syncFullBackupToGoogleDrive({
        accessToken,
        connectedEmail,
        backup: backupRes.backup,
        options,
        onProgress: (p) => setProgress(p),
      });

      setLastSync(result);
      saveLastSyncResult(result);
      triggerSaveNotice();
    } catch (err: any) {
      if (err instanceof GoogleWorkspaceAuthExpiredError) {
        clearGoogleWorkspaceToken();
        setHasActiveToken(false);
        setSyncError(err.message);
      } else {
        setSyncError(err?.message || 'Ocurrió un error al sincronizar con Google Drive.');
      }
    } finally {
      setIsSyncing(false);
      setProgress(null);
    }
  };

  return (
    <div className="mt-4 pt-4 border-t-2 border-dashed border-[#DCD4C9] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-800 shrink-0">
            <Cloud className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h5 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                Base Secundaria en Google Drive & Google Sheets
              </h5>
              <span className="px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[10px] font-mono font-bold text-[#4A453F]">
                {DEFAULT_BACKUP_DRIVE_EMAIL}
              </span>
            </div>
            <p className="text-[11px] text-[#6F6860] mt-0.5 leading-relaxed">
              Sincronizá todos los módulos en una Hoja de Cálculo Maestra de Google Sheets, guardá copias históricas en Excel y respaldá todas las fotos y PDFs en carpetas ordenadas dentro de tu Drive.
            </p>
          </div>
        </div>

        {hasActiveToken && connectedEmail && (
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-emerald-50 border border-emerald-300 text-[10px] font-bold text-emerald-900">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span className="truncate max-w-[190px]">{connectedEmail}</span>
            </span>
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={isSyncing}
              title="Desconectar cuenta de Google"
              className="p-1.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-red-50 hover:border-red-300 text-[#6F6860] hover:text-red-700 cursor-pointer disabled:opacity-40"
              aria-label="Desconectar cuenta de Google Drive"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Estado de conexión */}
      {isCheckingAuth ? (
        <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#6F6860] flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>Verificando conexión con Google Drive...</span>
        </div>
      ) : !hasActiveToken ? (
        <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-[#18231C]">
              Conectá tu cuenta de Google para activar el respaldo en Drive y Sheets
            </p>
            <p className="text-[11px] text-[#6F6860] leading-relaxed">
              Al iniciar sesión, elegí la cuenta{' '}
              <strong className="text-[#18231C]">{DEFAULT_BACKUP_DRIVE_EMAIL}</strong>. Solo se crean y actualizan las carpetas y planillas de respaldo de Pampero Gran Mendoza.
            </p>
          </div>

          {/* Botón oficial estilo "Sign in with Google" */}
          <button
            type="button"
            disabled={isSigningIn}
            onClick={handleConnectGoogle}
            className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 bg-white hover:bg-neutral-50 active:bg-neutral-100 text-[#1F1F1F] border border-[#747775] rounded-xs shadow-2xs text-xs font-semibold tracking-wide cursor-pointer transition-colors shrink-0 disabled:opacity-60"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-4 h-4 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
              <path fill="none" d="M0 0h48v48H0z" />
            </svg>
            <span>{isSigningIn ? 'Conectando...' : 'Conectar con Google Drive'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {!isRecommendedAccount && (
            <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-amber-950">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Conectaste con <strong>{connectedEmail}</strong>. Tu cuenta configurada de respaldos es{' '}
                  <strong>{DEFAULT_BACKUP_DRIVE_EMAIL}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={handleConnectGoogle}
                className="px-2.5 py-1 bg-white border border-amber-400 text-amber-950 font-bold uppercase text-[10px] rounded-xs hover:bg-amber-100 cursor-pointer shrink-0"
              >
                Cambiar cuenta
              </button>
            </div>
          )}

          {/* Opciones de sincronización */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="flex items-start gap-2 p-2.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] cursor-pointer hover:border-[#18231C]">
              <input
                type="checkbox"
                checked={options.syncMasterSheet}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, syncMasterSheet: e.target.checked }))
                }
                disabled={isSyncing}
                className="mt-0.5 accent-[#18231C]"
              />
              <span className="text-[11px] leading-snug">
                <strong className="block text-[#18231C]">Hoja Maestra en Google Sheets</strong>
                <span className="text-[#6F6860]">
                  Actualiza todas las pestañas de todos los módulos en un mismo archivo vivo.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 p-2.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] cursor-pointer hover:border-[#18231C]">
              <input
                type="checkbox"
                checked={options.uploadExcelSnapshot}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, uploadExcelSnapshot: e.target.checked }))
                }
                disabled={isSyncing}
                className="mt-0.5 accent-[#18231C]"
              />
              <span className="text-[11px] leading-snug">
                <strong className="block text-[#18231C]">Copia Histórica en Excel (.xlsx)</strong>
                <span className="text-[#6F6860]">
                  Guarda un archivo Excel fechado dentro de Backups_Excel_Historicos.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 p-2.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] cursor-pointer hover:border-[#18231C]">
              <input
                type="checkbox"
                checked={options.syncMediaFiles}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, syncMediaFiles: e.target.checked }))
                }
                disabled={isSyncing}
                className="mt-0.5 accent-[#18231C]"
              />
              <span className="text-[11px] leading-snug">
                <strong className="block text-[#18231C]">Fotos y Archivos PDF (Incremental)</strong>
                <span className="text-[#6F6860]">
                  Sube fotos nuevas de catálogo, tareas, pedidos y logos sin duplicar las ya guardadas.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 p-2.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] cursor-pointer hover:border-[#18231C]">
              <input
                type="checkbox"
                checked={options.uploadJsonSnapshot}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, uploadJsonSnapshot: e.target.checked }))
                }
                disabled={isSyncing}
                className="mt-0.5 accent-[#18231C]"
              />
              <span className="text-[11px] leading-snug">
                <strong className="block text-[#18231C]">Respaldo Restaurable (.json)</strong>
                <span className="text-[#6F6860]">
                  Copia exacta de todas las colecciones para restaurar el sistema ante emergencias.
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isSyncing || !anyOptionSelected}
              onClick={() => {
                setSyncError(null);
                setShowConfirmModal(true);
              }}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50 shadow-xs"
            >
              {isSyncing ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Cloud className="w-4 h-4" />
              )}
              <span>
                {isSyncing ? 'Sincronizando con Drive...' : 'Sincronizar Todo con Google Drive'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Progreso en vivo */}
      {progress && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-950">
            <span className="flex items-center gap-2 min-w-0">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
              <span className="truncate">
                {progress.stage}: {progress.detail}
              </span>
            </span>
            <span className="font-mono text-[11px] shrink-0">{progress.percent}%</span>
          </div>
          <div className="w-full h-2 bg-emerald-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-700 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }}
            />
          </div>
        </div>
      )}

      {authNotice && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xs text-xs text-amber-950 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="font-bold text-[#18231C]">{authNotice.title}</p>
              <p className="text-[11px] leading-relaxed text-amber-950/90">{authNotice.detail}</p>
            </div>
          </div>

          {(authNotice.copyValue || authNotice.actionUrl) && (
            <div className="flex flex-wrap items-center gap-2 pl-6 pt-0.5">
              {authNotice.copyValue && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(authNotice.copyValue!);
                      setCopiedDomain(true);
                      window.setTimeout(() => setCopiedDomain(false), 2200);
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-2.5 py-1.5 bg-white hover:bg-amber-100 border border-amber-400 text-[#18231C] text-[11px] font-bold rounded-xs cursor-pointer transition-colors"
                >
                  {copiedDomain ? '¡Dominio copiado!' : authNotice.copyLabel || 'Copiar'}
                </button>
              )}
              {authNotice.actionUrl && (
                <a
                  href={authNotice.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-bold rounded-xs inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>{authNotice.actionLabel || 'Abrir configuración'}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {syncError && (
        <div className="p-3 bg-red-50 border border-red-300 rounded-xs text-xs font-bold text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{syncError}</span>
        </div>
      )}

      {/* Última sincronización + Accesos directos */}
      {lastSync && (
        <div className="p-3.5 bg-white border border-emerald-300 rounded-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
              <Check className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Última sincronización en Drive:{' '}
                {new Date(lastSync.syncedAt).toLocaleString('es-AR')}
              </span>
            </div>
            <span className="text-[10px] font-mono text-[#6F6860]">{lastSync.connectedEmail}</span>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] text-[#4A453F]">
            {lastSync.sheetsUpdated > 0 && (
              <span className="px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                <strong>{lastSync.sheetsUpdated}</strong> pestañas ({lastSync.totalRowsWritten}{' '}
                filas)
              </span>
            )}
            {lastSync.excelFileName && (
              <span className="px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                Excel: <strong>{lastSync.excelFileName}</strong>
              </span>
            )}
            {lastSync.mediaTotal > 0 && (
              <span className="px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] inline-flex items-center gap-1">
                <ImageIcon className="w-3 h-3 text-[#B9522F]" />
                <strong>{lastSync.mediaUploaded}</strong> fotos nuevas ·{' '}
                <strong>{lastSync.mediaAlreadyExisted}</strong> ya respaldadas
                {lastSync.mediaSkippedCors > 0
                  ? ` · ${lastSync.mediaSkippedCors} con enlace en índice`
                  : ''}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {lastSync.masterSheetUrl && (
              <a
                href={lastSync.masterSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold uppercase tracking-wider rounded-xs inline-flex items-center gap-1.5 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Abrir Hoja Maestra (Google Sheets)</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <a
              href={lastSync.rootFolderUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase tracking-wider rounded-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#B9522F]" />
              <span>Abrir Carpeta en Google Drive</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}

      {/* Modal obligatorio de confirmación antes de escribir/actualizar en Google Drive y Sheets */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar sincronización con Google Drive"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white border-2 border-[#18231C] rounded-xs max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="bg-[#18231C] text-[#F5F2EC] px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[#FDB813]" />
                <h4 className="font-bold text-xs uppercase tracking-wider">
                  Confirmar Sincronización en Google Drive
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                aria-label="Cerrar confirmación"
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-[#18231C]">
              <p className="leading-relaxed">
                Se van a guardar y actualizar archivos en la cuenta de Google Drive{' '}
                <strong>{connectedEmail}</strong> dentro de la carpeta{' '}
                <strong>“Pampero Gran Mendoza - Base Secundaria”</strong>:
              </p>

              <ul className="space-y-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-3 text-[11px]">
                {options.syncMasterSheet && (
                  <li>
                    • <strong>Google Sheets:</strong> Se actualizarán todas las pestañas de la Hoja
                    Maestra con los datos actuales de todos los módulos.
                  </li>
                )}
                {options.uploadExcelSnapshot && (
                  <li>
                    • <strong>Excel (.xlsx):</strong> Se subirá una copia histórica fechada con
                    todas las tablas.
                  </li>
                )}
                {options.uploadJsonSnapshot && (
                  <li>
                    • <strong>Respaldo (.json):</strong> Se subirá un archivo completo restaurable.
                  </li>
                )}
                {options.syncMediaFiles && (
                  <li>
                    • <strong>Fotos y PDFs:</strong> Se subirán a sus subcarpetas únicamente las
                    fotos y archivos nuevos que aún no estén en Drive.
                  </li>
                )}
              </ul>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCD4C9]">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-white text-xs font-bold uppercase text-[#6F6860] rounded-xs cursor-pointer hover:bg-[#FAF8F5]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleExecuteSync}
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider rounded-xs cursor-pointer"
                >
                  Confirmar y Sincronizar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
