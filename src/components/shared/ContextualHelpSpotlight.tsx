import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, X } from 'lucide-react';
import { HelpGuideEntry, HelpSpotlightStep } from '../../utils/contextualHelpCatalog';

interface ContextualHelpSpotlightProps {
  guide: HelpGuideEntry;
  onClose: () => void;
  onReopenGuide: () => void;
}

interface ResolvedSpotlightItem {
  step: HelpSpotlightStep;
  element: HTMLElement;
}

function findFirstVisibleElement(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    try {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>(sel));
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        if (
          rect.width > 12 &&
          rect.height > 12 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none' &&
          Number(style.opacity || '1') > 0
        ) {
          return el;
        }
      }
    } catch {
      // Ignorar selector inválido
    }
  }
  return null;
}

export const ContextualHelpSpotlight: React.FC<ContextualHelpSpotlightProps> = ({
  guide,
  onClose,
  onReopenGuide,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const resolvedSteps = useMemo<ResolvedSpotlightItem[]>(() => {
    const items: ResolvedSpotlightItem[] = [];
    for (const step of guide.spotlightSteps) {
      const el = findFirstVisibleElement(step.selectors);
      if (el) items.push({ step, element: el });
    }
    return items;
  }, [guide]);

  const currentItem = resolvedSteps[stepIdx] || null;

  useEffect(() => {
    setStepIdx(0);
  }, [guide.id]);

  // Medir coordenadas en vivo y hacer scroll suave al elemento resaltado
  useEffect(() => {
    if (!currentItem) {
      setRect(null);
      return;
    }

    const { element } = currentItem;
    try {
      element.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    } catch {}

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      setRect(element.getBoundingClientRect());
    };

    measure();
    const t = window.setTimeout(measure, 240);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [currentItem]);

  // Navegación con teclado (Flechas + Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (stepIdx < resolvedSteps.length - 1) {
          setStepIdx((i) => i + 1);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepIdx, resolvedSteps.length, onClose]);

  if (!currentItem) {
    return (
      <div className="fixed inset-0 z-[195] bg-black/55 flex items-center justify-center p-4">
        <div className="bg-white border-2 border-[#18231C] rounded-xs shadow-2xl max-w-md w-full p-5 space-y-3 text-center">
          <div className="text-xs font-black uppercase tracking-wider text-[#18231C]">
            Recorrido de {guide.screenTitle}
          </div>
          <p className="text-xs text-[#5C534A] leading-relaxed">
            Abrí la barra lateral o volvé a la guía rápida para consultar todos los botones y conexiones de esta pantalla.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={onReopenGuide}
              className="px-3 py-1.5 bg-[#FDB813] text-[#18231C] border border-[#18231C] rounded-xs text-xs font-black uppercase cursor-pointer"
            >
              Ver Guía Rápida
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pad = 6;
  const hlTop = rect ? Math.max(4, rect.top - pad) : 0;
  const hlLeft = rect ? Math.max(4, rect.left - pad) : 0;
  const hlWidth = rect ? Math.min(viewport.w - hlLeft - 4, rect.width + pad * 2) : 0;
  const hlHeight = rect ? Math.min(viewport.h - hlTop - 4, rect.height + pad * 2) : 0;
  const hlRight = hlLeft + hlWidth;
  const hlBottom = hlTop + hlHeight;

  // Posicionamiento inteligente de la tarjeta flotante dentro del viewport
  const cardWidth = Math.min(360, viewport.w - 24);
  const estimatedCardHeight = 205;
  let cardTop = hlBottom + 14;
  let cardLeft = hlLeft;

  const pref = currentItem.step.placement || 'bottom';
  if (pref === 'right' && hlRight + 16 + cardWidth <= viewport.w - 12) {
    cardLeft = hlRight + 16;
    cardTop = Math.max(12, Math.min(hlTop, viewport.h - estimatedCardHeight - 12));
  } else if (pref === 'left' && hlLeft - 16 - cardWidth >= 12) {
    cardLeft = hlLeft - 16 - cardWidth;
    cardTop = Math.max(12, Math.min(hlTop, viewport.h - estimatedCardHeight - 12));
  } else if (pref === 'top' && hlTop - estimatedCardHeight - 14 >= 12) {
    cardTop = hlTop - estimatedCardHeight - 14;
    cardLeft = Math.max(12, Math.min(hlLeft, viewport.w - cardWidth - 12));
  } else {
    // Bottom default, flip to top or center-bottom if tight
    if (hlBottom + estimatedCardHeight + 16 <= viewport.h - 12) {
      cardTop = hlBottom + 14;
    } else if (hlTop - estimatedCardHeight - 16 >= 12) {
      cardTop = hlTop - estimatedCardHeight - 14;
    } else {
      cardTop = Math.max(12, viewport.h - estimatedCardHeight - 16);
    }
    cardLeft = Math.max(12, Math.min(hlLeft, viewport.w - cardWidth - 12));
  }

  const isLast = stepIdx === resolvedSteps.length - 1;

  return (
    <div className="fixed inset-0 z-[195] pointer-events-auto" role="dialog" aria-modal="true">
      {/* 4 paneles oscuros alrededor del elemento real (cutout limpio) */}
      {rect && (
        <>
          <div
            onClick={onClose}
            style={{ top: 0, left: 0, right: 0, height: hlTop }}
            className="fixed bg-black/60 transition-all duration-200"
          />
          <div
            onClick={onClose}
            style={{ top: hlBottom, left: 0, right: 0, bottom: 0 }}
            className="fixed bg-black/60 transition-all duration-200"
          />
          <div
            onClick={onClose}
            style={{ top: hlTop, left: 0, width: hlLeft, height: hlHeight }}
            className="fixed bg-black/60 transition-all duration-200"
          />
          <div
            onClick={onClose}
            style={{ top: hlTop, left: hlRight, right: 0, height: hlHeight }}
            className="fixed bg-black/60 transition-all duration-200"
          />

          {/* Marco dorado brillante alrededor del botón real */}
          <div
            style={{
              top: hlTop,
              left: hlLeft,
              width: hlWidth,
              height: hlHeight,
            }}
            className="fixed pointer-events-none border-[3px] border-[#FDB813] rounded-xs shadow-[0_0_0_4px_rgba(253,184,19,0.28)] transition-all duration-200"
          />
        </>
      )}

      {/* Tarjeta flotante explicativa */}
      <div
        style={{
          top: cardTop,
          left: cardLeft,
          width: cardWidth,
        }}
        className="fixed bg-[#18231C] text-white border-2 border-[#FDB813] rounded-xs shadow-2xl p-4 space-y-3 transition-all duration-200"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="px-2 py-0.5 bg-[#FDB813] text-[#18231C] rounded-xs text-[10px] font-black uppercase tracking-wider">
            Paso {stepIdx + 1} de {resolvedSteps.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onReopenGuide}
              title="Volver a la guía completa"
              className="text-[10px] text-white/75 hover:text-[#FDB813] font-bold flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3 h-3" />
              <span>Guía</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar recorrido guiado"
              className="text-white/70 hover:text-white p-0.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Barra de progreso */}
        <div className="w-full h-1 bg-white/15 rounded-xs overflow-hidden">
          <div
            style={{ width: `${((stepIdx + 1) / resolvedSteps.length) * 100}%` }}
            className="h-full bg-[#FDB813] transition-all duration-200"
          />
        </div>

        <div>
          <h4 className="text-sm font-black text-[#FDB813] uppercase tracking-wide leading-snug">
            {currentItem.step.title}
          </h4>
          <p className="text-xs text-white/90 mt-1 leading-relaxed">
            {currentItem.step.description}
          </p>
        </div>

        <div className="pt-1 flex items-center justify-between gap-2 border-t border-white/15">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-bold text-white/65 hover:text-white cursor-pointer"
          >
            Saltar
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white rounded-xs text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:cursor-default"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Ant.</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  onClose();
                } else {
                  setStepIdx((i) => i + 1);
                }
              }}
              className="px-3 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
            >
              {isLast ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Listo</span>
                </>
              ) : (
                <>
                  <span>Siguiente</span>
                  <ArrowRight className="w-3 h-3" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
