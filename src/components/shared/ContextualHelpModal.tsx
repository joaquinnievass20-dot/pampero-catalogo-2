import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Edit3,
  HelpCircle,
  Lightbulb,
  Link2,
  MousePointerClick,
  Play,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import {
  HelpGuideEntry,
  HelpNavPermissions,
  HelpNavigationTarget,
  canNavigateToHelpTarget,
} from '../../utils/contextualHelpCatalog';

interface ContextualHelpModalProps {
  guide: HelpGuideEntry;
  moduleSubGuides: HelpGuideEntry[];
  isAdmin: boolean;
  customNote: string;
  navPermissions: HelpNavPermissions;
  onSelectSubGuide: (guide: HelpGuideEntry) => void;
  onSaveCustomNote: (note: string) => Promise<{ success: boolean; error?: string }>;
  onNavigate: (target: HelpNavigationTarget) => void;
  onStartSpotlight: () => void;
  onClose: () => void;
}

type HelpModalTab = 'flow' | 'buttons' | 'connections';

export const ContextualHelpModal: React.FC<ContextualHelpModalProps> = ({
  guide,
  moduleSubGuides,
  isAdmin,
  customNote,
  navPermissions,
  onSelectSubGuide,
  onSaveCustomNote,
  onNavigate,
  onStartSpotlight,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<HelpModalTab>('flow');
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(customNote);
  const [savingNote, setSavingNote] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    setNoteDraft(customNote);
    setIsEditingNote(false);
    setSavedFeedback(false);
  }, [guide.id, customNote]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const incomingConnections = guide.connections.filter((c) => c.direction === 'in');
  const outgoingConnections = guide.connections.filter((c) => c.direction === 'out');

  const handleSaveNote = async () => {
    setSavingNote(true);
    try {
      await onSaveCustomNote(noteDraft.trim());
      setIsEditingNote(false);
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 3000);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[185] bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Tutorial rápido: ${guide.moduleLabel}`}
    >
      <div
        className="bg-white border-2 border-[#18231C] rounded-xs shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Pampero oscuro */}
        <div className="bg-[#18231C] text-white px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xs bg-[#FDB813] text-[#18231C] flex items-center justify-center shrink-0 mt-0.5">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-[0.18em] text-[#FDB813] flex items-center gap-1.5 flex-wrap">
                <span>Tutorial Rápido</span>
                <span className="opacity-50">·</span>
                <span>{guide.moduleLabel}</span>
              </div>
              <h2 className="font-display font-bold text-base sm:text-lg uppercase tracking-wide text-white leading-tight truncate mt-0.5">
                {guide.screenTitle}
              </h2>
              <p className="text-[11px] text-white/75 mt-0.5 leading-snug">
                {guide.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar tutorial"
            className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xs cursor-pointer transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selector rápido de sub-pantallas si el módulo tiene varias guías (ej. las 8 de Ventas) */}
        {moduleSubGuides.length > 1 && (
          <div className="bg-[#FAF8F5] border-b border-[#DCD4C9] px-4 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] shrink-0 mr-1">
              Pantallas:
            </span>
            {moduleSubGuides.map((sg) => {
              const active = sg.id === guide.id;
              return (
                <button
                  key={sg.id}
                  type="button"
                  onClick={() => onSelectSubGuide(sg)}
                  className={`px-2.5 py-1 rounded-xs text-[11px] font-bold whitespace-nowrap border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:border-[#18231C]'
                  }`}
                >
                  {sg.screenTitle}
                </button>
              );
            })}
          </div>
        )}

        {/* 3 Pestañas principales del Tutorial */}
        <div className="grid grid-cols-3 border-b border-[#DCD4C9] bg-white shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('flow')}
            className={`px-3 py-2.5 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
              activeTab === 'flow'
                ? 'border-[#18231C] text-[#18231C] bg-[#FAF8F5]'
                : 'border-transparent text-[#6F6860] hover:text-[#18231C] hover:bg-[#FAF8F5]/50'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">1. ¿Cómo funciona?</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('buttons')}
            className={`px-3 py-2.5 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
              activeTab === 'buttons'
                ? 'border-[#18231C] text-[#18231C] bg-[#FAF8F5]'
                : 'border-transparent text-[#6F6860] hover:text-[#18231C] hover:bg-[#FAF8F5]/50'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">2. Botón por botón ({guide.buttons.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('connections')}
            className={`px-3 py-2.5 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
              activeTab === 'connections'
                ? 'border-[#18231C] text-[#18231C] bg-[#FAF8F5]'
                : 'border-transparent text-[#6F6860] hover:text-[#18231C] hover:bg-[#FAF8F5]/50'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">3. Conexiones ({guide.connections.length})</span>
          </button>
        </div>

        {/* Cuerpo scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#FAF8F5]/60">
          {/* TAB 1: ¿CÓMO FUNCIONA? */}
          {activeTab === 'flow' && (
            <>
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-3.5">
                <p className="text-xs sm:text-[13px] text-[#18231C] leading-relaxed font-medium">
                  {guide.summary}
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-[11px] font-black uppercase tracking-wider text-[#5C534A]">
                  Paso a paso en esta pantalla
                </h3>
                <div className="space-y-2">
                  {guide.flowSteps.map((step) => (
                    <div
                      key={step.stepNumber}
                      className="bg-white border border-[#DCD4C9] rounded-xs p-3 flex items-start gap-3"
                    >
                      <div className="w-6 h-6 rounded-xs bg-[#18231C] text-[#FDB813] text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                        {step.stepNumber}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-[#18231C]">
                          {step.title}
                        </div>
                        <p className="text-xs text-[#5C534A] mt-0.5 leading-relaxed">
                          {step.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {guide.tips.length > 0 && (
                <div className="bg-amber-50/90 border border-amber-300 rounded-xs p-3.5 space-y-1.5">
                  <div className="text-[11px] font-black uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-700" />
                    <span>Tips importantes del proceso</span>
                  </div>
                  <ul className="space-y-1 text-xs text-amber-950/90">
                    {guide.tips.map((tip, idx) => (
                      <li key={idx} className="flex items-start gap-2 leading-relaxed">
                        <span className="text-amber-700 font-black">•</span>
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Nota interna personalizable por Administración */}
              {(customNote || isAdmin) && (
                <div className="bg-white border border-[#18231C]/25 rounded-xs p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#B9522F]" />
                      <span>Nota interna de Administración</span>
                      {savedFeedback && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-bold">
                          <Check className="w-3 h-3" /> Guardada
                        </span>
                      )}
                    </div>
                    {isAdmin && !isEditingNote && (
                      <button
                        type="button"
                        onClick={() => setIsEditingNote(true)}
                        className="text-[10px] font-black uppercase text-[#B9522F] hover:text-[#18231C] flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>{customNote ? 'Editar nota' : 'Agregar nota al equipo'}</span>
                      </button>
                    )}
                  </div>

                  {isEditingNote ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Escribí una aclaración interna para el equipo sobre esta pantalla (ej. horarios, responsables, recordatorios)..."
                        className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] bg-[#FAF8F5]"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNoteDraft(customNote);
                            setIsEditingNote(false);
                          }}
                          className="px-2.5 py-1 text-[11px] font-bold border border-[#DCD4C9] rounded-xs bg-white hover:bg-[#FAF8F5] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={savingNote}
                          onClick={handleSaveNote}
                          className="px-3 py-1 text-[11px] font-black uppercase bg-[#18231C] text-[#FDB813] rounded-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Save className="w-3 h-3" />
                          <span>{savingNote ? 'Guardando...' : 'Guardar nota'}</span>
                        </button>
                      </div>
                    </div>
                  ) : customNote ? (
                    <p className="text-xs text-[#18231C] whitespace-pre-line leading-relaxed">
                      {customNote}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#78716C] italic">
                      Todavía no hay notas internas para esta pantalla. Como Administrador podés agregar indicaciones fijas que verá todo el equipo.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 2: BOTÓN POR BOTÓN */}
          {activeTab === 'buttons' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#5C534A]">
                Glosario de controles y acciones principales disponibles en <strong>{guide.screenTitle}</strong>:
              </p>
              {guide.buttons.map((btn) => (
                <div
                  key={btn.id}
                  className="bg-white border border-[#DCD4C9] rounded-xs p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="px-2.5 py-1 bg-[#18231C] text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs">
                      {btn.buttonLabel}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] px-2 py-0.5 rounded-xs">
                      {btn.badge}
                    </span>
                  </div>
                  <p className="text-xs text-[#18231C] leading-relaxed">
                    {btn.description}
                  </p>
                  {btn.result && (
                    <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xs px-2.5 py-1.5 font-medium">
                      <strong>Qué pasa al usarlo:</strong> {btn.result}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* TAB 3: CONEXIONES CON OTROS MÓDULOS */}
          {activeTab === 'connections' && (
            <div className="space-y-4">
              {incomingConnections.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-black uppercase tracking-wider text-[#5C534A] flex items-center gap-1.5">
                    <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Recibe datos o configuración de:</span>
                  </div>
                  <div className="space-y-2">
                    {incomingConnections.map((conn) => {
                      const canJump = canNavigateToHelpTarget(conn.navigateTo, navPermissions);
                      return (
                        <div
                          key={conn.id}
                          className="bg-white border border-[#DCD4C9] rounded-xs p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black text-[#18231C] uppercase">
                                {conn.targetModuleLabel}
                              </span>
                              {conn.targetSubLabel && (
                                <span className="text-[10px] font-bold text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] px-2 py-0.5 rounded-xs">
                                  {conn.targetSubLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#5C534A] mt-1 leading-relaxed">
                              {conn.reason}
                            </p>
                          </div>
                          {canJump && (
                            <button
                              type="button"
                              onClick={() => onNavigate(conn.navigateTo)}
                              className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#18231C] text-[#18231C] hover:text-[#FDB813] border border-[#18231C] rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                            >
                              <span>Ir al módulo</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {outgoingConnections.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-black uppercase tracking-wider text-[#5C534A] flex items-center gap-1.5">
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#B9522F]" />
                    <span>Envía información automáticamente a:</span>
                  </div>
                  <div className="space-y-2">
                    {outgoingConnections.map((conn) => {
                      const canJump = canNavigateToHelpTarget(conn.navigateTo, navPermissions);
                      return (
                        <div
                          key={conn.id}
                          className="bg-white border border-[#DCD4C9] rounded-xs p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black text-[#18231C] uppercase">
                                {conn.targetModuleLabel}
                              </span>
                              {conn.targetSubLabel && (
                                <span className="text-[10px] font-bold text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] px-2 py-0.5 rounded-xs">
                                  {conn.targetSubLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#5C534A] mt-1 leading-relaxed">
                              {conn.reason}
                            </p>
                          </div>
                          {canJump && (
                            <button
                              type="button"
                              onClick={() => onNavigate(conn.navigateTo)}
                              className="px-3 py-1.5 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] border border-[#18231C] rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                            >
                              <span>Ir al módulo</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer con botón de Recorrido Guiado */}
        <div className="bg-white border-t border-[#DCD4C9] px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {guide.spotlightSteps.length > 0 ? (
            <button
              type="button"
              onClick={onStartSpotlight}
              className="px-3.5 py-2 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border-2 border-[#18231C] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Iniciar recorrido guiado en pantalla</span>
            </button>
          ) : (
            <span className="text-[11px] text-[#6F6860]">
              Atajo rápido: presioná <kbd className="px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-mono font-bold">?</kbd> en cualquier pantalla.
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 bg-white hover:bg-[#FAF8F5] text-[#18231C] border border-[#DCD4C9] rounded-xs text-xs font-bold cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
