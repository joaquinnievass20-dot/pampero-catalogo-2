import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ThemeConfig, UIElementOverride, UserSession } from '../../types';
import {
  moveItemInOrder,
  PAMPERO_SWATCHES,
  patchThemeElementOverride,
  reorderItemByDrag,
  resetAllVisualEditorOverrides,
  resetThemeElementOverride,
  resolveOrderedIds,
  updateThemeLayoutOrder,
} from '../../utils/visualEditorRules';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  ListPlus,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Type,
  Undo2,
  X,
} from 'lucide-react';

export interface EditableElementMeta {
  id: string;
  label: string;
  containerId?: string;
  defaultOrder?: readonly string[];
  defaultLabel?: string;
  defaultSubtitle?: string;
}

interface VisualEditorContextValue {
  theme: ThemeConfig;
  isEditMode: boolean;
  canEditVisual: boolean;
  setEditMode: (active: boolean) => void;
  toggleEditMode: () => void;
  selectedElement: EditableElementMeta | null;
  selectElement: (meta: EditableElementMeta | null) => void;
  getElementOverride: (id: string) => UIElementOverride | undefined;
  updateElementOverride: (id: string, patch: Partial<UIElementOverride>) => void;
  resetElement: (id: string) => void;
  getOrderedIds: (containerId: string, defaultIds: readonly string[]) => string[];
  moveBlock: (
    containerId: string,
    defaultIds: readonly string[],
    itemId: string,
    direction: 'up' | 'down'
  ) => void;
  reorderBlockByDrag: (
    containerId: string,
    defaultIds: readonly string[],
    draggedId: string,
    targetId: string
  ) => void;
  undoLastChange: () => void;
  canUndo: boolean;
  resetAllVisualOverrides: () => void;
  // Global Quick Task modal controls
  quickTaskOpen: boolean;
  quickTaskContext: string;
  openQuickTask: (contextModule?: string) => void;
  closeQuickTask: () => void;
}

const VisualEditorContext = createContext<VisualEditorContextValue | null>(null);

interface VisualEditorProviderProps {
  theme: ThemeConfig;
  onUpdateTheme: (nextTheme: ThemeConfig) => void;
  userSession: UserSession | null;
  children: React.ReactNode;
}

export const VisualEditorProvider: React.FC<VisualEditorProviderProps> = ({
  theme,
  onUpdateTheme,
  userSession,
  children,
}) => {
  const canEditVisual = userSession?.role === 'admin';
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedElement, setSelectedElement] = useState<EditableElementMeta | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'colors' | 'order' | 'text' | 'visibility'>('colors');
  const [showHiddenList, setShowHiddenList] = useState(false);
  const [undoStack, setUndoStack] = useState<ThemeConfig[]>([]);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskContext, setQuickTaskContext] = useState<string>('');
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Cerrar modo edición si cambia la sesión a no-admin
  useEffect(() => {
    if (!canEditVisual && isEditMode) {
      setIsEditMode(false);
      setSelectedElement(null);
    }
  }, [canEditVisual, isEditMode]);

  // Atajo Esc para cerrar inspector o salir del panel de ocultos
  useEffect(() => {
    if (!isEditMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedElement) setSelectedElement(null);
        else if (showHiddenList) setShowHiddenList(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEditMode, selectedElement, showHiddenList]);

  const commitTheme = useCallback(
    (next: ThemeConfig) => {
      setUndoStack((prev) => [...prev.slice(-19), themeRef.current]);
      onUpdateTheme(next);
    },
    [onUpdateTheme]
  );

  const setEditMode = useCallback(
    (active: boolean) => {
      if (!canEditVisual) return;
      setIsEditMode(active);
      if (!active) {
        setSelectedElement(null);
        setShowHiddenList(false);
        setConfirmResetAll(false);
      }
    },
    [canEditVisual]
  );

  const toggleEditMode = useCallback(() => {
    setEditMode(!isEditMode);
  }, [isEditMode, setEditMode]);

  const getElementOverride = useCallback(
    (id: string) => theme.uiElementOverrides?.[id],
    [theme.uiElementOverrides]
  );

  const updateElementOverride = useCallback(
    (id: string, patch: Partial<UIElementOverride>) => {
      const next = patchThemeElementOverride(themeRef.current, id, patch);
      commitTheme(next);
    },
    [commitTheme]
  );

  const resetElement = useCallback(
    (id: string) => {
      const next = resetThemeElementOverride(themeRef.current, id);
      commitTheme(next);
    },
    [commitTheme]
  );

  const getOrderedIds = useCallback(
    (containerId: string, defaultIds: readonly string[]) =>
      resolveOrderedIds(defaultIds, theme.layoutBlockOrder?.[containerId]),
    [theme.layoutBlockOrder]
  );

  const moveBlock = useCallback(
    (
      containerId: string,
      defaultIds: readonly string[],
      itemId: string,
      direction: 'up' | 'down'
    ) => {
      const nextOrder = moveItemInOrder(
        defaultIds,
        themeRef.current.layoutBlockOrder?.[containerId],
        itemId,
        direction
      );
      commitTheme(updateThemeLayoutOrder(themeRef.current, containerId, nextOrder));
    },
    [commitTheme]
  );

  const reorderBlockByDrag = useCallback(
    (
      containerId: string,
      defaultIds: readonly string[],
      draggedId: string,
      targetId: string
    ) => {
      const nextOrder = reorderItemByDrag(
        defaultIds,
        themeRef.current.layoutBlockOrder?.[containerId],
        draggedId,
        targetId
      );
      commitTheme(updateThemeLayoutOrder(themeRef.current, containerId, nextOrder));
    },
    [commitTheme]
  );

  const undoLastChange = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      onUpdateTheme(previous);
      return prev.slice(0, -1);
    });
  }, [onUpdateTheme]);

  const resetAllVisualOverrides = useCallback(() => {
    commitTheme(resetAllVisualEditorOverrides(themeRef.current));
    setSelectedElement(null);
    setConfirmResetAll(false);
  }, [commitTheme]);

  const openQuickTask = useCallback((contextModule?: string) => {
    setQuickTaskContext(contextModule || '');
    setQuickTaskOpen(true);
  }, []);

  const closeQuickTask = useCallback(() => {
    setQuickTaskOpen(false);
  }, []);

  const hiddenElementsList = useMemo(() => {
    const entries = Object.entries(theme.uiElementOverrides || {}) as Array<
      [string, UIElementOverride]
    >;
    return entries.filter(([, ov]) => Boolean(ov?.hidden));
  }, [theme.uiElementOverrides]);

  const activeOverride = selectedElement
    ? theme.uiElementOverrides?.[selectedElement.id] || {}
    : {};

  const value = useMemo<VisualEditorContextValue>(
    () => ({
      theme,
      isEditMode,
      canEditVisual,
      setEditMode,
      toggleEditMode,
      selectedElement,
      selectElement: setSelectedElement,
      getElementOverride,
      updateElementOverride,
      resetElement,
      getOrderedIds,
      moveBlock,
      reorderBlockByDrag,
      undoLastChange,
      canUndo: undoStack.length > 0,
      resetAllVisualOverrides,
      quickTaskOpen,
      quickTaskContext,
      openQuickTask,
      closeQuickTask,
    }),
    [
      theme,
      isEditMode,
      canEditVisual,
      setEditMode,
      toggleEditMode,
      selectedElement,
      getElementOverride,
      updateElementOverride,
      resetElement,
      getOrderedIds,
      moveBlock,
      reorderBlockByDrag,
      undoLastChange,
      undoStack.length,
      resetAllVisualOverrides,
      quickTaskOpen,
      quickTaskContext,
      openQuickTask,
      closeQuickTask,
    ]
  );

  return (
    <VisualEditorContext.Provider value={value}>
      {/* Barra superior flotante del Modo Edición Visual en Vivo */}
      {isEditMode && canEditVisual && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[160] bg-[#18231C] text-white border-2 border-[#FDB813] rounded-xs shadow-2xl px-3.5 py-2 flex items-center gap-2.5 flex-wrap max-w-[95vw]">
          <div className="flex items-center gap-2 pr-2 border-r border-white/20">
            <Pencil className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
            <div className="leading-tight">
              <div className="text-[11px] font-black uppercase tracking-wider text-[#FDB813] whitespace-nowrap">
                Modo Edición Visual
              </div>
              <div className="text-[10px] text-white/75 whitespace-nowrap">
                Tocá cualquier bloque, barra o botón para editarlo
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={undoLastChange}
            className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xs text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Undo2 className="w-3 h-3" />
            <span>Deshacer</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHiddenList((v) => !v)}
            className={`px-2.5 py-1.5 rounded-xs text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              showHiddenList
                ? 'bg-[#FDB813] text-[#18231C]'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <EyeOff className="w-3 h-3" />
            <span>Ocultos ({hiddenElementsList.length})</span>
          </button>

          {!confirmResetAll ? (
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              className="px-2.5 py-1.5 bg-white/10 hover:bg-rose-700/80 text-white rounded-xs text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restaurar Pampero</span>
            </button>
          ) : (
            <div className="flex items-center gap-1 bg-rose-900/90 border border-rose-400 px-2 py-1 rounded-xs">
              <span className="text-[10px] font-bold">¿Resetear todo?</span>
              <button
                type="button"
                onClick={resetAllVisualOverrides}
                className="px-2 py-0.5 bg-white text-rose-900 rounded-xs text-[10px] font-black uppercase cursor-pointer"
              >
                Sí
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="px-1.5 py-0.5 text-white/80 hover:text-white text-[10px] cursor-pointer"
              >
                No
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setEditMode(false)}
            className="px-3 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] rounded-xs text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Listo</span>
          </button>
        </div>
      )}

      {/* Drawer de Elementos Ocultos */}
      {isEditMode && showHiddenList && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[165] w-full max-w-md bg-white border-2 border-[#18231C] rounded-xs shadow-2xl overflow-hidden">
          <div className="bg-[#18231C] text-white px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-[#FDB813]">
              Elementos Ocultos ({hiddenElementsList.length})
            </span>
            <button
              type="button"
              onClick={() => setShowHiddenList(false)}
              aria-label="Cerrar elementos ocultos"
              className="text-white/75 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-3 max-h-64 overflow-y-auto divide-y divide-[#ECE5DC] text-xs">
            {hiddenElementsList.length === 0 ? (
              <p className="py-4 text-center text-[#5C534A]">
                No tenés elementos ocultos. Cuando ocultes un bloque o botón aparecerá acá para reactivarlo.
              </p>
            ) : (
              hiddenElementsList.map(([id, ov]) => (
                <div key={id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[#18231C] truncate">
                      {ov.label || id}
                    </div>
                    <div className="text-[10px] font-mono text-[#78716C] truncate">{id}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateElementOverride(id, { hidden: false })}
                    className="px-2.5 py-1 bg-[#18231C] text-[#FDB813] text-[10px] font-black uppercase rounded-xs flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Mostrar</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Inspector Lateral Flotante para el elemento seleccionado */}
      {isEditMode && selectedElement && (
        <aside className="fixed top-20 right-4 z-[170] w-80 max-w-[92vw] bg-white border-2 border-[#18231C] rounded-xs shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-140px)]">
          <div className="bg-[#18231C] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#FDB813]">
                Editando elemento
              </div>
              <div className="text-xs font-black truncate">{selectedElement.label}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedElement(null)}
              aria-label="Cerrar inspector visual"
              className="text-white/70 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Pestañas del inspector */}
          <div className="grid grid-cols-4 border-b border-[#DCD4C9] bg-[#FAF8F5] text-[10px] font-black uppercase">
            {(
              [
                { id: 'colors', label: 'Colores', icon: Palette },
                { id: 'order', label: 'Orden', icon: GripVertical },
                { id: 'text', label: 'Textos', icon: Type },
                { id: 'visibility', label: 'Ver', icon: Eye },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`py-2 px-1 flex flex-col items-center gap-0.5 border-b-2 transition-colors cursor-pointer ${
                    inspectorTab === tab.id
                      ? 'border-[#18231C] bg-white text-[#18231C]'
                      : 'border-transparent text-[#6F6860] hover:text-[#18231C]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-3.5 space-y-3.5 overflow-y-auto text-xs">
            {inspectorTab === 'colors' && (
              <>
                {(
                  [
                    { field: 'bgColor', label: 'Color de fondo' },
                    { field: 'textColor', label: 'Color de texto' },
                    { field: 'borderColor', label: 'Color de borde' },
                    { field: 'accentColor', label: 'Color de acento / botón' },
                  ] as const
                ).map(({ field, label }) => {
                  const val = activeOverride[field] || '';
                  return (
                    <div key={field} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-[#18231C]">{label}</label>
                        {val && (
                          <button
                            type="button"
                            onClick={() => updateElementOverride(selectedElement.id, { [field]: '' })}
                            className="text-[10px] font-bold text-rose-700 hover:underline cursor-pointer"
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={val || '#18231C'}
                          onChange={(e) =>
                            updateElementOverride(selectedElement.id, { [field]: e.target.value })
                          }
                          className="w-8 h-8 rounded-xs border border-[#DCD4C9] cursor-pointer p-0.5 bg-white"
                        />
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            updateElementOverride(selectedElement.id, { [field]: e.target.value })
                          }
                          placeholder="Por defecto Pampero"
                          className="flex-1 px-2.5 py-1.5 text-[11px] font-mono border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                        />
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2 border-t border-[#ECE5DC] space-y-1.5">
                  <div className="text-[10px] font-black uppercase text-[#5C534A]">
                    Paleta rápida Pampero (aplica al fondo)
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {PAMPERO_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={`${sw.label} (${sw.hex})`}
                        onClick={() => {
                          const isDark = ['#18231C', '#24362B', '#1E3A5F', '#166534', '#991B1B'].includes(
                            sw.hex
                          );
                          updateElementOverride(selectedElement.id, {
                            bgColor: sw.hex,
                            textColor: isDark ? '#FFFFFF' : '#18231C',
                          });
                        }}
                        className="h-7 rounded-xs border border-[#18231C]/30 cursor-pointer hover:scale-105 transition-transform"
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {inspectorTab === 'order' && (
              <div className="space-y-3">
                {selectedElement.containerId && selectedElement.defaultOrder ? (
                  <>
                    <p className="text-[11px] text-[#5C534A] leading-snug">
                      Mové este bloque hacia arriba o hacia abajo (también podés arrastrarlo directamente sobre la pantalla).
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          moveBlock(
                            selectedElement.containerId!,
                            selectedElement.defaultOrder!,
                            selectedElement.id,
                            'up'
                          )
                        }
                        className="py-2 px-3 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-[11px] font-black uppercase rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                        <span>Subir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          moveBlock(
                            selectedElement.containerId!,
                            selectedElement.defaultOrder!,
                            selectedElement.id,
                            'down'
                          )
                        }
                        className="py-2 px-3 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-[11px] font-black uppercase rounded-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                        <span>Bajar</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-[#5C534A] leading-snug">
                    Este elemento está fijo en la estructura del encabezado o barra lateral. Seleccioná cualquier bloque de contenido, tarjeta del Hub o sección reordenable para mover su posición.
                  </p>
                )}
              </div>
            )}

            {inspectorTab === 'text' && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#18231C]">
                    Título / Etiqueta personalizada
                  </label>
                  <input
                    type="text"
                    value={activeOverride.label ?? ''}
                    onChange={(e) =>
                      updateElementOverride(selectedElement.id, { label: e.target.value })
                    }
                    placeholder={selectedElement.defaultLabel || selectedElement.label}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#18231C]">
                    Subtítulo / Descripción (opcional)
                  </label>
                  <input
                    type="text"
                    value={activeOverride.subtitle ?? ''}
                    onChange={(e) =>
                      updateElementOverride(selectedElement.id, { subtitle: e.target.value })
                    }
                    placeholder={selectedElement.defaultSubtitle || 'Texto secundario...'}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>
            )}

            {inspectorTab === 'visibility' && (
              <div className="space-y-3">
                <p className="text-[11px] text-[#5C534A] leading-snug">
                  Si ocultás este bloque o botón, desaparecerá de la pantalla normal para todos los usuarios. Siempre podés volver a mostrarlo desde <strong>Ocultos</strong>.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    updateElementOverride(selectedElement.id, { hidden: !activeOverride.hidden })
                  }
                  className={`w-full py-2 px-3 rounded-xs text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeOverride.hidden
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-rose-700 hover:bg-rose-800 text-white'
                  }`}
                >
                  {activeOverride.hidden ? (
                    <>
                      <Eye className="w-4 h-4" />
                      <span>Volver a mostrar</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-4 h-4" />
                      <span>Ocultar este elemento</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="pt-2.5 border-t border-[#ECE5DC] flex items-center justify-between">
              <button
                type="button"
                onClick={() => resetElement(selectedElement.id)}
                className="text-[11px] font-bold text-[#5C534A] hover:text-rose-700 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restaurar este bloque</span>
              </button>
              <span className="text-[10px] text-emerald-700 font-bold">Auto-guardado</span>
            </div>
          </div>
        </aside>
      )}

      {children}
    </VisualEditorContext.Provider>
  );
};

export const useVisualEditor = (): VisualEditorContextValue => {
  const ctx = useContext(VisualEditorContext);
  if (!ctx) {
    throw new Error('useVisualEditor must be used inside VisualEditorProvider');
  }
  return ctx;
};

/**
 * Envuelve cualquier barra, bloque, tarjeta o botón para hacerlo 100% editable en vivo
 * (colores, texto, visibilidad y orden si pertenece a un containerId).
 */
export interface EditableZoneProps {
  id: string;
  label: string;
  containerId?: string;
  defaultOrder?: readonly string[];
  defaultLabel?: string;
  defaultSubtitle?: string;
  className?: string;
  style?: React.CSSProperties;
  children:
    | React.ReactNode
    | ((resolved: {
        label: string;
        subtitle: string;
        override?: UIElementOverride;
        style: React.CSSProperties;
      }) => React.ReactNode);
}

export const EditableZone: React.FC<EditableZoneProps> = ({
  id,
  label,
  containerId,
  defaultOrder,
  defaultLabel,
  defaultSubtitle,
  className = '',
  style,
  children,
}) => {
  const { isEditMode, selectedElement, selectElement, getElementOverride } = useVisualEditor();
  const override = getElementOverride(id);
  const isHidden = Boolean(override?.hidden);
  const isSelected = isEditMode && selectedElement?.id === id;

  if (isHidden && !isEditMode) {
    return null;
  }

  const mergedStyle: React.CSSProperties = {
    ...style,
    ...(override?.bgColor ? { backgroundColor: override.bgColor } : {}),
    ...(override?.textColor ? { color: override.textColor } : {}),
    ...(override?.borderColor ? { borderColor: override.borderColor } : {}),
  };

  const resolvedLabel = override?.label?.trim() || defaultLabel || label;
  const resolvedSubtitle = override?.subtitle?.trim() || defaultSubtitle || '';

  const content =
    typeof children === 'function'
      ? children({ label: resolvedLabel, subtitle: resolvedSubtitle, override, style: mergedStyle })
      : children;

  if (!isEditMode) {
    return (
      <div className={className} style={mergedStyle}>
        {content}
      </div>
    );
  }

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        selectElement({
          id,
          label,
          containerId,
          defaultOrder,
          defaultLabel: defaultLabel || label,
          defaultSubtitle,
        });
      }}
      className={`relative group/edit transition-all ${className} ${
        isSelected
          ? 'ring-2 ring-[#FDB813] ring-offset-1'
          : 'hover:ring-2 hover:ring-[#FDB813]/70 hover:ring-offset-1'
      } ${isHidden ? 'opacity-45 grayscale' : ''}`}
      style={mergedStyle}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          selectElement({
            id,
            label,
            containerId,
            defaultOrder,
            defaultLabel: defaultLabel || label,
            defaultSubtitle,
          });
        }}
        className={`absolute -top-2.5 right-2 z-30 px-2 py-0.5 rounded-xs text-[9px] font-black uppercase tracking-wider flex items-center gap-1 shadow-sm cursor-pointer transition-opacity ${
          isSelected
            ? 'bg-[#FDB813] text-[#18231C] opacity-100'
            : 'bg-[#18231C] text-[#FDB813] opacity-0 group-hover/edit:opacity-100'
        }`}
      >
        <Pencil className="w-2.5 h-2.5" />
        <span>{isHidden ? `${label} (Oculto)` : label}</span>
      </button>
      {content}
    </div>
  );
};

export interface ReorderableBlockItem {
  id: string;
  label: string;
  content: React.ReactNode;
}

export const ReorderableBlocks: React.FC<{
  containerId: string;
  blocks: ReorderableBlockItem[];
  className?: string;
}> = ({ containerId, blocks, className = 'space-y-3' }) => {
  const { isEditMode, getOrderedIds, moveBlock, reorderBlockByDrag } = useVisualEditor();
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const defaultIds = useMemo(() => blocks.map((b) => b.id), [blocks]);
  const orderedIds = getOrderedIds(containerId, defaultIds);
  const blockMap = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks]);

  return (
    <div className={className}>
      {orderedIds.map((blockId, index) => {
        const blk = blockMap.get(blockId);
        if (!blk) return null;
        return (
          <div
            key={blk.id}
            draggable={isEditMode}
            onDragStart={() => isEditMode && setDraggedId(blk.id)}
            onDragOver={(e) => {
              if (isEditMode) e.preventDefault();
            }}
            onDrop={(e) => {
              if (!isEditMode || !draggedId) return;
              e.preventDefault();
              reorderBlockByDrag(containerId, defaultIds, draggedId, blk.id);
              setDraggedId(null);
            }}
            onDragEnd={() => setDraggedId(null)}
            className="relative"
          >
            {isEditMode && (
              <div className="flex items-center justify-between px-2 py-1 mb-1 bg-[#18231C]/90 text-white rounded-xs text-[10px] font-bold">
                <span className="flex items-center gap-1.5 cursor-grab">
                  <GripVertical className="w-3.5 h-3.5 text-[#FDB813]" />
                  <span>{blk.label}</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveBlock(containerId, defaultIds, blk.id, 'up')}
                    aria-label={`Subir ${blk.label}`}
                    className="p-0.5 hover:bg-white/20 rounded-xs disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={index === orderedIds.length - 1}
                    onClick={() => moveBlock(containerId, defaultIds, blk.id, 'down')}
                    aria-label={`Bajar ${blk.label}`}
                    className="p-0.5 hover:bg-white/20 rounded-xs disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
            <EditableZone
              id={blk.id}
              label={blk.label}
              containerId={containerId}
              defaultOrder={defaultIds}
            >
              {blk.content}
            </EditableZone>
          </div>
        );
      })}
    </div>
  );
};

/**
 * Botón rápido global de "Nueva Tarea" para la barra lateral izquierda (expandida o colapsada)
 * en TODOS los módulos internos.
 */
export const QuickTaskSidebarButton: React.FC<{
  variant: 'sidebar' | 'compact' | 'icon';
  moduleLabel: string;
  className?: string;
}> = ({ variant, moduleLabel, className = '' }) => {
  const { openQuickTask, getElementOverride } = useVisualEditor();
  const ov = getElementOverride('global.sidebar.quickTask');
  if (ov?.hidden) return null;

  const customBg = ov?.bgColor || '#FDB813';
  const customText = ov?.textColor || '#18231C';
  const customLabel = ov?.label?.trim() || 'Tarea Rápida';

  if (variant === 'icon') {
    return (
      <button
        type="button"
        data-help-anchor="sidebar-quick-task"
        onClick={() => openQuickTask(moduleLabel)}
        title={`Crear nueva tarea rápida sin salir de ${moduleLabel}`}
        aria-label="Nueva tarea rápida"
        className={`w-8 h-8 rounded-xs flex items-center justify-center font-black shadow-xs hover:brightness-95 transition-all cursor-pointer shrink-0 border border-[#18231C]/20 ${className}`}
        style={{ backgroundColor: customBg, color: customText }}
      >
        <ListPlus className="w-4 h-4" />
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button
        type="button"
        data-help-anchor="sidebar-quick-task"
        onClick={() => openQuickTask(moduleLabel)}
        title={`Crear nueva tarea rápida sin salir de ${moduleLabel}`}
        aria-label="Nueva tarea rápida"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider shadow-xs hover:brightness-95 transition-all cursor-pointer shrink-0 border border-[#18231C]/20 whitespace-nowrap ${className}`}
        style={{ backgroundColor: customBg, color: customText }}
      >
        <ListPlus className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{customLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-help-anchor="sidebar-quick-task"
      onClick={() => openQuickTask(moduleLabel)}
      title={`Cargar una tarea rápida en Gestión sin salir de ${moduleLabel}`}
      className={`w-full py-2 px-3 rounded-xs text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-xs hover:brightness-95 transition-all cursor-pointer border border-black/15 ${className}`}
      style={{ backgroundColor: customBg, color: customText }}
    >
      <Plus className="w-3.5 h-3.5 stroke-[3] shrink-0" />
      <ListPlus className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">{customLabel}</span>
    </button>
  );
};
