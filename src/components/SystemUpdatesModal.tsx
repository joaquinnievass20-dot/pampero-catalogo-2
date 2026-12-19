import React, { useEffect, useMemo, useState } from 'react';
import {
  CURRENT_APP_VERSION,
  CURRENT_RELEASE_DATE,
  PENDING_SYSTEM_RELEASE_DRAFTS,
  SYSTEM_CHANGELOG,
  SystemReleaseDraft,
  SystemReleaseItem,
  SystemReleaseNote,
  formatTodayReleaseDate,
  getPendingReleaseDrafts,
  markSystemUpdateAsSeen,
  mergeSystemReleases,
  suggestNextReleaseVersion,
} from '../utils/systemChangelog';
import {
  deleteCustomSystemUpdate,
  dismissSystemReleaseDraft,
  isMasterAdminSession,
  saveCustomSystemUpdate,
  subscribeToCustomSystemUpdates,
} from '../services/firebase';
import { UserSession } from '../types';
import {
  Calendar,
  CheckCircle2,
  Edit3,
  History,
  Loader2,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

interface SystemUpdatesModalProps {
  open: boolean;
  onClose: () => void;
  userSession?: UserSession | null;
  customReleases?: SystemReleaseNote[];
}

const EMPTY_HIGHLIGHT = (): SystemReleaseItem => ({
  area: '',
  title: '',
  detail: '',
});

export const SystemUpdatesModal: React.FC<SystemUpdatesModalProps> = ({
  open,
  onClose,
  userSession,
  customReleases: externalCustomReleases,
}) => {
  const [internalCustomReleases, setInternalCustomReleases] = useState<SystemReleaseNote[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [versionInput, setVersionInput] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [summaryInput, setSummaryInput] = useState('');
  const [highlightsInput, setHighlightsInput] = useState<SystemReleaseItem[]>([EMPTY_HIGHLIGHT()]);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Pending draft state (exclusivo Joaquín Nievas)
  const [draftVersions, setDraftVersions] = useState<Record<string, string>>({});
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [publishingDraftId, setPublishingDraftId] = useState<string | null>(null);
  const [dismissingDraftId, setDismissingDraftId] = useState<string | null>(null);
  const [confirmDismissDraftId, setConfirmDismissDraftId] = useState<string | null>(null);

  const isJoaquinMaster = isMasterAdminSession(userSession);

  useEffect(() => {
    if (!open || externalCustomReleases !== undefined) return;
    const unsub = subscribeToCustomSystemUpdates((items) => {
      setInternalCustomReleases(items);
    });
    return () => unsub();
  }, [open, externalCustomReleases]);

  const effectiveCustomReleases = externalCustomReleases ?? internalCustomReleases;

  const allReleases = useMemo(
    () => mergeSystemReleases(effectiveCustomReleases, SYSTEM_CHANGELOG),
    [effectiveCustomReleases]
  );

  const pendingDrafts = useMemo(
    () =>
      isJoaquinMaster
        ? getPendingReleaseDrafts(PENDING_SYSTEM_RELEASE_DRAFTS, effectiveCustomReleases)
        : [],
    [isJoaquinMaster, effectiveCustomReleases]
  );

  const latestRelease = allReleases[0];
  const activeVersion = latestRelease?.version || CURRENT_APP_VERSION;
  const activeDate = latestRelease?.date || CURRENT_RELEASE_DATE;

  useEffect(() => {
    if (open && activeVersion) {
      markSystemUpdateAsSeen(activeVersion);
    }
  }, [open, activeVersion]);

  useEffect(() => {
    if (!open) {
      setShowForm(false);
      setEditingId(null);
      setEditingDraftId(null);
      setFormError('');
      setConfirmDeleteId(null);
      setConfirmDismissDraftId(null);
    }
  }, [open]);

  const openCreateForm = () => {
    setEditingId(null);
    setEditingDraftId(null);
    setVersionInput(suggestNextReleaseVersion(allReleases));
    setDateInput(formatTodayReleaseDate());
    setTitleInput('');
    setSummaryInput('');
    setHighlightsInput([EMPTY_HIGHLIGHT()]);
    setFormError('');
    setShowForm(true);
  };

  const openDraftInEditor = (draft: SystemReleaseDraft) => {
    setEditingId(null);
    setEditingDraftId(draft.draftId);
    setVersionInput((draftVersions[draft.draftId] || '').trim());
    setDateInput(draft.date || formatTodayReleaseDate());
    setTitleInput(draft.title);
    setSummaryInput(draft.summary || '');
    setHighlightsInput(
      draft.highlights && draft.highlights.length > 0
        ? draft.highlights.map((h) => ({ ...h }))
        : [EMPTY_HIGHLIGHT()]
    );
    setFormError('');
    setShowForm(true);
  };

  const openEditForm = (release: SystemReleaseNote) => {
    setEditingId(release.id || null);
    setEditingDraftId(release.draftId || null);
    setVersionInput(release.version);
    setDateInput(release.date || formatTodayReleaseDate());
    setTitleInput(release.title);
    setSummaryInput(release.summary || '');
    setHighlightsInput(
      release.highlights && release.highlights.length > 0
        ? release.highlights.map((h) => ({ ...h }))
        : [EMPTY_HIGHLIGHT()]
    );
    setFormError('');
    setShowForm(true);
  };

  const handleUpdateHighlight = (idx: number, field: keyof SystemReleaseItem, value: string) => {
    setHighlightsInput((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const handleAddHighlight = () => {
    setHighlightsInput((prev) => [...prev, EMPTY_HIGHLIGHT()]);
  };

  const handleRemoveHighlight = (idx: number) => {
    setHighlightsInput((prev) =>
      prev.length <= 1 ? [EMPTY_HIGHLIGHT()] : prev.filter((_, i) => i !== idx)
    );
  };

  const handleQuickPublishDraft = async (draft: SystemReleaseDraft) => {
    const chosenVersion = (draftVersions[draft.draftId] || '').trim();
    if (!chosenVersion) {
      setDraftErrors((prev) => ({
        ...prev,
        [draft.draftId]: 'Escribí el número de versión que querés usar antes de publicar.',
      }));
      return;
    }

    setDraftErrors((prev) => ({ ...prev, [draft.draftId]: '' }));
    setPublishingDraftId(draft.draftId);
    try {
      const res = await saveCustomSystemUpdate({
        draftId: draft.draftId,
        version: chosenVersion,
        date: draft.date || formatTodayReleaseDate(),
        title: draft.title,
        summary: draft.summary,
        highlights: draft.highlights,
        createdBy: userSession?.name || 'Joaquín Nievas',
      });

      if (!res.success) {
        setDraftErrors((prev) => ({
          ...prev,
          [draft.draftId]: res.error || 'No se pudo publicar la actualización. Intentá de nuevo.',
        }));
        return;
      }

      markSystemUpdateAsSeen(chosenVersion);
      setDraftVersions((prev) => {
        const next = { ...prev };
        delete next[draft.draftId];
        return next;
      });
      setFeedbackNotice(`Actualización ${chosenVersion} publicada para todas las sucursales.`);
      window.setTimeout(() => setFeedbackNotice(''), 4500);
    } finally {
      setPublishingDraftId(null);
    }
  };

  const handleDismissDraft = async (draftId: string) => {
    setDismissingDraftId(draftId);
    try {
      const res = await dismissSystemReleaseDraft(
        draftId,
        userSession?.name || 'Joaquín Nievas'
      );
      if (res.success) {
        setConfirmDismissDraftId(null);
        setFeedbackNotice('Borrador descartado.');
        window.setTimeout(() => setFeedbackNotice(''), 3500);
      }
    } finally {
      setDismissingDraftId(null);
    }
  };

  const handleSaveManualRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanVersion = versionInput.trim();
    const cleanTitle = titleInput.trim();
    const cleanSummary = summaryInput.trim();
    const cleanDate = dateInput.trim() || formatTodayReleaseDate();
    const validHighlights = highlightsInput
      .map((h) => ({
        area: h.area.trim() || 'Sistema',
        title: h.title.trim(),
        detail: h.detail.trim(),
      }))
      .filter((h) => h.title || h.detail);

    if (!cleanVersion) {
      setFormError('Ingresá el número de versión que querés publicar.');
      return;
    }
    if (!cleanTitle) {
      setFormError('Ingresá un título para la actualización.');
      return;
    }
    if (!cleanSummary && validHighlights.length === 0) {
      setFormError('Agregá un resumen breve o al menos un punto de novedad.');
      return;
    }

    setSaving(true);
    try {
      const res = await saveCustomSystemUpdate({
        id: editingId || undefined,
        draftId: editingDraftId || undefined,
        version: cleanVersion,
        date: cleanDate,
        title: cleanTitle,
        summary: cleanSummary || validHighlights[0]?.detail || cleanTitle,
        highlights: validHighlights,
        createdBy: userSession?.name || userSession?.email || 'Joaquín Nievas',
      });

      if (!res.success) {
        setFormError(res.error || 'No se pudo guardar la actualización. Intentá de nuevo.');
        return;
      }

      markSystemUpdateAsSeen(cleanVersion);
      setShowForm(false);
      setEditingId(null);
      setEditingDraftId(null);
      setFeedbackNotice(
        editingId
          ? `Actualización ${cleanVersion} actualizada correctamente.`
          : `Actualización ${cleanVersion} publicada para todo el equipo.`
      );
      window.setTimeout(() => setFeedbackNotice(''), 4000);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await deleteCustomSystemUpdate(id);
      if (res.success) {
        setConfirmDeleteId(null);
        setFeedbackNotice('Actualización eliminada.');
        window.setTimeout(() => setFeedbackNotice(''), 3500);
      }
    } finally {
      setDeletingId(null);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Novedades del Sistema Pampero"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#18231C] text-[#F5F2EC] px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[10px] font-black uppercase tracking-widest">
                <History className="w-3 h-3" />
                <span>Actualización {activeVersion}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-neutral-300 font-semibold tabular-nums">
                <Calendar className="w-3 h-3 text-[#FDB813]" />
                <span>Publicado: {activeDate}</span>
              </span>
            </div>
            <h2 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider text-white mt-1">
              Novedades del Sistema Pampero
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isJoaquinMaster && (
              <button
                type="button"
                onClick={() => (showForm ? setShowForm(false) : openCreateForm())}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer transition-colors ${
                  showForm
                    ? 'bg-white/15 hover:bg-white/25 text-white'
                    : 'bg-[#FDB813] hover:bg-[#e5a610] text-[#18231C]'
                }`}
              >
                {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{showForm ? 'Cancelar' : 'Cargar Manual'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar novedades"
              className="p-2 rounded-xs bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-colors shrink-0"
              title="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {feedbackNotice && (
            <div className="px-3.5 py-2.5 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{feedbackNotice}</span>
            </div>
          )}

          {/* Pending Drafts Ready for Joaquín Nievas to Number & Publish */}
          {isJoaquinMaster && !showForm && pendingDrafts.length > 0 && (
            <div className="space-y-4">
              {pendingDrafts.map((draft) => {
                const isPublishing = publishingDraftId === draft.draftId;
                const isDismissing = dismissingDraftId === draft.draftId;
                const isConfirmingDismiss = confirmDismissDraftId === draft.draftId;
                const draftErr = draftErrors[draft.draftId];
                const inputId = `pending-draft-version-${draft.draftId}`;

                return (
                  <section
                    key={draft.draftId}
                    aria-label="Novedades listas para numerar y publicar"
                    className="rounded-xs border-2 border-[#FDB813] bg-white shadow-md overflow-hidden"
                  >
                    <div className="px-4 py-3 bg-[#18231C] text-white flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#FDB813] shrink-0" />
                        <span className="text-xs font-black uppercase tracking-wider text-[#FDB813]">
                          Novedades listas para publicar
                        </span>
                        <span className="px-1.5 py-0.5 rounded-xs bg-white/10 text-[10px] font-bold text-neutral-200">
                          Solo visible para Joaquín Nievas
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-neutral-300 tabular-nums">
                        {draft.date}
                      </span>
                    </div>

                    {/* Numbering & Publish Action Bar */}
                    <div className="px-4 py-3 bg-[#FFFBEB] border-b border-[#FDE68A] space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                        <div className="flex-1 min-w-0">
                          <label
                            htmlFor={inputId}
                            className="block text-[10px] font-black uppercase tracking-wider text-[#78350F] mb-1"
                          >
                            Poné el número de versión para que coincida *
                          </label>
                          <input
                            id={inputId}
                            type="text"
                            value={draftVersions[draft.draftId] || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftVersions((prev) => ({ ...prev, [draft.draftId]: val }));
                              if (draftErr) {
                                setDraftErrors((prev) => ({ ...prev, [draft.draftId]: '' }));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleQuickPublishDraft(draft);
                              }
                            }}
                            placeholder="Ej: 7.01, 6.18, 2.5..."
                            className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-[#D97706] rounded-xs text-[#18231C] focus:outline-none focus:ring-2 focus:ring-[#FDB813]/60"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                          <button
                            type="button"
                            disabled={isPublishing}
                            onClick={() => handleQuickPublishDraft(draft)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xs bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider cursor-pointer transition-colors"
                          >
                            {isPublishing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            <span>Publicar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openDraftInEditor(draft)}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xs bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-bold cursor-pointer transition-colors"
                            title="Editar título, fecha o puntos antes de publicar"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                          {isConfirmingDismiss ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isDismissing}
                                onClick={() => handleDismissDraft(draft.draftId)}
                                className="px-2 py-2 rounded-xs bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-black uppercase cursor-pointer"
                              >
                                {isDismissing ? '...' : 'Descartar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDismissDraftId(null)}
                                className="px-2 py-2 rounded-xs bg-[#ECE5DC] text-[#18231C] text-[11px] font-bold cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDismissDraftId(draft.draftId)}
                              aria-label="Descartar borrador de novedades"
                              title="Descartar borrador sin publicar"
                              className="p-2 rounded-xs bg-white hover:bg-rose-50 border border-[#DCD4C9] text-[#6F6860] hover:text-rose-700 cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {draftErr && (
                        <div className="px-2.5 py-1.5 rounded-xs bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold">
                          {draftErr}
                        </div>
                      )}
                    </div>

                    {/* Preview of prepared novedades */}
                    <div className="p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-black uppercase tracking-wide text-[#18231C]">
                          {draft.title}
                        </h3>
                        {draft.summary && (
                          <p className="text-xs text-[#4A453F] mt-1 leading-relaxed">
                            {draft.summary}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2">
                        {draft.highlights.map((item, i) => (
                          <div
                            key={`${draft.draftId}_${i}`}
                            className="p-2.5 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] flex items-start gap-2.5"
                          >
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded-xs bg-white border border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#B9522F]">
                                  {item.area}
                                </span>
                                <span className="text-xs font-bold text-[#18231C]">
                                  {item.title}
                                </span>
                              </div>
                              {item.detail && (
                                <p className="text-xs text-[#6F6860] mt-1 leading-relaxed">
                                  {item.detail}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* Inline Joaquín Manual Release Editor */}
          {isJoaquinMaster && showForm && (
            <form
              onSubmit={handleSaveManualRelease}
              className="rounded-xs border-2 border-[#18231C] bg-white shadow-md overflow-hidden"
            >
              <div className="px-4 py-3 bg-[#18231C] text-white flex items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-[#FDB813]">
                  {editingId
                    ? 'Editar Actualización Publicada'
                    : editingDraftId
                      ? 'Editar y Numerar Novedades antes de Publicar'
                      : 'Publicar Nueva Actualización Manual'}
                </span>
                <span className="text-[10px] text-neutral-300">
                  Se muestra en vivo en el Hub de todas las sucursales
                </span>
              </div>

              <div className="p-4 space-y-3.5">
                {formError && (
                  <div className="px-3 py-2 rounded-xs bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold">
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="sys-upd-version"
                      className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1"
                    >
                      Tu número de versión *
                    </label>
                    <input
                      id="sys-upd-version"
                      type="text"
                      value={versionInput}
                      onChange={(e) => setVersionInput(e.target.value)}
                      placeholder="Ej: 7.01, 6.18..."
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] focus:outline-none focus:border-[#18231C]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sys-upd-date"
                      className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1"
                    >
                      Fecha
                    </label>
                    <input
                      id="sys-upd-date"
                      type="text"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                      placeholder="DD/MM/AAAA"
                      className="w-full px-3 py-2 text-xs font-mono bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] focus:outline-none focus:border-[#18231C]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="sys-upd-title"
                      className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1"
                    >
                      Título de la Actualización *
                    </label>
                    <input
                      id="sys-upd-title"
                      type="text"
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="Ej: Nuevas promos de invierno & ajuste en caja chica"
                      className="w-full px-3 py-2 text-xs font-bold bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] focus:outline-none focus:border-[#18231C]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sys-upd-summary"
                    className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1"
                  >
                    Resumen breve
                  </label>
                  <textarea
                    id="sys-upd-summary"
                    rows={2}
                    value={summaryInput}
                    onChange={(e) => setSummaryInput(e.target.value)}
                    placeholder="Descripción corta que explica los cambios principales para todo el equipo..."
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] focus:outline-none focus:border-[#18231C]"
                  />
                </div>

                {/* Highlights / Bullet Points */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                      Puntos detallados (opcional)
                    </span>
                    <button
                      type="button"
                      onClick={handleAddHighlight}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#18231C] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Agregar punto</span>
                    </button>
                  </div>

                  {highlightsInput.map((h, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Área del punto ${idx + 1}`}
                          value={h.area}
                          onChange={(e) => handleUpdateHighlight(idx, 'area', e.target.value)}
                          placeholder="Módulo (ej: Ventas, Caja, Chat)"
                          className="w-36 sm:w-44 px-2.5 py-1.5 text-xs bg-white border border-[#DCD4C9] rounded-xs text-[#18231C] focus:outline-none focus:border-[#18231C]"
                        />
                        <input
                          type="text"
                          aria-label={`Título del punto ${idx + 1}`}
                          value={h.title}
                          onChange={(e) => handleUpdateHighlight(idx, 'title', e.target.value)}
                          placeholder="Título del cambio"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#DCD4C9] rounded-xs text-[#18231C] focus:outline-none focus:border-[#18231C]"
                        />
                        {highlightsInput.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveHighlight(idx)}
                            aria-label={`Quitar punto ${idx + 1}`}
                            className="p-1.5 text-[#6F6860] hover:text-rose-700 cursor-pointer"
                            title="Quitar punto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        aria-label={`Detalle del punto ${idx + 1}`}
                        value={h.detail}
                        onChange={(e) => handleUpdateHighlight(idx, 'detail', e.target.value)}
                        placeholder="Explicación corta de qué cambió o cómo se usa..."
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCD4C9] rounded-xs text-[#4A453F] focus:outline-none focus:border-[#18231C]"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECE5DC]">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForm(false);
                      setEditingId(null);
                      setEditingDraftId(null);
                      setFormError('');
                    }}
                    className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-[#FAF8F5] text-xs font-bold text-[#4A453F] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xs bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider cursor-pointer transition-colors"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{editingId ? 'Guardar Cambios' : 'Publicar Actualización'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Published Release Timeline */}
          {allReleases.map((release, idx) => {
            const isLatest = idx === 0;
            const releaseKey = release.id || release.version;
            const isConfirmingDelete = Boolean(release.id && confirmDeleteId === release.id);
            return (
              <section
                key={releaseKey}
                className={`rounded-xs border bg-white shadow-2xs overflow-hidden ${
                  isLatest ? 'border-[#18231C]' : 'border-[#DCD4C9]'
                }`}
              >
                <div
                  className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                    isLatest
                      ? 'bg-[#18231C]/5 border-[#DCD4C9]'
                      : 'bg-[#FAF8F5] border-[#ECE5DC]'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[11px] font-mono font-black uppercase tracking-wider ${
                        isLatest
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'bg-[#ECE5DC] text-[#18231C]'
                      }`}
                    >
                      {release.version}
                    </span>
                    {isLatest && (
                      <span className="px-2 py-0.5 rounded-xs bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-black uppercase tracking-wider">
                        Versión Actual
                      </span>
                    )}
                    <h3 className="text-sm font-black uppercase tracking-wide text-[#18231C]">
                      {release.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono font-semibold text-[#6F6860] tabular-nums">
                      {release.date}
                    </span>

                    {isJoaquinMaster && release.isCustom && release.id && (
                      <div className="flex items-center gap-1 pl-2 border-l border-[#DCD4C9]">
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              disabled={deletingId === release.id}
                              onClick={() => handleConfirmDelete(release.id!)}
                              className="px-2 py-0.5 rounded-xs bg-rose-700 hover:bg-rose-800 text-white text-[10px] font-black uppercase cursor-pointer"
                            >
                              {deletingId === release.id ? '...' : 'Borrar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 rounded-xs bg-[#ECE5DC] text-[#18231C] text-[10px] font-bold cursor-pointer"
                            >
                              No
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(release)}
                              aria-label={`Editar actualización ${release.version}`}
                              title="Editar número o texto"
                              className="p-1 rounded-xs text-[#6F6860] hover:text-[#18231C] hover:bg-[#ECE5DC] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(release.id!)}
                              aria-label={`Eliminar actualización ${release.version}`}
                              title="Eliminar actualización"
                              className="p-1 rounded-xs text-[#6F6860] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {release.summary && (
                    <p className="text-xs text-[#4A453F] leading-relaxed">
                      {release.summary}
                    </p>
                  )}

                  {release.highlights && release.highlights.length > 0 && (
                    <div className="grid grid-cols-1 gap-2.5">
                      {release.highlights.map((item, i) => (
                        <div
                          key={`${releaseKey}_${i}`}
                          className="p-3 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] flex items-start gap-2.5"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded-xs bg-white border border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#B9522F]">
                                {item.area}
                              </span>
                              <span className="text-xs font-bold text-[#18231C]">
                                {item.title}
                              </span>
                            </div>
                            {item.detail && (
                              <p className="text-xs text-[#6F6860] mt-1 leading-relaxed">
                                {item.detail}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-[#DCD4C9] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#6F6860] font-medium">
            Pampero Gran Mendoza · Versión activa <strong className="text-[#18231C]">{activeVersion}</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xs bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider cursor-pointer transition-colors"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};

