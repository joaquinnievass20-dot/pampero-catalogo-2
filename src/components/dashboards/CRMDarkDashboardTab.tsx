import React, { useMemo, useState } from 'react';
import {
  CRMOrder,
  CRMOrderShortageItem,
  CRMTask,
  LeadVisit,
  SalesModuleAppearanceConfig,
  SupplierOrder,
} from '../../types';
import type { KanbanColumnConfig } from '../../services/firebase';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
} from '../../utils/salesHelpers';
import { branchMatches } from '../../utils/rrhhBranches';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import { useRealStaffAccounts } from '../../utils/staffHelpers';
import { resolveCanonicalSellerName } from '../../utils/teamAccountsRules';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  Filter,
  Package,
  Truck,
  Users,
} from 'lucide-react';

interface CRMDarkDashboardTabProps {
  orders: CRMOrder[];
  visits: LeadVisit[];
  tasks: CRMTask[];
  shortages: CRMOrderShortageItem[];
  supplierOrders: SupplierOrder[];
  visitColumns: KanbanColumnConfig[];
  companyColumns: KanbanColumnConfig[];
  taskColumns: KanbanColumnConfig[];
  branchOptions: string[];
  appearanceConfig?: SalesModuleAppearanceConfig;
}

const daysBetween = (fromStr?: string, toStr?: string): number => {
  if (!fromStr || !toStr) return 0;
  const a = new Date(fromStr.length <= 10 ? `${fromStr}T00:00:00` : fromStr).getTime();
  const b = new Date(toStr.length <= 10 ? `${toStr}T00:00:00` : toStr).getTime();
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / (1000 * 60 * 60 * 24)));
};

export const CRMDarkDashboardTab: React.FC<CRMDarkDashboardTabProps> = ({
  orders,
  visits,
  tasks,
  shortages,
  supplierOrders,
  visitColumns,
  companyColumns,
  taskColumns,
  branchOptions,
  appearanceConfig,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';
  const todayIso = getTodayIsoLocal();

  const [branchFilter, setBranchFilter] = useState<string>('todas');
  const { staffAccounts } = useRealStaffAccounts();

  const scopedOrders = useMemo(
    () => orders.filter((o) => !o.deletedFromCRM && branchMatches(o.branch, branchFilter)),
    [orders, branchFilter]
  );
  const scopedVisits = useMemo(
    () => visits.filter((v) => branchMatches(v.branch, branchFilter)),
    [visits, branchFilter]
  );
  const scopedTasks = useMemo(
    () => tasks.filter((t) => branchMatches(t.branch, branchFilter)),
    [tasks, branchFilter]
  );
  const scopedSuppliers = useMemo(
    () => supplierOrders.filter((s) => branchMatches(s.branchDestination, branchFilter)),
    [supplierOrders, branchFilter]
  );
  const scopedShortages = useMemo(
    () => shortages.filter((sh) => branchMatches(sh.branch, branchFilter)),
    [shortages, branchFilter]
  );

  // =========================================================================
  // 1. ETAPAS KANBAN + LEAD TIME (TIEMPO PROMEDIO POR ETAPA EN DÍAS)
  // =========================================================================
  const pipelineStats = useMemo(() => {
    const activeOrders = scopedOrders.filter((o) => o.status !== 'entregado' && o.status !== 'cancelado' && !o.archivedToHistory);
    const closedOrders = scopedOrders.filter((o) => o.status === 'entregado' || o.archivedToHistory);

    const stageLeadTime = companyColumns.map((col) => {
      const inStage = scopedOrders.filter(
        (o) =>
          (o.columnId && o.columnId === col.id) ||
          (!o.columnId && o.status === col.id)
      );
      const totalAmt = inStage.reduce((acc, o) => acc + (Number(o.totalEstimated) || 0), 0);
      let daysSum = 0;
      inStage.forEach((o) => {
        const start = o.date || o.createdAt || todayIso;
        const end = o.retiredAt || o.archivedAt || todayIso;
        daysSum += daysBetween(start, end);
      });
      return {
        id: col.id,
        title: fixUtf8Encoding(col.title),
        count: inStage.length,
        totalAmt,
        avgDays: inStage.length > 0 ? Math.round((daysSum / inStage.length) * 10) / 10 : 0,
      };
    });

    let closedLeadSum = 0;
    closedOrders.forEach((o) => {
      closedLeadSum += daysBetween(o.date || o.createdAt || todayIso, o.retiredAt || o.archivedAt || o.updatedAt || todayIso);
    });
    const avgCloseDays = closedOrders.length > 0 ? Math.round((closedLeadSum / closedOrders.length) * 10) / 10 : 0;

    // Etapas de visitas y tareas
    const visitStages = visitColumns.map((col) => ({
      id: col.id,
      title: fixUtf8Encoding(col.title),
      count: scopedVisits.filter((v) => (v.columnId || v.status) === col.id).length,
    }));

    const taskStages = taskColumns.map((col) => ({
      id: col.id,
      title: fixUtf8Encoding(col.title),
      count: scopedTasks.filter((t) => t.columnId === col.id).length,
    }));

    const pendingTasks = scopedTasks.filter((t) => Number(t.progressPercent || 0) < 100).length;

    return {
      activeCount: activeOrders.length,
      activeTotal: activeOrders.reduce((acc, o) => acc + (Number(o.totalEstimated) || 0), 0),
      closedCount: closedOrders.length,
      avgCloseDays,
      stageLeadTime,
      visitStages,
      taskStages,
      pendingTasks,
    };
  }, [scopedOrders, scopedVisits, scopedTasks, companyColumns, visitColumns, taskColumns, todayIso]);

  // =========================================================================
  // 2. MAPA DE COBRANZA DE PEDIDOS ACTIVOS (SIN SEÑA / PARCIAL / 100%)
  // =========================================================================
  const paymentStats = useMemo(() => {
    const active = scopedOrders.filter((o) => o.status !== 'cancelado' && !o.archivedToHistory);
    let noDeposit = { count: 0, total: 0, balance: 0 };
    let partial = { count: 0, total: 0, paid: 0, balance: 0 };
    let paidFull = { count: 0, total: 0 };

    active.forEach((o) => {
      const est = Number(o.totalEstimated) || 0;
      const paid = Number(o.amountPaid) || 0;
      const bal = Math.max(0, est - paid);
      if (o.paymentStatus === 'total' || (est > 0 && paid >= est)) {
        paidFull.count += 1;
        paidFull.total += est;
      } else if (o.paymentStatus === 'parcial' || paid > 0) {
        partial.count += 1;
        partial.total += est;
        partial.paid += paid;
        partial.balance += bal;
      } else {
        noDeposit.count += 1;
        noDeposit.total += est;
        noDeposit.balance += est;
      }
    });

    const totalPendingStreet = noDeposit.balance + partial.balance;
    return {
      totalActive: active.length,
      noDeposit,
      partial,
      paidFull,
      totalPendingStreet,
    };
  }, [scopedOrders]);

  // =========================================================================
  // 3. CUMPLIMIENTO DE PROVEEDORES (OTIF) & FALTANTES RECURRENTES
  // =========================================================================
  const supplierStats = useMemo(() => {
    const bySup = new Map<
      string,
      { name: string; total: number; complete: number; incomplete: number; delaySum: number; delayCount: number; onTime: number }
    >();

    scopedSuppliers.forEach((so) => {
      const name = fixUtf8Encoding(so.supplierName || 'Sin proveedor').trim();
      const cur = bySup.get(name) || {
        name,
        total: 0,
        complete: 0,
        incomplete: 0,
        delaySum: 0,
        delayCount: 0,
        onTime: 0,
      };
      cur.total += 1;
      if (so.status === 'recibido_completo') cur.complete += 1;
      if (so.status === 'recibido_incompleto') cur.incomplete += 1;

      if (so.estimatedArrivalDate) {
        const refDate = so.actualArrivalDate || (so.status !== 'recibido_completo' ? todayIso : '');
        if (refDate) {
          const estMs = new Date(`${so.estimatedArrivalDate.slice(0, 10)}T00:00:00`).getTime();
          const actMs = new Date(`${refDate.slice(0, 10)}T00:00:00`).getTime();
          if (!isNaN(estMs) && !isNaN(actMs)) {
            const diffDays = Math.round((actMs - estMs) / (1000 * 60 * 60 * 24));
            if (so.actualArrivalDate) {
              cur.delaySum += Math.max(0, diffDays);
              cur.delayCount += 1;
              if (diffDays <= 0) cur.onTime += 1;
            } else if (diffDays > 0) {
              cur.delaySum += diffDays;
              cur.delayCount += 1;
            }
          }
        }
      }
      bySup.set(name, cur);
    });

    const list = Array.from(bySup.values())
      .map((s) => ({
        ...s,
        otifPct: s.complete + s.incomplete > 0 ? (s.complete / (s.complete + s.incomplete)) * 100 : 0,
        avgDelayDays: s.delayCount > 0 ? Math.round((s.delaySum / s.delayCount) * 10) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total);

    // Top faltantes recurrentes (artículo + talle)
    const shortMap = new Map<string, { label: string; supplier: string; units: number; cases: number }>();
    scopedShortages.forEach((sh) => {
      const label = `${fixUtf8Encoding(sh.productName || sh.productCode)} · T.${sh.size || '—'}`;
      const key = label.toLowerCase();
      const cur = shortMap.get(key) || {
        label,
        supplier: fixUtf8Encoding(sh.supplier || 'Sin prov.'),
        units: 0,
        cases: 0,
      };
      cur.units += Math.max(1, Number(sh.quantity) || 1);
      cur.cases += 1;
      shortMap.set(key, cur);
    });

    const topShortages = Array.from(shortMap.values())
      .sort((a, b) => b.units - a.units)
      .slice(0, 8);

    return {
      list,
      topShortages,
      totalShortageUnits: scopedShortages.reduce((acc, s) => acc + (Number(s.quantity) || 0), 0),
    };
  }, [scopedSuppliers, scopedShortages, todayIso]);

  // =========================================================================
  // 4. EFECTIVIDAD DE VISITAS COMERCIALES POR VENDEDOR
  // =========================================================================
  const sellerEffectiveness = useMemo(() => {
    const map = new Map<string, { visits: number; promoted: number; orders: number; ordersTotal: number }>();

    scopedVisits.forEach((v) => {
      const sel = resolveCanonicalSellerName(
        fixUtf8Encoding(v.seller || ''),
        staffAccounts,
        {
          fallback: 'Sin asignar',
          configuredBranchNames: branchOptions,
          includeBranchLabels: true,
        }
      );
      const cur = map.get(sel) || { visits: 0, promoted: 0, orders: 0, ordersTotal: 0 };
      cur.visits += 1;
      if (v.promotedOrderId || v.status === 'cerrada' || v.status === 'presupuesto_enviado') {
        cur.promoted += 1;
      }
      map.set(sel, cur);
    });

    scopedOrders.forEach((o) => {
      const sel = resolveCanonicalSellerName(
        fixUtf8Encoding(o.seller || ''),
        staffAccounts,
        {
          fallback: 'Sin asignar',
          configuredBranchNames: branchOptions,
          includeBranchLabels: true,
        }
      );
      const cur = map.get(sel) || { visits: 0, promoted: 0, orders: 0, ordersTotal: 0 };
      cur.orders += 1;
      cur.ordersTotal += Number(o.totalEstimated) || 0;
      map.set(sel, cur);
    });

    return Array.from(map.entries())
      .map(([seller, v]) => ({
        seller,
        ...v,
        convPct: v.visits > 0 ? Math.min(100, (v.promoted / v.visits) * 100) : 0,
      }))
      .sort((a, b) => b.ordersTotal - a.ordersTotal);
  }, [scopedVisits, scopedOrders, staffAccounts, branchOptions]);

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header + Filtro Sucursal */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-[0.22em] block">
            TABLERO DE GESTIÓN / CRM · EMPRESAS, PROVEEDORES &amp; COBRANZAS
          </span>
          <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
            Pipeline Comercial, Lead Time, Cumplimiento OTIF &amp; Saldos en Calle
          </h3>
        </div>

        <div className="bg-[#252525] border border-white/10 rounded-xs p-2.5 flex items-center gap-2.5">
          <Filter className="w-4 h-4 text-[#FDB813] shrink-0" />
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
          >
            <option value="todas">Todas las sucursales</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 Scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Pipeline Activo</span>
            <Building2 className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {pipelineStats.activeCount} pedidos
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Est.: <strong className="text-[#FDB813]">{formatARSCompact(pipelineStats.activeTotal)}</strong> · {pipelineStats.closedCount} entregados
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Saldo a Cobrar en Calle</span>
            <DollarSign className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <p className="text-lg font-black text-rose-400 tabular-nums mt-1">
            {formatARSCompact(paymentStats.totalPendingStreet)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {paymentStats.noDeposit.count} sin seña · {paymentStats.partial.count} con pago parcial
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Lead Time Promedio</span>
            <Clock className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-black text-sky-400 tabular-nums mt-1">
            {pipelineStats.avgCloseDays} días
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Desde carga hasta entrega · {pipelineStats.pendingTasks} tareas abiertas
          </p>
        </div>

        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Pedidos a Proveedores</span>
            <Truck className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {scopedSuppliers.length} órdenes
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {scopedShortages.length} faltantes ({supplierStats.totalShortageUnits} prendas)
          </p>
        </div>
      </div>

      {/* FILA 1: LEAD TIME POR ETAPA DEL KANBAN + MAPA DE COBRANZA DE PEDIDOS ACTIVOS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Etapas Kanban &amp; Tiempo Promedio (Lead Time por Etapa)
            </h4>
            <p className="text-[11px] text-neutral-400">
              Detecta en qué columna se frenan más días los pedidos de empresas
            </p>
          </div>
          <div className="space-y-2.5">
            {(() => {
              const maxDays = Math.max(1, ...pipelineStats.stageLeadTime.map((s) => s.avgDays));
              return pipelineStats.stageLeadTime.map((st) => {
                const col = st.avgDays > 15 ? '#F43F5E' : st.avgDays > 7 ? '#FDB813' : '#10B981';
                return (
                  <div key={st.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-neutral-200 truncate">
                        {st.title}{' '}
                        <span className="text-neutral-500 font-mono">({st.count})</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums shrink-0" style={{ color: col }}>
                        <strong>{st.avgDays}d prom.</strong> · {formatARSCompact(st.totalAmt)}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        style={{
                          width: `${st.count > 0 ? Math.max(5, (st.avgDays / maxDays) * 100) : 0}%`,
                          backgroundColor: col,
                        }}
                        className="h-full"
                      />
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Mapa de Cobranza de Pedidos Activos
            </h4>
            <p className="text-[11px] text-neutral-400">
              Estado de señas y saldo total pendiente de cobro
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase text-rose-400 block">Sin Seña (0%)</span>
                <span className="text-xs text-neutral-400">{paymentStats.noDeposit.count} pedidos</span>
              </div>
              <div className="text-right font-mono tabular-nums">
                <strong className="text-sm text-rose-400 block">{formatARS(paymentStats.noDeposit.balance)}</strong>
                <span className="text-[10px] text-neutral-500">pendiente</span>
              </div>
            </div>

            <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase text-[#FDB813] block">Pago Parcial / Señado</span>
                <span className="text-xs text-neutral-400">
                  {paymentStats.partial.count} pedidos · cobrado {formatARSCompact(paymentStats.partial.paid)}
                </span>
              </div>
              <div className="text-right font-mono tabular-nums">
                <strong className="text-sm text-[#FDB813] block">{formatARS(paymentStats.partial.balance)}</strong>
                <span className="text-[10px] text-neutral-500">saldo restante</span>
              </div>
            </div>

            <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase text-emerald-400 block">Pagados al 100%</span>
                <span className="text-xs text-neutral-400">{paymentStats.paidFull.count} pedidos</span>
              </div>
              <div className="text-right font-mono tabular-nums">
                <strong className="text-sm text-emerald-400 block">{formatARS(paymentStats.paidFull.total)}</strong>
                <span className="text-[10px] text-neutral-500">cancelado</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* FILA 2: CUMPLIMIENTO DE PROVEEDORES (OTIF) + FALTANTES RECURRENTES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-[#FDB813]" />
                Cumplimiento de Proveedores (OTIF &amp; Demoras)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Pedidos recibidos completos vs incompletos y días promedio de atraso
              </p>
            </div>
          </div>
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-left">Proveedor</th>
                  <th className="py-2 px-2 text-right">Órdenes</th>
                  <th className="py-2 px-2 text-right">Completos</th>
                  <th className="py-2 px-2 text-right">Incompl.</th>
                  <th className="py-2 px-2 text-right">Demora Prom.</th>
                  <th className="py-2 px-2.5 text-right">OTIF %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {supplierStats.list.map((s) => (
                  <tr key={s.name} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-bold text-white truncate max-w-[150px]">{s.name}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{s.total}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-400">{s.complete}</td>
                    <td className={`py-2 px-2 text-right font-mono tabular-nums ${s.incomplete > 0 ? 'text-rose-400 font-bold' : 'text-neutral-500'}`}>
                      {s.incomplete}
                    </td>
                    <td className={`py-2 px-2 text-right font-mono tabular-nums ${s.avgDelayDays > 3 ? 'text-amber-400 font-bold' : 'text-neutral-300'}`}>
                      {s.avgDelayDays}d
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums font-black text-[#FDB813]">
                      {s.otifPct.toFixed(0)}%
                    </td>
                  </tr>
                ))}
                {supplierStats.list.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-neutral-500">
                      Sin pedidos a proveedores registrados aún.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              Artículos &amp; Talles con Más Faltantes
            </h4>
            <p className="text-[11px] text-neutral-400">Faltantes recurrentes en pedidos de Gestión y stock</p>
          </div>
          {supplierStats.topShortages.length === 0 ? (
            <p className="text-xs text-emerald-400 py-8 text-center font-bold">Sin faltantes activos registrados.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {supplierStats.topShortages.map((sh) => {
                const maxU = Math.max(1, supplierStats.topShortages[0].units);
                return (
                  <div key={sh.label} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-neutral-200 truncate">{sh.label}</span>
                      <span className="font-mono text-[11px] font-bold text-rose-400 tabular-nums shrink-0">
                        {sh.units}u ({sh.cases})
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-rose-500/85"
                        style={{ width: `${Math.max(5, (sh.units / maxU) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* FILA 3: EFECTIVIDAD DE VISITAS COMERCIALES POR VENDEDOR + RESUMEN VISITAS/TAREAS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-8 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#FDB813]" />
              Efectividad de Visitas Comerciales &amp; Pedidos por Vendedor
            </h4>
            <p className="text-[11px] text-neutral-400">
              Visitas cargadas, visitas convertidas en presupuesto/pedido y volumen total gestionado
            </p>
          </div>
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-left">Colaborador</th>
                  <th className="py-2 px-2 text-right">Visitas</th>
                  <th className="py-2 px-2 text-right">Avanzadas</th>
                  <th className="py-2 px-2 text-right">Efectiv. %</th>
                  <th className="py-2 px-2 text-right">Pedidos</th>
                  <th className="py-2 px-2.5 text-right">Monto Est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {sellerEffectiveness.map((s) => (
                  <tr key={s.seller} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-bold text-white truncate max-w-[150px]">{s.seller}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{s.visits}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-400">{s.promoted}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-emerald-400">
                      {s.convPct.toFixed(0)}%
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-white">{s.orders}</td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-[#FDB813]">
                      {formatARSCompact(s.ordersTotal)}
                    </td>
                  </tr>
                ))}
                {sellerEffectiveness.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-neutral-500">
                      Sin actividad comercial registrada.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-4 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <Package className="w-4 h-4 text-sky-400" />
              Visitas &amp; Tareas por Etapa
            </h4>
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block">
                Visitas ({scopedVisits.length})
              </span>
              {pipelineStats.visitStages.map((vs) => (
                <div key={vs.id} className="flex items-center justify-between text-xs bg-[#1B1B1B] px-2.5 py-1.5 rounded-xs">
                  <span className="text-neutral-200 truncate">{vs.title}</span>
                  <span className="font-mono font-black text-[#FDB813] tabular-nums">{vs.count}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block">
                Tareas ({scopedTasks.length})
              </span>
              {pipelineStats.taskStages.map((ts) => (
                <div key={ts.id} className="flex items-center justify-between text-xs bg-[#1B1B1B] px-2.5 py-1.5 rounded-xs">
                  <span className="text-neutral-200 truncate">{ts.title}</span>
                  <span className="font-mono font-black text-emerald-400 tabular-nums">{ts.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
