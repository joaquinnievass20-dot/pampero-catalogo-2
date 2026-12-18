import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { HelpCircle } from 'lucide-react';
import { UserSession } from '../../types';
import {
  HelpGuideEntry,
  HelpModuleKey,
  HelpNavPermissions,
  HelpNavigationTarget,
  canNavigateToHelpTarget,
  filterGuideForRole,
  getModuleGuides,
  resolveHelpGuide,
} from '../../utils/contextualHelpCatalog';
import {
  saveContextualHelpNote,
  subscribeToContextualHelpNotes,
} from '../../services/firebase';
import { ContextualHelpModal } from './ContextualHelpModal';
import { ContextualHelpSpotlight } from './ContextualHelpSpotlight';

interface ContextualHelpContextValue {
  openHelp: (module: HelpModuleKey, subTab?: string) => void;
  closeHelp: () => void;
  startSpotlight: (guide: HelpGuideEntry) => void;
  stopSpotlight: () => void;
  isHelpOpen: boolean;
  isSpotlightOpen: boolean;
  registerActiveScreen: (module: HelpModuleKey, subTab?: string) => void;
}

const ContextualHelpContext = createContext<ContextualHelpContextValue | null>(null);

interface ContextualHelpProviderProps {
  userSession: UserSession | null;
  navPermissions: HelpNavPermissions;
  onNavigate: (target: HelpNavigationTarget) => void;
  activeModuleFallback?: HelpModuleKey;
  children: React.ReactNode;
}

export const ContextualHelpProvider: React.FC<ContextualHelpProviderProps> = ({
  userSession,
  navPermissions,
  onNavigate,
  activeModuleFallback = 'hub',
  children,
}) => {
  const isAdmin =
    userSession?.role === 'admin' || userSession?.sellerRole === 'admin';

  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [activeGuideKey, setActiveGuideKey] = useState<{
    module: HelpModuleKey;
    subTab?: string;
  }>({ module: activeModuleFallback });
  const [registeredScreen, setRegisteredScreen] = useState<{
    module: HelpModuleKey;
    subTab?: string;
  }>({ module: activeModuleFallback });
  const [spotlightGuide, setSpotlightGuide] = useState<HelpGuideEntry | null>(null);
  const [customNotes, setCustomNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!userSession) return;
    const unsub = subscribeToContextualHelpNotes(setCustomNotes);
    return () => unsub();
  }, [userSession]);

  const registerActiveScreen = useCallback(
    (module: HelpModuleKey, subTab?: string) => {
      setRegisteredScreen((prev) =>
        prev.module === module && prev.subTab === subTab
          ? prev
          : { module, subTab }
      );
    },
    []
  );

  const openHelp = useCallback((module: HelpModuleKey, subTab?: string) => {
    setSpotlightGuide(null);
    setActiveGuideKey({ module, subTab });
    setIsHelpOpen(true);
  }, []);

  const closeHelp = useCallback(() => {
    setIsHelpOpen(false);
  }, []);

  const startSpotlight = useCallback((guide: HelpGuideEntry) => {
    setIsHelpOpen(false);
    // Pequeño respiro para que cierre el modal antes de medir bounding boxes reales
    window.setTimeout(() => {
      setSpotlightGuide(guide);
    }, 80);
  }, []);

  const stopSpotlight = useCallback(() => {
    setSpotlightGuide(null);
  }, []);

  // Atajo de teclado "?" cuando no está escribiendo en ningún campo
  useEffect(() => {
    if (!userSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      if (isHelpOpen) {
        setIsHelpOpen(false);
      } else {
        setSpotlightGuide(null);
        setActiveGuideKey(registeredScreen);
        setIsHelpOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [userSession, isHelpOpen, registeredScreen]);

  const currentGuide = useMemo(() => {
    const raw = resolveHelpGuide(activeGuideKey.module, activeGuideKey.subTab);
    return filterGuideForRole(raw, isAdmin);
  }, [activeGuideKey, isAdmin]);

  const moduleSubGuides = useMemo(
    () => getModuleGuides(activeGuideKey.module, isAdmin),
    [activeGuideKey.module, isAdmin]
  );

  const handleSaveCustomNote = useCallback(
    async (guideId: string, note: string) => {
      setCustomNotes((prev) => ({ ...prev, [guideId]: note }));
      return saveContextualHelpNote(
        guideId,
        note,
        userSession?.name || userSession?.email || 'Admin'
      );
    },
    [userSession]
  );

  const handleNavigateFromGuide = useCallback(
    (target: HelpNavigationTarget) => {
      if (!canNavigateToHelpTarget(target, navPermissions)) return;
      setIsHelpOpen(false);
      setSpotlightGuide(null);
      onNavigate(target);
    },
    [navPermissions, onNavigate]
  );

  const ctxValue = useMemo<ContextualHelpContextValue>(
    () => ({
      openHelp,
      closeHelp,
      startSpotlight,
      stopSpotlight,
      isHelpOpen,
      isSpotlightOpen: Boolean(spotlightGuide),
      registerActiveScreen,
    }),
    [openHelp, closeHelp, startSpotlight, stopSpotlight, isHelpOpen, spotlightGuide, registerActiveScreen]
  );

  return (
    <ContextualHelpContext.Provider value={ctxValue}>
      {children}

      {isHelpOpen && userSession && (
        <ContextualHelpModal
          guide={currentGuide}
          moduleSubGuides={moduleSubGuides}
          isAdmin={isAdmin}
          customNote={customNotes[currentGuide.id] || ''}
          navPermissions={navPermissions}
          onSelectSubGuide={(g) => setActiveGuideKey({ module: g.module, subTab: g.subTab })}
          onSaveCustomNote={(note) => handleSaveCustomNote(currentGuide.id, note)}
          onNavigate={handleNavigateFromGuide}
          onStartSpotlight={() => startSpotlight(currentGuide)}
          onClose={closeHelp}
        />
      )}

      {spotlightGuide && (
        <ContextualHelpSpotlight
          guide={spotlightGuide}
          onClose={stopSpotlight}
          onReopenGuide={() => {
            const g = spotlightGuide;
            setSpotlightGuide(null);
            setActiveGuideKey({ module: g.module, subTab: g.subTab });
            setIsHelpOpen(true);
          }}
        />
      )}
    </ContextualHelpContext.Provider>
  );
};

export const useContextualHelp = (): ContextualHelpContextValue => {
  const ctx = useContext(ContextualHelpContext);
  if (!ctx) {
    return {
      openHelp: () => {},
      closeHelp: () => {},
      startSpotlight: () => {},
      stopSpotlight: () => {},
      isHelpOpen: false,
      isSpotlightOpen: false,
      registerActiveScreen: () => {},
    };
  }
  return ctx;
};

interface ContextualHelpTriggerButtonProps {
  module: HelpModuleKey;
  subTab?: string;
  variant?: 'light' | 'dark';
  className?: string;
}

/**
 * Botón discreto "?" unificado para la barra superior de los 10 módulos internos.
 * También registra automáticamente la pantalla activa para el atajo de teclado "?".
 */
export const ContextualHelpTriggerButton: React.FC<ContextualHelpTriggerButtonProps> = ({
  module,
  subTab,
  variant = 'light',
  className = '',
}) => {
  const { openHelp, registerActiveScreen } = useContextualHelp();

  useEffect(() => {
    registerActiveScreen(module, subTab);
  }, [module, subTab, registerActiveScreen]);

  const baseCls =
    variant === 'dark'
      ? 'bg-white/10 hover:bg-[#FDB813] text-[#FDB813] hover:text-[#18231C] border-white/25 hover:border-[#FDB813]'
      : 'bg-white hover:bg-[#FDB813] text-[#18231C] border-[#DCD4C9] hover:border-[#18231C]';

  return (
    <button
      type="button"
      data-help-anchor="header-help-btn"
      onClick={() => openHelp(module, subTab)}
      title="Tutorial rápido y guía de esta pantalla (atajo: ?)"
      aria-label="Abrir tutorial rápido de esta pantalla"
      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xs border flex items-center justify-center cursor-pointer transition-colors shrink-0 font-black ${baseCls} ${className}`}
    >
      <HelpCircle className="w-4 h-4" />
    </button>
  );
};
