import React, { useMemo, useState } from 'react';
import {
  CRMExpense,
  CRMSale,
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  PettyCashMovement,
  PriceListItem,
  PricingSupplier,
  SalesCashWithdrawalRecord,
  SalesCuentaCorrienteRecord,
  SalesModuleAppearanceConfig,
  SyncablePriceColumnKey,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import { branchMatches } from '../../utils/rrhhBranches';
import { computeGrossMarginPct } from '../../utils/pricingEngine';
import {
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncedItemPrice,
  SyncPriceColumnSource,
} from '../../utils/pricingSyncColumn';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Filter,
  Landmark,
  Percent,
  PieChart as PieChartIcon,
  Receipt,
  Scale,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';

interface CostsDarkDashboardTabProps {
  sales: CRMSale[];
  expenses: CRMExpense[];
  invoices: ExpenseInvoiceRecord[];
  checks: FinancialCheckRecord[];
  pettyCash: PettyCashMovement[];
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  cashWithdrawals: SalesCashWithdrawalRecord[];
  priceListItems: PriceListItem[];
  syncPriceColumn?: SyncPriceColumnSource;
  suppliers: PricingSupplier[];
  branchOptions: string[];
  dashMonth: string;
  dashBranch: string;
  onChangeMonth: (m: string) => void;
  onChangeBranch: (b: string) => void;
  initialSubMode?: 'situacion' | 'avanzado' | 'margenes';
  appearanceConfig?: SalesModuleAppearanceConfig;
  onOpenPettyCash?: () => void;
}

const SLICE_COLORS = ['#FDB813', '#10B981', '#38BDF8', '#F97316', '#A78BFA', '#F43F5E', '#6B7280'];
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const describeArc = (
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startDeg: number,
  endDeg: number
) => {
  const safeEnd = endDeg - startDeg >= 359.99 ? startDeg + 359.99 : endDeg;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const x1 = cx + rOuter * Math.cos(toRad(startDeg));
  const y1 = cy + rOuter * Math.sin(toRad(startDeg));
  const x2 = cx + rOuter * Math.cos(toRad(safeEnd));
  const y2 = cy + rOuter * Math.sin(toRad(safeEnd));
  const x3 = cx + rInner * Math.cos(toRad(safeEnd));
  const y3 = cy + rInner * Math.sin(toRad(safeEnd));
  const x4 = cx + rInner * Math.cos(toRad(startDeg));
  const y4 = cy + rInner * Math.sin(toRad(startDeg));
  const largeArc = safeEnd - startDeg > 180 ? 1 : 0;
  return [
    `M ${x1} ${y1}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2} ${y2}`,
    `L ${x3} ${y3}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4} ${y4}`,
    'Z',
  ].join(' ');
};

export const CostsDarkDashboardTab: React.FC<CostsDarkDashboardTabProps> = ({
  sales,
  expenses,
  invoices,
  checks,
  pettyCash,
  cuentaCorriente,
  cashWithdrawals,
  priceListItems,
  syncPriceColumn = DEFAULT_SYNC_PRICE_COLUMN,
  suppliers,
  branchOptions,
  dashMonth,
  dashBranch,
  onChangeMonth,
  onChangeBranch,
  initialSubMode = 'situacion',
  appearanceConfig,
  onOpenPettyCash,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';

  const [subMode, setSubMode] = useState<'situacion' | 'avanzado' | 'margenes'>(initialSubMode);
  const [pieMode, setPieMode] = useState<'category' | 'type'>('category');
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState<number | null>(null);
  const [marginSectorFilter, setMarginSectorFilter] = useState<string>('TODOS');
  const todayIso = getTodayIsoLocal();

  // =========================================================================
  // 1. MÉTRICAS PRINCIPALES + PESO % DE RUBROS SOBRE VENTAS
  // =========================================================================
  const metrics = useMemo(() => {
    const matchMonth = (d?: string) => !dashMonth || (d || '').startsWith(dashMonth);

    const periodSales = sales.filter((s) => matchMonth(s.date) && branchMatches(s.branch, dashBranch));
    const periodExpenses = expenses.filter((e) => matchMonth(e.date) && branchMatches(e.branch, dashBranch));

    const totalSales = periodSales.reduce((acc, s) => acc + (Number(s.amount ?? s.totalDaily) || 0), 0);
    const fixedCosts = periodExpenses
      .filter((e) => e.type === 'Fijo')
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    const variableCosts = periodExpenses
      .filter((e) => e.type !== 'Fijo')
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    const totalCosts = fixedCosts + variableCosts;
    const operatingResult = totalSales - totalCosts;
    const marginPct = totalSales > 0 ? Math.round((operatingResult / totalSales) * 1000) / 10 : 0;

    const filteredPc = pettyCash.filter((m) => branchMatches(m.branch, dashBranch));
    const totalPettyCashBalance = filteredPc.reduce(
      (acc, m) => acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)),
      0
    );

    const filteredChecks = checks.filter((c) => branchMatches(c.branch, dashBranch));
    const receivedActiveChecks = filteredChecks
      .filter((c) => c.direction === 'recibido' && (c.status === 'en_cartera' || c.status === 'depositado'))
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const issuedPendingChecks = filteredChecks
      .filter((c) => c.direction === 'emitido' && c.status === 'pendiente_debito')
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);

    const filteredInvoices = invoices.filter((i) => branchMatches(i.branch, dashBranch));
    const pendingInvoices = filteredInvoices.filter((i) => i.status === 'pendiente');
    const pendingInvoicesTotal = pendingInvoices.reduce((acc, i) => acc + (Number(i.amount) || 0), 0);

    const totalCtaCteReceivable = cuentaCorriente.reduce((acc, cc) => acc + (Number(cc.montoDeuda) || 0), 0);

    const netLiquidity =
      totalPettyCashBalance +
      receivedActiveChecks -
      issuedPendingChecks -
      pendingInvoicesTotal +
      operatingResult;

    // Peso % de cada rubro sobre las ventas
    const catMap = new Map<string, { amount: number; type: string }>();
    periodExpenses.forEach((e) => {
      const cat = fixUtf8Encoding(e.category || 'Otros Gastos');
      const cur = catMap.get(cat) || { amount: 0, type: e.type || 'Variable' };
      cur.amount += Number(e.amount) || 0;
      catMap.set(cat, cur);
    });

    const categoryWeightOnSales = Array.from(catMap.entries())
      .map(([category, v]) => ({
        category,
        type: v.type,
        amount: v.amount,
        pctOfSales: totalSales > 0 ? (v.amount / totalSales) * 100 : 0,
        pctOfCosts: totalCosts > 0 ? (v.amount / totalCosts) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      totalSales,
      fixedCosts,
      variableCosts,
      totalCosts,
      operatingResult,
      marginPct,
      totalPettyCashBalance,
      receivedActiveChecks,
      issuedPendingChecks,
      pendingInvoicesTotal,
      totalCtaCteReceivable,
      netLiquidity,
      categoryWeightOnSales,
    };
  }, [sales, expenses, pettyCash, checks, invoices, cuentaCorriente, dashMonth, dashBranch]);

  // =========================================================================
  // 2. DONUT DISTRIBUCIÓN DE COSTOS
  // =========================================================================
  const pieData = useMemo(() => {
    const matchMonth = (d?: string) => !dashMonth || (d || '').startsWith(dashMonth);
    const filteredExp = expenses.filter((e) => matchMonth(e.date) && branchMatches(e.branch, dashBranch));
    const map = new Map<string, number>();

    if (pieMode === 'type') {
      let f = 0;
      let v = 0;
      filteredExp.forEach((e) => {
        if (e.type === 'Fijo') f += Number(e.amount) || 0;
        else v += Number(e.amount) || 0;
      });
      if (f > 0) map.set('Costos Fijos', f);
      if (v > 0) map.set('Costos Variables', v);
    } else {
      filteredExp.forEach((e) => {
        const cat = fixUtf8Encoding(e.category || 'Otros Gastos');
        map.set(cat, (map.get(cat) || 0) + (Number(e.amount) || 0));
      });
    }

    const sorted = Array.from(map.entries())
      .filter(([, val]) => val > 0)
      .sort((a, b) => b[1] - a[1]);

    const consolidated: Array<{ label: string; value: number; color: string }> = [];
    let otherSum = 0;
    sorted.forEach(([label, val], idx) => {
      if (idx < 6) {
        consolidated.push({ label, value: val, color: SLICE_COLORS[idx % SLICE_COLORS.length] });
      } else {
        otherSum += val;
      }
    });
    if (otherSum > 0) {
      consolidated.push({ label: 'Otros rubros', value: otherSum, color: SLICE_COLORS[6] });
    }

    const total = consolidated.reduce((acc, s) => acc + s.value, 0);
    let currentAngle = -90;
    const slices = consolidated.map((item) => {
      const pct = total > 0 ? (item.value / total) * 100 : 0;
      const sweep = (pct / 100) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sweep;
      currentAngle = endAngle;
      return { ...item, pct: Math.round(pct * 10) / 10, startAngle, endAngle };
    });

    return { total, slices };
  }, [expenses, dashMonth, dashBranch, pieMode]);

  // =========================================================================
  // 3. EVOLUCIÓN 6 MESES (VENTAS VS COSTOS)
  // =========================================================================
  const monthlySeries = useMemo(() => {
    const baseDate = dashMonth ? new Date(`${dashMonth}-01T12:00:00`) : new Date();
    const months: Array<{ ym: string; label: string; sales: number; costs: number; net: number }> = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - offset, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${MONTH_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`;
      const mSales = sales
        .filter((s) => (s.date || '').startsWith(ym) && branchMatches(s.branch, dashBranch))
        .reduce((acc, s) => acc + (Number(s.amount ?? s.totalDaily) || 0), 0);
      const mCosts = expenses
        .filter((e) => (e.date || '').startsWith(ym) && branchMatches(e.branch, dashBranch))
        .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      months.push({ ym, label, sales: mSales, costs: mCosts, net: mSales - mCosts });
    }
    return {
      months,
      maxValue: Math.max(1000, ...months.flatMap((m) => [m.sales, m.costs])),
    };
  }, [sales, expenses, dashMonth, dashBranch]);

  // =========================================================================
  // 4. PUNTO DE EQUILIBRIO (BREAK-EVEN) POR SUCURSAL
  // =========================================================================
  const avgCatalogMarginRatio = useMemo(() => {
    const active = priceListItems.filter((i) => {
      const refLista = getSyncedItemPrice(i, syncPriceColumn) || Number(i.lista || 0);
      return !i.hidden && Number(i.costo || 0) > 0 && refLista > 0;
    });
    if (active.length === 0) return 0.42; // 42% fallback industrial apparel
    const sum = active.reduce((acc, i) => {
      const refLista = getSyncedItemPrice(i, syncPriceColumn) || Number(i.lista || 0);
      return acc + computeGrossMarginPct(Number(i.costo), refLista);
    }, 0);
    const pct = sum / active.length;
    return Math.max(0.15, Math.min(0.75, pct / 100));
  }, [priceListItems, syncPriceColumn]);

  const breakEvenByBranch = useMemo(() => {
    const matchMonth = (d?: string) => !dashMonth || (d || '').startsWith(dashMonth);
    return branchOptions.map((bName) => {
      const bSales = sales
        .filter((s) => matchMonth(s.date) && branchMatches(s.branch, bName))
        .reduce((acc, s) => acc + (Number(s.amount ?? s.totalDaily) || 0), 0);
      const bExp = expenses.filter((e) => matchMonth(e.date) && branchMatches(e.branch, bName));
      const bFixed = bExp
        .filter((e) => e.type === 'Fijo')
        .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      const bTotalCosts = bExp.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      // Si no hay costos fijos cargados todavía, usamos costos totales como referencia mínima
      const baseFixed = bFixed > 0 ? bFixed : bTotalCosts;
      const breakEvenSales = baseFixed > 0 ? baseFixed / avgCatalogMarginRatio : 0;
      const coveredPct = breakEvenSales > 0 ? (bSales / breakEvenSales) * 100 : bSales > 0 ? 100 : 0;
      const bPc = pettyCash
        .filter((m) => branchMatches(m.branch, bName))
        .reduce((acc, m) => acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)), 0);

      return {
        branch: bName,
        sales: bSales,
        fixedCosts: bFixed,
        totalCosts: bTotalCosts,
        result: bSales - bTotalCosts,
        pettyCash: bPc,
        breakEvenSales,
        coveredPct,
        gap: bSales - breakEvenSales,
      };
    });
  }, [branchOptions, sales, expenses, pettyCash, dashMonth, avgCatalogMarginRatio]);

  // =========================================================================
  // 5. FLUJO PROYECTADO COMPLETO 60 DÍAS (INCLUYENDO CTA CTE A COBRAR)
  // =========================================================================
  const cashflow60 = useMemo(() => {
    const now = new Date(`${todayIso}T00:00:00`).getTime();
    const dayDiff = (targetIso: string) => {
      const t = new Date(`${targetIso.slice(0, 10)}T00:00:00`).getTime();
      if (isNaN(t)) return 0;
      return Math.round((t - now) / (1000 * 60 * 60 * 24));
    };

    const buckets = [
      { key: 'overdue', label: 'Vencido', checksIn: 0, ctaCteIn: 0, outflows: 0 },
      { key: 'd0_7', label: '0–7 días', checksIn: 0, ctaCteIn: 0, outflows: 0 },
      { key: 'd8_15', label: '8–15 días', checksIn: 0, ctaCteIn: 0, outflows: 0 },
      { key: 'd16_30', label: '16–30 días', checksIn: 0, ctaCteIn: 0, outflows: 0 },
      { key: 'd31_60', label: '31–60 días', checksIn: 0, ctaCteIn: 0, outflows: 0 },
    ];

    const addBucket = (days: number, field: 'checksIn' | 'ctaCteIn' | 'outflows', amt: number) => {
      if (days < 0) buckets[0][field] += amt;
      else if (days <= 7) buckets[1][field] += amt;
      else if (days <= 15) buckets[2][field] += amt;
      else if (days <= 30) buckets[3][field] += amt;
      else if (days <= 60) buckets[4][field] += amt;
    };

    checks
      .filter((c) => branchMatches(c.branch, dashBranch))
      .forEach((c) => {
        if (!c.dueDate) return;
        const diff = dayDiff(c.dueDate);
        if (diff > 60) return;
        const amt = Number(c.amount) || 0;
        if (c.direction === 'recibido' && (c.status === 'en_cartera' || c.status === 'depositado')) {
          addBucket(diff, 'checksIn', amt);
        } else if (c.direction === 'emitido' && c.status === 'pendiente_debito') {
          addBucket(diff, 'outflows', amt);
        }
      });

    invoices
      .filter((i) => i.status === 'pendiente' && branchMatches(i.branch, dashBranch))
      .forEach((i) => {
        if (!i.dueDate) return;
        const diff = dayDiff(i.dueDate);
        if (diff > 60) return;
        addBucket(diff, 'outflows', Number(i.amount) || 0);
      });

    // Cuenta Corriente a cobrar: estimamos vencimiento a +30 días desde fechaFacturaIso
    cuentaCorriente.forEach((cc) => {
      const amt = Number(cc.montoDeuda) || 0;
      if (amt <= 0) return;
      const baseDate = cc.fechaFacturaIso || cc.createdAt || todayIso;
      const baseMs = new Date(`${baseDate.slice(0, 10)}T00:00:00`).getTime();
      if (isNaN(baseMs)) return;
      const estDueIso = new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const diff = dayDiff(estDueIso);
      if (diff <= 60) {
        addBucket(diff, 'ctaCteIn', amt);
      }
    });

    const maxVal = Math.max(1000, ...buckets.flatMap((b) => [b.checksIn + b.ctaCteIn, b.outflows]));
    return { buckets, maxVal };
  }, [checks, invoices, cuentaCorriente, dashBranch, todayIso]);

  // =========================================================================
  // 6. ESTADO DE RETIROS DE CAJA POR SUCURSAL (PENDIENTE / ENTREGADO / CONFIRMADO)
  // =========================================================================
  const withdrawalsStats = useMemo(() => {
    const matchMonth = (d?: string) => !dashMonth || (d || '').startsWith(dashMonth);
    const filtered = cashWithdrawals.filter((w) => matchMonth(w.dateIso) && branchMatches(w.local, dashBranch));

    let pendingLocal = 0;
    let deliveredUnconfirmed = 0;
    let confirmed = 0;

    const byLocal = new Map<string, { local: string; pending: number; delivered: number; confirmed: number; count: number }>();

    filtered.forEach((w) => {
      const amt = Number(w.amount) || 0;
      const st = w.status || (w.confirmedAtIso ? 'confirmado' : w.deliveredAtIso ? 'entregado' : 'pendiente_entrega');
      const loc = normalizeSalesLocal(w.local || 'SIN LOCAL');
      const cur = byLocal.get(loc) || { local: loc, pending: 0, delivered: 0, confirmed: 0, count: 0 };
      cur.count += 1;
      if (st === 'confirmado') {
        confirmed += amt;
        cur.confirmed += amt;
      } else if (st === 'entregado') {
        deliveredUnconfirmed += amt;
        cur.delivered += amt;
      } else {
        pendingLocal += amt;
        cur.pending += amt;
      }
      byLocal.set(loc, cur);
    });

    return {
      total: pendingLocal + deliveredUnconfirmed + confirmed,
      count: filtered.length,
      pendingLocal,
      deliveredUnconfirmed,
      confirmed,
      byLocal: Array.from(byLocal.values()).sort((a, b) => b.pending + b.delivered + b.confirmed - (a.pending + a.delivered + a.confirmed)),
    };
  }, [cashWithdrawals, dashMonth, dashBranch]);

  // =========================================================================
  // 7. ANÁLISIS DE MÁRGENES (OSCURECIDO ESTILO VENTAS)
  // =========================================================================
  const marginData = useMemo(() => {
    const active = priceListItems.filter((i) => {
      const refLista = getSyncedItemPrice(i, syncPriceColumn) || Number(i.lista || 0);
      return !i.hidden && Number(i.costo || 0) > 0 && refLista > 0;
    });
    const sectors = Array.from(new Set(active.map((i) => String(i.sector || 'OTROS')))).sort();
    const filtered = active.filter((i) => marginSectorFilter === 'TODOS' || String(i.sector) === marginSectorFilter);

    const bands = [
      { label: 'Crítico (<20%)', color: '#F43F5E', count: 0 },
      { label: 'Ajustado (20–35%)', color: '#FDB813', count: 0 },
      { label: 'Saludable (35–50%)', color: '#38BDF8', count: 0 },
      { label: 'Alto (+50%)', color: '#10B981', count: 0 },
    ];

    const bySupplier = new Map<string, { name: string; sum: number; count: number }>();
    const lowItems: Array<{ code: string; name: string; sector: string; costo: number; lista: number; marginPct: number }> = [];

    let sumMargin = 0;
    filtered.forEach((i) => {
      const refLista = getSyncedItemPrice(i, syncPriceColumn) || Number(i.lista || 0);
      const m = computeGrossMarginPct(Number(i.costo), refLista);
      sumMargin += m;
      if (m < 20) {
        bands[0].count += 1;
        lowItems.push({
          code: i.code || '—',
          name: fixUtf8Encoding(i.name || ''),
          sector: String(i.sector || 'OTROS'),
          costo: Number(i.costo),
          lista: refLista,
          marginPct: Math.round(m * 10) / 10,
        });
      } else if (m < 35) bands[1].count += 1;
      else if (m < 50) bands[2].count += 1;
      else bands[3].count += 1;

      const supName = fixUtf8Encoding(
        i.supplierName || suppliers.find((s) => s.id === i.supplierId)?.name || 'Sin proveedor'
      );
      const cur = bySupplier.get(supName) || { name: supName, sum: 0, count: 0 };
      cur.sum += m;
      cur.count += 1;
      bySupplier.set(supName, cur);
    });

    lowItems.sort((a, b) => a.marginPct - b.marginPct);
    const supplierMargins = Array.from(bySupplier.values())
      .map((s) => ({
        name: s.name,
        avgMargin: Math.round((s.sum / s.count) * 10) / 10,
        count: s.count,
      }))
      .sort((a, b) => b.avgMargin - a.avgMargin);

    return {
      sectors,
      count: filtered.length,
      avgMargin: filtered.length > 0 ? Math.round((sumMargin / filtered.length) * 10) / 10 : 0,
      bands,
      lowItems: lowItems.slice(0, 25),
      supplierMargins: supplierMargins.slice(0, 10),
    };
  }, [priceListItems, suppliers, marginSectorFilter, syncPriceColumn]);

  const activeSlice = hoveredSliceIdx !== null ? pieData.slices[hoveredSliceIdx] : null;

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header + Sub-tabs + Filtros (idéntico a Ventas) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-[0.22em] block">
            TABLERO FINANCIERO · COSTOS, EQUILIBRIO &amp; LIQUIDEZ
          </span>
          <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
            {subMode === 'situacion'
              ? 'Situación Financiera, Costos & Evolución Mensual'
              : subMode === 'avanzado'
                ? 'Punto de Equilibrio, Flujo 60 Días, Peso % & Retiros'
                : 'Análisis de Márgenes & Rentabilidad por Lista'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubMode('situacion')}
            style={
              subMode === 'situacion'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border cursor-pointer transition-colors ${
              subMode === 'situacion' ? '' : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Situación &amp; Liquidez
          </button>
          <button
            type="button"
            onClick={() => setSubMode('avanzado')}
            style={
              subMode === 'avanzado'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border cursor-pointer transition-colors ${
              subMode === 'avanzado' ? '' : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            Equilibrio, Flujo 60d &amp; Retiros
          </button>
          <button
            type="button"
            onClick={() => setSubMode('margenes')}
            style={
              subMode === 'margenes'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border cursor-pointer transition-colors ${
              subMode === 'margenes' ? '' : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            Márgenes Lista
          </button>
        </div>
      </div>

      {subMode !== 'margenes' && (
        <>
          {/* Barra de Filtros + 4 Scorecards */}
          <div className="bg-[#252525] border border-white/10 rounded-xs p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Filter className="w-4 h-4 text-[#FDB813] shrink-0" />
              <div className="flex items-center gap-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs px-2.5 py-1">
                <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                <input
                  type="month"
                  value={dashMonth}
                  onChange={(e) => onChangeMonth(e.target.value)}
                  className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer"
                />
              </div>
              <select
                value={dashBranch}
                onChange={(e) => onChangeBranch(e.target.value)}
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
            <span className="text-[11px] text-neutral-400 font-mono tabular-nums">
              Margen bruto ref. lista: <strong className="text-[#FDB813]">{Math.round(avgCatalogMarginRatio * 100)}%</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
                <span>Ventas vs Costos</span>
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <p className="text-lg font-black text-white tabular-nums mt-1">{formatARS(metrics.totalSales)}</p>
              <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                Costos: <strong className="text-rose-400">{formatARS(metrics.totalCosts)}</strong> (Fijos {formatARSCompact(metrics.fixedCosts)})
              </p>
            </div>

            <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
                <span>Resultado Operativo</span>
                {metrics.operatingResult >= 0 ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                )}
              </div>
              <p
                className={`text-lg font-black tabular-nums mt-1 ${
                  metrics.operatingResult >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatARS(metrics.operatingResult)}
              </p>
              <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                Margen operativo: <strong className="text-white">{metrics.marginPct}%</strong>
              </p>
            </div>

            <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
                <span>Compromisos Pendientes</span>
                <Receipt className="w-3.5 h-3.5 text-rose-400" />
              </div>
              <p className="text-lg font-black text-rose-400 tabular-nums mt-1">
                {formatARS(metrics.pendingInvoicesTotal + metrics.issuedPendingChecks)}
              </p>
              <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                Fact.: {formatARSCompact(metrics.pendingInvoicesTotal)} · Cheq. em.: {formatARSCompact(metrics.issuedPendingChecks)}
              </p>
            </div>

            <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
                <span>Liquidez Neta Proyectada</span>
                <Landmark className="w-3.5 h-3.5 text-[#FDB813]" />
              </div>
              <p
                className={`text-lg font-black tabular-nums mt-1 ${
                  metrics.netLiquidity >= 0 ? 'text-[#FDB813]' : 'text-rose-400'
                }`}
              >
                {formatARS(metrics.netLiquidity)}
              </p>
              <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                Caja Chica: {formatARSCompact(metrics.totalPettyCashBalance)} · Cta Cte a cobrar: {formatARSCompact(metrics.totalCtaCteReceivable)}
              </p>
            </div>
          </div>
        </>
      )}

      {/* ================================================================ */}
      {/* SUB-VISTA 1: SITUACIÓN & LIQUIDEZ (ESTILO VENTAS OSCURO) */}
      {/* ================================================================ */}
      {subMode === 'situacion' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Donut Distribución de Costos */}
            <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                  <PieChartIcon className="w-4 h-4 text-[#FDB813]" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-white">Distribución de Costos</h4>
                </div>
                <div className="flex items-center bg-[#1B1B1B] border border-white/15 rounded-xs p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setPieMode('category');
                      setHoveredSliceIdx(null);
                    }}
                    className={`px-2 py-1 rounded-xs cursor-pointer ${
                      pieMode === 'category' ? 'bg-[#FDB813] text-[#18231C]' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Rubros
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPieMode('type');
                      setHoveredSliceIdx(null);
                    }}
                    className={`px-2 py-1 rounded-xs cursor-pointer ${
                      pieMode === 'type' ? 'bg-[#FDB813] text-[#18231C]' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Fijo/Var
                  </button>
                </div>
              </div>

              {pieData.total === 0 ? (
                <p className="text-xs text-neutral-500 py-10 text-center">Sin gastos registrados en el período.</p>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="relative w-44 h-44 shrink-0">
                    <svg viewBox="0 0 180 180" className="w-full h-full">
                      {pieData.slices.map((slice, idx) => (
                        <path
                          key={slice.label}
                          d={describeArc(90, 90, hoveredSliceIdx === idx ? 82 : 76, 46, slice.startAngle, slice.endAngle)}
                          fill={slice.color}
                          stroke={cardBg}
                          strokeWidth={2}
                          className="cursor-pointer transition-all duration-150"
                          onMouseEnter={() => setHoveredSliceIdx(idx)}
                          onMouseLeave={() => setHoveredSliceIdx(null)}
                        />
                      ))}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
                      <span className="text-[9px] font-bold uppercase text-neutral-400 truncate max-w-[90px]">
                        {activeSlice ? activeSlice.label : 'Total Costos'}
                      </span>
                      <span className="text-xs font-black font-mono tabular-nums text-white">
                        {formatARSCompact(activeSlice ? activeSlice.value : pieData.total)}
                      </span>
                      {activeSlice && (
                        <span className="text-[10px] font-mono font-bold text-[#FDB813]">{activeSlice.pct}%</span>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 w-full space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {pieData.slices.map((s, idx) => (
                      <div
                        key={s.label}
                        onMouseEnter={() => setHoveredSliceIdx(idx)}
                        onMouseLeave={() => setHoveredSliceIdx(null)}
                        className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xs text-[11px] cursor-pointer ${
                          hoveredSliceIdx === idx ? 'bg-white/10' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: s.color }} />
                          <span className="truncate font-semibold text-neutral-200">{s.label}</span>
                        </div>
                        <span className="font-mono tabular-nums text-neutral-300 shrink-0">
                          {s.pct}% · <strong className="text-white">{formatARSCompact(s.value)}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Evolución Mensual 6 Meses */}
            <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-white">
                  Evolución Mensual (6 Meses) · Ventas vs Costos
                </h4>
                <div className="flex items-center gap-3 text-[10px] font-bold">
                  <span className="flex items-center gap-1 text-neutral-300">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Ventas
                  </span>
                  <span className="flex items-center gap-1 text-neutral-300">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> Costos
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto pb-1">
                <div className="min-w-[380px] flex items-end gap-3 h-48 pt-6 px-2 border-b border-white/10">
                  {monthlySeries.months.map((m) => (
                    <div key={m.ym} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                      <div className="w-full h-36 flex items-end justify-center gap-1.5">
                        <div
                          className="w-4 sm:w-5 bg-emerald-500 rounded-t-xs"
                          style={{ height: `${m.sales > 0 ? Math.max(5, (m.sales / monthlySeries.maxValue) * 100) : 2}%` }}
                          title={`Ventas ${m.label}: ${formatARS(m.sales)}`}
                        />
                        <div
                          className="w-4 sm:w-5 bg-rose-500 rounded-t-xs"
                          style={{ height: `${m.costs > 0 ? Math.max(5, (m.costs / monthlySeries.maxValue) * 100) : 2}%` }}
                          title={`Costos ${m.label}: ${formatARS(m.costs)}`}
                        />
                      </div>
                      <span className="text-[10px] font-mono font-bold text-neutral-400">{m.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Tabla Desempeño por Sucursal */}
          <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-3 overflow-x-auto">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Desempeño Financiero por Sucursal
            </h4>
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400">
                <tr>
                  <th className="py-2 px-3 text-left">Sucursal</th>
                  <th className="py-2 px-2 text-right">Ventas</th>
                  <th className="py-2 px-2 text-right">Costos</th>
                  <th className="py-2 px-2 text-right">Resultado</th>
                  <th className="py-2 px-3 text-right">Caja Chica</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {breakEvenByBranch.map((r) => (
                  <tr key={r.branch} className="hover:bg-white/5">
                    <td className="py-2 px-3 font-bold text-white">{r.branch}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-400">{formatARS(r.sales)}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{formatARS(r.totalCosts)}</td>
                    <td
                      className={`py-2 px-2 text-right font-mono tabular-nums font-black ${
                        r.result >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatARS(r.result)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#FDB813]">{formatARS(r.pettyCash)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUB-VISTA 2: EQUILIBRIO, PESO % SOBRE VENTAS, FLUJO 60D & RETIROS */}
      {/* ================================================================ */}
      {subMode === 'avanzado' && (
        <div className="space-y-4">
          {/* 1. Punto de Equilibrio por Sucursal */}
          <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-3">
            <div className="border-b border-white/10 pb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-[#FDB813]" />
                  Punto de Equilibrio (Break-Even) por Sucursal
                </h4>
                <p className="text-[11px] text-neutral-400">
                  Venta mensual mínima para cubrir costos fijos usando el margen bruto promedio de lista ({Math.round(avgCatalogMarginRatio * 100)}%)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {breakEvenByBranch.map((b) => {
                const reached = b.coveredPct >= 100;
                return (
                  <div key={b.branch} className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-black text-white truncate">{b.branch}</span>
                      <span
                        className={`font-mono font-black tabular-nums ${
                          reached ? 'text-emerald-400' : 'text-[#FDB813]'
                        }`}
                      >
                        {b.coveredPct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="w-full h-3 bg-black/60 rounded-xs overflow-hidden">
                      <div
                        className={`h-full ${reached ? 'bg-emerald-500' : 'bg-[#FDB813]'}`}
                        style={{ width: `${Math.min(100, b.coveredPct)}%` }}
                      />
                    </div>
                    <div className="space-y-1 text-[11px] font-mono tabular-nums">
                      <div className="flex justify-between text-neutral-400">
                        <span>Venta actual:</span>
                        <strong className="text-white">{formatARSCompact(b.sales)}</strong>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Meta equilibrio:</span>
                        <strong className="text-[#FDB813]">{formatARSCompact(b.breakEvenSales)}</strong>
                      </div>
                      <div className="flex justify-between text-neutral-400 border-t border-white/10 pt-1">
                        <span>{b.gap >= 0 ? 'Superávit:' : 'Falta vender:'}</span>
                        <strong className={b.gap >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {formatARSCompact(Math.abs(b.gap))}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Peso % de cada Rubro sobre Ventas + 3. Flujo Proyectado 60 Días */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <div className="border-b border-white/10 pb-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-white">
                  Peso % de cada Rubro sobre Facturación
                </h4>
                <p className="text-[11px] text-neutral-400">
                  Qué porcentaje de las ventas del mes consume cada categoría de gasto
                </p>
              </div>
              {metrics.categoryWeightOnSales.length === 0 ? (
                <p className="text-xs text-neutral-500 py-8 text-center">Sin gastos cargados en el mes.</p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {metrics.categoryWeightOnSales.slice(0, 10).map((cat) => (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-neutral-200 truncate">
                          {cat.category} <span className="text-[10px] text-neutral-500">({cat.type})</span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0 text-[#FDB813] font-bold">
                          {cat.pctOfSales.toFixed(1)}% · {formatARSCompact(cat.amount)}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                        <div
                          className="h-full bg-[#FDB813]"
                          style={{ width: `${Math.min(100, Math.max(3, cat.pctOfSales * 2))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <div className="border-b border-white/10 pb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-white">
                    Flujo de Caja Proyectado Completo (60 Días)
                  </h4>
                  <p className="text-[11px] text-neutral-400">
                    Cheques en cartera + Cuenta Corriente a cobrar vs Facturas y Cheques a pagar
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[10px] font-bold">
                  <span className="flex items-center gap-1 text-neutral-300">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Cobros (Cheq + Cta Cte)
                  </span>
                  <span className="flex items-center gap-1 text-neutral-300">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> Pagos
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {cashflow60.buckets.map((b) => {
                  const inflows = b.checksIn + b.ctaCteIn;
                  const net = inflows - b.outflows;
                  return (
                    <div key={b.key} className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className={`font-black ${b.key === 'overdue' && b.outflows > 0 ? 'text-rose-400' : 'text-white'}`}>
                          {b.label}
                        </span>
                        <span className={`font-mono text-[11px] font-black tabular-nums ${net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {net >= 0 ? '+' : ''}{formatARSCompact(net)}
                        </span>
                      </div>
                      <div className="space-y-1 text-[10px] font-mono tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <span className="w-11 text-neutral-400">Cobrar</span>
                          <div className="flex-1 h-2 bg-black/60 rounded-xs overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${inflows > 0 ? Math.max(4, (inflows / cashflow60.maxVal) * 100) : 0}%` }}
                            />
                          </div>
                          <span className="text-emerald-400 font-bold">{formatARSCompact(inflows)}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-11 text-neutral-400">Pagar</span>
                          <div className="flex-1 h-2 bg-black/60 rounded-xs overflow-hidden">
                            <div
                              className="h-full bg-rose-500"
                              style={{ width: `${b.outflows > 0 ? Math.max(4, (b.outflows / cashflow60.maxVal) * 100) : 0}%` }}
                            />
                          </div>
                          <span className="text-rose-400 font-bold">{formatARSCompact(b.outflows)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. Estado de Retiros de Caja por Sucursal */}
          <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-3">
            <div className="border-b border-white/10 pb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-[#FDB813]" />
                  Control de Retiros de Caja Principal por Sucursal
                </h4>
                <p className="text-[11px] text-neutral-400">
                  Efectivo pendiente en local vs entregado sin confirmar vs confirmado por Admin/Encargado
                </p>
              </div>
              {onOpenPettyCash && (
                <button
                  type="button"
                  onClick={onOpenPettyCash}
                  className="px-3 py-1.5 bg-[#FDB813] text-[#18231C] rounded-xs text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                >
                  <span>Ir a Planilla Retiros</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3">
                <span className="text-[10px] uppercase font-black text-amber-400 block">Pendiente en Local</span>
                <p className="text-lg font-black font-mono text-white tabular-nums mt-1">
                  {formatARS(withdrawalsStats.pendingLocal)}
                </p>
              </div>
              <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3">
                <span className="text-[10px] uppercase font-black text-sky-400 block">Entregado · Sin Confirmar</span>
                <p className="text-lg font-black font-mono text-white tabular-nums mt-1">
                  {formatARS(withdrawalsStats.deliveredUnconfirmed)}
                </p>
              </div>
              <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3">
                <span className="text-[10px] uppercase font-black text-emerald-400 block">Confirmado por Admin/Enc.</span>
                <p className="text-lg font-black font-mono text-white tabular-nums mt-1">
                  {formatARS(withdrawalsStats.confirmed)}
                </p>
              </div>
            </div>

            {withdrawalsStats.byLocal.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400">
                    <tr>
                      <th className="py-2 px-2.5 text-left">Local</th>
                      <th className="py-2 px-2 text-right">Retiros</th>
                      <th className="py-2 px-2 text-right text-amber-400">En Local</th>
                      <th className="py-2 px-2 text-right text-sky-400">Entregado</th>
                      <th className="py-2 px-2.5 text-right text-emerald-400">Confirmado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {withdrawalsStats.byLocal.map((l) => (
                      <tr key={l.local} className="hover:bg-white/5">
                        <td className="py-2 px-2.5 font-bold text-white">{l.local}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-400">{l.count}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-300">{formatARS(l.pending)}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-300">{formatARS(l.delivered)}</td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-emerald-400 font-bold">{formatARS(l.confirmed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUB-VISTA 3: ANÁLISIS DE MÁRGENES (ESTILO VENTAS OSCURO) */}
      {/* ================================================================ */}
      {subMode === 'margenes' && (
        <div className="space-y-4">
          <div className="bg-[#252525] border border-white/10 rounded-xs p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Filter className="w-4 h-4 text-[#FDB813]" />
              <select
                value={marginSectorFilter}
                onChange={(e) => setMarginSectorFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
              >
                <option value="TODOS">Todos los rubros</option>
                {marginData.sectors.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <span className="text-xs font-mono text-neutral-300 tabular-nums">
              Margen Promedio: <strong className="text-[#FDB813] text-sm">{marginData.avgMargin}%</strong> ({marginData.count} artículos)
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {marginData.bands.map((b) => (
              <div key={b.label} className="bg-[#252525] border border-white/10 rounded-xs p-3.5">
                <span className="text-[10px] font-black uppercase text-neutral-400 block">{b.label}</span>
                <span style={{ color: b.color }} className="text-xl font-black font-mono tabular-nums block mt-1">
                  {b.count} art.
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-white/10 pb-2">
                Margen Bruto Promedio por Proveedor
              </h4>
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {marginData.supplierMargins.map((s) => (
                  <div key={s.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-neutral-200 truncate">{s.name}</span>
                      <span className="font-mono text-[11px] font-bold text-[#FDB813] tabular-nums">
                        {s.avgMargin}% ({s.count} art.)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div className="h-full bg-[#FDB813]" style={{ width: `${Math.min(100, Math.max(4, s.avgMargin))}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-white/10 pb-2 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                Artículos con Margen Crítico (&lt; 20%)
              </h4>
              {marginData.lowItems.length === 0 ? (
                <p className="text-xs text-emerald-400 py-8 text-center font-bold">
                  Sin artículos por debajo del 20% de margen en este filtro.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                      <tr>
                        <th className="py-2 px-2 text-left">Código</th>
                        <th className="py-2 px-2 text-left">Artículo</th>
                        <th className="py-2 px-2 text-right">Costo</th>
                        <th className="py-2 px-2 text-right">Lista</th>
                        <th className="py-2 px-2 text-right">Margen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {marginData.lowItems.map((it) => (
                        <tr key={it.code + it.name} className="hover:bg-white/5">
                          <td className="py-1.5 px-2 font-mono text-neutral-400">{it.code}</td>
                          <td className="py-1.5 px-2 font-semibold text-white truncate max-w-[180px]">{it.name}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-neutral-300">{formatARS(it.costo)}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-white">{formatARS(it.lista)}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums font-black text-rose-400">{it.marginPct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
