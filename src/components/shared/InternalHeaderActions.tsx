import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  LayoutGrid,
  ListPlus,
  MessageSquare,
  Pencil,
} from 'lucide-react';
import { useVisualEditor } from './VisualEditorContext';

export interface InternalHeaderActionItem {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
}

interface InternalHeaderActionsProps {
  moduleLabel: string;
  onBackToHub: () => void;
  backLabel?: string;
  onOpenChat?: () => void;
  unreadChatCount?: number;
  onOpenNotifications?: () => void;
  notificationsCount?: number;
  onOpenDashboards?: () => void;
  extraMenuItems?: InternalHeaderActionItem[];
  showQuickTaskButton?: boolean;
  rightSlot?: React.ReactNode;
}

/**
 * Barra superior unificada y limpia para todos los módulos internos:
 * agrupa accesos secundarios (Centro de Tableros, Volver al Hub, acciones extra)
 * dentro de un desplegable profesional "Accesos ▾" para eliminar sobrecarga de botones.
 */
export const InternalHeaderActions: React.FC<InternalHeaderActionsProps> = ({
  moduleLabel,
  onBackToHub,
  backLabel = 'Volver al Hub',
  onOpenChat,
  unreadChatCount = 0,
  onOpenNotifications,
  notificationsCount = 0,
  onOpenDashboards,
  extraMenuItems = [],
  showQuickTaskButton = false,
  rightSlot,
}) => {
  const { canEditVisual, isEditMode, toggleEditMode, openQuickTask } = useVisualEditor();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {showQuickTaskButton && (
        <button
          type="button"
          onClick={() => openQuickTask(moduleLabel)}
          title={`Agregar tarea rápida sin salir de ${moduleLabel}`}
          aria-label="Nueva tarea rápida"
          className="px-2.5 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border border-[#18231C]/20 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ListPlus className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Tarea</span>
        </button>
      )}

      {rightSlot}

      {onOpenChat && (
        <button
          type="button"
          onClick={onOpenChat}
          title="Chat Interno"
          aria-label="Abrir Chat Interno"
          className="relative p-2 bg-white hover:bg-[#FAF8F5] text-[#18231C] border border-[#DCD4C9] rounded-xs cursor-pointer transition-colors"
        >
          <MessageSquare className="w-4 h-4" />
          {unreadChatCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[17px] h-[17px] px-1 bg-rose-600 text-white text-[9px] font-black rounded-xs flex items-center justify-center tabular-nums">
              {unreadChatCount > 99 ? '99+' : unreadChatCount}
            </span>
          )}
        </button>
      )}

      {onOpenNotifications && (
        <button
          type="button"
          onClick={onOpenNotifications}
          title="Notificaciones"
          aria-label="Abrir Notificaciones"
          className="relative p-2 bg-white hover:bg-[#FAF8F5] text-[#18231C] border border-[#DCD4C9] rounded-xs cursor-pointer transition-colors"
        >
          <Bell className="w-4 h-4" />
          {notificationsCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[17px] h-[17px] px-1 bg-rose-600 text-white text-[9px] font-black rounded-xs flex items-center justify-center tabular-nums">
              {notificationsCount > 99 ? '99+' : notificationsCount}
            </span>
          )}
        </button>
      )}

      {canEditVisual && (
        <button
          type="button"
          onClick={toggleEditMode}
          title="Activar Modo Edición Visual en Vivo (colores, orden, textos y visibilidad)"
          className={`px-2.5 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
            isEditMode
              ? 'bg-[#FDB813] text-[#18231C] border-[#18231C]'
              : 'bg-white hover:bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
          }`}
        >
          <Pencil className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{isEditMode ? 'Editando' : 'Editar'}</span>
        </button>
      )}

      {/* Menú desplegable "Accesos ▾" que agrupa Centro de Tableros + Volver al Hub + extras */}
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          className="px-2.5 py-1.5 bg-[#18231C] hover:bg-[#24362B] text-white rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <span>Accesos</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>

        {menuOpen && (
          <div className="absolute right-0 mt-1.5 w-56 bg-white border border-[#18231C] rounded-xs shadow-xl z-[120] py-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                openQuickTask(moduleLabel);
              }}
              className="w-full px-3 py-2 text-left hover:bg-[#FAF8F5] text-[#18231C] font-bold flex items-center gap-2 cursor-pointer"
            >
              <ListPlus className="w-3.5 h-3.5 text-[#D97706]" />
              <span>Nueva Tarea Rápida</span>
            </button>

            {onOpenDashboards && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenDashboards();
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#FAF8F5] text-[#18231C] font-bold flex items-center gap-2 cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#5C534A]" />
                <span>Centro de Tableros</span>
              </button>
            )}

            {extraMenuItems.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  item.onClick();
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#FAF8F5] text-[#18231C] font-bold flex items-center gap-2 cursor-pointer"
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}

            <div className="my-1 border-t border-[#ECE5DC]" />

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onBackToHub();
              }}
              className="w-full px-3 py-2 text-left hover:bg-[#FAF8F5] text-[#18231C] font-black flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
