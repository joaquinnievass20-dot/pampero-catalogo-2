import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_RESETTABLE_DATASETS,
  exportFullSystemBackup,
  fetchModuleResetCounts,
  isMasterAdminSession,
  purgeSelectedModuleDatasets,
  RESETTABLE_MODULE_GROUPS,
  ResettableModuleGroup,
} from '../../services/firebase';
import { UserSession } from '../../types';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  BookUser,
  Briefcase,
  Check,
  CheckSquare,
  CreditCard,
  Database,
  Download,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Tag,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';

interface AdminDataResetTabProps {
  userSession?: UserSession | null;
  triggerSaveNotice: () => void;
}

const MODULE_ICONS: Record<
  ResettableModuleGroup['id'],
  React.ComponentType<{ className?: string }>
> = {
  crm: Briefcase,
  sales: BarChart3,
  costs: Wallet,
  finance: CreditCard,
  accounting: BookOpen,
  pricing: Tag,
  rrhh: Users,
  contacts: BookUser,
  system: MessageSquare,
};

export const AdminDataResetTab: React.FC<AdminDataResetTabProps> = ({
  userSession,
  triggerSaveNotice,
}) => {
  const isOwner = isMasterAdminSession(userSession);

  const [counts, setCounts] = useState<Record<string, number>>({});
  const [isLoadingCounts, setIsLoadingCounts] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal & Execution state
  const [confirmModalIds, setConfirmModalIds] = useState<string[] | null>(null);
  const [confirmWord, setConfirmWord] = useState('');
  const [isPurging, setIsPurging] = useState(false);
  const [purgeProgress, setPurgeProgress] = useState<string | null>(null);

  // Backup shortcut state
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupProgress, setBackupProgress] = useState<string | null>(null);

  // Feedback banners
  const [resultBanner, setResultBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadCounts = useCallback(async () => {
    if (!isOwner) return;
    setIsLoadingCounts(true);
    try {
      const res = await fetchModuleResetCounts(userSession);
      if (res.success) {
        setCounts(res.counts);
      } else if (res.error) {
        setResultBanner({ type: 'error', message: res.error });
      }
    } finally {
      setIsLoadingCounts(false);
    }
  }, [isOwner, userSession]);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleDataset = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleModule = (group: ResettableModuleGroup) => {
    const groupIds = group.datasets.map((d) => d.id);
    const allChecked = groupIds.every((id) => selectedSet.has(id));
    if (allChecked) {
      setSelectedIds((prev) => prev.filter((id) => !groupIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...groupIds])));
    }
  };

  const handleSelectOperationalOnly = () => {
    const opIds = ALL_RESETTABLE_DATASETS.filter((d) => !d.isBaseOrCatalog).map((d) => d.id);
    setSelectedIds(opIds);
  };

  const handleSelectAll = () => {
    setSelectedIds(ALL_RESETTABLE_DATASETS.map((d) => d.id));
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
  };

  const totalSelectedDocs = useMemo(
    () => selectedIds.reduce((sum, id) => sum + (counts[id] || 0), 0),
    [selectedIds, counts]
  );

  const totalSystemDocs = useMemo(
    () => ALL_RESETTABLE_DATASETS.reduce((sum, d) => sum + (counts[d.id] || 0), 0),
    [counts]
  );

  const confirmModalDatasets = useMemo(() => {
    if (!confirmModalIds) return [];
    const set = new Set(confirmModalIds);
    return ALL_RESETTABLE_DATASETS.filter((d) => set.has(d.id));
  }, [confirmModalIds]);

  const confirmModalDocCount = useMemo(
    () => confirmModalDatasets.reduce((sum, d) => sum + (counts[d.id] || 0), 0),
    [confirmModalDatasets, counts]
  );

  const handleDownloadQuickBackup = async () => {
    if (!isOwner || isBackingUp) return;
    setIsBackingUp(true);
    setBackupProgress('Generando copia de seguridad completa...');
    setResultBanner(null);
    try {
      const res = await exportFullSystemBackup(userSession?.email, (label, idx, total) => {
        setBackupProgress(`Respaldando (${idx}/${total}): ${label}...`);
      });
      if (!res.success || !res.backup) {
        setResultBanner({
          type: 'error',
          message: res.error || 'No se pudo generar la copia de seguridad.',
        });
        return;
      }
      const now = new Date();
      const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate()
      ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const blob = new Blob([JSON.stringify(res.backup, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pampero_backup_pre_reinicio_${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setResultBanner({
        type: 'success',
        message: `Copia de seguridad descargada (${res.backup.totalDocuments} registros protegidos). Ya podés reiniciar los módulos elegidos con tranquilidad.`,
      });
    } finally {
      setIsBackingUp(false);
      setBackupProgress(null);
    }
  };

  const handleConfirmPurge = async () => {
    if (!isOwner || !confirmModalIds || confirmModalIds.length === 0) return;
    if (confirmWord.trim().toUpperCase() !== 'BORRAR') return;

    setIsPurging(true);
    setResultBanner(null);
    setPurgeProgress('Iniciando borrado en Cloud Firestore...');
    try {
      const res = await purgeSelectedModuleDatasets(
        userSession,
        confirmModalIds,
        (label, step, total) => {
          setPurgeProgress(`Vaciando (${step}/${total}): ${label}...`);
        }
      );

      setConfirmModalIds(null);
      setConfirmWord('');
      setSelectedIds((prev) => prev.filter((id) => !confirmModalIds.includes(id)));

      if (res.success) {
        setResultBanner({
          type: 'success',
          message: `Reinicio completado: se eliminaron ${res.deletedDocuments.toLocaleString('es-AR')} registros de la nube y la memoria local en ${confirmModalIds.length} bloque(s).`,
        });
        triggerSaveNotice();
      } else {
        setResultBanner({
          type: 'error',
          message: `Se eliminaron ${res.deletedDocuments} registros, pero hubo errores: ${res.errors.join(' · ')}`,
        });
      }

      await loadCounts();
    } finally {
      setIsPurging(false);
      setPurgeProgress(null);
    }
  };

  if (!isOwner) {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white border border-rose-200 rounded-xs p-6 text-center space-y-2 shadow-2xs">
        <Lock className="w-8 h-8 text-rose-600 mx-auto" />
        <h3 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
          Acceso Exclusivo del Propietario
        </h3>
        <p className="text-xs text-[#6F6860]">
          Esta herramienta solo está disponible para la cuenta maestra del propietario.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-24">
      {/* Banner Exclusivo Propietario */}
      <div className="bg-white border-2 border-[#18231C] rounded-xs p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#DCD4C9] pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display font-bold text-base uppercase tracking-wider text-[#18231C]">
                  Reiniciar Datos por Módulo (Arrancar de Cero)
                </h2>
                <span className="px-2 py-0.5 bg-[#18231C] text-[#FDB813] text-[10px] font-black uppercase tracking-wider rounded-xs inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Solo vos ({userSession?.email})
                </span>
              </div>
              <p className="text-xs text-[#5C534A] mt-1 leading-relaxed">
                Seleccioná exactamente qué módulos o tablas querés dejar en cero para que el equipo empiece a cargar datos reales. Ningún empleado ni otro usuario puede ver esta sección.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={isLoadingCounts || isPurging}
              onClick={loadCounts}
              className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCounts ? 'animate-spin' : ''}`} />
              <span>Actualizar conteos</span>
            </button>
            <button
              type="button"
              disabled={isBackingUp || isPurging}
              onClick={handleDownloadQuickBackup}
              className="px-3.5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isBackingUp ? 'Respaldando...' : 'Backup (.json) primero'}</span>
            </button>
          </div>
        </div>

        {/* Qué está SIEMPRE protegido */}
        <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xs flex items-start gap-2.5 text-xs text-emerald-950">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div className="leading-snug">
            <strong>Siempre protegido (no se borra desde acá):</strong> tu cuenta maestra, las cuentas y contraseñas de empleados, los productos del Catálogo online, sucursales, diseño/colores/textos del sitio, columnas Kanban y horarios configurados de RRHH.
          </div>
        </div>

        {/* Barra de selección rápida */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectOperationalOnly}
              className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-xs text-[11px] font-black uppercase tracking-wide cursor-pointer"
            >
              Seleccionar solo datos operativos (Recomendado)
            </button>
            <button
              type="button"
              onClick={handleSelectAll}
              className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-[11px] font-bold uppercase cursor-pointer"
            >
              Seleccionar todo
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="px-3 py-1.5 bg-white hover:bg-neutral-50 border border-[#DCD4C9] text-[#6F6860] rounded-xs text-[11px] font-bold uppercase cursor-pointer"
              >
                Limpiar selección
              </button>
            )}
          </div>

          <span className="text-[11px] font-bold text-[#6F6860] tabular-nums">
            Total actual en estos módulos:{' '}
            <strong className="text-[#18231C]">{totalSystemDocs.toLocaleString('es-AR')} registros</strong>
          </span>
        </div>
      </div>

      {/* Feedback de progreso o resultado */}
      {(backupProgress || purgeProgress) && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xs text-xs font-bold text-amber-950 flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-amber-700 shrink-0" />
          <span>{purgeProgress || backupProgress}</span>
        </div>
      )}

      {resultBanner && (
        <div
          className={`p-3.5 rounded-xs border text-xs font-bold flex items-center justify-between gap-2 ${
            resultBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {resultBanner.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{resultBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setResultBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Grilla de Módulos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {RESETTABLE_MODULE_GROUPS.map((group) => {
          const Icon = MODULE_ICONS[group.id] || Database;
          const groupIds = group.datasets.map((d) => d.id);
          const selectedInGroup = groupIds.filter((id) => selectedSet.has(id)).length;
          const allSelected = selectedInGroup === groupIds.length;
          const groupDocTotal = group.datasets.reduce((s, d) => s + (counts[d.id] || 0), 0);

          return (
            <div
              key={group.id}
              className={`bg-white rounded-xs border shadow-2xs overflow-hidden flex flex-col transition-colors ${
                selectedInGroup > 0 ? 'border-rose-400' : 'border-[#DCD4C9]'
              }`}
            >
              {/* Header del módulo */}
              <div className="px-4 py-3 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => toggleModule(group)}
                  className="flex items-start gap-2.5 text-left cursor-pointer group min-w-0 flex-1"
                >
                  <span className="mt-0.5 text-[#18231C] shrink-0">
                    {allSelected ? (
                      <CheckSquare className="w-4 h-4 text-rose-600" />
                    ) : (
                      <Square className="w-4 h-4 text-[#8C827A] group-hover:text-[#18231C]" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Icon className="w-3.5 h-3.5 text-[#B9522F] shrink-0" />
                      <h3 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
                        {group.title}
                      </h3>
                      <span className="px-1.5 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-[10px] font-mono font-bold text-[#4A453F] tabular-nums">
                        {groupDocTotal.toLocaleString('es-AR')} reg.
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6F6860] mt-0.5 leading-snug">
                      {group.subtitle}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isPurging || groupDocTotal === 0}
                  onClick={() => {
                    const operationalInGroup = group.datasets
                      .filter((d) => !d.isBaseOrCatalog)
                      .map((d) => d.id);
                    setConfirmWord('');
                    setConfirmModalIds(
                      operationalInGroup.length > 0 ? operationalInGroup : groupIds
                    );
                  }}
                  className="px-2 py-1 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 rounded-xs text-[10px] font-bold uppercase shrink-0 cursor-pointer disabled:opacity-40"
                  title="Vaciar solo este módulo"
                >
                  Vaciar
                </button>
              </div>

              {/* Lista de sub-tablas seleccionables */}
              <div className="divide-y divide-[#ECE5DC] flex-1">
                {group.datasets.map((ds) => {
                  const isChecked = selectedSet.has(ds.id);
                  const docCount = counts[ds.id] || 0;
                  return (
                    <label
                      key={ds.id}
                      className={`px-4 py-2.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                        isChecked ? 'bg-rose-50/60' : 'hover:bg-[#FAF8F5]/80'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleDataset(ds.id)}
                          className="mt-0.5 w-4 h-4 accent-rose-600 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-[#18231C] leading-snug">
                              {ds.label}
                            </span>
                            {ds.isBaseOrCatalog && (
                              <span className="px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 rounded-xs text-[9px] font-black uppercase">
                                Base / Maestro
                              </span>
                            )}
                          </div>
                          <span className="block text-[11px] text-[#6F6860] leading-snug mt-0.5">
                            {ds.description}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`font-mono text-[11px] font-bold tabular-nums shrink-0 px-1.5 py-0.5 rounded-xs ${
                          docCount > 0
                            ? 'bg-[#FAF8F5] text-[#18231C] border border-[#DCD4C9]'
                            : 'text-[#A69E94]'
                        }`}
                      >
                        {isLoadingCounts ? '...' : docCount.toLocaleString('es-AR')}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Barra fija inferior de acción */}
      <div className="sticky bottom-3 z-20 bg-[#18231C] text-white border-2 border-[#FDB813] rounded-xs px-4 py-3 shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs">
          {selectedIds.length === 0 ? (
            <span className="text-[#DCD4C9]">
              Tildá los módulos o tablas que querés reiniciar a cero.
            </span>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              <ShieldAlert className="w-4 h-4 text-[#FDB813] shrink-0" />
              <span>
                Seleccionados: <strong className="text-[#FDB813]">{selectedIds.length} bloque(s)</strong>{' '}
                ·{' '}
                <strong className="font-mono">
                  {totalSelectedDocs.toLocaleString('es-AR')} registros
                </strong>{' '}
                a eliminar
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={selectedIds.length === 0 || isPurging}
          onClick={() => {
            setConfirmWord('');
            setConfirmModalIds([...selectedIds]);
          }}
          className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-xs text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Trash2 className="w-4 h-4" />
          <span>Borrar Datos Seleccionados</span>
        </button>
      </div>

      {/* Modal de Doble Confirmación */}
      {confirmModalIds && confirmModalIds.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white border-2 border-rose-600 rounded-xs max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-rose-700 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-[#FDB813]" />
                <h4 className="font-bold text-xs uppercase tracking-wider">
                  Confirmar Borrado Definitivo de Módulos
                </h4>
              </div>
              <button
                type="button"
                disabled={isPurging}
                onClick={() => setConfirmModalIds(null)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xs text-rose-950 space-y-1">
                <p className="font-bold">
                  Esta acción elimina los registros seleccionados de Cloud Firestore para todos los dispositivos y sucursales.
                </p>
                <p className="text-[11px]">
                  Total a eliminar:{' '}
                  <strong className="font-mono">
                    {confirmModalDocCount.toLocaleString('es-AR')} registros
                  </strong>{' '}
                  en <strong>{confirmModalDatasets.length} bloque(s)</strong>.
                </p>
              </div>

              {/* Resumen exacto de lo que se borra */}
              <div className="border border-[#DCD4C9] rounded-xs overflow-hidden">
                <div className="bg-[#FAF8F5] px-3 py-2 text-[10px] font-black uppercase tracking-wider text-[#18231C] border-b border-[#DCD4C9]">
                  Bloques seleccionados para dejar en cero
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-[#ECE5DC]">
                  {confirmModalDatasets.map((ds) => (
                    <div
                      key={ds.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-[#18231C]">{ds.label}</span>
                      <span className="font-mono font-bold text-rose-700 tabular-nums shrink-0">
                        {(counts[ds.id] || 0).toLocaleString('es-AR')} reg.
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Botón de backup rápido dentro del modal */}
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xs flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-amber-950 font-medium">
                  ¿Querés guardar un respaldo por las dudas antes de borrar?
                </span>
                <button
                  type="button"
                  disabled={isBackingUp || isPurging}
                  onClick={handleDownloadQuickBackup}
                  className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3 h-3" />
                  <span>{isBackingUp ? 'Descargando...' : 'Descargar Backup (.json)'}</span>
                </button>
              </div>

              {/* Palabra clave de confirmación */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase text-[#18231C]">
                  Escribí{' '}
                  <code className="bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded font-black">
                    BORRAR
                  </code>{' '}
                  para confirmar:
                </label>
                <input
                  type="text"
                  value={confirmWord}
                  onChange={(e) => setConfirmWord(e.target.value.toUpperCase())}
                  placeholder="BORRAR"
                  disabled={isPurging}
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold uppercase outline-none focus:border-rose-600"
                />
              </div>

              {purgeProgress && (
                <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xs text-[11px] font-bold text-amber-950 flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{purgeProgress}</span>
                </div>
              )}

              <div className="pt-2 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isPurging}
                  onClick={() => setConfirmModalIds(null)}
                  className="px-4 py-2 bg-white border border-[#DCD4C9] text-xs font-bold uppercase text-[#6F6860] rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isPurging || confirmWord.trim().toUpperCase() !== 'BORRAR'}
                  onClick={handleConfirmPurge}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider rounded-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isPurging ? 'Borrando...' : 'Confirmar y Dejar en Cero'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
