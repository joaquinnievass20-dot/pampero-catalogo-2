import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchLocation,
  CRMTaskImportance,
  CRMTaskTag,
  CRMTaskTemplate,
  UserSession,
} from '../../types';
import {
  DEFAULT_TASK_TAGS,
  DEFAULT_TASK_TEMPLATES,
  saveCRMTask,
  subscribeToCRMTaskConfig,
} from '../../services/firebase';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { buildQuickTaskRecord } from '../../utils/visualEditorRules';
import { useVisualEditor } from './VisualEditorContext';
import {
  Calendar,
  CheckCircle2,
  ListPlus,
  Loader2,
  MapPin,
  Sparkles,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';

interface GlobalQuickTaskModalProps {
  userSession: UserSession | null;
  branches: BranchLocation[];
  onGoToTasks?: () => void;
}

const IMPORTANCE_OPTIONS: Array<{ value: CRMTaskImportance; label: string; cls: string }> = [
  { value: 'baja', label: 'Baja', cls: 'bg-[#FAF8F5] text-[#5C534A] border-[#DCD4C9]' },
  { value: 'media', label: 'Media', cls: 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]' },
  { value: 'alta', label: 'Alta', cls: 'bg-amber-50 text-amber-900 border-amber-300' },
  { value: 'urgente', label: 'Urgente', cls: 'bg-rose-50 text-rose-900 border-rose-300' },
];

export const GlobalQuickTaskModal: React.FC<GlobalQuickTaskModalProps> = ({
  userSession,
  branches,
  onGoToTasks,
}) => {
  const { quickTaskOpen, quickTaskContext, closeQuickTask } = useVisualEditor();
  const { employees, activeOperator, staffAccounts } = useIndividualCollaborators();

  const [templates, setTemplates] = useState<CRMTaskTemplate[]>(DEFAULT_TASK_TEMPLATES);
  const [availableTags, setAvailableTags] = useState<CRMTaskTag[]>(DEFAULT_TASK_TAGS);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [branch, setBranch] = useState('');
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [importance, setImportance] = useState<CRMTaskImportance>('media');
  const [dueDate, setDueDate] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const branchNames = useMemo(() => {
    const base = branches.map((b) => b.name).filter(Boolean);
    return base.length > 0
      ? base
      : ['Pampero Maipú', 'Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo'];
  }, [branches]);

  useEffect(() => {
    if (!quickTaskOpen) return;
    const unsub = subscribeToCRMTaskConfig((cfg) => {
      if (cfg.templates && cfg.templates.length > 0) setTemplates(cfg.templates);
      if (cfg.tags && cfg.tags.length > 0) setAvailableTags(cfg.tags);
    });
    return () => unsub();
  }, [quickTaskOpen]);

  // Pre-seleccionar sucursal del usuario al abrir
  useEffect(() => {
    if (!quickTaskOpen) return;
    setErrorMsg('');
    const defaultBranch =
      userSession?.assignedBranch ||
      branchNames[0] ||
      'Pampero Maipú';
    setBranch((prev) => prev || defaultBranch);
  }, [quickTaskOpen, userSession?.assignedBranch, branchNames]);

  // Cerrar con Escape
  useEffect(() => {
    if (!quickTaskOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) closeQuickTask();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickTaskOpen, isSaving, closeQuickTask]);

  const currentActorName = useMemo(() => {
    if (!userSession) return '';
    const resolved = resolveActorDisplayName(userSession, activeOperator, employees).trim();
    if (resolved && resolved.toLowerCase() !== 'usuario') return resolved;
    return (userSession.name || userSession.email || '').trim();
  }, [userSession, activeOperator, employees]);

  const assigneeOptions = useMemo(() => {
    const seenKeys = new Set<string>();
    const list: string[] = [];
    const normKey = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const addName = (raw?: string | null) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = normKey(clean);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      list.push(clean);
    };

    // Siempre incluir al usuario actual primero para poder auto-asignarse con un clic
    if (currentActorName) addName(currentActorName);

    const others: string[] = [];
    const addOther = (raw?: string | null) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = normKey(clean);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      others.push(clean);
    };

    staffAccounts.forEach((acc) => addOther(acc.name));
    employees
      .filter((e) => e.active !== false)
      .forEach((e) => addOther(e.name));

    others.sort((a, b) => a.localeCompare(b));
    return [...list, ...others];
  }, [currentActorName, staffAccounts, employees]);

  const handleApplyTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setTitle(tpl.title);
    if (tpl.description) setDescription(tpl.description);
    if (tpl.defaultImportance) setImportance(tpl.defaultImportance);
    if (tpl.defaultTags && tpl.defaultTags.length > 0) setSelectedTags(tpl.defaultTags);
    if (tpl.defaultBranch) setBranch(tpl.defaultBranch);
  };

  const toggleAssignee = (name: string) => {
    setSelectedAssignees((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const toggleTag = (tagLabel: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagLabel) ? prev.filter((t) => t !== tagLabel) : [...prev, tagLabel]
    );
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setSelectedAssignees([]);
    setImportance('media');
    setDueDate('');
    setSelectedTags([]);
    setSelectedTemplateId('');
    setErrorMsg('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Escribí un título breve para la tarea.');
      return;
    }
    if (!userSession) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para crear esta tarea rápida.'
    );
    if (!auth.ok) return;

    const actor =
      auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsSaving(true);
    setErrorMsg('');
    try {
      const task = buildQuickTaskRecord({
        title: title.trim(),
        description,
        branch: branch || branchNames[0] || 'Pampero Maipú',
        assignees: selectedAssignees.length > 0 ? selectedAssignees : [actor],
        importance,
        dueDate: dueDate || undefined,
        tags: selectedTags,
        templateId: selectedTemplateId || undefined,
        createdBy: actor,
        createdByEmail: userSession.email,
        originModule: quickTaskContext || undefined,
      });

      const res = await saveCRMTask(task);
      if (!res.success) {
        setErrorMsg(res.error || 'No se pudo guardar la tarea. Reintentá.');
        return;
      }

      const savedTitle = task.title;
      resetForm();
      closeQuickTask();
      setToastMsg(`Tarea "${savedTitle}" creada en Gestión.`);
      window.setTimeout(() => setToastMsg(null), 5000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error inesperado al crear la tarea.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      {quickTaskOpen && (
        <div
          className="fixed inset-0 z-[155] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !isSaving && closeQuickTask()}
        >
          <div
            className="bg-white border-2 border-[#18231C] rounded-xs shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#18231C] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ListPlus className="w-4 h-4 text-[#FDB813] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-black uppercase tracking-wider text-[#FDB813] truncate">
                    Nueva Tarea Rápida
                  </div>
                  {quickTaskContext && (
                    <div className="text-[10px] text-white/70 truncate">
                      Se guarda directo en Gestión sin salir de {quickTaskContext}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={closeQuickTask}
                aria-label="Cerrar ventana de tarea rápida"
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-4 space-y-3.5 overflow-y-auto text-xs">
              {errorMsg && (
                <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-xs text-[11px] font-bold">
                  {errorMsg}
                </div>
              )}

              {/* Plantilla opcional */}
              {templates.length > 0 && (
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-wider text-[#5C534A] flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-[#D97706]" />
                    <span>Plantilla preestablecida (opcional)</span>
                  </label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => handleApplyTemplate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                  >
                    <option value="">— Escribir tarea libre —</option>
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Título */}
              <div className="space-y-1">
                <label className="text-[11px] font-black text-[#18231C]">
                  Título de la tarea *
                </label>
                <input
                  type="text"
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej: Controlar pedido de Botín Ombú en Maipú"
                  className="w-full px-3 py-2 text-xs font-medium border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              {/* Local + Fecha límite */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-[#5C534A] flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    <span>Local</span>
                  </label>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                  >
                    {branchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-[#5C534A] flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <span>Fecha límite</span>
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              {/* Prioridad en fila completa de 4 columnas iguales (sin desbordes) */}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase text-[#5C534A]">
                  Prioridad
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {IMPORTANCE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setImportance(opt.value)}
                      className={`w-full py-1.5 px-2 text-[11px] font-black uppercase tracking-wide rounded-xs border text-center whitespace-nowrap cursor-pointer transition-colors ${
                        importance === opt.value
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : opt.cls
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Responsables */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] font-black uppercase text-[#5C534A] flex items-center gap-1">
                    <UserCheck className="w-3 h-3" />
                    <span>
                      Responsables ({selectedAssignees.length > 0 ? selectedAssignees.length : 'vos por defecto'})
                    </span>
                  </label>
                  {currentActorName && !selectedAssignees.includes(currentActorName) && (
                    <button
                      type="button"
                      onClick={() => toggleAssignee(currentActorName)}
                      className="text-[10px] font-black uppercase text-[#B9522F] hover:text-[#18231C] underline cursor-pointer"
                    >
                      + Asignarme a mí
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  {assigneeOptions.length === 0 ? (
                    <span className="text-[11px] text-[#78716C]">
                      Se asignará automáticamente a tu usuario.
                    </span>
                  ) : (
                    assigneeOptions.map((name) => {
                      const active = selectedAssignees.includes(name);
                      const isSelf =
                        Boolean(currentActorName) &&
                        name.toLowerCase() === currentActorName.toLowerCase();
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => toggleAssignee(name)}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-xs border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                              : 'bg-white text-[#18231C] border-[#DCD4C9] hover:border-[#18231C]'
                          }`}
                        >
                          {isSelf ? `${name} (Yo)` : name}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Etiquetas */}
              {availableTags.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-[#5C534A] flex items-center gap-1">
                    <Tag className="w-3 h-3" />
                    <span>Etiquetas</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {availableTags
                      .filter((t) => Boolean(String(t.name || '').trim()))
                      .map((t) => {
                        const tagLabel = String(t.name || '').trim();
                        const active = selectedTags.includes(tagLabel);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => toggleTag(tagLabel)}
                            className={`px-2.5 py-1 text-[10px] font-bold rounded-xs border cursor-pointer transition-colors flex items-center gap-1.5 ${
                              active
                                ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                                : 'bg-white text-[#5C534A] border-[#DCD4C9] hover:border-[#18231C]'
                            }`}
                          >
                            {t.color && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: t.color }}
                              />
                            )}
                            <span>{tagLabel}</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Nota / Detalle */}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase text-[#5C534A]">
                  Detalle / Indicaciones (opcional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Anotá qué hace falta resolver..."
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              <div className="pt-2.5 border-t border-[#ECE5DC] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={closeQuickTask}
                  className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-bold rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border-2 border-[#18231C] text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Guardar Tarea</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast confirmatorio no intrusivo */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-[165] bg-[#18231C] text-white border-2 border-[#FDB813] rounded-xs shadow-2xl px-4 py-2.5 flex items-center gap-3 text-xs">
          <CheckCircle2 className="w-4 h-4 text-[#FDB813] shrink-0" />
          <span className="font-bold">{toastMsg}</span>
          {onGoToTasks && (
            <button
              type="button"
              onClick={() => {
                setToastMsg(null);
                onGoToTasks();
              }}
              className="px-2.5 py-1 bg-[#FDB813] text-[#18231C] rounded-xs text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
            >
              Ver en Tareas
            </button>
          )}
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            aria-label="Cerrar notificación"
            className="text-white/60 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};
