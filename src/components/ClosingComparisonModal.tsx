import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  ExternalLink,
  Package,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { HubNotificationItem } from '../utils/hubNotifications';
import {
  ClosingComparisonSummary,
  formatClosingSummaryForWhatsApp,
  formatSignedDeltaARS,
  formatSignedPct,
} from '../utils/closingComparison';
import { formatARS } from '../utils/salesHelpers';

interface ClosingComparisonModalProps {
  item: HubNotificationItem;
  summary: ClosingComparisonSummary;
  closingItems: HubNotificationItem[];
  onSelectClosingItem: (item: HubNotificationItem) => void;
  onClose: () => void;
  onGoToSales: (item: HubNotificationItem) => void;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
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

export const ClosingComparisonModal: React.FC<ClosingComparisonModalProps> = ({
  item,
  summary,
  closingItems,
  onSelectClosingItem,
  onClose,
  onGoToSales,
}) => {
  const [articleQuery, setArticleQuery] = useState('');
  const [showAllArticles, setShowAllArticles] = useState(false);
  const [copied, setCopied] = useState(false);

  // Reset local filters whenever user switches to another closing summary
  useEffect(() => {
    setArticleQuery('');
    setShowAllArticles(false);
    setCopied(false);
  }, [summary.id]);

  // Lock body scroll & close on Escape
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const currentIdx = useMemo(
    () => closingItems.findIndex((it) => it.id === item.id),
    [closingItems, item.id]
  );
  const hasMultipleClosings = closingItems.length > 1 && currentIdx >= 0;
  const canGoPrev = hasMultipleClosings && currentIdx > 0;
  const canGoNext = hasMultipleClosings && currentIdx < closingItems.length - 1;

  const isUp = (summary.deltaAmount ?? 0) > 0;
  const isDown = (summary.deltaAmount ?? 0) < 0;

  const invoicesDelta =
    summary.hasPrevious && summary.previousInvoicesCount !== null
      ? summary.invoicesCount - summary.previousInvoicesCount
      : null;

  const visiblePayments = useMemo(
    () =>
      summary.paymentBreakdown
        .filter((p) => p.current > 0 || (summary.hasPrevious && p.previous > 0))
        .sort((a, b) => b.current - a.current || Math.abs(b.delta) - Math.abs(a.delta)),
    [summary.paymentBreakdown, summary.hasPrevious]
  );

  const filteredArticles = useMemo(() => {
    const q = articleQuery.trim().toLowerCase();
    if (!q) return summary.allArticles;
    return summary.allArticles.filter(
      (a) =>
        a.description.toLowerCase().includes(q) ||
        a.code.toLowerCase().includes(q)
    );
  }, [summary.allArticles, articleQuery]);

  const displayedArticles = useMemo(() => {
    if (articleQuery.trim() || showAllArticles) return filteredArticles;
    return filteredArticles.slice(0, 10);
  }, [filteredArticles, articleQuery, showAllArticles]);

  const handleCopy = async () => {
    const ok = await copyTextSafe(formatClosingSummaryForWhatsApp(summary));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-[2px] animate-fadeIn"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="closing-comparison-modal-title"
        className="w-full max-w-4xl max-h-[92vh] bg-white text-[#18231C] border-2 border-[#18231C] rounded-xs shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header ejecutivo */}
        <div className="px-5 sm:px-6 py-4 bg-[#18231C] text-white flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-[#FDB813] font-bold tracking-wide">
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Comparativa de cierre diario</span>
              <span aria-hidden="true" className="text-white/40">
                ·
              </span>
              <span className="text-white/85 font-semibold">
                {summary.isConsolidated ? 'Consolidado general' : 'Por sucursal'}
              </span>
            </div>

            <h2
              id="closing-comparison-modal-title"
              className="text-lg sm:text-2xl font-black text-white tracking-tight leading-snug mt-1"
            >
              {summary.branchLabel}{' '}
              <span className="text-[#FDB813] font-mono font-bold">· {summary.displayDate}</span>
            </h2>

            <p className="text-xs text-[#DCD4C9] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>Cargado por {summary.uploadedBy}</span>
              {summary.hasPrevious && summary.previousDisplayDate && (
                <>
                  <span aria-hidden="true" className="text-white/35">
                    ·
                  </span>
                  <span>Comparado contra el cierre del {summary.previousDisplayDate}</span>
                </>
              )}
              {summary.isConsolidated && summary.branchesIncluded.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-white/35">
                    ·
                  </span>
                  <span>Locales: {summary.branchesIncluded.join(', ')}</span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasMultipleClosings && (
              <div className="hidden sm:flex items-center gap-1 mr-1 bg-white/10 border border-white/15 rounded-xs p-0.5">
                <button
                  type="button"
                  disabled={!canGoPrev}
                  onClick={() => canGoPrev && onSelectClosingItem(closingItems[currentIdx - 1])}
                  aria-label="Cierre anterior en la lista"
                  title="Ver cierre más reciente"
                  className="p-1.5 rounded-xs text-white hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-1.5 text-[11px] font-mono font-bold text-[#FDB813] tabular-nums">
                  {currentIdx + 1}/{closingItems.length}
                </span>
                <button
                  type="button"
                  disabled={!canGoNext}
                  onClick={() => canGoNext && onSelectClosingItem(closingItems[currentIdx + 1])}
                  aria-label="Siguiente cierre en la lista"
                  title="Ver cierre siguiente"
                  className="p-1.5 rounded-xs text-white hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar comparativa de cierre"
              className="p-2 rounded-xs bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Selector rápido de cierres en móvil cuando hay varios */}
        {hasMultipleClosings && (
          <div className="sm:hidden px-4 py-2 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={!canGoPrev}
              onClick={() => canGoPrev && onSelectClosingItem(closingItems[currentIdx - 1])}
              className="px-2.5 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-xs font-bold text-[#18231C] disabled:opacity-40 flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>
            <span className="text-xs font-mono font-bold text-[#4A453F] tabular-nums">
              Cierre {currentIdx + 1} de {closingItems.length}
            </span>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => canGoNext && onSelectClosingItem(closingItems[currentIdx + 1])}
              className="px-2.5 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-xs font-bold text-[#18231C] disabled:opacity-40 flex items-center gap-1 cursor-pointer"
            >
              <span>Siguiente</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Contenido principal con espacio cómodo */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 bg-[#FAF8F5]/40">
          {/* 1. Strip de 4 KPIs */}
          <section aria-label="Indicadores principales del cierre">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* KPI Total Vendido */}
              <div className="p-4 bg-white border border-[#DCD4C9] rounded-xs">
                <p className="text-xs font-bold text-[#6F6860]">Total vendido</p>
                <p className="text-2xl font-black text-[#18231C] font-mono tabular-nums mt-1 leading-tight">
                  {formatARS(summary.total)}
                </p>
                {summary.hasPrevious && summary.deltaAmount !== null ? (
                  <div className="mt-2 space-y-0.5">
                    <p
                      className={`text-xs font-bold font-mono tabular-nums ${
                        isUp
                          ? 'text-emerald-700'
                          : isDown
                            ? 'text-rose-700'
                            : 'text-[#6F6860]'
                      }`}
                    >
                      {isUp ? '▲' : isDown ? '▼' : '='} {formatSignedDeltaARS(summary.deltaAmount)}
                      {summary.deltaPct !== null ? ` (${formatSignedPct(summary.deltaPct)})` : ''}
                    </p>
                    <p className="text-xs text-[#6F6860] tabular-nums">
                      Anterior: {formatARS(summary.previousTotal || 0)}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#6F6860] mt-2">Primer cierre registrado</p>
                )}
              </div>

              {/* KPI Ticket Promedio */}
              <div className="p-4 bg-white border border-[#DCD4C9] rounded-xs">
                <p className="text-xs font-bold text-[#6F6860]">Ticket promedio</p>
                <p className="text-2xl font-black text-[#18231C] font-mono tabular-nums mt-1 leading-tight">
                  {formatARS(summary.avgTicket)}
                </p>
                {summary.hasPrevious && summary.previousAvgTicket !== null ? (
                  <div className="mt-2 space-y-0.5">
                    {summary.avgTicketDeltaPct !== null ? (
                      <p
                        className={`text-xs font-bold font-mono tabular-nums ${
                          summary.avgTicketDeltaPct > 0
                            ? 'text-emerald-700'
                            : summary.avgTicketDeltaPct < 0
                              ? 'text-rose-700'
                              : 'text-[#6F6860]'
                        }`}
                      >
                        {summary.avgTicketDeltaPct > 0
                          ? '▲'
                          : summary.avgTicketDeltaPct < 0
                            ? '▼'
                            : '='}{' '}
                        {formatSignedPct(summary.avgTicketDeltaPct)} vs. cierre anterior
                      </p>
                    ) : (
                      <p className="text-xs text-[#6F6860]">Sin variación porcentual</p>
                    )}
                    <p className="text-xs text-[#6F6860] tabular-nums">
                      Anterior: {formatARS(summary.previousAvgTicket)}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#6F6860] mt-2">Promedio por comprobante</p>
                )}
              </div>

              {/* KPI Comprobantes */}
              <div className="p-4 bg-white border border-[#DCD4C9] rounded-xs">
                <p className="text-xs font-bold text-[#6F6860]">Comprobantes</p>
                <p className="text-2xl font-black text-[#18231C] font-mono tabular-nums mt-1 leading-tight">
                  {summary.invoicesCount}
                </p>
                {invoicesDelta !== null && summary.previousInvoicesCount !== null ? (
                  <div className="mt-2 space-y-0.5">
                    <p
                      className={`text-xs font-bold font-mono tabular-nums ${
                        invoicesDelta > 0
                          ? 'text-emerald-700'
                          : invoicesDelta < 0
                            ? 'text-rose-700'
                            : 'text-[#6F6860]'
                      }`}
                    >
                      {invoicesDelta > 0
                        ? `▲ +${invoicesDelta} comprobantes`
                        : invoicesDelta < 0
                          ? `▼ ${invoicesDelta} comprobantes`
                          : '= Misma cantidad'}
                    </p>
                    <p className="text-xs text-[#6F6860] tabular-nums">
                      Anterior: {summary.previousInvoicesCount}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#6F6860] mt-2">Operaciones facturadas</p>
                )}
              </div>

              {/* KPI Unidades y Artículos */}
              <div className="p-4 bg-white border border-[#DCD4C9] rounded-xs">
                <p className="text-xs font-bold text-[#6F6860]">Unidades vendidas</p>
                <p className="text-2xl font-black text-[#18231C] font-mono tabular-nums mt-1 leading-tight">
                  {summary.totalUnits}
                </p>
                <div className="mt-2 space-y-0.5">
                  <p className="text-xs font-semibold text-[#18231C] tabular-nums">
                    {summary.distinctArticlesCount}{' '}
                    {summary.distinctArticlesCount === 1
                      ? 'artículo distinto'
                      : 'artículos distintos'}
                  </p>
                  <p className="text-xs text-[#6F6860]">Prendas y calzado del cierre</p>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Formas de pago: Mejoraron vs Bajaron + Tabla comparativa completa */}
          <section aria-label="Comparativa de formas de pago" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#B9522F] shrink-0" />
                <h3 className="text-base font-black text-[#18231C]">
                  Formas de pago {summary.hasPrevious ? 'vs. cierre anterior' : 'del cierre'}
                </h3>
              </div>
              {summary.hasPrevious && summary.previousDisplayDate && (
                <span className="text-xs text-[#6F6860] font-mono tabular-nums">
                  {summary.displayDate} vs. {summary.previousDisplayDate}
                </span>
              )}
            </div>

            {summary.hasPrevious && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Mejoraron */}
                <div className="p-4 rounded-xs bg-emerald-50/75 border border-emerald-200">
                  <div className="flex items-center justify-between gap-2 mb-2.5 pb-2 border-b border-emerald-200/80">
                    <div className="flex items-center gap-1.5 text-sm font-black text-emerald-950">
                      <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>Mejoraron</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-800 tabular-nums">
                      {summary.improvedPayments.length}{' '}
                      {summary.improvedPayments.length === 1 ? 'medio' : 'medios'}
                    </span>
                  </div>

                  {summary.improvedPayments.length === 0 ? (
                    <p className="text-sm text-emerald-900/75">
                      Ninguna forma de pago registró subas respecto al cierre anterior.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {summary.improvedPayments.map((p) => (
                        <li
                          key={p.key}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-[#18231C]">{p.label}</span>
                            <span className="text-xs text-emerald-900/75 ml-2 font-mono tabular-nums">
                              ({formatARS(p.current)})
                            </span>
                          </div>
                          <span className="font-mono font-bold text-emerald-800 whitespace-nowrap tabular-nums">
                            {formatSignedDeltaARS(p.delta)}
                            {p.deltaPct !== null ? ` (${formatSignedPct(p.deltaPct)})` : ' (nuevo)'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Bajaron */}
                <div className="p-4 rounded-xs bg-rose-50/75 border border-rose-200">
                  <div className="flex items-center justify-between gap-2 mb-2.5 pb-2 border-b border-rose-200/80">
                    <div className="flex items-center gap-1.5 text-sm font-black text-rose-950">
                      <TrendingDown className="w-4 h-4 text-rose-700 shrink-0" />
                      <span>Bajaron</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-rose-800 tabular-nums">
                      {summary.declinedPayments.length}{' '}
                      {summary.declinedPayments.length === 1 ? 'medio' : 'medios'}
                    </span>
                  </div>

                  {summary.declinedPayments.length === 0 ? (
                    <p className="text-sm text-rose-900/75">
                      Ninguna forma de pago registró bajas respecto al cierre anterior.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {summary.declinedPayments.map((p) => (
                        <li
                          key={p.key}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-[#18231C]">{p.label}</span>
                            <span className="text-xs text-rose-900/75 ml-2 font-mono tabular-nums">
                              ({formatARS(p.current)})
                            </span>
                          </div>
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
            )}

            {/* Tabla completa de medios de pago */}
            {visiblePayments.length > 0 && (
              <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-xs font-bold text-[#4A453F]">
                        <th className="py-2.5 px-4 text-left">Medio de pago</th>
                        <th className="py-2.5 px-4 text-right">Cierre actual</th>
                        <th className="py-2.5 px-4 text-left hidden sm:table-cell w-44">
                          Participación
                        </th>
                        {summary.hasPrevious && (
                          <>
                            <th className="py-2.5 px-4 text-right">Cierre anterior</th>
                            <th className="py-2.5 px-4 text-right">Diferencia</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {visiblePayments.map((p) => {
                        const pUp = p.delta > 0.01;
                        const pDown = p.delta < -0.01;
                        return (
                          <tr key={p.key} className="hover:bg-[#FAF8F5]/70 transition-colors">
                            <td className="py-2.5 px-4 font-semibold text-[#18231C]">
                              {p.label}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-[#18231C] tabular-nums whitespace-nowrap">
                              {formatARS(p.current)}
                            </td>
                            <td className="py-2.5 px-4 hidden sm:table-cell">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-2 bg-[#ECE5DC] rounded-xs overflow-hidden">
                                  <div
                                    className="h-full bg-[#18231C]"
                                    style={{
                                      width: `${Math.min(100, Math.max(0, p.sharePct))}%`,
                                    }}
                                  />
                                </div>
                                <span className="text-xs font-mono text-[#4A453F] tabular-nums w-11 text-right">
                                  {p.sharePct}%
                                </span>
                              </div>
                            </td>
                            {summary.hasPrevious && (
                              <>
                                <td className="py-2.5 px-4 text-right font-mono text-[#6F6860] tabular-nums whitespace-nowrap">
                                  {formatARS(p.previous)}
                                </td>
                                <td
                                  className={`py-2.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                    pUp
                                      ? 'text-emerald-700'
                                      : pDown
                                        ? 'text-rose-700'
                                        : 'text-[#6F6860]'
                                  }`}
                                >
                                  {pUp || pDown ? (
                                    <>
                                      {formatSignedDeltaARS(p.delta)}
                                      {p.deltaPct !== null && (
                                        <span className="text-xs font-semibold ml-1 opacity-85">
                                          ({formatSignedPct(p.deltaPct)})
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    'Sin cambios'
                                  )}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {/* 3. Artículos vendidos */}
          {summary.allArticles.length > 0 && (
            <section aria-label="Artículos vendidos en el cierre" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#B9522F] shrink-0" />
                  <h3 className="text-base font-black text-[#18231C]">
                    Artículos vendidos ({summary.allArticles.length})
                  </h3>
                  <span className="text-xs text-[#6F6860] font-mono tabular-nums">
                    · {summary.totalUnits} u. total
                  </span>
                </div>

                {summary.allArticles.length > 5 && (
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={articleQuery}
                      onChange={(e) => setArticleQuery(e.target.value)}
                      placeholder="Buscar artículo o código..."
                      aria-label="Buscar artículo o código"
                      className="w-full pl-8 pr-3 py-1.5 text-sm bg-white border border-[#DCD4C9] rounded-xs text-[#18231C] placeholder:text-[#8C827A] focus:outline-none focus:border-[#18231C]"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
                {displayedArticles.length === 0 ? (
                  <div className="py-8 px-4 text-center text-sm text-[#6F6860]">
                    No se encontraron artículos que coincidan con “{articleQuery}”.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-xs font-bold text-[#4A453F]">
                          <th className="py-2.5 px-3 text-center w-10">#</th>
                          <th className="py-2.5 px-3 text-left">Artículo</th>
                          <th className="py-2.5 px-3 text-right w-24">Cantidad</th>
                          <th className="py-2.5 px-4 text-right w-36">Total vendido</th>
                          <th className="py-2.5 px-4 text-right hidden sm:table-cell w-24">
                            % ventas
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE5DC]">
                        {displayedArticles.map((art, idx) => {
                          const share =
                            summary.total > 0
                              ? Math.round((art.total / summary.total) * 1000) / 10
                              : 0;
                          return (
                            <tr
                              key={`${art.code}-${idx}`}
                              className="hover:bg-[#FAF8F5]/70 transition-colors"
                            >
                              <td className="py-2.5 px-3 text-center font-mono text-xs text-[#6F6860] tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <p className="font-semibold text-[#18231C] leading-snug">
                                  {art.description}
                                </p>
                                {art.code && art.code !== '-' && (
                                  <p className="text-xs font-mono text-[#6F6860] mt-0.5">
                                    Cód. {art.code}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-[#18231C] tabular-nums whitespace-nowrap">
                                {art.qty} u.
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono font-bold text-[#18231C] tabular-nums whitespace-nowrap">
                                {formatARS(art.total)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-xs text-[#6F6860] tabular-nums hidden sm:table-cell whitespace-nowrap">
                                {share}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {!articleQuery.trim() && filteredArticles.length > 10 && (
                  <div className="p-2.5 bg-[#FAF8F5] border-t border-[#ECE5DC] text-center">
                    <button
                      type="button"
                      onClick={() => setShowAllArticles((v) => !v)}
                      className="px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#B9522F] hover:text-[#18231C] bg-white hover:bg-amber-50 border border-[#DCD4C9] rounded-xs cursor-pointer transition-colors"
                    >
                      {showAllArticles
                        ? 'Mostrar solo Top 10'
                        : `Ver los ${filteredArticles.length} artículos vendidos`}
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Footer con acciones */}
        <div className="px-5 sm:px-6 py-3.5 bg-[#FAF8F5] border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="hidden md:inline text-xs text-[#6F6860]">
            Presioná <kbd className="px-1.5 py-0.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] text-[#18231C]">Esc</kbd> para cerrar
          </span>

          <div className="flex flex-wrap items-center gap-2.5 ml-auto w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleCopy}
              className={`px-4 py-2.5 rounded-xs border text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                copied
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-[#18231C] text-[#FDB813] border-[#18231C] hover:bg-black'
              }`}
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? '¡Copiado!' : 'Copiar para WhatsApp'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToSales(item);
              }}
              className="px-4 py-2.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-amber-50 text-[#18231C] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <span>Ir a Ventas</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-[#ECE5DC]/60 text-[#4A453F] text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
};
