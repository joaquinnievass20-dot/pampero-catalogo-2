import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Banknote,
  BarChart3,
  Calculator,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Filter,
  LayoutDashboard,
  MessageSquare,
  Package,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  AdminManagementNotifMode,
  HubNotificationGroup,
  HubNotificationItem,
} from '../utils/hubNotifications';
import {
  ClosingComparisonSummary,
  formatClosingSummaryForWhatsApp,
  formatSignedDeltaARS,
  formatSignedPct,
} from '../utils/closingComparison';
import { formatARS } from '../utils/salesHelpers';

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
  { key: 'gestion', label: 'Gestión' },
  { key: 'cotizaciones', label: 'Cotiz.' },
  { key: 'chat', label: 'Chat' },
];

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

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
  const [expandedClosingIds, setExpandedClosingIds] = useState<Record<string, boolean>>({});
  const [showAllArticlesIds, setShowAllArticlesIds] = useState<Record<string, boolean>>({});
  const [copiedClosingId, setCopiedClosingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const showClosingsTab = useMemo(
    () => Boolean(canSeeClosings || items.some((i) => i.group === 'cierres')),
    [canSeeClosings, items]
  );

  const visibleTabs = useMemo(
    () => BASE_GROUP_TABS.filter((tab) => tab.key !== 'cierres' || showClosingsTab),
    [showClosingsTab]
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

  const handleCopyClosing = async (summary: ClosingComparisonSummary) => {
    const ok = await copyTextSafe(formatClosingSummaryForWhatsApp(summary));
    if (ok) {
      setCopiedClosingId(summary.id);
      window.setTimeout(() => {
        setCopiedClosingId((prev) => (prev === summary.id ? null : prev));
      }, 2200);
    }
  };

  const renderGroupIcon = (group: HubNotificationGroup) => {
    if (group === 'retiros') return <Banknote className="w-3.5 h-3.5 text-emerald-700" />;
    if (group === 'cierres') return <BarChart3 className="w-3.5 h-3.5 text-[#18231C]" />;
    if (group === 'cotizaciones') return <Calculator className="w-3.5 h-3.5 text-amber-700" />;
    if (group === 'chat') return <MessageSquare className="w-3.5 h-3.5 text-blue-700" />;
    return <LayoutDashboard className="w-3.5 h-3.5 text-[#B9522F]" />;
  };

  const renderClosingDetail = (item: HubNotificationItem, summary: ClosingComparisonSummary) => {
    const showAllArt = Boolean(showAllArticlesIds[summary.id]);
    const articlesToShow = showAllArt ? summary.allArticles : summary.topArticles;
    const isUp = (summary.deltaAmount ?? 0) > 0;
    const isDown = (summary.deltaAmount ?? 0) < 0;
    const activePayments = summary.paymentBreakdown.filter((p) => p.current > 0);
    const isCopied = copiedClosingId === summary.id;

    return (
      <div className="mt-2.5 pt-2.5 border-t border-[#ECE5DC] space-y-2.5 text-[11px]">
        {/* KPIs principales */}
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
            <p className="text-[9px] font-bold uppercase tracking-wider text-[#6F6860]">
              Total vendido
            </p>
            <p className="text-sm font-black text-[#18231C] tabular-nums mt-0.5">
              {formatARS(summary.total)}
            </p>
            {summary.hasPrevious && summary.deltaAmount !== null ? (
              <p
                className={`text-[10px] font-bold mt-0.5 tabular-nums ${
                  isUp ? 'text-emerald-700' : isDown ? 'text-rose-700' : 'text-[#6F6860]'
                }`}
              >
                {isUp ? '▲' : isDown ? '▼' : '='} {formatSignedDeltaARS(summary.deltaAmount)}
                {summary.deltaPct !== null ? ` (${formatSignedPct(summary.deltaPct)})` : ''}
                <span className="block text-[9px] font-normal text-[#6F6860]">
                  vs. {summary.previousDisplayDate} ({formatARS(summary.previousTotal || 0)})
                </span>
              </p>
            ) : (
              <p className="text-[9px] text-[#6F6860] mt-0.5">Primer cierre para comparar</p>
            )}
          </div>

          <div className="p-2 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
            <p className="text-[9px] font-bold uppercase tracking-wider text-[#6F6860]">
              Ticket promedio
            </p>
            <p className="text-sm font-black text-[#18231C] tabular-nums mt-0.5">
              {formatARS(summary.avgTicket)}
            </p>
            <p className="text-[10px] text-[#4A453F] mt-0.5 tabular-nums">
              {summary.invoicesCount} {summary.invoicesCount === 1 ? 'comprobante' : 'comprobantes'}
              {summary.avgTicketDeltaPct !== null && (
                <span
                  className={`ml-1 font-bold ${
                    summary.avgTicketDeltaPct > 0
                      ? 'text-emerald-700'
                      : summary.avgTicketDeltaPct < 0
                        ? 'text-rose-700'
                        : 'text-[#6F6860]'
                  }`}
                >
                  ({formatSignedPct(summary.avgTicketDeltaPct)})
                </span>
              )}
              <span className="block text-[9px] text-[#6F6860]">
                {summary.totalUnits} u. vendidas · {summary.distinctArticlesCount} art.
              </span>
            </p>
          </div>
        </div>

        {/* Locales incluidos cuando es consolidado */}
        {summary.isConsolidated && summary.branchesIncluded.length > 0 && (
          <p className="text-[10px] text-[#4A453F] bg-amber-50/70 border border-amber-200 rounded-xs px-2 py-1">
            <strong className="text-[#18231C]">Locales:</strong>{' '}
            {summary.branchesIncluded.join(' · ')}
          </p>
        )}

        {/* Formas de pago: Mejoraron vs Empeoraron */}
        {summary.hasPrevious ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="p-2 rounded-xs bg-emerald-50/70 border border-emerald-200">
              <div className="flex items-center gap-1 text-[10px] font-black uppercase text-emerald-900 mb-1">
                <TrendingUp className="w-3 h-3 text-emerald-700 shrink-0" />
                <span>Mejoraron ({summary.improvedPayments.length})</span>
              </div>
              {summary.improvedPayments.length === 0 ? (
                <p className="text-[10px] text-emerald-800/75">Sin subas respecto al cierre anterior</p>
              ) : (
                <ul className="space-y-1">
                  {summary.improvedPayments.map((p) => (
                    <li
                      key={p.key}
                      className="flex items-center justify-between gap-1.5 text-[10px] leading-tight"
                    >
                      <span className="font-semibold text-[#18231C] truncate">{p.label}</span>
                      <span className="font-mono font-bold text-emerald-800 whitespace-nowrap tabular-nums">
                        {formatSignedDeltaARS(p.delta)}
                        {p.deltaPct !== null ? ` (${formatSignedPct(p.deltaPct)})` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-2 rounded-xs bg-rose-50/70 border border-rose-200">
              <div className="flex items-center gap-1 text-[10px] font-black uppercase text-rose-900 mb-1">
                <TrendingDown className="w-3 h-3 text-rose-700 shrink-0" />
                <span>Bajaron ({summary.declinedPayments.length})</span>
              </div>
              {summary.declinedPayments.length === 0 ? (
                <p className="text-[10px] text-rose-800/75">Sin bajas respecto al cierre anterior</p>
              ) : (
                <ul className="space-y-1">
                  {summary.declinedPayments.map((p) => (
                    <li
                      key={p.key}
                      className="flex items-center justify-between gap-1.5 text-[10px] leading-tight"
                    >
                      <span className="font-semibold text-[#18231C] truncate">{p.label}</span>
                      <span className="font-mono font-bold text-rose-800 whitespace-nowrap tabular-nums">
                        {formatSignedDeltaARS(p.delta)}
                        {p.deltaPct !== null ? ` (${formatSignedPct(p.deltaPct)})` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          activePayments.length > 0 && (
            <div className="p-2 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
              <p className="text-[10px] font-black uppercase text-[#18231C] mb-1">
                Formas de pago del cierre
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                {activePayments.map((p) => (
                  <div
                    key={p.key}
                    className="flex items-center justify-between gap-1 text-[10px] tabular-nums"
                  >
                    <span className="text-[#4A453F] truncate">{p.label}</span>
                    <span className="font-mono font-bold text-[#18231C] whitespace-nowrap">
                      {formatARS(p.current)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        )}

        {/* Artículos vendidos */}
        {articlesToShow.length > 0 && (
          <div className="p-2 rounded-xs bg-white border border-[#DCD4C9]">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1 text-[10px] font-black uppercase text-[#18231C]">
                <Package className="w-3 h-3 text-[#B9522F] shrink-0" />
                <span>
                  {showAllArt ? 'Todos los artículos vendidos' : 'Artículos más vendidos'}
                </span>
              </div>
              <span className="text-[9px] font-mono text-[#6F6860] tabular-nums">
                {summary.totalUnits} u. total
              </span>
            </div>
            <ul className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
              {articlesToShow.map((art, idx) => (
                <li
                  key={`${art.code}-${idx}`}
                  className="flex items-center justify-between gap-2 text-[10px] py-0.5 border-b border-[#F5F2EC] last:border-b-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#18231C] truncate">{art.description}</p>
                    {art.code && art.code !== '-' && (
                      <p className="text-[9px] font-mono text-[#6F6860] truncate">
                        Cód. {art.code}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <span className="inline-block px-1.5 py-0.2 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[9px] font-black text-[#18231C] mr-1.5">
                      {art.qty} u.
                    </span>
                    <span className="font-mono font-bold text-[#18231C]">
                      {formatARS(art.total)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            {summary.allArticles.length > 5 && (
              <button
                type="button"
                onClick={() =>
                  setShowAllArticlesIds((prev) => ({ ...prev, [summary.id]: !prev[summary.id] }))
                }
                className="mt-1.5 w-full py-1 text-[10px] font-bold uppercase tracking-wider text-[#B9522F] hover:text-[#18231C] bg-[#FAF8F5] hover:bg-amber-50 border border-[#ECE5DC] rounded-xs cursor-pointer transition-colors"
              >
                {showAllArt
                  ? 'Mostrar solo Top 5'
                  : `Ver todos los artículos (${summary.allArticles.length})`}
              </button>
            )}
          </div>
        )}

        {/* Acciones rápidas del cierre */}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => handleCopyClosing(summary)}
            className={`flex-1 py-1.5 px-2.5 rounded-xs border text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              isCopied
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-[#18231C] text-[#FDB813] border-[#18231C] hover:bg-black'
            }`}
          >
            {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{isCopied ? '¡Copiado!' : 'Copiar para WhatsApp'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onAction(item);
            }}
            className="py-1.5 px-2.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-[#FAF8F5] text-[#18231C] text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shrink-0"
          >
            <span>Ventas</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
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

          {/* Smart Admin Filter Strip */}
          {isAdmin && (
            <div className="px-3.5 py-2 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="flex items-center gap-1.5 text-[#4A453F] min-w-0">
                <Filter className="w-3.5 h-3.5 text-[#B9522F] shrink-0" />
                <span className="truncate font-semibold">
                  {adminMode === 'smart'
                    ? 'Cierres, retiros, demoras, llegadas y completas'
                    : 'Mostrando todas (incluye avances de rutina)'}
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
                    ? `Ver todo (+${filteredOutRoutineCount})`
                    : 'Modo Admin'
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
                const isExpanded = Boolean(closing && expandedClosingIds[item.id]);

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
                        aria-expanded={closing ? isExpanded : undefined}
                        onClick={() => {
                          if (!isRead) onMarkRead(item.id);
                          if (closing) {
                            setExpandedClosingIds((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }));
                          } else {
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

                      <div className="flex items-center gap-0.5 shrink-0">
                        {closing && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!isRead) onMarkRead(item.id);
                              setExpandedClosingIds((prev) => ({
                                ...prev,
                                [item.id]: !prev[item.id],
                              }));
                            }}
                            aria-label={
                              isExpanded
                                ? `Ocultar detalle de ${item.title}`
                                : `Ver comparativa de ${item.title}`
                            }
                            aria-expanded={isExpanded}
                            className="p-1 text-[#4A453F] hover:text-[#18231C] hover:bg-[#FAF8F5] rounded-xs cursor-pointer"
                            title={isExpanded ? 'Ocultar detalle' : 'Ver comparativa completa'}
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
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

                    {closing && isExpanded && renderClosingDetail(item, closing)}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

