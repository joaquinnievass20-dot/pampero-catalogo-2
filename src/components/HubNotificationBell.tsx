import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Banknote,
  BarChart3,
  Calculator,
  Check,
  CheckCheck,
  Clock,
  Filter,
  LayoutDashboard,
  Maximize2,
  MessageSquare,
  X,
} from 'lucide-react';
import {
  AdminManagementNotifMode,
  HubNotificationGroup,
  HubNotificationItem,
} from '../utils/hubNotifications';
import { ClosingComparisonModal } from './ClosingComparisonModal';

interface HubNotificationBellProps {
  items: HubNotificationItem[];
  readIds: string[];
  isAdmin: boolean;
  canSeeClosings?: boolean;
  adminMode: AdminManagementNotifMode;
  filteredOutRoutineCount: number;
  onChangeAdminMode: (mode: AdminManagementNotifMode) => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onAction: (item: HubNotificationItem) => void;
}

const BASE_GROUP_TABS: Array<{ key: 'all' | HubNotificationGroup; label: string }> = [
  { key: 'all', label: 'Todas' },
  { key: 'retiros', label: 'Retiros' },
  { key: 'cierres', label: 'Cierres' },
  { key: 'precios', label: 'Precios' },
  { key: 'gestion', label: 'Gestión' },
  { key: 'cotizaciones', label: 'Cotiz.' },
  { key: 'chat', label: 'Chat' },
];

export const HubNotificationBell: React.FC<HubNotificationBellProps> = ({
  items,
  readIds,
  isAdmin,
  canSeeClosings = false,
  adminMode,
  filteredOutRoutineCount,
  onChangeAdminMode,
  onMarkRead,
  onMarkAllRead,
  onAction,
}) => {
  const [open, setOpen] = useState(false);
  const [groupFilter, setGroupFilter] = useState<'all' | HubNotificationGroup>('all');
  const [activeClosingItemId, setActiveClosingItemId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const closingItems = useMemo(
    () => items.filter((it) => Boolean(it.closingSummary)),
    [items]
  );

  const activeClosingItem = useMemo(
    () =>
      activeClosingItemId
        ? closingItems.find((it) => it.id === activeClosingItemId) || null
        : null,
    [closingItems, activeClosingItemId]
  );

  const showClosingsTab = useMemo(
    () => Boolean(canSeeClosings || items.some((i) => i.group === 'cierres')),
    [canSeeClosings, items]
  );

  const showPricesTab = useMemo(
    () => Boolean(isAdmin || items.some((i) => i.group === 'precios')),
    [isAdmin, items]
  );

  const visibleTabs = useMemo(
    () =>
      BASE_GROUP_TABS.filter(
        (tab) =>
          (tab.key !== 'cierres' || showClosingsTab) &&
          (tab.key !== 'precios' || showPricesTab)
      ),
    [showClosingsTab, showPricesTab]
  );

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadCount = useMemo(
    () => items.filter((it) => !readSet.has(it.id)).length,
    [items, readSet]
  );

  const visibleItems = useMemo(() => {
    const filtered = groupFilter === 'all' ? items : items.filter((i) => i.group === groupFilter);
    return [...filtered].sort((a, b) => {
      const aUnread = readSet.has(a.id) ? 1 : 0;
      const bUnread = readSet.has(b.id) ? 1 : 0;
      if (aUnread !== bUnread) return aUnread - bUnread;
      const rank = { critical: 0, milestone: 1, routine: 2 };
      return rank[a.signal] - rank[b.signal];
    });
  }, [items, groupFilter, readSet]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handleOpenClosingModal = (item: HubNotificationItem) => {
    if (!readSet.has(item.id)) {
      onMarkRead(item.id);
    }
    setOpen(false);
    setActiveClosingItemId(item.id);
  };

  const renderGroupIcon = (group: HubNotificationGroup) => {
    if (group === 'retiros') return <Banknote className="w-3.5 h-3.5 text-emerald-700" />;
    if (group === 'cierres') return <BarChart3 className="w-3.5 h-3.5 text-[#18231C]" />;
    if (group === 'precios') return <Clock className="w-3.5 h-3.5 text-[#B9522F]" />;
    if (group === 'cotizaciones') return <Calculator className="w-3.5 h-3.5 text-amber-700" />;
    if (group === 'chat') return <MessageSquare className="w-3.5 h-3.5 text-blue-700" />;
    return <LayoutDashboard className="w-3.5 h-3.5 text-[#B9522F]" />;
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Abrir notificaciones del Hub"
        aria-expanded={open}
        className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs bg-white/10 hover:bg-white/20 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer border border-white/20"
        title="Centro de Notificaciones del Hub"
      >
        <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-[#FDB813]' : 'text-white/80'}`} />
        <span className="hidden lg:inline">Alertas</span>
        {unreadCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-black tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notificaciones del Hub"
          className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2 w-[min(95vw,470px)] bg-white text-[#18231C] border-2 border-[#18231C] rounded-xs shadow-2xl z-[120] overflow-hidden flex flex-col max-h-[82vh]"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-[#18231C] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 text-[#FDB813] shrink-0" />
              <div className="min-w-0">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#FDB813] truncate">
                  Notificaciones del Hub
                </h3>
                <p className="text-[10px] text-[#DCD4C9]">
                  {unreadCount === 0
                    ? 'Todo al día'
                    : `${unreadCount} ${unreadCount === 1 ? 'alerta sin leer' : 'alertas sin leer'}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="px-2 py-1 text-[10px] font-bold uppercase bg-white/10 hover:bg-white/20 text-[#FDB813] rounded-xs flex items-center gap-1 cursor-pointer"
                  title="Marcar todas como leídas"
                >
                  <CheckCheck className="w-3 h-3" />
                  <span>Leídas</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar notificaciones"
                className="p-1 text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Smart Noise Filter Strip */}
          {(isAdmin || filteredOutRoutineCount > 0 || adminMode === 'all') && (
            <div className="px-3.5 py-2 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="flex items-center gap-1.5 text-[#4A453F] min-w-0">
                <Filter className="w-3.5 h-3.5 text-[#B9522F] shrink-0" />
                <span className="truncate font-semibold">
                  {adminMode === 'smart'
                    ? 'Solo prioritarias (retiros, bloqueos, tareas devueltas, demoras)'
                    : 'Mostrando todas (incluye avisos de rutina)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onChangeAdminMode(adminMode === 'smart' ? 'all' : 'smart')}
                className={`px-2 py-0.5 rounded-xs border text-[10px] font-black uppercase shrink-0 cursor-pointer transition-colors ${
                  adminMode === 'smart'
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-amber-50'
                }`}
              >
                {adminMode === 'smart'
                  ? filteredOutRoutineCount > 0
                    ? `Ver rutina (+${filteredOutRoutineCount})`
                    : 'Solo importantes'
                  : 'Filtrar ruido'}
              </button>
            </div>
          )}

          {/* Group Filter Tabs */}
          <div className="px-3 py-2 bg-white border-b border-[#ECE5DC] flex items-center gap-1 overflow-x-auto shrink-0">
            {visibleTabs.map((tab) => {
              const count =
                tab.key === 'all'
                  ? items.length
                  : items.filter((i) => i.group === tab.key).length;
              const active = groupFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setGroupFilter(tab.key)}
                  className={`px-2 py-1 rounded-xs text-[10px] font-bold uppercase whitespace-nowrap cursor-pointer border transition-colors ${
                    active
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-[#FAF8F5] text-[#4A453F] border-[#ECE5DC] hover:border-[#DCD4C9]'
                  }`}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
          </div>

          {/* List */}
          <div className="overflow-y-auto divide-y divide-[#ECE5DC] flex-1">
            {visibleItems.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[#6F6860] space-y-1">
                <Bell className="w-7 h-7 text-[#DCD4C9] mx-auto" />
                <p className="font-bold text-[#18231C]">Sin notificaciones pendientes</p>
                <p className="text-[11px]">
                  {groupFilter === 'cierres'
                    ? 'Cuando los locales suban un cierre de caja aparecerá aquí la comparativa diaria.'
                    : isAdmin && adminMode === 'smart'
                      ? 'Cuando haya cierres, demoras, pedidos en local, completos o retiros para confirmar aparecerán acá.'
                      : 'No hay alertas en esta categoría.'}
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                const isRead = readSet.has(item.id);
                const closing = item.closingSummary;

                return (
                  <div
                    key={item.id}
                    className={`px-3.5 py-2.5 transition-colors ${
                      isRead
                        ? 'bg-white opacity-80 hover:opacity-100'
                        : 'bg-amber-50/40 hover:bg-amber-50/75'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] flex items-center justify-center shrink-0 mt-0.5">
                        {renderGroupIcon(item.group)}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (closing) {
                            handleOpenClosingModal(item);
                          } else {
                            if (!isRead) onMarkRead(item.id);
                            setOpen(false);
                            onAction(item);
                          }
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-0.2 rounded-xs border text-[9px] font-black uppercase ${item.badgeClass}`}
                          >
                            {item.badgeText}
                          </span>
                          {closing?.isConsolidated && (
                            <span className="px-1.5 py-0.2 rounded-xs border border-[#18231C]/20 bg-[#18231C] text-[#FDB813] text-[9px] font-black uppercase">
                              Consolidado
                            </span>
                          )}
                          {!isRead && (
                            <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                          )}
                        </div>
                        <p className="text-xs font-bold text-[#18231C] leading-snug mt-1 truncate">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-[#4A453F] leading-snug mt-0.5 line-clamp-2">
                          {item.subtitle}
                        </p>
                        <p className="text-[10px] text-[#6F6860] mt-1 font-mono truncate">
                          {item.meta}
                        </p>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {closing && (
                          <button
                            type="button"
                            onClick={() => handleOpenClosingModal(item)}
                            aria-label={`Abrir comparativa completa de ${item.title}`}
                            className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#18231C] bg-[#FAF8F5] hover:bg-[#18231C] hover:text-[#FDB813] border border-[#DCD4C9] rounded-xs cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap"
                            title="Abrir comparativa en ventana ampliada"
                          >
                            <Maximize2 className="w-3 h-3 shrink-0" />
                            <span>Ver</span>
                          </button>
                        )}
                        {!isRead && (
                          <button
                            type="button"
                            onClick={() => onMarkRead(item.id)}
                            title="Marcar como leída"
                            aria-label={`Marcar como leída: ${item.title}`}
                            className="p-1 text-[#6F6860] hover:text-emerald-700 hover:bg-emerald-50 rounded-xs cursor-pointer shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeClosingItem && activeClosingItem.closingSummary && (
        <ClosingComparisonModal
          item={activeClosingItem}
          summary={activeClosingItem.closingSummary}
          closingItems={closingItems}
          onSelectClosingItem={(nextItem) => {
            if (!readSet.has(nextItem.id)) {
              onMarkRead(nextItem.id);
            }
            setActiveClosingItemId(nextItem.id);
          }}
          onClose={() => setActiveClosingItemId(null)}
          onGoToSales={(targetItem) => {
            setActiveClosingItemId(null);
            onAction(targetItem);
          }}
        />
      )}
    </div>
  );
};

