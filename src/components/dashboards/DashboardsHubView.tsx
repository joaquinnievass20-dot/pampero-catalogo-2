import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchLocation,
  CRMExpense,
  CRMOrder,
  CRMOrderShortageItem,
  CRMSale,
  CRMTask,
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  LeadVisit,
  PettyCashMovement,
  PriceListItem,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
  SupplierOrder,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  DEFAULT_COMPANY_COLUMNS,
  DEFAULT_TASK_COLUMNS,
  DEFAULT_VISIT_COLUMNS,
  KanbanColumnConfig,
  subscribeToCRMExpenses,
  subscribeToCRMOrderShortages,
  subscribeToCRMOrders,
  subscribeToCRMSales,
  subscribeToCRMTasks,
  subscribeToExpenseInvoices,
  subscribeToFinancialChecks,
  subscribeToFirestoreBranches,
  subscribeToKanbanColumns,
  subscribeToLeadVisits,
  subscribeToPettyCashMovements,
  subscribeToSalesAppearanceConfig,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToSalesNoVentas,
  subscribeToSupplierOrders,
} from '../../services/firebase';
import { subscribeToPriceListItems } from '../../services/pricingFirebase';
import {
  DashboardHubSectionKey,
  getDashboardsAllowedSections,
  hasAdminPanelAccess,
  hasCostsAccess,
  hasCRMAccess,
  hasPricingAccess,
  hasSalesAccess,
  resolveEmployeeRecord,
} from '../../utils/permissions';
import {
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import { mergeSalesWithVentaBatches } from '../../utils/salesCostsSync';
import {
  branchMatches,
  resolveConfiguredBranchName,
} from '../../utils/rrhhBranches';
import { computeGrossMarginPct } from '../../utils/pricingEngine';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import {
  normalizeCRMOrder,
  normalizeLeadVisit,
  normalizeSupplierOrder,
} from '../../utils/crmNormalizers';
import { isColorDark } from '../../context/ThemeContext';
import { PamperoLogo } from '../PamperoLogo';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { SalesDashboardsTab } from '../sales/SalesDashboardsTab';
import { CostsChartsSection } from '../costs/CostsChartsSection';
import { CostsMarginAnalysisTab } from '../costs/CostsMarginAnalysisTab';
import { CRMOverviewTab } from '../crm/CRMOverviewTab';
import { AdminAnalyticsTab } from '../admin/AdminAnalyticsTab';
import type { CostsSubTab } from '../costs/CostsHubView';
import type { CRMTabKey } from '../crm/CRMView';
import type { AdminTabKey } from '../AdminPanel';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Landmark,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  Receipt,
  Settings,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';

interface DashboardsHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  initialSection?: DashboardHubSectionKey;
  onClose: () => void;
  onOpenSales?: () => void;
  onOpenCosts?: (tab?: CostsSubTab) => void;
  onOpenCRM?: (tab?: CRMTabKey) => void;
  onOpenPricing?: () => void;
  onOpenAdminTab?: (tab: AdminTabKey) => void;
}

const formatARS = (value: number): string =>
  `$ ${Math.round(Number(value) || 0).toLocaleString('es-AR')}`;

const getDaysDiffFromToday = (targetIso: string, todayIso: string): number => {
  if (!targetIso) return 999;
  const t = new Date(`${targetIso}T00:00:00`).getTime();
  const n = new Date(`${todayIso}T00:00:00`).getTime();
  if (isNaN(t) || isNaN(n)) return 999;
  return Math.round((t - n) / (1000 * 60 * 60 * 24));
};

export const DashboardsHubView: React.FC<DashboardsHubViewProps> = ({
  userSession,
  theme,
  branches: propBranches = [],
  initialSection,
  onClose,
  onOpenSales,
  onOpenCosts,
  onOpenCRM,
  onOpenPricing,
  onOpenAdminTab,
}) => {
  const allowedSections = useMemo(
    () => getDashboardsAllowedSections(userSession),
    [userSession]
  );
  const allowedSet = useMemo(() => new Set(allowedSections), [allowedSections]);

  const [activeSection, setActiveSection] = useState<DashboardHubSectionKey>(() => {
    if (initialSection && allowedSections.includes(initialSection)) return initialSection;
    return allowedSections[0] || 'resumen';
  });

  useEffect(() => {
    if (initialSection && allowedSections.includes(initialSection)) {
      setActiveSection(initialSection);
    }
  }, [initialSection, allowedSections]);

  useEffect(() => {
    if (allowedSections.length > 0 && !allowedSections.includes(activeSection)) {
      setActiveSection(allowedSections[0]);
    }
  }, [allowedSections, activeSection]);

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  // Sub-view for Costos & Márgenes tab
  const [costsSubMode, setCostsSubMode] = useState<'situacion' | 'margenes'>('situacion');
  const currentMonthStr = new Date().toISOString().slice(0, 7);
  const todayIso = new Date().toISOString().split('T')[0];
  const [dashMonth, setDashMonth] = useState<string>(currentMonthStr);
  const [dashBranch, setDashBranch] = useState<string>('todas');

  const { employees, activeOperator } = useIndividualCollaborators();
  const actorName = resolveActorDisplayName(userSession, activeOperator, employees);

  // Live data stores (only subscribed for permitted areas)
  const [liveBranches, setLiveBranches] = useState<BranchLocation[]>(propBranches);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);
  const [salesNoVentas, setSalesNoVentas] = useState<SalesNoVentaRecord[]>([]);
  const [salesAppearance, setSalesAppearance] = useState<SalesModuleAppearanceConfig>(
    DEFAULT_SALES_APPEARANCE_CONFIG
  );
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);

  const [expenses, setExpenses] = useState<CRMExpense[]>([]);
  const [crmSales, setCrmSales] = useState<CRMSale[]>([]);
  const [checks, setChecks] = useState<FinancialCheckRecord[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashMovement[]>([]);
  const [invoices, setInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);

  const [orders, setOrders] = useState<CRMOrder[]>([]);
  const [visits, setVisits] = useState<LeadVisit[]>([]);
  const [tasks, setTasks] = useState<CRMTask[]>([]);
  const [shortages, setShortages] = useState<CRMOrderShortageItem[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrder[]>([]);
  const [visitColumns, setVisitColumns] = useState<KanbanColumnConfig[]>(DEFAULT_VISIT_COLUMNS);
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(DEFAULT_COMPANY_COLUMNS);
  const [taskColumns, setTaskColumns] = useState<KanbanColumnConfig[]>(DEFAULT_TASK_COLUMNS);

  const needsSalesData = allowedSet.has('ventas') || allowedSet.has('costos') || allowedSet.has('resumen');
  const needsCostsData = allowedSet.has('costos') || allowedSet.has('resumen');
  const needsCrmData = allowedSet.has('crm') || allowedSet.has('resumen');

  useEffect(() => {
    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeToFirestoreBranches((list) => {
        if (Array.isArray(list) && list.length > 0) setLiveBranches(list);
      })
    );

    if (needsSalesData) {
      unsubs.push(subscribeToSalesBatches(setSalesBatches));
      unsubs.push(subscribeToSalesNoVentas(setSalesNoVentas));
      unsubs.push(subscribeToSalesCashWithdrawals(setCashWithdrawals));
      unsubs.push(
        subscribeToSalesAppearanceConfig((cfg) => {
          if (cfg) {
            setSalesAppearance({
              ...DEFAULT_SALES_APPEARANCE_CONFIG,
              ...cfg,
              branchColors: {
                ...DEFAULT_SALES_APPEARANCE_CONFIG.branchColors,
                ...(cfg.branchColors || {}),
              },
              tabLabels: {
                ...DEFAULT_SALES_APPEARANCE_CONFIG.tabLabels,
                ...(cfg.tabLabels || {}),
              },
            });
          }
        })
      );
    }

    if (needsCostsData) {
      unsubs.push(subscribeToCRMExpenses(setExpenses));
      unsubs.push(subscribeToCRMSales(setCrmSales));
      unsubs.push(subscribeToFinancialChecks(setChecks));
      unsubs.push(subscribeToPettyCashMovements(setPettyCash));
      unsubs.push(subscribeToExpenseInvoices(setInvoices));
      unsubs.push(subscribeToPriceListItems(setPriceListItems));
    }

    if (needsCrmData) {
      unsubs.push(
        subscribeToCRMOrders((list) => setOrders(list.map(normalizeCRMOrder)))
      );
      unsubs.push(
        subscribeToLeadVisits((list) => setVisits(list.map(normalizeLeadVisit)))
      );
      unsubs.push(subscribeToCRMTasks(setTasks));
      unsubs.push(subscribeToCRMOrderShortages(setShortages));
      unsubs.push(
        subscribeToSupplierOrders((list) =>
          setSupplierOrders(list.map(normalizeSupplierOrder))
        )
      );
      unsubs.push(
        subscribeToKanbanColumns((data) => {
          if (Array.isArray(data.visits) && data.visits.length > 0) {
            setVisitColumns(data.visits.map(sanitizeObjectEncoding));
          }
          if (Array.isArray(data.companies) && data.companies.length > 0) {
            setCompanyColumns(data.companies.map(sanitizeObjectEncoding));
          }
          if (Array.isArray(data.tasks) && data.tasks.length > 0) {
            setTaskColumns(data.tasks.map(sanitizeObjectEncoding));
          }
        })
      );
    }

    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [needsSalesData, needsCostsData, needsCrmData]);

  // Derived branch names
  const branchOptions = useMemo(() => {
    const src = liveBranches.length > 0 ? liveBranches : propBranches;
    const names = src
      .map((b) => fixUtf8Encoding(b?.name || '').trim())
      .filter(Boolean);
    if (names.length > 0) return Array.from(new Set(names));
    return ['Pampero Maipú', 'Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo'];
  }, [liveBranches, propBranches]);

  const salesBranchNames = useMemo(() => {
    const src = liveBranches.length > 0 ? liveBranches : propBranches;
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    src.forEach((b) => {
      if (b?.name) set.add(normalizeSalesLocal(b.name));
    });
    return Array.from(set);
  }, [liveBranches, propBranches]);

  // Sales rows for SalesDashboardsTab
  const allSalesRows = useMemo(() => {
    return salesBatches
      .flatMap((b) => b.rows || [])
      .sort((a, b) => {
        const cmp = (b.dateIso || '').localeCompare(a.dateIso || '');
        if (cmp !== 0) return cmp;
        return (b.hora || '').localeCompare(a.hora || '');
      });
  }, [salesBatches]);

  // Effective sales synchronized with Módulo Venta (identical to CostsHubView)
  const effectiveSales = useMemo(() => {
    return mergeSalesWithVentaBatches(crmSales, salesBatches, (raw) =>
      resolveConfiguredBranchName(raw, liveBranches, false)
    ).mergedSales;
  }, [crmSales, salesBatches, liveBranches]);

  // Costs & Liquidity metrics (identical formulas to CostsHubView)
  const costsMetrics = useMemo(() => {
    const matchMonth = (dateStr?: string) => !dashMonth || (dateStr || '').startsWith(dashMonth);

    const periodSales = effectiveSales.filter(
      (s) => matchMonth(s.date) && branchMatches(s.branch, dashBranch)
    );
    const periodExpenses = expenses.filter(
      (e) => matchMonth(e.date) && branchMatches(e.branch, dashBranch)
    );

    const totalSales = periodSales.reduce(
      (acc, s) => acc + (Number(s.amount ?? s.totalDaily) || 0),
      0
    );
    const fixedCosts = periodExpenses
      .filter((e) => e.type === 'Fijo')
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    const variableCosts = periodExpenses
      .filter((e) => e.type !== 'Fijo')
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    const totalCosts = fixedCosts + variableCosts;
    const operatingResult = totalSales - totalCosts;
    const marginPct =
      totalSales > 0 ? Math.round((operatingResult / totalSales) * 1000) / 10 : 0;

    const filteredPc = pettyCash.filter((m) => branchMatches(m.branch, dashBranch));
    const totalPettyCashBalance = filteredPc.reduce(
      (acc, m) =>
        acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)),
      0
    );

    const filteredChecks = checks.filter((c) => branchMatches(c.branch, dashBranch));
    const receivedActiveChecks = filteredChecks
      .filter(
        (c) =>
          c.direction === 'recibido' &&
          (c.status === 'en_cartera' || c.status === 'depositado')
      )
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const issuedPendingChecks = filteredChecks
      .filter((c) => c.direction === 'emitido' && c.status === 'pendiente_debito')
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const rejectedChecksCount = filteredChecks.filter((c) => c.status === 'rechazado').length;

    const filteredInvoices = invoices.filter((i) => branchMatches(i.branch, dashBranch));
    const pendingInvoices = filteredInvoices.filter((i) => i.status === 'pendiente');
    const pendingInvoicesTotal = pendingInvoices.reduce(
      (acc, i) => acc + (Number(i.amount) || 0),
      0
    );
    const overdueInvoices = pendingInvoices.filter((i) => (i.dueDate || '') < todayIso);
    const overdueInvoicesCount = overdueInvoices.length;
    const overdueInvoicesTotal = overdueInvoices.reduce(
      (acc, i) => acc + (Number(i.amount) || 0),
      0
    );

    const netLiquidity =
      totalPettyCashBalance +
      receivedActiveChecks -
      issuedPendingChecks -
      pendingInvoicesTotal +
      operatingResult;

    const branchRows = branchOptions.map((bName) => {
      const bSales = effectiveSales
        .filter((s) => matchMonth(s.date) && branchMatches(s.branch, bName))
        .reduce((acc, s) => acc + (Number(s.amount ?? s.totalDaily) || 0), 0);
      const bCosts = expenses
        .filter((e) => matchMonth(e.date) && branchMatches(e.branch, bName))
        .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      const bPendingInv = invoices
        .filter((i) => i.status === 'pendiente' && branchMatches(i.branch, bName))
        .reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
      const bPc = pettyCash
        .filter((m) => branchMatches(m.branch, bName))
        .reduce(
          (acc, m) =>
            acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)),
          0
        );
      return {
        branch: bName,
        sales: bSales,
        costs: bCosts,
        result: bSales - bCosts,
        pendingInv: bPendingInv,
        pettyCash: bPc,
      };
    });

    const upcomingItems: Array<{
      id: string;
      kind: 'factura' | 'cheque_emitido' | 'cheque_recibido';
      title: string;
      branch: string;
      dueDate: string;
      amount: number;
      days: number;
    }> = [];

    pendingInvoices.forEach((inv) => {
      if (!inv.dueDate) return;
      const days = getDaysDiffFromToday(inv.dueDate, todayIso);
      if (days <= 15) {
        upcomingItems.push({
          id: `inv_${inv.id}`,
          kind: 'factura',
          title: `${fixUtf8Encoding(inv.supplierOrEntity)} · ${inv.invoiceType} #${inv.invoiceNumber || 'S/N'}`,
          branch: fixUtf8Encoding(inv.branch),
          dueDate: inv.dueDate,
          amount: Number(inv.amount) || 0,
          days,
        });
      }
    });

    filteredChecks.forEach((chk) => {
      const active =
        chk.status === 'en_cartera' ||
        chk.status === 'depositado' ||
        chk.status === 'pendiente_debito';
      if (!active || !chk.dueDate) return;
      const days = getDaysDiffFromToday(chk.dueDate, todayIso);
      if (days <= 15) {
        upcomingItems.push({
          id: `chk_${chk.id}`,
          kind: chk.direction === 'emitido' ? 'cheque_emitido' : 'cheque_recibido',
          title: `Cheque #${chk.checkNumber} · ${fixUtf8Encoding(chk.partyName)} (${fixUtf8Encoding(chk.bank)})`,
          branch: fixUtf8Encoding(chk.branch),
          dueDate: chk.dueDate,
          amount: Number(chk.amount) || 0,
          days,
        });
      }
    });

    upcomingItems.sort((a, b) => a.days - b.days);

    const periodWithdrawals = cashWithdrawals.filter(
      (w) => matchMonth(w.dateIso) && branchMatches(w.local, dashBranch)
    );
    const totalWithdrawalsAmount = periodWithdrawals.reduce(
      (acc, w) => acc + (Number(w.amount) || 0),
      0
    );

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
      rejectedChecksCount,
      pendingInvoicesCount: pendingInvoices.length,
      pendingInvoicesTotal,
      overdueInvoicesCount,
      overdueInvoicesTotal,
      netLiquidity,
      branchRows,
      upcomingItems,
      periodWithdrawalsCount: periodWithdrawals.length,
      totalWithdrawalsAmount,
    };
  }, [
    effectiveSales,
    expenses,
    pettyCash,
    checks,
    invoices,
    cashWithdrawals,
    branchOptions,
    dashMonth,
    dashBranch,
    todayIso,
  ]);

  // Margin snapshot from Price List for Executive Summary
  const marginSnapshot = useMemo(() => {
    const activeCosted = priceListItems.filter(
      (item) => !item.hidden && Number(item.costo || 0) > 0 && Number(item.lista || 0) > 0
    );
    if (activeCosted.length === 0) {
      return { count: 0, avgMarginPct: 0, lowMarginCount: 0 };
    }
    let sum = 0;
    let low = 0;
    activeCosted.forEach((item) => {
      const m = computeGrossMarginPct(Number(item.costo), Number(item.lista));
      sum += m;
      if (m < 20) low += 1;
    });
    return {
      count: activeCosted.length,
      avgMarginPct: Math.round((sum / activeCosted.length) * 10) / 10,
      lowMarginCount: low,
    };
  }, [priceListItems]);

  // CRM quick snapshot for Executive Summary + CRMOverviewTab scope
  const crmScopeData = useMemo(() => {
    const emp = resolveEmployeeRecord(userSession);
    const rawBranch = String((userSession as any)?.branch || emp?.branch || '').trim();
    const normBranch = rawBranch
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    const isAll =
      !rawBranch ||
      ['todas', 'todos', 'all', 'administracion central', 'gran mendoza'].includes(normBranch);
    const effectiveRole = (userSession as any)?.sellerRole || emp?.sellerRole;
    const scope: 'all' | 'branch_only' | 'own_only' =
      userSession?.role === 'admin' ||
      effectiveRole === 'encargado' ||
      (userSession as any)?.crmScope === 'all' ||
      emp?.crmScope === 'all' ||
      isAll
        ? 'all'
        : ((userSession as any)?.crmScope || emp?.crmScope || 'branch_only');

    const assignedBranch = isAll
      ? ''
      : resolveConfiguredBranchName(rawBranch, liveBranches, false);
    const assignedSellerName =
      (userSession as any)?.sellerName ||
      emp?.sellerName ||
      userSession?.clientData?.fullName ||
      '';
    const allowedCrmTabs =
      userSession?.role === 'admin'
        ? ['overview', 'visits', 'board', 'tasks', 'calendar', 'suppliers']
        : Array.isArray(emp?.crmTabs) && emp.crmTabs.length > 0
          ? emp.crmTabs
          : ['overview', 'visits', 'board', 'tasks', 'calendar', 'suppliers'];

    const activeOrders = orders.filter(
      (o) => o.status !== 'entregado' && o.status !== 'cancelado'
    );
    const activeOrdersTotal = activeOrders.reduce(
      (acc, o) => acc + (Number(o.totalEstimated) || 0),
      0
    );
    const pendingTasksCount = tasks.filter(
      (t) => t.status !== 'completado' && t.status !== 'cerrado'
    ).length;

    return {
      scope,
      assignedBranch,
      assignedSellerName,
      allowedCrmTabs,
      activeOrdersCount: activeOrders.length,
      activeOrdersTotal,
      pendingTasksCount,
      visitsCount: visits.length,
    };
  }, [userSession, liveBranches, orders, tasks, visits]);

  // Theme colors driven live from Panel de Control (isolated Centro de Tableros + shared sidebar fallback)
  const st = theme?.siteTexts || theme?.screenTexts;
  const pageBg = theme?.dashboardsPageBgColor || '#F5F2EC';
  const sidebarBg =
    theme?.dashboardsSidebarBgColor || theme?.sidebarBgColor || theme?.primaryColor || '#18231C';
  const sidebarIsDark = isColorDark(sidebarBg);
  const sidebarText = theme?.sidebarTextColor || (sidebarIsDark ? '#E5E7EB' : '#18231C');
  const accent =
    theme?.dashboardsAccentColor || theme?.sidebarAccentColor || theme?.accentColor || '#FDB813';
  const headerBg = theme?.dashboardsHeaderBgColor || '#FFFFFF';
  const headerIsDark = isColorDark(headerBg);
  const headerText = theme?.dashboardsHeaderTextColor || (headerIsDark ? '#F5F2EC' : '#18231C');
  const primaryBtnBg = theme?.dashboardsButtonBg || '#18231C';
  const primaryBtnText = theme?.dashboardsButtonTextColor || '#FDB813';
  const moduleTitle = st?.dashboardsTitle || 'Centro de Tableros';
  const moduleSubtitle = st?.dashboardsSubtitle || 'Analítica & Control';
  const backBtnLabel = st?.dashboardsBackBtnText || 'Volver al Hub';

  interface DashNavItem {
    key: DashboardHubSectionKey;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
    badge?: number;
  }

  const navItems: DashNavItem[] = useMemo(() => {
    const items: DashNavItem[] = [];
    if (allowedSet.has('resumen')) {
      items.push({
        key: 'resumen',
        label: st?.dashboardsTabResumenText || 'Resumen General',
        subtitle: 'Pulso ejecutivo integral de todas las áreas',
        icon: LayoutDashboard,
      });
    }
    if (allowedSet.has('ventas')) {
      items.push({
        key: 'ventas',
        label: st?.dashboardsTabVentasText || 'Dashboard Ventas',
        subtitle: 'Plantillas analíticas, sucursales, vendedores y no ventas',
        icon: TrendingUp,
        badge: allSalesRows.length > 0 ? allSalesRows.length : undefined,
      });
    }
    if (allowedSet.has('costos')) {
      items.push({
        key: 'costos',
        label: st?.dashboardsTabCostosText || 'Costos & Márgenes',
        subtitle: 'Liquidez, evolución financiera y rentabilidad real por artículo',
        icon: Wallet,
        badge:
          costsMetrics.overdueInvoicesCount > 0
            ? costsMetrics.overdueInvoicesCount
            : undefined,
      });
    }
    if (allowedSet.has('crm')) {
      items.push({
        key: 'crm',
        label: st?.dashboardsTabCrmText || 'Dashboard Gestión / CRM',
        subtitle: 'Pedidos empresas, visitas comerciales, tareas y alertas',
        icon: Building2,
        badge:
          crmScopeData.activeOrdersCount > 0
            ? crmScopeData.activeOrdersCount
            : undefined,
      });
    }
    if (allowedSet.has('catalogo')) {
      items.push({
        key: 'catalogo',
        label: st?.dashboardsTabCatalogoText || 'Analíticas Catálogo Web',
        subtitle: 'Embudo de consultas, productos más vistos y búsquedas',
        icon: ShoppingBag,
      });
    }
    return applyOrderedFilter(
      items,
      (it) => it.key,
      theme?.dashboardsTabOrder,
      theme?.dashboardsHiddenTabs
    );
  }, [
    allowedSet,
    allSalesRows.length,
    costsMetrics.overdueInvoicesCount,
    crmScopeData.activeOrdersCount,
    st?.dashboardsTabResumenText,
    st?.dashboardsTabVentasText,
    st?.dashboardsTabCostosText,
    st?.dashboardsTabCrmText,
    st?.dashboardsTabCatalogoText,
    theme?.dashboardsTabOrder,
    theme?.dashboardsHiddenTabs,
  ]);

  const activeNavMeta =
    navItems.find((n) => n.key === activeSection) || navItems[0];

  const canJumpSales = hasSalesAccess(userSession) && Boolean(onOpenSales);
  const canJumpCosts = hasCostsAccess(userSession) && Boolean(onOpenCosts);
  const canJumpCRM = hasCRMAccess(userSession) && Boolean(onOpenCRM);
  const canJumpPricing = hasPricingAccess(userSession) && Boolean(onOpenPricing);
  const canJumpAdmin = hasAdminPanelAccess(userSession) && Boolean(onOpenAdminTab);

  const sidebarActiveBg = sidebarIsDark ? '#24352A' : '#ECE5DC';
  const ActiveNavIcon = activeNavMeta?.icon || LayoutDashboard;

  const getActiveSectionJump = (): { label: string; action: () => void } | null => {
    if (activeSection === 'ventas' && canJumpSales && onOpenSales) {
      return { label: 'Abrir Módulo Venta', action: onOpenSales };
    }
    if (activeSection === 'costos' && canJumpCosts && onOpenCosts) {
      return { label: 'Abrir Costos & Finanzas', action: () => onOpenCosts('costs') };
    }
    if (activeSection === 'crm' && canJumpCRM && onOpenCRM) {
      return { label: 'Abrir Gestión / CRM', action: () => onOpenCRM('board') };
    }
    if (activeSection === 'catalogo' && canJumpAdmin && onOpenAdminTab) {
      return { label: 'Abrir Panel de Control', action: () => onOpenAdminTab('products') };
    }
    return null;
  };

  const activeSectionJump = getActiveSectionJump();

  return (
    <div
      style={{ backgroundColor: pageBg }}
      className="h-screen w-full overflow-hidden flex font-sans text-[#18231C]"
    >
      {/* Mobile Sidebar Backdrop */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="fixed inset-0 bg-black/50 z-40 md:hidden backdrop-blur-xs"
        />
      )}

      {/* UNIFIED COLLAPSIBLE DARK LEFT SIDEBAR (identical to CRM & Costos) */}
      <aside
        style={{ backgroundColor: sidebarBg, color: sidebarText }}
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col shrink-0 border-r border-black/20 shadow-xl md:shadow-none transition-all duration-200 ${
          isMobileSidebarOpen ? 'translate-x-0 w-72' : '-translate-x-full md:translate-x-0'
        } ${isDesktopSidebarCollapsed ? 'md:w-0 md:overflow-hidden md:border-r-0' : 'md:w-72'}`}
      >
        {/* Sidebar Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={28}
              navBgColor={sidebarBg}
              onDarkBackground={sidebarIsDark}
            />
            <div className="min-w-0">
              <span
                style={{ color: accent }}
                className="font-display font-bold text-[13px] uppercase tracking-wider block leading-tight truncate"
              >
                {moduleTitle}
              </span>
              <span className="text-[10px] opacity-75 block truncate">
                {moduleSubtitle}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            className="hidden md:flex p-1.5 rounded-xs hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer transition-colors"
            title="Ocultar barra lateral"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            className="md:hidden p-1.5 rounded-xs hover:bg-white/10 cursor-pointer"
            title="Cerrar menú"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation (Tableros por Área only — operational jumps are via clickable titles) */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <div className="space-y-1">
            <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
              Tableros por Área
            </p>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveSection(item.key);
                    setIsMobileSidebarOpen(false);
                  }}
                  style={
                    isActive
                      ? {
                          backgroundColor: sidebarActiveBg,
                          color: accent,
                        }
                      : undefined
                  }
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xs text-xs font-bold transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'shadow-2xs'
                      : 'opacity-80 hover:opacity-100 hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className="w-4 h-4 shrink-0"
                      style={isActive ? { color: accent } : undefined}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {typeof item.badge === 'number' && (
                      <span
                        className={`px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-black tabular-nums leading-none ${
                          item.key === 'costos'
                            ? 'bg-red-600 text-white'
                            : 'bg-white/15 text-current'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {isActive && (
                      <span
                        style={{ backgroundColor: accent }}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-white/10 space-y-2 shrink-0">
          <div className="px-2.5 py-1.5 rounded-xs bg-white/5 border border-white/10">
            <span className="text-[9px] uppercase tracking-widest opacity-60 block">
              Colaborador Activo
            </span>
            <span className="text-xs font-bold block truncate">{actorName}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: sidebarIsDark ? '#FAF8F5' : '#18231C' }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" style={{ color: accent }} />
            <span>{backBtnLabel}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {/* Crisp White Workspace Header (identical to CRM & Costos) */}
        <header
          style={{ backgroundColor: headerBg, color: headerText }}
          className="border-b border-[#DCD4C9] px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 shadow-2xs z-10"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-2 hover:bg-black/5 rounded-xs cursor-pointer"
              aria-label="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isDesktopSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setIsDesktopSidebarCollapsed(false)}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer transition-colors shrink-0"
                title="Mostrar barra lateral"
              >
                <PanelLeftOpen className="w-4 h-4" />
                <span>Menú</span>
              </button>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] opacity-65 uppercase font-bold tracking-wider">
                <span>{moduleTitle}</span>
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{activeNavMeta?.label || 'Resumen General'}</span>
              </div>
              {activeSectionJump ? (
                <button
                  type="button"
                  onClick={activeSectionJump.action}
                  title={`Clic para ${activeSectionJump.label}`}
                  className="group font-display font-bold text-lg sm:text-xl uppercase tracking-wider flex items-center gap-2 mt-0.5 leading-none truncate cursor-pointer hover:text-[#B9522F] transition-colors text-left"
                >
                  <ActiveNavIcon className="w-5 h-5 shrink-0 text-[#B9522F]" />
                  <span className="truncate group-hover:underline">
                    {activeNavMeta?.label || 'Resumen General'}
                  </span>
                  <ArrowUpRight className="w-4 h-4 shrink-0 text-[#B9522F] opacity-75 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                </button>
              ) : (
                <h1 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider flex items-center gap-2 mt-0.5 leading-none truncate">
                  <ActiveNavIcon className="w-5 h-5 shrink-0 text-[#B9522F]" />
                  <span className="truncate">{activeNavMeta?.label || 'Resumen General'}</span>
                </h1>
              )}
            </div>
          </div>

          {/* Contextual actions + Admin Extra Buttons */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <CustomActionButtonsBar
              buttons={theme?.dashboardsCustomButtons}
              fallbackWhatsapp={theme?.whatsappNumber}
              onDarkBackground={headerIsDark}
              compact={true}
            />

            {activeSection === 'ventas' && canJumpAdmin && onOpenAdminTab && (
              <button
                type="button"
                onClick={() => onOpenAdminTab('sales_studio')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-[#FAF8F5] hover:bg-[#EFECE6] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Configurar Ventas</span>
              </button>
            )}

            {activeSection === 'costos' && canJumpCosts && onOpenCosts && (
              <button
                type="button"
                onClick={() => onOpenCosts('invoices')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-[#FAF8F5] hover:bg-[#EFECE6] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#B9522F]" />
                <span className="hidden sm:inline">Facturas</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] border border-[#DCD4C9] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{backBtnLabel}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Content Viewport */}
        <main className="flex-1 overflow-y-scroll min-w-0">
          <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
          {/* ==============================================================
              0. RESUMEN GENERAL (Executive multi-area control center)
          ============================================================== */}
          {activeSection === 'resumen' && (
            <div className="space-y-6">
              {/* Filter bar for monthly summary */}
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
                    Tablero Ejecutivo Unificado
                  </h2>
                  <p className="text-xs text-[#6F6860] mt-0.5">
                    Indicadores en tiempo real sincronizados desde Ventas, Costos, Precios y CRM.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-2.5 py-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#6F6860]" />
                    <input
                      type="month"
                      value={dashMonth}
                      onChange={(e) => setDashMonth(e.target.value)}
                      className="text-xs font-bold text-[#18231C] bg-transparent outline-none cursor-pointer"
                    />
                  </div>
                  <select
                    value={dashBranch}
                    onChange={(e) => setDashBranch(e.target.value)}
                    className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] outline-none cursor-pointer"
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

              {/* Top KPI Grid — Clickable titles jump directly to each operational module */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {(allowedSet.has('ventas') || allowedSet.has('costos')) && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpSales && onOpenSales ? (
                        <button
                          type="button"
                          onClick={onOpenSales}
                          title="Ir directamente al Módulo Venta"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-[#18231C] hover:text-[#B9522F] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Ventas del Mes</span>
                          <ArrowUpRight className="w-3 h-3 text-[#B9522F]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                          Ventas del Mes
                        </span>
                      )}
                      <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" />
                    </div>
                    <p className="text-xl xl:text-2xl font-black text-[#18231C] tabular-nums mt-2 break-words leading-tight">
                      {formatARS(costsMetrics.totalSales)}
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-[#EFECE6] flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-[#6F6860] min-w-0 break-words">
                        Resultado Op.:{' '}
                        <strong
                          className={
                            costsMetrics.operatingResult >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }
                        >
                          {formatARS(costsMetrics.operatingResult)} ({costsMetrics.marginPct}%)
                        </strong>
                      </span>
                      {allowedSet.has('ventas') && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('ventas')}
                          className="text-[#B9522F] font-bold hover:underline cursor-pointer shrink-0"
                        >
                          Ver tablero
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {allowedSet.has('costos') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpCosts && onOpenCosts ? (
                        <button
                          type="button"
                          onClick={() => onOpenCosts('costs')}
                          title="Ir directamente a Costos & Finanzas"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-[#18231C] hover:text-[#B9522F] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Liquidez Neta Proyectada</span>
                          <ArrowUpRight className="w-3 h-3 text-[#B9522F]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                          Liquidez Neta Proyectada
                        </span>
                      )}
                      <Landmark className="w-4 h-4 text-[#18231C] shrink-0" />
                    </div>
                    <p
                      className={`text-xl xl:text-2xl font-black tabular-nums mt-2 break-words leading-tight ${
                        costsMetrics.netLiquidity >= 0 ? 'text-[#18231C]' : 'text-red-700'
                      }`}
                    >
                      {formatARS(costsMetrics.netLiquidity)}
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-[#EFECE6] flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-[#6F6860] min-w-0 break-words">
                        Facturas pend.:{' '}
                        <strong
                          className={
                            costsMetrics.overdueInvoicesCount > 0
                              ? 'text-red-700'
                              : 'text-[#18231C]'
                          }
                        >
                          {costsMetrics.pendingInvoicesCount} (
                          {formatARS(costsMetrics.pendingInvoicesTotal)})
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCostsSubMode('situacion');
                          setActiveSection('costos');
                        }}
                        className="text-[#B9522F] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Detalle
                      </button>
                    </div>
                  </div>
                )}

                {allowedSet.has('costos') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpPricing && onOpenPricing ? (
                        <button
                          type="button"
                          onClick={onOpenPricing}
                          title="Ir directamente a Precios & Cotizaciones"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-[#18231C] hover:text-[#B9522F] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Margen Promedio Lista</span>
                          <ArrowUpRight className="w-3 h-3 text-[#B9522F]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                          Margen Promedio Lista
                        </span>
                      )}
                      <Percent className="w-4 h-4 text-teal-700 shrink-0" />
                    </div>
                    <p className="text-xl xl:text-2xl font-black text-[#18231C] tabular-nums mt-2">
                      {marginSnapshot.avgMarginPct}%
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-[#EFECE6] flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-[#6F6860]">
                        {marginSnapshot.lowMarginCount > 0 ? (
                          <strong className="text-amber-700">
                            {marginSnapshot.lowMarginCount} art. bajo 20%
                          </strong>
                        ) : (
                          <span>{marginSnapshot.count} artículos analizados</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCostsSubMode('margenes');
                          setActiveSection('costos');
                        }}
                        className="text-[#B9522F] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Ver márgenes
                      </button>
                    </div>
                  </div>
                )}

                {allowedSet.has('crm') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpCRM && onOpenCRM ? (
                        <button
                          type="button"
                          onClick={() => onOpenCRM('board')}
                          title="Ir directamente a Gestión / CRM"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-[#18231C] hover:text-[#B9522F] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Pipeline CRM Activo</span>
                          <ArrowUpRight className="w-3 h-3 text-[#B9522F]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                          Pipeline CRM Activo
                        </span>
                      )}
                      <Building2 className="w-4 h-4 text-[#B9522F] shrink-0" />
                    </div>
                    <p className="text-xl xl:text-2xl font-black text-[#18231C] tabular-nums mt-2">
                      {crmScopeData.activeOrdersCount}{' '}
                      <span className="text-sm font-bold text-[#6F6860]">pedidos</span>
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-[#EFECE6] flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-[#6F6860] min-w-0 break-words">
                        Est.:{' '}
                        <strong className="text-[#18231C]">
                          {formatARS(crmScopeData.activeOrdersTotal)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSection('crm')}
                        className="text-[#B9522F] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Ver CRM
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Area Cards — Clicking the Area Title jumps straight to the Operational Module */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {allowedSet.has('ventas') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 shadow-2xs flex flex-col justify-between gap-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-700">
                          Área Comercial
                        </span>
                        {canJumpSales && onOpenSales ? (
                          <button
                            type="button"
                            onClick={onOpenSales}
                            title="Clic para abrir Módulo Venta"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-base font-black uppercase text-[#18231C] hover:text-[#B9522F] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Ventas & Rendimiento por Local</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#B9522F] opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                          </button>
                        ) : (
                          <h3 className="text-base font-black uppercase text-[#18231C] mt-0.5">
                            Ventas & Rendimiento por Local
                          </h3>
                        )}
                        <p className="text-xs text-[#6F6860] mt-1">
                          {allSalesRows.length.toLocaleString('es-AR')} operaciones cargadas ·{' '}
                          {salesNoVentas.length.toLocaleString('es-AR')} no ventas registradas ·{' '}
                          {costsMetrics.periodWithdrawalsCount} retiro(s) firmado(s) ({formatARS(costsMetrics.totalWithdrawalsAmount)}).
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-amber-50 border border-amber-200 text-[#B9522F]">
                        <TrendingUp className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveSection('ventas')}
                        style={{ backgroundColor: primaryBtnBg, color: primaryBtnText }}
                        className="flex-1 px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Abrir Dashboard Ventas</span>
                      </button>
                    </div>
                  </div>
                )}

                {allowedSet.has('costos') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 shadow-2xs flex flex-col justify-between gap-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">
                          Área Financiera
                        </span>
                        {canJumpCosts && onOpenCosts ? (
                          <button
                            type="button"
                            onClick={() => onOpenCosts('costs')}
                            title="Clic para abrir Costos & Finanzas"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-base font-black uppercase text-[#18231C] hover:text-[#B9522F] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Costos, Liquidez & Márgenes</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#B9522F] opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                          </button>
                        ) : (
                          <h3 className="text-base font-black uppercase text-[#18231C] mt-0.5">
                            Costos, Liquidez & Márgenes
                          </h3>
                        )}
                        <p className="text-xs text-[#6F6860] mt-1">
                          Egresos del mes: <strong>{formatARS(costsMetrics.totalCosts)}</strong> ·
                          Caja Chica: <strong>{formatARS(costsMetrics.totalPettyCashBalance)}</strong>
                          {costsMetrics.overdueInvoicesCount > 0 && (
                            <span className="text-red-700 font-bold">
                              {' '}
                              · {costsMetrics.overdueInvoicesCount} factura(s) vencida(s)
                            </span>
                          )}
                          .
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-emerald-50 border border-emerald-200 text-emerald-800">
                        <Wallet className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCostsSubMode('situacion');
                          setActiveSection('costos');
                        }}
                        style={{ backgroundColor: primaryBtnBg, color: primaryBtnText }}
                        className="flex-1 px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Abrir Dashboard Costos</span>
                      </button>
                    </div>
                  </div>
                )}

                {allowedSet.has('crm') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 shadow-2xs flex flex-col justify-between gap-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#B9522F]">
                          Área Empresas
                        </span>
                        {canJumpCRM && onOpenCRM ? (
                          <button
                            type="button"
                            onClick={() => onOpenCRM('board')}
                            title="Clic para abrir Gestión / CRM"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-base font-black uppercase text-[#18231C] hover:text-[#B9522F] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Gestión Comercial / CRM</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#B9522F] opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                          </button>
                        ) : (
                          <h3 className="text-base font-black uppercase text-[#18231C] mt-0.5">
                            Gestión Comercial / CRM
                          </h3>
                        )}
                        <p className="text-xs text-[#6F6860] mt-1">
                          {crmScopeData.activeOrdersCount} pedidos en curso ·{' '}
                          {crmScopeData.visitsCount} visitas registradas ·{' '}
                          {crmScopeData.pendingTasksCount} tareas pendientes.
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-orange-50 border border-orange-200 text-[#B9522F]">
                        <Building2 className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveSection('crm')}
                        style={{ backgroundColor: primaryBtnBg, color: primaryBtnText }}
                        className="flex-1 px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Abrir Dashboard CRM</span>
                      </button>
                    </div>
                  </div>
                )}

                {allowedSet.has('catalogo') && (
                  <div className="bg-white border border-[#DCD4C9] rounded-xs p-5 shadow-2xs flex flex-col justify-between gap-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-700">
                          Tienda & Catálogo
                        </span>
                        {canJumpAdmin && onOpenAdminTab ? (
                          <button
                            type="button"
                            onClick={() => onOpenAdminTab('products')}
                            title="Clic para abrir Panel de Control"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-base font-black uppercase text-[#18231C] hover:text-[#B9522F] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Analíticas Catálogo Web</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#B9522F] opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                          </button>
                        ) : (
                          <h3 className="text-base font-black uppercase text-[#18231C] mt-0.5">
                            Analíticas Catálogo Web
                          </h3>
                        )}
                        <p className="text-xs text-[#6F6860] mt-1">
                          Seguimiento de consultas por WhatsApp, búsquedas de clientes y prendas con mayor interacción.
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-blue-50 border border-blue-200 text-blue-800">
                        <ShoppingBag className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveSection('catalogo')}
                        style={{ backgroundColor: primaryBtnBg, color: primaryBtnText }}
                        className="flex-1 px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Ver Analíticas Web</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Upcoming Maturities Alert Strip (if user has Costs access) */}
              {allowedSet.has('costos') && costsMetrics.upcomingItems.length > 0 && (
                <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#B9522F]" />
                      <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                        Próximos Vencimientos (próximos 15 días y vencidos)
                      </h3>
                    </div>
                    {canJumpCosts && onOpenCosts && (
                      <button
                        type="button"
                        onClick={() => onOpenCosts('invoices')}
                        className="text-[11px] font-bold text-[#B9522F] hover:underline cursor-pointer"
                      >
                        Gestionar en Costos →
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#EFECE6]">
                    {costsMetrics.upcomingItems.slice(0, 6).map((item) => (
                      <div
                        key={item.id}
                        className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded-xs text-[10px] font-black uppercase ${
                              item.days < 0
                                ? 'bg-red-100 text-red-800'
                                : item.days <= 3
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-neutral-100 text-[#18231C]'
                            }`}
                          >
                            {item.days < 0
                              ? `Vencido ${Math.abs(item.days)}d`
                              : item.days === 0
                                ? 'Hoy'
                                : `En ${item.days}d`}
                          </span>
                          <span className="font-semibold text-[#18231C] truncate">
                            {item.title}
                          </span>
                          <span className="text-[11px] text-[#6F6860] hidden sm:inline">
                            · {item.branch}
                          </span>
                        </div>
                        <span className="font-black text-[#18231C] tabular-nums">
                          {formatARS(item.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==============================================================
              1. DASHBOARD VENTAS
          ============================================================== */}
          {activeSection === 'ventas' && allowedSet.has('ventas') && (
            <SalesDashboardsTab
              allRows={allSalesRows}
              noVentas={salesNoVentas}
              branchNames={salesBranchNames}
              appearanceConfig={salesAppearance}
            />
          )}

          {/* ==============================================================
              2. DASHBOARD COSTOS & MÁRGENES
          ============================================================== */}
          {activeSection === 'costos' && allowedSet.has('costos') && (
            <div className="space-y-5">
              {/* Sub-mode switcher + filters */}
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCostsSubMode('situacion')}
                    className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase tracking-wider transition-colors cursor-pointer ${
                      costsSubMode === 'situacion'
                        ? 'bg-[#18231C] text-[#FDB813]'
                        : 'bg-[#FAF8F5] text-[#6F6860] hover:text-[#18231C] border border-[#DCD4C9]'
                    }`}
                  >
                    Situación & Liquidez
                  </button>
                  <button
                    type="button"
                    onClick={() => setCostsSubMode('margenes')}
                    className={`px-3 py-1.5 rounded-xs text-xs font-black uppercase tracking-wider transition-colors cursor-pointer ${
                      costsSubMode === 'margenes'
                        ? 'bg-[#18231C] text-[#FDB813]'
                        : 'bg-[#FAF8F5] text-[#6F6860] hover:text-[#18231C] border border-[#DCD4C9]'
                    }`}
                  >
                    Análisis de Márgenes
                  </button>
                </div>

                {costsSubMode === 'situacion' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-2.5 py-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#6F6860]" />
                      <input
                        type="month"
                        value={dashMonth}
                        onChange={(e) => setDashMonth(e.target.value)}
                        className="text-xs font-bold text-[#18231C] bg-transparent outline-none cursor-pointer"
                      />
                    </div>
                    <select
                      value={dashBranch}
                      onChange={(e) => setDashBranch(e.target.value)}
                      className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] outline-none cursor-pointer"
                    >
                      <option value="todas">Todas las sucursales</option>
                      {branchOptions.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {costsSubMode === 'situacion' ? (
                <div className="space-y-5">
                  {/* 4 Financial KPIs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                        <span>Ventas vs Costos</span>
                        <TrendingUp className="w-4 h-4 text-emerald-700" />
                      </div>
                      <p className="text-2xl font-black text-[#18231C] tabular-nums mt-1.5">
                        {formatARS(costsMetrics.totalSales)}
                      </p>
                      <p className="text-[11px] text-[#6F6860] mt-1">
                        Costos: <strong>{formatARS(costsMetrics.totalCosts)}</strong> (Fijos{' '}
                        {formatARS(costsMetrics.fixedCosts)})
                      </p>
                    </div>

                    <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                        <span>Resultado Operativo</span>
                        {costsMetrics.operatingResult >= 0 ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <TrendingDown className="w-4 h-4 text-red-700" />
                        )}
                      </div>
                      <p
                        className={`text-2xl font-black tabular-nums mt-1.5 ${
                          costsMetrics.operatingResult >= 0
                            ? 'text-emerald-800'
                            : 'text-red-700'
                        }`}
                      >
                        {formatARS(costsMetrics.operatingResult)}
                      </p>
                      <p className="text-[11px] text-[#6F6860] mt-1">
                        Margen operativo: <strong>{costsMetrics.marginPct}%</strong>
                      </p>
                    </div>

                    <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                        <span>Compromisos Pendientes</span>
                        <Receipt className="w-4 h-4 text-[#B9522F]" />
                      </div>
                      <p className="text-2xl font-black text-[#B9522F] tabular-nums mt-1.5">
                        {formatARS(
                          costsMetrics.pendingInvoicesTotal +
                            costsMetrics.issuedPendingChecks
                        )}
                      </p>
                      <p className="text-[11px] text-[#6F6860] mt-1">
                        Facturas: {formatARS(costsMetrics.pendingInvoicesTotal)} · Cheques em.:{' '}
                        {formatARS(costsMetrics.issuedPendingChecks)}
                      </p>
                    </div>

                    <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-[#6F6860]">
                        <span>Liquidez Neta Proyectada</span>
                        <Landmark className="w-4 h-4 text-[#18231C]" />
                      </div>
                      <p
                        className={`text-2xl font-black tabular-nums mt-1.5 ${
                          costsMetrics.netLiquidity >= 0 ? 'text-[#18231C]' : 'text-red-700'
                        }`}
                      >
                        {formatARS(costsMetrics.netLiquidity)}
                      </p>
                      <p className="text-[11px] text-[#6F6860] mt-1">
                        Caja Chica: {formatARS(costsMetrics.totalPettyCashBalance)} · Cheques
                        cartera: {formatARS(costsMetrics.receivedActiveChecks)}
                      </p>
                    </div>
                  </div>

                  {/* Interactive Financial Charts */}
                  <CostsChartsSection
                    sales={effectiveSales}
                    expenses={expenses}
                    invoices={invoices}
                    checks={checks}
                    pettyCash={pettyCash}
                    branchOptions={branchOptions}
                    selectedMonth={dashMonth}
                    selectedBranch={dashBranch}
                  />

                  {/* Branch Performance + Informative Retiros */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className="lg:col-span-2 bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs overflow-x-auto">
                      <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C] mb-3">
                        Desempeño Financiero por Sucursal
                      </h3>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[#DCD4C9] text-[10px] uppercase tracking-wider text-[#6F6860]">
                            <th className="text-left py-2 pr-3">Sucursal</th>
                            <th className="text-right py-2 px-2">Ventas</th>
                            <th className="text-right py-2 px-2">Costos</th>
                            <th className="text-right py-2 px-2">Resultado</th>
                            <th className="text-right py-2 pl-2">Caja Chica</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFECE6]">
                          {costsMetrics.branchRows.map((row) => (
                            <tr key={row.branch} className="hover:bg-[#FAF8F5]">
                              <td className="py-2 pr-3 font-bold text-[#18231C]">
                                {row.branch}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums">
                                {formatARS(row.sales)}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums text-[#6F6860]">
                                {formatARS(row.costs)}
                              </td>
                              <td
                                className={`py-2 px-2 text-right font-black tabular-nums ${
                                  row.result >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {formatARS(row.result)}
                              </td>
                              <td className="py-2 pl-2 text-right tabular-nums">
                                {formatARS(row.pettyCash)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 shadow-2xs flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                            Retiros de Efectivo Firmados
                          </h3>
                          <span className="px-2 py-0.5 rounded-xs bg-amber-100 text-amber-900 text-[10px] font-black uppercase">
                            Informativo
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6F6860]">
                          Registro de retiros firmados desde Cierre Diario. No descuenta caja ni liquidez.
                        </p>
                        <div className="mt-4 p-3 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                          <p className="text-[10px] uppercase tracking-wider text-[#6F6860] font-bold">
                            Total registrado ({dashMonth || 'Histórico'})
                          </p>
                          <p className="text-xl font-black text-[#18231C] tabular-nums mt-0.5">
                            {formatARS(costsMetrics.totalWithdrawalsAmount)}
                          </p>
                          <p className="text-[11px] text-[#6F6860] mt-0.5">
                            {costsMetrics.periodWithdrawalsCount} planilla(s) firmada(s)
                          </p>
                        </div>
                      </div>
                      {canJumpCosts && onOpenCosts && (
                        <button
                          type="button"
                          onClick={() => onOpenCosts('petty_cash')}
                          className="mt-4 w-full px-3 py-2 rounded-xs bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Ver Planilla de Retiros</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <CostsMarginAnalysisTab />
              )}
            </div>
          )}

          {/* ==============================================================
              3. DASHBOARD GESTIÓN / CRM
          ============================================================== */}
          {activeSection === 'crm' && allowedSet.has('crm') && (
            <CRMOverviewTab
              orders={orders}
              visits={visits}
              tasks={tasks}
              shortages={shortages}
              supplierOrders={supplierOrders}
              visitColumns={visitColumns}
              companyColumns={companyColumns}
              taskColumns={taskColumns}
              crmScope={crmScopeData.scope}
              assignedBranch={crmScopeData.assignedBranch}
              assignedSellerName={crmScopeData.assignedSellerName}
              allowedCrmTabs={crmScopeData.allowedCrmTabs}
              onNavigateTab={(tab) => {
                if (onOpenCRM) onOpenCRM(tab);
              }}
            />
          )}

          {/* ==============================================================
              4. ANALÍTICAS CATÁLOGO WEB
          ============================================================== */}
          {activeSection === 'catalogo' && allowedSet.has('catalogo') && (
            <AdminAnalyticsTab />
          )}

          {/* Empty fallback if somehow no sections */}
          {navItems.length === 0 && (
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-8 text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
              <h2 className="text-sm font-black uppercase text-[#18231C]">
                Sin tableros habilitados para tu perfil
              </h2>
              <p className="text-xs text-[#6F6860]">
                Solicitá a un administrador acceso a Ventas, Costos, CRM o Panel de Control.
              </p>
            </div>
          )}
          </div>
        </main>
      </div>
    </div>
  );
};
