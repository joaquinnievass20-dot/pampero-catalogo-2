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
  PaymentSettlementRecord,
  PettyCashMovement,
  PriceListItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  PricingSupplier,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  RRHHModuleConfig,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  SalesCuentaCorrienteRecord,
  SalesHistorialCobroRecord,
  SalesLiqColaboradorProfile,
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
  subscribeToPaymentSettlements,
  subscribeToPettyCashMovements,
  subscribeToRRHHCheckIns,
  subscribeToRRHHConfig,
  subscribeToRRHHLegajos,
  subscribeToSalesAppearanceConfig,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToSalesCuentaCorriente,
  subscribeToSalesHistorialCobros,
  subscribeToSalesLiqColaborador,
  subscribeToSalesNoVentas,
  subscribeToSupplierOrders,
} from '../../services/firebase';
import {
  subscribeToPriceListItems,
  subscribeToPriceQuotes,
  subscribeToPriceSuppliers,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import {
  DashboardHubSectionKey,
  getDashboardsAllowedSections,
  hasAccountingAccess,
  hasAdminPanelAccess,
  hasCostsAccess,
  hasCRMAccess,
  hasFinanceAccess,
  hasPricingAccess,
  hasRRHHAccess,
  hasSalesAccess,
  resolveEmployeeRecord,
} from '../../utils/permissions';
import { summarizePaymentSettlements } from '../../utils/paymentSettlementsEngine';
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
import { buildCanonicalRRHHRoster } from '../../utils/rrhhScheduleHelpers';
import { filterVisibleTasksForUser } from '../../utils/taskVisibility';
import {
  computeGrossMarginPct,
  DEFAULT_PRICING_MODULE_CONFIG,
} from '../../utils/pricingEngine';
import {
  getSyncedItemPrice,
  resolveSyncPriceColumn,
} from '../../utils/pricingSyncColumn';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import {
  normalizeCRMOrder,
  normalizeLeadVisit,
  normalizeSupplierOrder,
} from '../../utils/crmNormalizers';
import { isColorDark } from '../../context/ThemeContext';
import { resolveUnifiedSidebarPalette } from '../../utils/sidebarTheme';
import { PamperoLogo } from '../PamperoLogo';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { SalesDashboardsTab } from '../sales/SalesDashboardsTab';
import { PricingDashboardTab } from './PricingDashboardTab';
import { RRHHDashboardTab } from './RRHHDashboardTab';
import { CostsDarkDashboardTab } from './CostsDarkDashboardTab';
import { CRMDarkDashboardTab } from './CRMDarkDashboardTab';
import { CatalogDarkDashboardTab } from './CatalogDarkDashboardTab';
import type { CostsSubTab } from '../costs/CostsHubView';
import type { FinanceTabKey } from '../finance/FinanceHubView';
import type { CRMTabKey } from '../crm/CRMView';
import type { AdminTabKey } from '../AdminPanel';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  FileText,
  Landmark,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  Settings,
  ShoppingBag,
  Tag,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { QuickTaskSidebarButton, useVisualEditor } from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';
import { EditableSidebarNavGroup, SidebarNavItemConfig } from '../shared/EditableSidebarNav';

interface DashboardsHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  initialSection?: DashboardHubSectionKey;
  onClose: () => void;
  onOpenSales?: () => void;
  onOpenCosts?: (tab?: CostsSubTab) => void;
  onOpenFinance?: (tab?: FinanceTabKey) => void;
  onOpenAccounting?: () => void;
  onOpenCRM?: (tab?: CRMTabKey) => void;
  onOpenPricing?: () => void;
  onOpenRRHH?: () => void;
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
  onOpenFinance,
  onOpenAccounting,
  onOpenCRM,
  onOpenPricing,
  onOpenRRHH,
  onOpenAdminTab,
}) => {
  const allowedSections = useMemo(
    () => getDashboardsAllowedSections(userSession),
    [userSession]
  );
  const allowedSet = useMemo(() => new Set(allowedSections), [allowedSections]);
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const dashSidebarOv = getElementOverride('dashboards.sidebar');
  const dashHeaderOv = getElementOverride('dashboards.header');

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
  const [costsSubMode, setCostsSubMode] = useState<'situacion' | 'avanzado' | 'margenes'>('situacion');
  const currentMonthStr = new Date().toISOString().slice(0, 7);
  const todayIso = new Date().toISOString().split('T')[0];
  const [dashMonth, setDashMonth] = useState<string>(currentMonthStr);
  const [dashBranch, setDashBranch] = useState<string>('todas');

  const { employees, registeredUsers, staffAccounts, activeOperator } = useIndividualCollaborators();
  const actorName = resolveActorDisplayName(userSession, activeOperator, employees);

  // Live data stores (only subscribed for permitted areas)
  const [liveBranches, setLiveBranches] = useState<BranchLocation[]>(propBranches);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);
  const [salesNoVentas, setSalesNoVentas] = useState<SalesNoVentaRecord[]>([]);
  const [salesAppearance, setSalesAppearance] = useState<SalesModuleAppearanceConfig>(
    DEFAULT_SALES_APPEARANCE_CONFIG
  );
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);
  const [cuentaCorriente, setCuentaCorriente] = useState<SalesCuentaCorrienteRecord[]>([]);
  const [historialCobros, setHistorialCobros] = useState<SalesHistorialCobroRecord[]>([]);
  const [liqProfiles, setLiqProfiles] = useState<SalesLiqColaboradorProfile[]>([]);

  const [expenses, setExpenses] = useState<CRMExpense[]>([]);
  const [crmSales, setCrmSales] = useState<CRMSale[]>([]);
  const [checks, setChecks] = useState<FinancialCheckRecord[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashMovement[]>([]);
  const [invoices, setInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [paymentSettlements, setPaymentSettlements] = useState<PaymentSettlementRecord[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [priceQuotes, setPriceQuotes] = useState<PriceQuoteRecord[]>([]);
  const [priceSuppliers, setPriceSuppliers] = useState<PricingSupplier[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(
    DEFAULT_PRICING_MODULE_CONFIG
  );

  const [orders, setOrders] = useState<CRMOrder[]>([]);
  const [visits, setVisits] = useState<LeadVisit[]>([]);
  const [tasks, setTasks] = useState<CRMTask[]>([]);
  const [shortages, setShortages] = useState<CRMOrderShortageItem[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrder[]>([]);
  const [visitColumns, setVisitColumns] = useState<KanbanColumnConfig[]>(DEFAULT_VISIT_COLUMNS);
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(DEFAULT_COMPANY_COLUMNS);
  const [taskColumns, setTaskColumns] = useState<KanbanColumnConfig[]>(DEFAULT_TASK_COLUMNS);

  const [rrhhLegajos, setRrhhLegajos] = useState<RRHHEmployeeRecord[]>([]);
  const [rrhhCheckIns, setRrhhCheckIns] = useState<RRHHCheckInRecord[]>([]);
  const [rrhhConfig, setRrhhConfig] = useState<RRHHModuleConfig | null>(null);

  const needsSalesData =
    (activeSection === 'ventas' && allowedSet.has('ventas')) ||
    (activeSection === 'costos' && allowedSet.has('costos')) ||
    (activeSection === 'rrhh' && allowedSet.has('rrhh')) ||
    (activeSection === 'resumen' && allowedSet.has('resumen'));
  const needsPricingData =
    (activeSection === 'cotizaciones' && allowedSet.has('cotizaciones')) ||
    (activeSection === 'costos' && allowedSet.has('costos')) ||
    (activeSection === 'ventas' && allowedSet.has('ventas')) ||
    (activeSection === 'rrhh' && allowedSet.has('rrhh')) ||
    (activeSection === 'resumen' && allowedSet.has('resumen'));
  const needsCostsData =
    (activeSection === 'costos' && allowedSet.has('costos')) ||
    (activeSection === 'resumen' && allowedSet.has('resumen'));
  const needsCrmData =
    (activeSection === 'crm' && allowedSet.has('crm')) ||
    (activeSection === 'resumen' && allowedSet.has('resumen'));
  const needsRrhhData =
    (activeSection === 'rrhh' && allowedSet.has('rrhh')) ||
    (activeSection === 'resumen' && allowedSet.has('resumen'));

  // Base config listeners (branches + sales appearance)
  useEffect(() => {
    const unsubs: Array<() => void> = [
      subscribeToFirestoreBranches((list) => {
        if (Array.isArray(list) && list.length > 0) setLiveBranches(list);
      }),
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
      }),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, []);

  // On-demand Sales listeners
  useEffect(() => {
    if (!needsSalesData) return;
    const unsubs: Array<() => void> = [
      subscribeToSalesBatches(setSalesBatches),
      subscribeToSalesNoVentas(setSalesNoVentas),
      subscribeToSalesCashWithdrawals(setCashWithdrawals),
      subscribeToSalesCuentaCorriente(setCuentaCorriente),
      subscribeToSalesHistorialCobros(setHistorialCobros),
      subscribeToSalesLiqColaborador(setLiqProfiles),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [needsSalesData]);

  // On-demand Pricing listeners
  useEffect(() => {
    if (!needsPricingData) return;
    const unsubs: Array<() => void> = [
      subscribeToPriceListItems(setPriceListItems),
      subscribeToPriceQuotes(setPriceQuotes),
      subscribeToPriceSuppliers(setPriceSuppliers),
      subscribeToPricingModuleConfig(setPricingConfig),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [needsPricingData]);

  // On-demand Costs listeners
  useEffect(() => {
    if (!needsCostsData) return;
    const unsubs: Array<() => void> = [
      subscribeToCRMExpenses(setExpenses),
      subscribeToCRMSales(setCrmSales),
      subscribeToFinancialChecks(setChecks),
      subscribeToPettyCashMovements(setPettyCash),
      subscribeToExpenseInvoices(setInvoices),
      subscribeToPaymentSettlements(setPaymentSettlements),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [needsCostsData]);

  // On-demand CRM listeners
  useEffect(() => {
    if (!needsCrmData) return;
    const unsubs: Array<() => void> = [
      subscribeToCRMOrders((list) => setOrders(list.map(normalizeCRMOrder))),
      subscribeToLeadVisits((list) => setVisits(list.map(normalizeLeadVisit))),
      subscribeToCRMOrderShortages(setShortages),
      subscribeToSupplierOrders((list) =>
        setSupplierOrders(list.map(normalizeSupplierOrder))
      ),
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
      }),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [needsCrmData]);

  // Shared CRM tasks & visits listeners (needed by both CRM dashboard and RRHH shift analytics)
  const needsTasksData = needsCrmData || needsRrhhData;
  useEffect(() => {
    if (!needsTasksData) return;
    const unsubTasks = subscribeToCRMTasks(setTasks);
    const unsubVisits = subscribeToLeadVisits((list) => setVisits(list.map(normalizeLeadVisit)));
    return () => {
      try {
        unsubTasks();
      } catch {}
      try {
        unsubVisits();
      } catch {}
    };
  }, [needsTasksData]);

  // On-demand RRHH listeners
  useEffect(() => {
    if (!needsRrhhData) return;
    const unsubs: Array<() => void> = [
      subscribeToRRHHLegajos(setRrhhLegajos),
      subscribeToRRHHCheckIns(setRrhhCheckIns),
      subscribeToRRHHConfig(setRrhhConfig),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [needsRrhhData]);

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
    const activeCosted = priceListItems.filter((item) => {
      const refLista = getSyncedItemPrice(item, pricingConfig) || Number(item.lista || 0);
      return !item.hidden && Number(item.costo || 0) > 0 && refLista > 0;
    });
    if (activeCosted.length === 0) {
      return { count: 0, avgMarginPct: 0, lowMarginCount: 0 };
    }
    let sum = 0;
    let low = 0;
    activeCosted.forEach((item) => {
      const refLista = getSyncedItemPrice(item, pricingConfig) || Number(item.lista || 0);
      const m = computeGrossMarginPct(Number(item.costo), refLista);
      sum += m;
      if (m < 20) low += 1;
    });
    return {
      count: activeCosted.length,
      avgMarginPct: Math.round((sum / activeCosted.length) * 10) / 10,
      lowMarginCount: low,
    };
  }, [priceListItems, pricingConfig]);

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
    const visibleTasks = filterVisibleTasksForUser(tasks, {
      userSession,
      assignedBranch,
      assignedSellerName: assignedSellerName || actorName,
      crmScope: scope,
      employees,
      registeredUsers,
      staffAccounts,
      branches: liveBranches,
    });

    const pendingTasksCount = visibleTasks.filter((t) => {
      const col = String(t.columnId || '').toLowerCase();
      return (
        col !== 'completada' &&
        col !== 'completado' &&
        col !== 'cerrado' &&
        Number(t.progressPercent || 0) < 100
      );
    }).length;

    return {
      scope,
      assignedBranch,
      assignedSellerName,
      allowedCrmTabs,
      activeOrdersCount: activeOrders.length,
      activeOrdersTotal,
      visibleTasks,
      pendingTasksCount,
      visitsCount: visits.length,
    };
  }, [
    userSession,
    liveBranches,
    orders,
    tasks,
    visits,
    actorName,
    employees,
    registeredUsers,
    staffAccounts,
  ]);

  // Pricing / Cotizaciones quick snapshot for Executive Summary & sidebar badge
  const pricingSnapshot = useMemo(() => {
    const pendingApproval = priceQuotes.filter((q) => q.status === 'pendiente_aprobacion').length;
    const convertedCrm = priceQuotes.filter((q) => q.status === 'crm_enviada').length;
    const totalQuoted = priceQuotes.reduce((acc, q) => acc + (Number(q.totalGeneral) || 0), 0);
    const convPct =
      priceQuotes.length > 0 ? Math.round((convertedCrm / priceQuotes.length) * 1000) / 10 : 0;
    return {
      totalQuotes: priceQuotes.length,
      pendingApproval,
      convertedCrm,
      totalQuoted,
      convPct,
    };
  }, [priceQuotes]);

  // Canonical merged RRHH roster (identical to AdminRRHHTab and CRMCalendarTab)
  const canonicalRrhhRoster = useMemo(
    () => buildCanonicalRRHHRoster(rrhhLegajos, employees, liveBranches),
    [rrhhLegajos, employees, liveBranches]
  );

  // RRHH quick snapshot for Executive Summary
  const rrhhSnapshot = useMemo(() => {
    const activeStaff = canonicalRrhhRoster.filter(
      (l) => (l as { status?: string }).status !== 'inactivo'
    );
    const todayCheckIns = rrhhCheckIns.filter(
      (c) => (c.dateIso || (c.timestamp || '').slice(0, 10)) === todayIso
    );
    const onVacationToday = activeStaff.filter((l) =>
      (l.vacations || []).some(
        (v) =>
          v.status !== 'rechazada' &&
          v.startDate &&
          v.endDate &&
          todayIso >= v.startDate &&
          todayIso <= v.endDate
      )
    ).length;
    return {
      activeCount: activeStaff.length,
      todayCheckInsCount: todayCheckIns.length,
      onVacationToday,
    };
  }, [canonicalRrhhRoster, rrhhCheckIns, todayIso]);

  // Barra lateral sincronizada globalmente con todos los módulos del sistema
  const st = theme?.siteTexts || theme?.screenTexts;
  const pageBg = theme?.dashboardsPageBgColor || '#F5F2EC';
  const sb = resolveUnifiedSidebarPalette(theme);
  const sidebarBg = theme?.dashboardsSidebarBgColor || sb.bg;
  const sidebarIsDark = isColorDark(sidebarBg);
  const sidebarText = theme?.dashboardsSidebarBgColor ? (sidebarIsDark ? '#F5F2EC' : '#18231C') : sb.text;
  const accent = theme?.dashboardsAccentColor || sb.accent;
  const headerBg = theme?.dashboardsHeaderBgColor || '#FFFFFF';
  const headerIsDark = isColorDark(headerBg);
  const headerText = theme?.dashboardsHeaderTextColor || (headerIsDark ? '#F5F2EC' : '#18231C');
  const dashBtnBg = theme?.dashboardsButtonBg || '#FAF8F5';
  const dashBtnText = theme?.dashboardsButtonTextColor || '#18231C';
  const dashCardBorder = theme?.dashboardsCardBorderColor || 'rgba(255, 255, 255, 0.1)';
  const moduleTitle = st?.dashboardsTitle || 'Centro de Tableros';
  const moduleSubtitle = st?.dashboardsSubtitle || 'Analítica & Control';
  const backBtnLabel = st?.dashboardsBackBtnText || 'Volver al Hub';

  // Unified dark Ventas palette shared across ALL dashboards (respecting custom card overrides)
  const darkSurfaceBg = salesAppearance.dashboardBgColor || '#1B1B1B';
  const darkCardBg = theme?.dashboardsCardBgColor || salesAppearance.cardBgColor || '#121212';
  const darkAccent = theme?.dashboardsAccentColor || salesAppearance.primaryColor || '#FDB813';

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
        subtitle: 'Plantillas analíticas, sucursales, vendedores, conversión y rotación',
        icon: TrendingUp,
        badge: allSalesRows.length > 0 ? allSalesRows.length : undefined,
      });
    }
    if (allowedSet.has('cotizaciones')) {
      items.push({
        key: 'cotizaciones',
        label: 'Cotizaciones & Precios',
        subtitle: 'Embudo de presupuestos, aprobaciones, top cotizados y márgenes',
        icon: Tag,
        badge:
          pricingSnapshot.pendingApproval > 0 ? pricingSnapshot.pendingApproval : undefined,
      });
    }
    if (allowedSet.has('costos')) {
      items.push({
        key: 'costos',
        label: st?.dashboardsTabCostosText || 'Costos & Márgenes',
        subtitle: 'Liquidez, punto de equilibrio, flujo 60d, retiros y rentabilidad',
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
        label: st?.dashboardsTabCrmText || 'Dashboard Gestión',
        subtitle: 'Lead time Kanban, cobranza de pedidos, proveedores OTIF y visitas',
        icon: Building2,
        badge:
          crmScopeData.activeOrdersCount > 0
            ? crmScopeData.activeOrdersCount
            : undefined,
      });
    }
    if (allowedSet.has('rrhh')) {
      items.push({
        key: 'rrhh',
        label: 'RRHH & Asistencia',
        subtitle: 'Puntualidad, horas fichadas, productividad por hora y cobertura',
        icon: Users,
        badge: rrhhSnapshot.activeCount > 0 ? rrhhSnapshot.activeCount : undefined,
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
    pricingSnapshot.pendingApproval,
    costsMetrics.overdueInvoicesCount,
    crmScopeData.activeOrdersCount,
    rrhhSnapshot.activeCount,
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
  const canJumpFinance = hasFinanceAccess(userSession) && Boolean(onOpenFinance);
  const canJumpAccounting = hasAccountingAccess(userSession) && Boolean(onOpenAccounting);
  const canJumpCRM = hasCRMAccess(userSession) && Boolean(onOpenCRM);
  const canJumpPricing = hasPricingAccess(userSession) && Boolean(onOpenPricing);
  const canJumpRRHH = hasRRHHAccess(userSession) && Boolean(onOpenRRHH || onOpenAdminTab);
  const canJumpAdmin = hasAdminPanelAccess(userSession) && Boolean(onOpenAdminTab);

  const financeCardsSummary = useMemo(
    () => summarizePaymentSettlements(paymentSettlements, todayIso),
    [paymentSettlements, todayIso]
  );

  const clientCCPendingTotal = useMemo(
    () =>
      cuentaCorriente.reduce((acc, row) => {
        if (String(row.estado || '').toUpperCase().includes('PAGAD')) return acc;
        return acc + (Number(row.monto) || 0);
      }, 0),
    [cuentaCorriente]
  );

  const sidebarActiveBg = sb.activeBg;
  const ActiveNavIcon = activeNavMeta?.icon || LayoutDashboard;

  const getActiveSectionJump = (): { label: string; action: () => void } | null => {
    if (activeSection === 'ventas' && canJumpSales && onOpenSales) {
      return { label: 'Abrir Módulo Venta', action: onOpenSales };
    }
    if (activeSection === 'cotizaciones' && canJumpPricing && onOpenPricing) {
      return { label: 'Abrir Precios & Cotizaciones', action: onOpenPricing };
    }
    if (activeSection === 'costos' && canJumpCosts && onOpenCosts) {
      return { label: 'Abrir Costos', action: () => onOpenCosts('costs') };
    }
    if (activeSection === 'crm' && canJumpCRM && onOpenCRM) {
      return { label: 'Abrir Gestión', action: () => onOpenCRM('board') };
    }
    if (activeSection === 'rrhh' && canJumpRRHH) {
      if (onOpenRRHH) return { label: 'Abrir Módulo RRHH', action: onOpenRRHH };
      if (onOpenAdminTab) return { label: 'Abrir RRHH & Horarios', action: () => onOpenAdminTab('rrhh_admin') };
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

      {/* UNIFIED COLLAPSIBLE LEFT SIDEBAR */}
      <aside
        style={{
          backgroundColor: dashSidebarOv?.bgColor || sidebarBg,
          color: dashSidebarOv?.textColor || sidebarText,
          ...(dashSidebarOv?.borderColor ? { borderColor: dashSidebarOv.borderColor } : {}),
        }}
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col shrink-0 border-r ${sb.borderClass} shadow-xl md:shadow-none transition-all duration-200 ${
          isMobileSidebarOpen ? 'translate-x-0 w-64' : '-translate-x-full md:translate-x-0'
        } ${isDesktopSidebarCollapsed ? 'md:w-0 md:overflow-hidden md:border-r-0' : 'md:w-60'} ${
          isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
        }`}
      >
        {/* Sidebar Header */}
        <div
          onClick={() => {
            if (isEditMode) {
              selectElement({
                id: 'dashboards.sidebar',
                label: 'Barra Lateral Tableros',
                defaultLabel: moduleTitle,
              });
            }
          }}
          className={`px-3 py-2.5 border-b ${sb.borderClass} flex items-center justify-between gap-2 shrink-0 ${
            isEditMode ? 'cursor-pointer hover:bg-white/5' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={26}
              navBgColor={dashSidebarOv?.bgColor || sidebarBg}
              onDarkBackground={sidebarIsDark}
            />
            <div className="min-w-0">
              <span
                style={{ color: accent }}
                className="font-display font-bold text-[12px] uppercase tracking-wider block leading-tight truncate"
              >
                {dashSidebarOv?.label || moduleTitle}
              </span>
              <span className="text-[10px] opacity-75 block truncate">
                {dashSidebarOv?.subtitle || moduleSubtitle}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            className="hidden md:flex p-1.5 rounded-xs hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer transition-colors"
            title="Ocultar barra lateral"
          >
            <X className="w-4 h-4" />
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

        {/* Navigation (Tableros por Área — Live Visual Editor) */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-4">
          <EditableSidebarNavGroup
            groupId="dashboards.areas"
            title="Tableros por Área"
            items={navItems.map((item): SidebarNavItemConfig => ({
              key: item.key,
              label: item.label,
              icon: item.icon,
              alertBadge: item.key === 'costos' && typeof item.badge === 'number' ? item.badge : undefined,
              badge: item.key !== 'costos' && typeof item.badge === 'number' ? item.badge : undefined,
              active: activeSection === item.key,
              onClick: () => {
                setActiveSection(item.key);
                setIsMobileSidebarOpen(false);
              },
            }))}
            sidebarAccent={accent}
            sidebarActiveBg={sidebarActiveBg}
          />
        </nav>

        {/* Sidebar Footer */}
        <div className={`p-2.5 border-t ${sb.borderClass} space-y-2 shrink-0`}>
          <div className={`px-2 py-1.5 rounded-xs ${sb.subtleBgClass} border ${sb.borderClass}`}>
            <span className="text-[9px] uppercase tracking-widest opacity-60 block">
              Colaborador Activo
            </span>
            <span className="text-xs font-bold block truncate">{actorName}</span>
          </div>

          <QuickTaskSidebarButton variant="sidebar" moduleLabel="Tableros" />

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: sb.activeButtonText }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" style={{ color: accent }} />
            <span>{backBtnLabel}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {/* Crisp White Workspace Header (Single-line compact) */}
        <header
          style={{
            backgroundColor: dashHeaderOv?.bgColor || headerBg,
            color: dashHeaderOv?.textColor || headerText,
            borderColor: dashHeaderOv?.borderColor || '#DCD4C9',
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'dashboards.header',
                label: 'Barra Superior Tableros',
                defaultLabel: activeNavMeta?.label || 'Resumen General',
              });
            }
          }}
          className={`border-b px-3 sm:px-4 py-2 flex items-center justify-between gap-2 shrink-0 shadow-2xs z-10 ${
            isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-1.5 hover:bg-black/5 rounded-xs cursor-pointer"
              aria-label="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isDesktopSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setIsDesktopSidebarCollapsed(false)}
                className="hidden md:inline-flex items-center gap-1.5 px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer transition-colors shrink-0"
                title="Mostrar barra lateral"
              >
                <PanelLeftOpen className="w-4 h-4" />
                <span>Menú</span>
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0">
              {activeSectionJump ? (
                <button
                  type="button"
                  onClick={activeSectionJump.action}
                  title={`Clic para ${activeSectionJump.label}`}
                  className="group font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-none truncate cursor-pointer hover:text-[#B9522F] transition-colors text-left"
                >
                  <ActiveNavIcon className="w-4 h-4 shrink-0 text-[#B9522F]" />
                  <span className="truncate group-hover:underline">
                    {activeNavMeta?.label || 'Resumen General'}
                  </span>
                  <ArrowUpRight className="w-4 h-4 shrink-0 text-[#B9522F] opacity-75 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                </button>
              ) : (
                <h1 className="font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-none truncate">
                  <ActiveNavIcon className="w-4 h-4 shrink-0 text-[#B9522F]" />
                  <span className="truncate">{activeNavMeta?.label || 'Resumen General'}</span>
                </h1>
              )}
              <span className="hidden lg:inline-flex items-center gap-1 text-[10px] opacity-65 uppercase font-bold tracking-wider shrink-0">
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{dashSidebarOv?.label || moduleTitle}</span>
              </span>
            </div>
          </div>

          <InternalHeaderActions
            moduleLabel="Tableros"
            helpModule="dashboards"
            helpSubTab={activeSection}
            onBackToHub={onClose}
            backLabel={backBtnLabel}
            extraMenuItems={[
              ...(activeSection === 'ventas' && canJumpAdmin && onOpenAdminTab
                ? [
                    {
                      label: 'Configurar Ventas',
                      onClick: () => onOpenAdminTab('sales_studio'),
                      icon: <Settings className="w-3.5 h-3.5 text-[#5C534A]" />,
                    },
                  ]
                : []),
              ...(activeSection === 'costos' && canJumpCosts && onOpenCosts
                ? [
                    {
                      label: 'Ir a Facturas de Costos',
                      onClick: () => onOpenCosts('invoices'),
                      icon: <FileText className="w-3.5 h-3.5 text-[#B9522F]" />,
                    },
                  ]
                : []),
            ]}
            rightSlot={
              <CustomActionButtonsBar
                buttons={theme?.dashboardsCustomButtons}
                fallbackWhatsapp={theme?.whatsappNumber}
                onDarkBackground={headerIsDark}
                compact={true}
              />
            }
          />
        </header>

        {/* Scrollable Content Viewport (Full width, compact padding) */}
        <main className="flex-1 overflow-y-scroll min-w-0 dark-chart-surface">
          <div className="px-3 py-2.5 sm:px-4 sm:py-3 w-full space-y-4">
          {/* ==============================================================
              0. RESUMEN GENERAL (Unified Dark Ventas Executive Control Center)
          ============================================================== */}
          {activeSection === 'resumen' && (
            <div
              style={{
                backgroundColor: darkSurfaceBg,
                borderColor: dashCardBorder,
              }}
              className="dark-chart-surface text-[#F5F2EC] rounded-xs border p-4 sm:p-6 space-y-5 shadow-md"
            >
              {/* Header & Monthly/Branch Filters */}
              <div
                style={{ backgroundColor: darkCardBg, borderColor: dashCardBorder }}
                className="border rounded-xs p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <span
                    style={{ color: darkAccent }}
                    className="text-[10px] font-black uppercase tracking-[0.2em]"
                  >
                    Resumen Ejecutivo Unificado
                  </span>
                  <h2 className="text-base sm:text-lg font-display font-bold uppercase tracking-wider text-white mt-0.5">
                    Pulso Integral de Todas las Áreas
                  </h2>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Indicadores en tiempo real sincronizados desde Ventas, Cotizaciones, Costos, Gestión, RRHH y Catálogo Web.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-[#1F1F1F] border border-white/15 rounded-xs px-2.5 py-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#FDB813]" />
                    <input
                      type="month"
                      value={dashMonth}
                      onChange={(e) => setDashMonth(e.target.value)}
                      className="text-xs font-bold text-white bg-transparent outline-none cursor-pointer [color-scheme:dark]"
                    />
                  </div>
                  <select
                    value={dashBranch}
                    onChange={(e) => setDashBranch(e.target.value)}
                    className="px-2.5 py-1.5 bg-[#1F1F1F] border border-white/15 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
                  >
                    <option value="todas" className="bg-[#121212]">Todas las sucursales</option>
                    {branchOptions.map((b) => (
                      <option key={b} value={b} className="bg-[#121212]">
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Top Executive Scorecards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                {(allowedSet.has('ventas') || allowedSet.has('costos')) && (
                  <div className="bg-[#252525] border border-white/10 rounded-xs p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpSales && onOpenSales ? (
                        <button
                          type="button"
                          onClick={onOpenSales}
                          title="Ir directamente al Módulo Venta"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-neutral-300 hover:text-[#FDB813] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Ventas del Mes</span>
                          <ArrowUpRight className="w-3 h-3 text-[#FDB813]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                          Ventas del Mes
                        </span>
                      )}
                      <TrendingUp className="w-4 h-4 text-[#FDB813] shrink-0" />
                    </div>
                    <p
                      style={{ color: darkAccent }}
                      className="text-xl xl:text-2xl font-black tabular-nums mt-2 break-words leading-tight"
                    >
                      {formatARS(costsMetrics.totalSales)}
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-neutral-400 min-w-0 break-words">
                        Resultado Op.:{' '}
                        <strong
                          className={
                            costsMetrics.operatingResult >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }
                        >
                          {formatARS(costsMetrics.operatingResult)} ({costsMetrics.marginPct}%)
                        </strong>
                      </span>
                      {allowedSet.has('ventas') && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('ventas')}
                          className="text-[#FDB813] font-bold hover:underline cursor-pointer shrink-0"
                        >
                          Ver tablero
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {allowedSet.has('costos') && (
                  <div className="bg-[#252525] border border-white/10 rounded-xs p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpCosts && onOpenCosts ? (
                        <button
                          type="button"
                          onClick={() => onOpenCosts('costs')}
                          title="Ir directamente a Costos"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-neutral-300 hover:text-[#FDB813] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Liquidez Neta Proyectada</span>
                          <ArrowUpRight className="w-3 h-3 text-[#FDB813]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                          Liquidez Neta Proyectada
                        </span>
                      )}
                      <Landmark className="w-4 h-4 text-emerald-400 shrink-0" />
                    </div>
                    <p
                      className={`text-xl xl:text-2xl font-black tabular-nums mt-2 break-words leading-tight ${
                        costsMetrics.netLiquidity >= 0 ? 'text-white' : 'text-rose-400'
                      }`}
                    >
                      {formatARS(costsMetrics.netLiquidity)}
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-neutral-400 min-w-0 break-words">
                        Facturas pend.:{' '}
                        <strong
                          className={
                            costsMetrics.overdueInvoicesCount > 0
                              ? 'text-rose-400'
                              : 'text-white'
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
                        className="text-[#FDB813] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Detalle
                      </button>
                    </div>
                  </div>
                )}

                {(allowedSet.has('cotizaciones') || allowedSet.has('costos')) && (
                  <div className="bg-[#252525] border border-white/10 rounded-xs p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpPricing && onOpenPricing ? (
                        <button
                          type="button"
                          onClick={onOpenPricing}
                          title="Ir directamente a Precios & Cotizaciones"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-neutral-300 hover:text-[#FDB813] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Margen Lista & Cotizaciones</span>
                          <ArrowUpRight className="w-3 h-3 text-[#FDB813]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                          Margen Lista & Cotizaciones
                        </span>
                      )}
                      <Percent className="w-4 h-4 text-sky-400 shrink-0" />
                    </div>
                    <p className="text-xl xl:text-2xl font-black text-white tabular-nums mt-2">
                      {marginSnapshot.avgMarginPct}%{' '}
                      <span className="text-xs font-bold text-neutral-400">
                        · {pricingSnapshot.totalQuotes} cotiz.
                      </span>
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-neutral-400">
                        {pricingSnapshot.pendingApproval > 0 ? (
                          <strong className="text-amber-400">
                            {pricingSnapshot.pendingApproval} por controlar
                          </strong>
                        ) : marginSnapshot.lowMarginCount > 0 ? (
                          <strong className="text-amber-400">
                            {marginSnapshot.lowMarginCount} art. bajo 20%
                          </strong>
                        ) : (
                          <span>{marginSnapshot.count} artículos analizados</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (allowedSet.has('cotizaciones')) {
                            setActiveSection('cotizaciones');
                          } else {
                            setCostsSubMode('margenes');
                            setActiveSection('costos');
                          }
                        }}
                        className="text-[#FDB813] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Ver detalle
                      </button>
                    </div>
                  </div>
                )}

                {allowedSet.has('crm') && (
                  <div className="bg-[#252525] border border-white/10 rounded-xs p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      {canJumpCRM && onOpenCRM ? (
                        <button
                          type="button"
                          onClick={() => onOpenCRM('board')}
                          title="Ir directamente a Gestión"
                          className="group inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-neutral-300 hover:text-[#FDB813] cursor-pointer transition-colors"
                        >
                          <span className="group-hover:underline">Pipeline Gestión Activo</span>
                          <ArrowUpRight className="w-3 h-3 text-[#FDB813]" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                          Pipeline Gestión Activo
                        </span>
                      )}
                      <Building2 className="w-4 h-4 text-[#FDB813] shrink-0" />
                    </div>
                    <p className="text-xl xl:text-2xl font-black text-white tabular-nums mt-2">
                      {crmScopeData.activeOrdersCount}{' '}
                      <span className="text-sm font-bold text-neutral-400">pedidos</span>
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-neutral-400 min-w-0 break-words">
                        Est.:{' '}
                        <strong className="text-white">
                          {formatARS(crmScopeData.activeOrdersTotal)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSection('crm')}
                        className="text-[#FDB813] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Ver Gestión
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* All 6 Area Dashboard Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {allowedSet.has('ventas') && (
                  <div
                    style={{ backgroundColor: darkCardBg }}
                    className="border border-white/10 rounded-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FDB813]">
                          Área Comercial · 4 Plantillas
                        </span>
                        {canJumpSales && onOpenSales ? (
                          <button
                            type="button"
                            onClick={onOpenSales}
                            title="Clic para abrir Módulo Venta"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-sm font-black uppercase text-white hover:text-[#FDB813] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Ventas, Conversión & Cartera</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#FDB813]" />
                          </button>
                        ) : (
                          <h3 className="text-sm font-black uppercase text-white mt-0.5">
                            Ventas, Conversión & Cartera
                          </h3>
                        )}
                        <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                          {allSalesRows.length.toLocaleString('es-AR')} operaciones ·{' '}
                          {salesNoVentas.length.toLocaleString('es-AR')} no ventas ·{' '}
                          {cuentaCorriente.length} facturas Cta Cte ·{' '}
                          {costsMetrics.periodWithdrawalsCount} retiro(s).
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-[#252525] border border-white/10 text-[#FDB813] shrink-0">
                        <TrendingUp className="w-5 h-5" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('ventas')}
                      style={{ backgroundColor: darkAccent, color: '#121212' }}
                      className="w-full px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Abrir Dashboard Ventas</span>
                    </button>
                  </div>
                )}

                {allowedSet.has('cotizaciones') && (
                  <div
                    style={{ backgroundColor: darkCardBg }}
                    className="border border-white/10 rounded-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-400">
                          Área Presupuestos & Listas
                        </span>
                        {canJumpPricing && onOpenPricing ? (
                          <button
                            type="button"
                            onClick={onOpenPricing}
                            title="Clic para abrir Precios & Cotizaciones"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-sm font-black uppercase text-white hover:text-[#FDB813] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Cotizaciones & Precios</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#FDB813]" />
                          </button>
                        ) : (
                          <h3 className="text-sm font-black uppercase text-white mt-0.5">
                            Cotizaciones & Precios
                          </h3>
                        )}
                        <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                          {pricingSnapshot.totalQuotes} cotizaciones ·{' '}
                          <strong className="text-emerald-400">{pricingSnapshot.convPct}%</strong>{' '}
                          convertidas a Gestión
                          {pricingSnapshot.pendingApproval > 0 && (
                            <span className="text-amber-400 font-bold">
                              {' '}· {pricingSnapshot.pendingApproval} pendiente(s) control
                            </span>
                          )}
                          .
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-[#252525] border border-white/10 text-amber-400 shrink-0">
                        <Tag className="w-5 h-5" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('cotizaciones')}
                      style={{ backgroundColor: darkAccent, color: '#121212' }}
                      className="w-full px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Abrir Dashboard Cotizaciones</span>
                    </button>
                  </div>
                )}

                {allowedSet.has('costos') && (
                  <div
                    style={{ backgroundColor: darkCardBg }}
                    className="border border-white/10 rounded-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">
                          Área Financiera · Costos, Finanzas & Contabilidad
                        </span>
                        {canJumpCosts && onOpenCosts ? (
                          <button
                            type="button"
                            onClick={() => onOpenCosts('costs')}
                            title="Clic para abrir Costos"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-sm font-black uppercase text-white hover:text-[#FDB813] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Costos, Tesorería & Márgenes</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#FDB813]" />
                          </button>
                        ) : (
                          <h3 className="text-sm font-black uppercase text-white mt-0.5">
                            Costos, Tesorería & Márgenes
                          </h3>
                        )}
                        <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                          Egresos: <strong className="text-white">{formatARS(costsMetrics.totalCosts)}</strong> ·
                          Caja Chica: <strong className="text-white">{formatARS(costsMetrics.totalPettyCashBalance)}</strong>
                          {costsMetrics.overdueInvoicesCount > 0 && (
                            <span className="text-rose-400 font-bold">
                              {' '}· {costsMetrics.overdueInvoicesCount} vencida(s)
                            </span>
                          )}
                          .
                        </p>
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-400">
                          <span>
                            Tarj/MP pend.:{' '}
                            <strong className="text-amber-300 tabular-nums">
                              {formatARS(financeCardsSummary.pendingNet)}
                            </strong>
                            {financeCardsSummary.pendingCount > 0 && (
                              <span className="text-neutral-500"> ({financeCardsSummary.pendingCount})</span>
                            )}
                          </span>
                          <span>
                            Cta. Cte. Clientes:{' '}
                            <strong className="text-emerald-300 tabular-nums">
                              {formatARS(clientCCPendingTotal)}
                            </strong>
                          </span>
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xs bg-[#252525] border border-white/10 text-emerald-400 shrink-0">
                        <Wallet className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCostsSubMode('situacion');
                          setActiveSection('costos');
                        }}
                        style={{ backgroundColor: darkAccent, color: '#121212' }}
                        className="w-full px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Abrir Dashboard Costos</span>
                      </button>
                      {(canJumpFinance || canJumpAccounting) && (
                        <div className="grid grid-cols-2 gap-2">
                          {canJumpFinance && onOpenFinance && (
                            <button
                              type="button"
                              onClick={() => onOpenFinance('overview')}
                              className="px-2.5 py-1.5 rounded-xs bg-[#0F4C5C]/40 hover:bg-[#0F4C5C]/70 border border-cyan-500/30 text-cyan-200 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <span>Abrir Finanzas</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                          {canJumpAccounting && onOpenAccounting && (
                            <button
                              type="button"
                              onClick={onOpenAccounting}
                              className="px-2.5 py-1.5 rounded-xs bg-violet-950/60 hover:bg-violet-900/70 border border-violet-400/30 text-violet-200 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <span>Contabilidad</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {allowedSet.has('crm') && (
                  <div
                    style={{ backgroundColor: darkCardBg }}
                    className="border border-white/10 rounded-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-sky-400">
                          Área Empresas & Proveedores
                        </span>
                        {canJumpCRM && onOpenCRM ? (
                          <button
                            type="button"
                            onClick={() => onOpenCRM('board')}
                            title="Clic para abrir Gestión"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-sm font-black uppercase text-white hover:text-[#FDB813] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Gestión Comercial</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#FDB813]" />
                          </button>
                        ) : (
                          <h3 className="text-sm font-black uppercase text-white mt-0.5">
                            Gestión Comercial
                          </h3>
                        )}
                        <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                          {crmScopeData.activeOrdersCount} pedidos en curso ·{' '}
                          {crmScopeData.visitsCount} visitas ·{' '}
                          {crmScopeData.pendingTasksCount} tareas pendientes ·{' '}
                          {supplierOrders.length} pedidos a fábrica.
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-[#252525] border border-white/10 text-sky-400 shrink-0">
                        <Building2 className="w-5 h-5" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('crm')}
                      style={{ backgroundColor: darkAccent, color: '#121212' }}
                      className="w-full px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Abrir Dashboard Gestión</span>
                    </button>
                  </div>
                )}

                {allowedSet.has('rrhh') && (
                  <div
                    style={{ backgroundColor: darkCardBg }}
                    className="border border-white/10 rounded-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-purple-300">
                          Área Personal & Turnos
                        </span>
                        {canJumpRRHH ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenRRHH) onOpenRRHH();
                              else if (onOpenAdminTab) onOpenAdminTab('rrhh_admin');
                            }}
                            title="Clic para abrir RRHH"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-sm font-black uppercase text-white hover:text-[#FDB813] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">RRHH, Asistencia & Cobertura</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#FDB813]" />
                          </button>
                        ) : (
                          <h3 className="text-sm font-black uppercase text-white mt-0.5">
                            RRHH, Asistencia & Cobertura
                          </h3>
                        )}
                        <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                          {rrhhSnapshot.activeCount} legajos activos ·{' '}
                          {rrhhSnapshot.todayCheckInsCount} fichajes hoy ·{' '}
                          {rrhhSnapshot.onVacationToday} en vacaciones hoy.
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-[#252525] border border-white/10 text-purple-300 shrink-0">
                        <Users className="w-5 h-5" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('rrhh')}
                      style={{ backgroundColor: darkAccent, color: '#121212' }}
                      className="w-full px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Abrir Dashboard RRHH</span>
                    </button>
                  </div>
                )}

                {allowedSet.has('catalogo') && (
                  <div
                    style={{ backgroundColor: darkCardBg }}
                    className="border border-white/10 rounded-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-cyan-400">
                          Tienda & Catálogo Web
                        </span>
                        {canJumpAdmin && onOpenAdminTab ? (
                          <button
                            type="button"
                            onClick={() => onOpenAdminTab('products')}
                            title="Clic para abrir Panel de Control"
                            className="group mt-0.5 flex items-center gap-1.5 text-left text-sm font-black uppercase text-white hover:text-[#FDB813] transition-colors cursor-pointer"
                          >
                            <span className="group-hover:underline">Analíticas Catálogo Web</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[#FDB813]" />
                          </button>
                        ) : (
                          <h3 className="text-sm font-black uppercase text-white mt-0.5">
                            Analíticas Catálogo Web
                          </h3>
                        )}
                        <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                          Seguimiento de consultas por WhatsApp, búsquedas de clientes y prendas con mayor interacción.
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xs bg-[#252525] border border-white/10 text-cyan-400 shrink-0">
                        <ShoppingBag className="w-5 h-5" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('catalogo')}
                      style={{ backgroundColor: darkAccent, color: '#121212' }}
                      className="w-full px-3 py-2 rounded-xs hover:brightness-110 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Ver Analíticas Web</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Upcoming Maturities Alert Strip (Dark Ventas style) */}
              {allowedSet.has('costos') && costsMetrics.upcomingItems.length > 0 && (
                <div
                  style={{ backgroundColor: darkCardBg }}
                  className="border border-white/10 rounded-xs p-4"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#FDB813]" />
                      <h3 className="text-xs font-black uppercase tracking-wider text-white">
                        Próximos Vencimientos (próximos 15 días y vencidos)
                      </h3>
                    </div>
                    {canJumpCosts && onOpenCosts && (
                      <button
                        type="button"
                        onClick={() => onOpenCosts('invoices')}
                        className="text-[11px] font-bold text-[#FDB813] hover:underline cursor-pointer"
                      >
                        Gestionar en Costos →
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-white/10">
                    {costsMetrics.upcomingItems.slice(0, 6).map((item) => (
                      <div
                        key={item.id}
                        className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded-xs text-[10px] font-black uppercase ${
                              item.days < 0
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                : item.days <= 3
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-white/10 text-neutral-200 border border-white/10'
                            }`}
                          >
                            {item.days < 0
                              ? `Vencido ${Math.abs(item.days)}d`
                              : item.days === 0
                                ? 'Hoy'
                                : `En ${item.days}d`}
                          </span>
                          <span className="font-semibold text-white truncate">
                            {item.title}
                          </span>
                          <span className="text-[11px] text-neutral-400 hidden sm:inline">
                            · {item.branch}
                          </span>
                        </div>
                        <span className="font-black text-[#FDB813] tabular-nums">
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
              1. DASHBOARD VENTAS (Plantillas 1, 2, 3 y 4)
          ============================================================== */}
          {activeSection === 'ventas' && allowedSet.has('ventas') && (
            <SalesDashboardsTab
              allRows={allSalesRows}
              noVentas={salesNoVentas}
              branchNames={salesBranchNames}
              appearanceConfig={salesAppearance}
              cuentaCorriente={cuentaCorriente}
              historialCobros={historialCobros}
              liqProfiles={liqProfiles}
              priceListItems={priceListItems}
              syncPriceColumn={pricingConfig}
            />
          )}

          {/* ==============================================================
              2. DASHBOARD COTIZACIONES & PRECIOS (Dark Ventas)
          ============================================================== */}
          {activeSection === 'cotizaciones' && allowedSet.has('cotizaciones') && (
            <PricingDashboardTab
              quotes={priceQuotes}
              priceListItems={priceListItems}
              suppliers={priceSuppliers}
              syncPriceColumn={pricingConfig}
              appearanceConfig={salesAppearance}
            />
          )}

          {/* ==============================================================
              3. DASHBOARD COSTOS & MÁRGENES (Dark Ventas)
          ============================================================== */}
          {activeSection === 'costos' && allowedSet.has('costos') && (
            <CostsDarkDashboardTab
              key={costsSubMode}
              sales={effectiveSales}
              expenses={expenses}
              invoices={invoices}
              checks={checks}
              pettyCash={pettyCash}
              cuentaCorriente={cuentaCorriente}
              cashWithdrawals={cashWithdrawals}
              priceListItems={priceListItems}
              syncPriceColumn={pricingConfig}
              suppliers={priceSuppliers}
              branchOptions={branchOptions}
              dashMonth={dashMonth}
              dashBranch={dashBranch}
              onChangeMonth={setDashMonth}
              onChangeBranch={setDashBranch}
              initialSubMode={costsSubMode}
              appearanceConfig={salesAppearance}
              onOpenPettyCash={
                canJumpFinance && onOpenFinance
                  ? () => onOpenFinance('treasury')
                  : canJumpCosts && onOpenCosts
                    ? () => onOpenCosts('petty_cash')
                    : undefined
              }
            />
          )}

          {/* ==============================================================
              4. DASHBOARD GESTIÓN / CRM (Dark Ventas)
          ============================================================== */}
          {activeSection === 'crm' && allowedSet.has('crm') && (
            <CRMDarkDashboardTab
              orders={orders}
              visits={visits}
              tasks={crmScopeData.visibleTasks}
              shortages={shortages}
              supplierOrders={supplierOrders}
              visitColumns={visitColumns}
              companyColumns={companyColumns}
              taskColumns={taskColumns}
              branchOptions={branchOptions}
              appearanceConfig={salesAppearance}
            />
          )}

          {/* ==============================================================
              5. DASHBOARD RRHH & ASISTENCIA (Dark Ventas)
          ============================================================== */}
          {activeSection === 'rrhh' && allowedSet.has('rrhh') && (
            <RRHHDashboardTab
              legajos={canonicalRrhhRoster}
              checkIns={rrhhCheckIns}
              salesRows={allSalesRows}
              noVentas={salesNoVentas}
              tasks={tasks}
              priceQuotes={priceQuotes}
              leadVisits={visits}
              taskColumns={taskColumns}
              rrhhConfig={rrhhConfig}
              branches={liveBranches}
              appearanceConfig={salesAppearance}
            />
          )}

          {/* ==============================================================
              6. ANALÍTICAS CATÁLOGO WEB (Dark Ventas)
          ============================================================== */}
          {activeSection === 'catalogo' && allowedSet.has('catalogo') && (
            <CatalogDarkDashboardTab appearanceConfig={salesAppearance} />
          )}

          {/* Empty fallback if somehow no sections */}
          {navItems.length === 0 && (
            <div
              style={{ backgroundColor: darkSurfaceBg }}
              className="border border-white/10 rounded-xs p-8 text-center space-y-3 text-[#F5F2EC]"
            >
              <AlertTriangle className="w-8 h-8 text-[#FDB813] mx-auto" />
              <h2 className="text-sm font-black uppercase text-white">
                Sin tableros habilitados para tu perfil
              </h2>
              <p className="text-xs text-neutral-400">
                Solicitá a un administrador acceso a Ventas, Cotizaciones, Costos, Gestión, RRHH o Panel de Control.
              </p>
            </div>
          )}
          </div>
        </main>
      </div>
    </div>
  );
};
