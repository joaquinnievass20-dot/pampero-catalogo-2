import React, { useMemo, useState } from 'react';
import {
  PriceListItem,
  PriceQuoteRecord,
  PriceQuoteStatus,
  PricingSupplier,
  SalesModuleAppearanceConfig,
  SyncablePriceColumnKey,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
} from '../../utils/salesHelpers';
import { computeGrossMarginPct } from '../../utils/pricingEngine';
import {
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncedItemPrice,
  SyncPriceColumnSource,
} from '../../utils/pricingSyncColumn';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import { useRealStaffAccounts } from '../../utils/staffHelpers';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import {
  buildSyncedSellerFilterOptions,
  resolveCanonicalSellerName,
  sellerMatchesFilter,
} from '../../utils/teamAccountsRules';
import {
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  Percent,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';

interface PricingDashboardTabProps {
  quotes: PriceQuoteRecord[];
  priceListItems: PriceListItem[];
  suppliers: PricingSupplier[];
  syncPriceColumn?: SyncPriceColumnSource;
  appearanceConfig?: SalesModuleAppearanceConfig;
}

const MONTH_SHORT_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const formatYmLabel = (ym: string): string => {
  const [y, m] = (ym || '').split('-');
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return ym;
  return `${MONTH_SHORT_ES[idx]} ${y.slice(-2)}`;
};

const FUNNEL_STEPS: Array<{
  key: PriceQuoteStatus;
  label: string;
  color: string;
}> = [
  { key: 'borrador', label: 'Borrador', color: '#9CA3AF' },
  { key: 'pendiente_aprobacion', label: 'Pendiente Control Admin', color: '#F59E0B' },
  { key: 'observada', label: 'Observada / Devuelta', color: '#F43F5E' },
  { key: 'aprobada', label: 'Aprobada por Admin', color: '#38BDF8' },
  { key: 'enviada', label: 'Enviada a Cliente', color: '#FDB813' },
  { key: 'crm_enviada', label: 'Convertida en Pedido CRM', color: '#10B981' },
];

export const PricingDashboardTab: React.FC<PricingDashboardTabProps> = ({
  quotes,
  priceListItems,
  suppliers,
  syncPriceColumn = DEFAULT_SYNC_PRICE_COLUMN,
  appearanceConfig,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';

  const [monthFilter, setMonthFilter] = useState<string>('TODOS');
  const [sellerFilter, setSellerFilter] = useState<string>('TODOS');
  const { staffAccounts } = useRealStaffAccounts();
  const { branchNames: configuredBranchNames } = useConfiguredBranches();

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    quotes.forEach((q) => {
      const ym = (q.dateIso || q.createdAt || '').slice(0, 7);
      if (ym && /^\d{4}-\d{2}$/.test(ym)) set.add(ym);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [quotes]);

  const availableSellers = useMemo(
    () =>
      buildSyncedSellerFilterOptions({
        staffAccounts,
        configuredBranchNames,
        includeBranches: true,
      }),
    [staffAccounts, configuredBranchNames]
  );

  const filteredQuotes = useMemo(() => {
    return quotes.filter((q) => {
      const ym = (q.dateIso || q.createdAt || '').slice(0, 7);
      if (monthFilter !== 'TODOS' && ym !== monthFilter) return false;
      const seller = fixUtf8Encoding(q.createdBySeller || q.createdBy || '').trim();
      if (
        sellerFilter !== 'TODOS' &&
        !sellerMatchesFilter(seller, sellerFilter, staffAccounts, configuredBranchNames)
      ) {
        return false;
      }
      return true;
    });
  }, [quotes, monthFilter, sellerFilter, staffAccounts, configuredBranchNames]);

  // 1. KPIs + Embudo de Cotizaciones (Funnel)
  const funnelStats = useMemo(() => {
    const map = new Map<PriceQuoteStatus, { count: number; total: number }>();
    FUNNEL_STEPS.forEach((s) => map.set(s.key, { count: 0, total: 0 }));

    let totalQuoted = 0;
    let totalWon = 0;
    let wonCount = 0;
    let pendingControlCount = 0;
    let observedCount = 0;
    let approvalHoursSum = 0;
    let approvalHoursCount = 0;

    filteredQuotes.forEach((q) => {
      const amt = Number(q.total) || 0;
      totalQuoted += amt;
      const st = q.status || 'borrador';
      const cur = map.get(st);
      if (cur) {
        cur.count += 1;
        cur.total += amt;
      }
      if (st === 'crm_enviada') {
        totalWon += amt;
        wonCount += 1;
      }
      if (st === 'pendiente_aprobacion') pendingControlCount += 1;
      if (st === 'observada') observedCount += 1;

      if (q.approvalRequestedAt && q.approvedAt) {
        const t1 = new Date(q.approvalRequestedAt).getTime();
        const t2 = new Date(q.approvedAt).getTime();
        if (!isNaN(t1) && !isNaN(t2) && t2 >= t1) {
          approvalHoursSum += (t2 - t1) / (1000 * 60 * 60);
          approvalHoursCount += 1;
        }
      }
    });

    const totalCount = filteredQuotes.length;
    const closeRatePct = totalCount > 0 ? (wonCount / totalCount) * 100 : 0;
    const wonAmountPct = totalQuoted > 0 ? (totalWon / totalQuoted) * 100 : 0;
    const avgApprovalHours =
      approvalHoursCount > 0 ? Math.round((approvalHoursSum / approvalHoursCount) * 10) / 10 : 0;

    const steps = FUNNEL_STEPS.map((s) => {
      const v = map.get(s.key) || { count: 0, total: 0 };
      return {
        ...s,
        count: v.count,
        total: v.total,
        pctCount: totalCount > 0 ? (v.count / totalCount) * 100 : 0,
      };
    });

    return {
      totalCount,
      totalQuoted,
      totalWon,
      wonCount,
      pendingControlCount,
      observedCount,
      closeRatePct,
      wonAmountPct,
      avgApprovalHours,
      steps,
    };
  }, [filteredQuotes]);

  // 2. Evolución Mensual Cotizado vs Convertido a Pedido
  const monthlyEvolution = useMemo(() => {
    const map = new Map<string, { quoted: number; won: number; count: number; wonCount: number }>();
    filteredQuotes.forEach((q) => {
      const ym = (q.dateIso || q.createdAt || '').slice(0, 7);
      if (!ym) return;
      const cur = map.get(ym) || { quoted: 0, won: 0, count: 0, wonCount: 0 };
      const amt = Number(q.total) || 0;
      cur.quoted += amt;
      cur.count += 1;
      if (q.status === 'crm_enviada') {
        cur.won += amt;
        cur.wonCount += 1;
      }
      map.set(ym, cur);
    });
    const list = Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([ym, v]) => ({ ym, label: formatYmLabel(ym), ...v }));
    return {
      list,
      maxVal: Math.max(1, ...list.map((m) => m.quoted)),
    };
  }, [filteredQuotes]);

  // 3. Control de Aprobaciones y Desvíos por Vendedor
  const sellerStats = useMemo(() => {
    const map = new Map<
      string,
      {
        total: number;
        count: number;
        approved: number;
        observed: number;
        pending: number;
        won: number;
        wonAmount: number;
      }
    >();

    filteredQuotes.forEach((q) => {
      const seller = resolveCanonicalSellerName(
        fixUtf8Encoding(q.createdBySeller || q.createdBy || ''),
        staffAccounts,
        {
          fallback: 'Sin asignar',
          configuredBranchNames,
          includeBranchLabels: true,
        }
      );
      const cur = map.get(seller) || {
        total: 0,
        count: 0,
        approved: 0,
        observed: 0,
        pending: 0,
        won: 0,
        wonAmount: 0,
      };
      const amt = Number(q.total) || 0;
      cur.total += amt;
      cur.count += 1;
      if (q.status === 'aprobada' || q.status === 'enviada' || q.status === 'crm_enviada') {
        cur.approved += 1;
      }
      if (q.status === 'observada') cur.observed += 1;
      if (q.status === 'pendiente_aprobacion') cur.pending += 1;
      if (q.status === 'crm_enviada') {
        cur.won += 1;
        cur.wonAmount += amt;
      }
      map.set(seller, cur);
    });

    return Array.from(map.entries())
      .map(([seller, v]) => ({
        seller,
        ...v,
        closePct: v.count > 0 ? (v.won / v.count) * 100 : 0,
        obsPct: v.count > 0 ? (v.observed / v.count) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [filteredQuotes, staffAccounts, configuredBranchNames]);

  // 4. Evolución de Listas, Aumentos por Proveedor y Márgenes por Rubro
  const catalogStats = useMemo(() => {
    const activeItems = priceListItems.filter((i) => !i.hidden);
    const bySector = new Map<string, { count: number; marginSum: number; marginCount: number; avgPrice: number }>();

    activeItems.forEach((item) => {
      const sec = String(item.sector || 'OTROS');
      const cur = bySector.get(sec) || { count: 0, marginSum: 0, marginCount: 0, avgPrice: 0 };
      const refLista = getSyncedItemPrice(item, syncPriceColumn) || Number(item.lista || item.publico || 0);
      cur.count += 1;
      cur.avgPrice += refLista;
      if (Number(item.costo || 0) > 0 && refLista > 0) {
        cur.marginSum += computeGrossMarginPct(Number(item.costo), refLista);
        cur.marginCount += 1;
      }
      bySector.set(sec, cur);
    });

    const sectors = Array.from(bySector.entries())
      .map(([sector, v]) => ({
        sector,
        count: v.count,
        avgMargin: v.marginCount > 0 ? Math.round((v.marginSum / v.marginCount) * 10) / 10 : 0,
        avgPrice: v.count > 0 ? v.avgPrice / v.count : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const supplierUpdates = suppliers
      .map((s) => {
        const itemCount = activeItems.filter(
          (i) => i.supplierId === s.id || (i.supplierName || '').toLowerCase() === s.name.toLowerCase()
        ).length;
        return {
          id: s.id,
          name: fixUtf8Encoding(s.name),
          lastPct: typeof s.lastBulkUpdatePct === 'number' ? s.lastBulkUpdatePct : null,
          lastAt: s.lastBulkUpdateAt || '',
          itemCount,
          listType: s.defaultPriceListType || 'COSTO',
        };
      })
      .sort((a, b) => (b.lastPct ?? -999) - (a.lastPct ?? -999));

    // Top artículos más cotizados
    const prodMap = new Map<string, { code: string; name: string; units: number; amount: number; quotesCount: number }>();
    filteredQuotes.forEach((q) => {
      (q.items || []).forEach((line) => {
        const key = (line.code || line.name || '').trim().toUpperCase();
        if (!key) return;
        const cur = prodMap.get(key) || {
          code: line.code || '—',
          name: fixUtf8Encoding(line.name || key),
          units: 0,
          amount: 0,
          quotesCount: 0,
        };
        cur.units += Number(line.quantity) || 0;
        cur.amount += Number(line.totalLine) || 0;
        cur.quotesCount += 1;
        prodMap.set(key, cur);
      });
    });

    const topQuotedProducts = Array.from(prodMap.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);

    const avgMarginGlobal = (() => {
      let sum = 0;
      let c = 0;
      activeItems.forEach((i) => {
        const refLista = getSyncedItemPrice(i, syncPriceColumn) || Number(i.lista || 0);
        if (Number(i.costo || 0) > 0 && refLista > 0) {
          sum += computeGrossMarginPct(Number(i.costo), refLista);
          c += 1;
        }
      });
      return c > 0 ? Math.round((sum / c) * 10) / 10 : 0;
    })();

    return {
      totalItems: activeItems.length,
      avgMarginGlobal,
      sectors,
      supplierUpdates,
      topQuotedProducts,
    };
  }, [priceListItems, suppliers, filteredQuotes, syncPriceColumn]);

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header + Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-[0.22em] block">
            TABLERO DE PRECIOS &amp; PRESUPUESTOS · CONTROL COMERCIAL
          </span>
          <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
            Embudo de Cotizaciones, Aprobaciones &amp; Evolución de Listas
          </h3>
        </div>

        <div className="bg-[#252525] border border-white/10 rounded-xs p-2.5 flex flex-wrap items-center gap-3">
          <Filter className="w-4 h-4 text-[#FDB813] shrink-0" />
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
          >
            <option value="TODOS">Todos los meses</option>
            {availableMonths.map((ym) => (
              <option key={ym} value={ym}>
                {formatYmLabel(ym)} ({ym})
              </option>
            ))}
          </select>
          <select
            value={sellerFilter}
            onChange={(e) => setSellerFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
          >
            <option value="TODOS">Todos los vendedores</option>
            {availableSellers.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 Scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Total Cotizado</span>
            <FileText className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {formatARSCompact(funnelStats.totalQuoted)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {funnelStats.totalCount} cotizaciones · Ganado: <strong className="text-emerald-400">{formatARSCompact(funnelStats.totalWon)}</strong>
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Tasa de Cierre a Gestión</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-emerald-400 tabular-nums mt-1">
            {funnelStats.closeRatePct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {funnelStats.wonCount} convertidas · {funnelStats.wonAmountPct.toFixed(1)}% del monto
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Control Administrativo</span>
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <p className="text-lg font-black text-amber-400 tabular-nums mt-1">
            {funnelStats.pendingControlCount} pendientes
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {funnelStats.observedCount} observadas · Respuesta prom.: <strong className="text-white">{funnelStats.avgApprovalHours}h</strong>
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Margen Promedio Lista</span>
            <Percent className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-black text-sky-400 tabular-nums mt-1">
            {catalogStats.avgMarginGlobal}%
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {catalogStats.totalItems} artículos activos · {suppliers.length} proveedores
          </p>
        </div>
      </div>

      {/* FILA 1: EMBUDO DE COTIZACIONES + EVOLUCIÓN MENSUAL COTIZADO VS GANADO */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Embudo de Cotizaciones (Funnel de Aprobación y Cierre)
            </h4>
            <p className="text-[11px] text-neutral-400">
              Distribución por etapa desde Borrador hasta Pedido en Gestión
            </p>
          </div>
          <div className="space-y-2.5">
            {funnelStats.steps.map((st) => (
              <div key={st.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-neutral-200">{st.label}</span>
                  <span className="font-mono text-[11px] tabular-nums shrink-0" style={{ color: st.color }}>
                    <strong>{st.count}</strong> ({st.pctCount.toFixed(0)}%) · {formatARSCompact(st.total)}
                  </span>
                </div>
                <div className="w-full h-3 bg-[#1B1B1B] rounded-xs overflow-hidden">
                  <div
                    style={{
                      width: `${st.count > 0 ? Math.max(4, st.pctCount) : 0}%`,
                      backgroundColor: st.color,
                    }}
                    className="h-full transition-all duration-300"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Evolución Mensual · $ Cotizado vs $ Convertido a Pedido
              </h4>
              <p className="text-[11px] text-neutral-400">Comparativa de presupuesto generado frente a cierre real</p>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-bold">
              <span className="flex items-center gap-1 text-neutral-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#FDB813] inline-block" /> Cotizado
              </span>
              <span className="flex items-center gap-1 text-neutral-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Ganado Gestión
              </span>
            </div>
          </div>

          {monthlyEvolution.list.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin cotizaciones cargadas para graficar.</p>
          ) : (
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[420px] flex items-end gap-2.5 h-44 pt-5 px-1 border-b border-white/10">
                {monthlyEvolution.list.map((m) => (
                  <div key={m.ym} className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-[46px]">
                    <span className="text-[9px] font-mono text-neutral-300 tabular-nums">
                      {formatARSCompact(m.quoted)}
                    </span>
                    <div className="w-full h-28 flex items-end justify-center gap-1">
                      <div
                        className="w-3.5 sm:w-4 bg-[#FDB813] rounded-t-xs"
                        style={{ height: `${m.quoted > 0 ? Math.max(6, (m.quoted / monthlyEvolution.maxVal) * 100) : 2}%` }}
                        title={`${m.label} Cotizado: ${formatARS(m.quoted)} (${m.count})`}
                      />
                      <div
                        className="w-3.5 sm:w-4 bg-emerald-500 rounded-t-xs"
                        style={{ height: `${m.won > 0 ? Math.max(6, (m.won / monthlyEvolution.maxVal) * 100) : 2}%` }}
                        title={`${m.label} Ganado: ${formatARS(m.won)} (${m.wonCount})`}
                      />
                    </div>
                    <span className="text-[9.5px] font-mono text-neutral-400 whitespace-nowrap">{m.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FILA 2: CONTROL DE APROBACIONES POR VENDEDOR + TOP ARTÍCULOS COTIZADOS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#FDB813]" />
                Desempeño &amp; Control de Aprobaciones por Vendedor
              </h4>
              <p className="text-[11px] text-neutral-400">
                Cantidad cotizada, observadas/devueltas por Admin y tasa de cierre
              </p>
            </div>
          </div>

          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-left">Vendedor</th>
                  <th className="py-2 px-2 text-right">Cotiz.</th>
                  <th className="py-2 px-2 text-right">Observ.</th>
                  <th className="py-2 px-2 text-right">Aprob.</th>
                  <th className="py-2 px-2 text-right">Cierre %</th>
                  <th className="py-2 px-2.5 text-right">Total Cotizado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {sellerStats.map((s) => (
                  <tr key={s.seller} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-bold text-white truncate max-w-[140px]">{s.seller}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{s.count}</td>
                    <td className={`py-2 px-2 text-right font-mono tabular-nums font-bold ${s.observed > 0 ? 'text-rose-400' : 'text-neutral-500'}`}>
                      {s.observed}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-400">{s.approved}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-emerald-400">
                      {s.closePct.toFixed(0)}%
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-[#FDB813]">
                      {formatARSCompact(s.total)}
                    </td>
                  </tr>
                ))}
                {sellerStats.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-neutral-500">
                      Sin cotizaciones registradas aún.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Top Artículos Más Cotizados
              </h4>
              <p className="text-[11px] text-neutral-400">Prendas con mayor volumen presupuestado</p>
            </div>
            <TrendingUp className="w-4 h-4 text-[#FDB813]" />
          </div>
          {catalogStats.topQuotedProducts.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin líneas cotizadas aún.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {catalogStats.topQuotedProducts.map((p) => {
                const maxAmt = Math.max(1, catalogStats.topQuotedProducts[0].amount);
                return (
                  <div key={p.code + p.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-neutral-200 truncate">
                        <span className="font-mono text-neutral-500 mr-1">{p.code}</span>
                        {p.name}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-[#FDB813] tabular-nums shrink-0">
                        {p.units}u · {formatARSCompact(p.amount)}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-[#FDB813]"
                        style={{ width: `${Math.max(4, (p.amount / maxAmt) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* FILA 3: EVOLUCIÓN DE LISTAS & AUMENTOS POR PROVEEDOR + MARGEN POR RUBRO */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Últimos Aumentos de Proveedores (Inflación de Listas)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Variación % registrada en la última actualización masiva por proveedor
              </p>
            </div>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>

          {catalogStats.supplierUpdates.length === 0 ? (
            <p className="text-xs text-neutral-500 py-6 text-center">Sin proveedores cargados en Precios.</p>
          ) : (
            <div className="overflow-x-auto max-h-60 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                  <tr>
                    <th className="py-2 px-2.5 text-left">Proveedor</th>
                    <th className="py-2 px-2 text-right">Artículos</th>
                    <th className="py-2 px-2 text-right">Último Aumento</th>
                    <th className="py-2 px-2.5 text-right">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {catalogStats.supplierUpdates.map((sup) => (
                    <tr key={sup.id} className="hover:bg-white/5">
                      <td className="py-2 px-2.5 font-bold text-white truncate max-w-[160px]">{sup.name}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{sup.itemCount}</td>
                      <td
                        className={`py-2 px-2 text-right font-mono tabular-nums font-black ${
                          sup.lastPct === null
                            ? 'text-neutral-500'
                            : sup.lastPct > 10
                              ? 'text-rose-400'
                              : sup.lastPct > 0
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                        }`}
                      >
                        {sup.lastPct === null ? 'Sin ajuste' : `${sup.lastPct > 0 ? '+' : ''}${sup.lastPct}%`}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-[11px] text-neutral-400">
                        {sup.lastAt ? sup.lastAt.slice(0, 10) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Margen Bruto Promedio por Rubro de Lista
            </h4>
            <p className="text-[11px] text-neutral-400">Rentabilidad teórica promedio sobre precio de lista</p>
          </div>
          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
            {catalogStats.sectors.map((sec) => {
              const col = sec.avgMargin >= 35 ? '#10B981' : sec.avgMargin >= 20 ? '#FDB813' : '#F43F5E';
              return (
                <div key={sec.sector} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-neutral-200 truncate">{sec.sector}</span>
                    <span className="font-mono text-[11px] tabular-nums shrink-0" style={{ color: col }}>
                      <strong>{sec.avgMargin}%</strong> · {sec.count} art. (Prom. {formatARSCompact(sec.avgPrice)})
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                    <div
                      style={{ width: `${Math.min(100, Math.max(4, sec.avgMargin))}%`, backgroundColor: col }}
                      className="h-full"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
