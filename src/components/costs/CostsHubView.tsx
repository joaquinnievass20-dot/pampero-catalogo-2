import React, { useState, useEffect, useMemo } from 'react';
import {
  UserSession,
  ThemeConfig,
  BranchLocation,
  CRMExpense,
  CRMSale,
  CRMOrder,
  CostCategoryConfig,
  FinancialCheckRecord,
  FinancialCheckDirection,
  FinancialCheckMode,
  FinancialCheckStatus,
  PettyCashMovement,
  PettyCashMovementType,
  ExpenseInvoiceRecord,
  ExpenseInvoiceRole,
  ExpenseInvoiceStatus,
  ExpenseInvoiceType,
  ExpenseType,
  DirectCostProductAllocation,
  SupplierCostProfile,
  AccountingAccount,
  AccountingReconciliationRecord,
  PriceListItem,
  PricingModuleConfig,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  BranchCashFloorConfig,
  SalesPendingAfipInvoice,
} from '../../types';
import {
  subscribeToCRMExpenses,
  saveCRMExpense,
  deleteCRMExpense,
  subscribeToCRMSales,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToCRMOrders,
  subscribeToCostCategories,
  DEFAULT_COST_CATEGORIES,
  subscribeToFinancialChecks,
  saveFinancialCheck,
  deleteFinancialCheck,
  subscribeToPettyCashMovements,
  savePettyCashMovement,
  deletePettyCashMovement,
  subscribeToExpenseInvoices,
  saveExpenseInvoice,
  deleteExpenseInvoice,
  upsertInvoiceDueCalendarEvent,
  subscribeToSupplierCostProfiles,
  saveSupplierCostProfile,
  subscribeToAccountingAccounts,
  subscribeToFirestoreBranches,
  subscribeToReadNotifications,
  saveReadNotifications,
  subscribeToKanbanColumns,
  DEFAULT_COMPANY_COLUMNS,
  KanbanColumnConfig,
  subscribeToBranchCashFloorConfig,
  subscribeToSupplierPendingAfipInvoices,
  saveSupplierPendingAfipInvoices,
} from '../../services/firebase';
import {
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  normalizeBranchCashFloorConfig,
  resolveBranchCashFloor,
} from '../../utils/autoWithdrawalHelpers';
import { BranchCashFloorConfigCard } from '../admin/BranchCashFloorConfigCard';
import { mergeSalesWithVentaBatches } from '../../utils/salesCostsSync';
import { ExcelColumnHeader } from '../sales/ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { ExcelColumnDef, useExcelTableFilters } from '../../utils/useExcelTableFilters';
import {
  subscribeToPriceListItems,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import {
  computeGrossMarginPct,
  DEFAULT_PRICING_MODULE_CONFIG,
} from '../../utils/pricingEngine';
import {
  getSyncedItemPrice,
  resolveSyncPriceColumn,
} from '../../utils/pricingSyncColumn';
import {
  buildDirectCostAllocation,
  inferDefaultNatureForCategory,
  resolveExpenseCostNature,
  validateDirectAllocationInput,
} from '../../utils/directCostingEngine';
import {
  DirectCostAllocationPanel,
  DirectAllocationDraftState,
  createEmptyDirectAllocationDraft,
  draftFromDirectAllocation,
} from './DirectCostAllocationPanel';
import { CRMCostsTab } from '../crm/CRMCostsTab';
import { PamperoLogo } from '../PamperoLogo';
import { isColorDark } from '../../context/ThemeContext';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { CostsChartsSection } from './CostsChartsSection';
import { CostsMarginAnalysisTab } from './CostsMarginAnalysisTab';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import {
  branchMatches,
  getConfiguredBranchNames,
  resolveConfiguredBranchName,
} from '../../utils/rrhhBranches';
import {
  DashboardHubSectionKey,
  getCostsAllowedTabs,
  hasDashboardsAccess,
  hasSalesAccess,
  resolveEmployeeRecord,
} from '../../utils/permissions';
import {
  ensureBranchOperatorSession,
  isBranchAccountSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { useUnifiedDirectory } from '../../utils/useUnifiedDirectory';
import {
  Wallet,
  LayoutDashboard,
  Receipt,
  FileSpreadsheet,
  Store,
  FileText,
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  ArrowLeft,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  Calendar,
  Landmark,
  Bell,
  AlertTriangle,
  Paperclip,
  Eye,
  CreditCard,
  Upload,
  Menu,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  BarChart2,
  Sparkles,
  Truck,
  Package,
  Sliders,
  BookOpen,
  Building2,
  Loader2,
  Link2,
  CalendarClock,
} from 'lucide-react';
import { QuickTaskSidebarButton, useVisualEditor } from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';
import { EditableSidebarNavGroup, SidebarNavItemConfig } from '../shared/EditableSidebarNav';
import { SupplierDirectorySelector } from '../shared/SupplierDirectorySelector';
import { SupplierCostProfilesPanel } from './SupplierCostProfilesPanel';
import { SupplierCuentaCorrientePanel } from './SupplierCuentaCorrientePanel';
import { BulkInvoicesExcelModal } from './BulkInvoicesExcelModal';
import { MonthlyFixedBillsModal } from './MonthlyFixedBillsModal';
import { SalesAfipPendingModal } from '../sales/SalesAfipPendingModal';
import {
  buildSupplierAfipMatchKey,
  formatAfipInvoiceNumberOnly,
  getAfipInvoiceMatchKey,
  mapAfipTipoToExpenseInvoiceType,
  removeLoadedAfipInvoiceFromPending,
} from '../../utils/afipPendingInvoices';
import {
  applySupplierProfileDefaults,
  buildFreightAllocationFromPurchaseInvoice,
  buildSupplierProfileId,
  findDuplicateInvoice,
  findSupplierCostProfile,
  formatPurchaseInvoiceLabel,
  matchScannedItemsToPriceList,
} from '../../utils/supplierCostProfiles';
import {
  applyPaymentToInvoice,
  computeInvoiceBalance,
} from '../../utils/supplierAccountCurrent';
import {
  inferAccountCodeForCategory,
  mergeChartOfAccounts,
} from '../../utils/accountingEngine';

interface CostsHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  onClose: () => void;
  onOpenDashboards?: (section?: DashboardHubSectionKey) => void;
  onOpenSales?: () => void;
  onOpenFinance?: (tab?: 'overview' | 'cc_suppliers' | 'cc_clients' | 'cards_mp' | 'treasury') => void;
  onOpenAccounting?: () => void;
  initialTab?: CostsSubTab;
  initialEditInvoiceId?: string;
}

export type CostsSubTab =
  | 'dashboard'
  | 'costs'
  | 'margins'
  | 'invoices'
  | 'checks'
  | 'petty_cash'
  | 'accounting';

const CHECK_STATUS_LABELS: Record<FinancialCheckStatus, string> = {
  en_cartera: 'En cartera',
  depositado: 'Depositado',
  cobrado: 'Cobrado',
  pendiente_debito: 'Pendiente débito',
  debitado: 'Debitado',
  rechazado: 'Rechazado',
  anulado: 'Anulado',
};

const CHECK_MODE_LABELS: Record<FinancialCheckMode, string> = {
  comun: 'Común',
  diferido: 'Diferido',
  echeq: 'E-Cheq',
};

const INVOICE_TYPES: ExpenseInvoiceType[] = [
  'Factura A',
  'Factura B',
  'Factura C',
  'Remito / Compra Proveedor',
  'Servicio / Impuesto',
  'Recibo / Ticket',
  'Nota de Débito',
  'Nota de Crédito',
];

const PAYMENT_METHODS = ['Transferencia', 'Efectivo', 'Cheque', 'Caja Chica', 'Tarjeta'];

const PETTY_CASH_CATEGORIES = [
  'Reposición de Caja',
  'Cadetería / Fletes',
  'Insumos de Salón',
  'Limpieza y Mantenimiento',
  'Viáticos / Movilidad',
  'Librería / Embalaje',
  'Pago de Factura / Servicio',
  'Otros Gastos Menores',
];

const normalizeBranchKey = (raw: string): string => {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/pampero/g, '')
    .replace(/\bde\s+mendoza\b/g, '')
    .replace(/\bde\s+cuyo\b/g, '')
    .replace(/\bgran\s+mendoza\b/g, '')
    .replace(/\bsucursal\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const formatARS = (value: number): string =>
  `$ ${Math.round(Number(value) || 0).toLocaleString('es-AR')}`;

const getDaysDiffFromToday = (targetIso: string, todayIso: string): number => {
  if (!targetIso) return 999;
  const t = new Date(`${targetIso}T00:00:00`).getTime();
  const n = new Date(`${todayIso}T00:00:00`).getTime();
  if (isNaN(t) || isNaN(n)) return 999;
  return Math.round((t - n) / (1000 * 60 * 60 * 24));
};

export const CostsHubView: React.FC<CostsHubViewProps> = ({
  userSession,
  theme,
  branches: propBranches,
  onClose,
  onOpenDashboards,
  onOpenSales,
  onOpenFinance,
  onOpenAccounting,
  initialTab,
  initialEditInvoiceId,
}) => {
  const st = theme?.siteTexts;
  const accent = theme?.accentColor || '#FDB813';
  const [activeTab, setActiveTab] = useState<CostsSubTab>(initialTab || 'invoices');
  const [invoicesSubView, setInvoicesSubView] = useState<'list' | 'cuenta_corriente' | 'profiles'>('list');
  const [showBulkExcelModal, setShowBulkExcelModal] = useState(false);
  const [showMonthlyFixedModal, setShowMonthlyFixedModal] = useState(false);
  const [showSupplierAfipModal, setShowSupplierAfipModal] = useState(false);
  const [supplierAfipInvoices, setSupplierAfipInvoices] = useState<SalesPendingAfipInvoice[]>([]);
  const [selectedSupplierAfipId, setSelectedSupplierAfipId] = useState<string>('');
  const [allowDuplicateInvoiceOverride, setAllowDuplicateInvoiceOverride] = useState(false);
  const [consumedInitialEditId, setConsumedInitialEditId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const { suppliers: directorySuppliers } = useUnifiedDirectory();
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const costsSidebarOv = getElementOverride('costs.sidebar');
  const costsHeaderOv = getElementOverride('costs.header');

  const [expenses, setExpenses] = useState<CRMExpense[]>([]);
  const [sales, setSales] = useState<CRMSale[]>([]);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);
  const [orders, setOrders] = useState<CRMOrder[]>([]);
  const [costCategories, setCostCategories] = useState<CostCategoryConfig[]>(DEFAULT_COST_CATEGORIES);
  const [checks, setChecks] = useState<FinancialCheckRecord[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashMovement[]>([]);
  const [invoices, setInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [supplierProfiles, setSupplierProfiles] = useState<SupplierCostProfile[]>([]);
  const [accountingAccounts, setAccountingAccounts] = useState<AccountingAccount[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(DEFAULT_PRICING_MODULE_CONFIG);
  const [remoteBranches, setRemoteBranches] = useState<BranchLocation[]>(propBranches || []);
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_kanban_company_cols');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_COMPANY_COLUMNS;
  });

  // Notifications state
  const notifUserKey = `fin_${(userSession?.email || userSession?.id || 'admin').toLowerCase().trim()}`;
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);
  const [showNotifModal, setShowNotifModal] = useState(false);

  // Dashboard Filters
  const currentMonthStr = new Date().toISOString().slice(0, 7);
  const [dashMonth, setDashMonth] = useState<string>(currentMonthStr);
  const [dashBranch, setDashBranch] = useState<string>('todas');
  const [pipelineStageFilter, setPipelineStageFilter] = useState<string>('activos');

  const todayIso = new Date().toISOString().split('T')[0];

  // --- INVOICES STATE ---
  const [invStatusFilter, setInvStatusFilter] = useState<
    'all' | 'pendiente' | 'vencidas' | 'por_vencer' | 'pagada' | 'anulada'
  >('all');
  const [invCostTypeFilter, setInvCostTypeFilter] = useState<'all' | ExpenseType>('all');
  const [invBranchFilter, setInvBranchFilter] = useState<string>('todas');
  const [invSearch, setInvSearch] = useState('');
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<ExpenseInvoiceRecord | null>(null);
  const [confirmDeleteInvId, setConfirmDeleteInvId] = useState<string | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<ExpenseInvoiceRecord | null>(null);
  const [payInvoiceTarget, setPayInvoiceTarget] = useState<ExpenseInvoiceRecord | null>(null);

  // Invoice Form State
  const [invRole, setInvRole] = useState<ExpenseInvoiceRole>('gasto_servicio');
  const [invType, setInvType] = useState<string>('Factura A');
  const [invNumber, setInvNumber] = useState('');
  const [invSupplier, setInvSupplier] = useState('');
  const [invCuit, setInvCuit] = useState('');
  const [invCategory, setInvCategory] = useState(DEFAULT_COST_CATEGORIES[0]?.name || 'Alquiler y expensas');
  const [invCostType, setInvCostType] = useState<ExpenseType>('Fijo');
  const [invBranch, setInvBranch] = useState('Pampero Maipú');
  const [invAccountCode, setInvAccountCode] = useState('5.2.06');
  const [invIssueDate, setInvIssueDate] = useState(todayIso);
  const [invDueDate, setInvDueDate] = useState(todayIso);
  const [invAmount, setInvAmount] = useState('');
  const [invStatus, setInvStatus] = useState<ExpenseInvoiceStatus>('pendiente');
  const [invNotifyDays, setInvNotifyDays] = useState('5');
  const [invPaymentMethod, setInvPaymentMethod] = useState('Transferencia');
  const [invPaidDate, setInvPaidDate] = useState(todayIso);
  const [invAttachmentUrl, setInvAttachmentUrl] = useState('');
  const [invAttachmentName, setInvAttachmentName] = useState('');
  const [invSyncExpense, setInvSyncExpense] = useState(true);
  const [invSyncCalendar, setInvSyncCalendar] = useState(true);
  const [invNotes, setInvNotes] = useState('');
  const [invDirectDraft, setInvDirectDraft] = useState<DirectAllocationDraftState>(() =>
    createEmptyDirectAllocationDraft('indirecto')
  );
  const [invPurchasedItems, setInvPurchasedItems] = useState<DirectCostProductAllocation[]>([]);
  const [invPurchasedSearch, setInvPurchasedSearch] = useState('');
  const [invLinkedPurchaseId, setInvLinkedPurchaseId] = useState('');
  const [invFreightExcludeVat21, setInvFreightExcludeVat21] = useState(true);
  const [invSaveAsSupplierProfile, setInvSaveAsSupplierProfile] = useState(false);
  const [invAppliedProfileName, setInvAppliedProfileName] = useState<string | null>(null);
  const [isScanningInvoice, setIsScanningInvoice] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);

  // Pay Invoice Modal State
  const [payDate, setPayDate] = useState(todayIso);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Transferencia');
  const [payNotes, setPayNotes] = useState('');
  const [payDeductPettyCash, setPayDeductPettyCash] = useState(false);
  const [payRegisterExpense, setPayRegisterExpense] = useState(true);
  const [isPayingInvoice, setIsPayingInvoice] = useState(false);

  // Checks State
  const [checkDirectionFilter, setCheckDirectionFilter] = useState<'all' | FinancialCheckDirection>('all');
  const [checkStatusFilter, setCheckStatusFilter] = useState<string>('all');
  const [checkBranchFilter, setCheckBranchFilter] = useState<string>('todas');
  const [checkSearch, setCheckSearch] = useState<string>('');
  const [showCheckModal, setShowCheckModal] = useState(false);
  const [editingCheck, setEditingCheck] = useState<FinancialCheckRecord | null>(null);
  const [confirmDeleteCheckId, setConfirmDeleteCheckId] = useState<string | null>(null);

  // Check Form State
  const [chkDirection, setChkDirection] = useState<FinancialCheckDirection>('recibido');
  const [chkMode, setChkMode] = useState<FinancialCheckMode>('diferido');
  const [chkNumber, setChkNumber] = useState('');
  const [chkBank, setChkBank] = useState('');
  const [chkIssueDate, setChkIssueDate] = useState(todayIso);
  const [chkDueDate, setChkDueDate] = useState(todayIso);
  const [chkPartyName, setChkPartyName] = useState('');
  const [chkCuit, setChkCuit] = useState('');
  const [chkBranch, setChkBranch] = useState('Pampero Maipú');
  const [chkAmount, setChkAmount] = useState('');
  const [chkStatus, setChkStatus] = useState<FinancialCheckStatus>('en_cartera');
  const [chkNotes, setChkNotes] = useState('');
  const [isSavingCheck, setIsSavingCheck] = useState(false);

  // Petty Cash State
  const [pcBranchFilter, setPcBranchFilter] = useState<string>('todas');
  const [pcTypeFilter, setPcTypeFilter] = useState<'all' | PettyCashMovementType>('all');
  const [pcSearch, setPcSearch] = useState('');
  const [showPcModal, setShowPcModal] = useState(false);
  const [editingPc, setEditingPc] = useState<PettyCashMovement | null>(null);
  const [confirmDeletePcId, setConfirmDeletePcId] = useState<string | null>(null);
  const [cashFloorConfig, setCashFloorConfig] = useState<BranchCashFloorConfig>(
    DEFAULT_BRANCH_CASH_FLOOR_CONFIG
  );
  const [showCashFloorConfig, setShowCashFloorConfig] = useState(false);

  // Petty Cash Form State
  const [pcBranch, setPcBranch] = useState('Pampero Maipú');
  const [pcDate, setPcDate] = useState(todayIso);
  const [pcType, setPcType] = useState<PettyCashMovementType>('egreso');
  const [pcCategory, setPcCategory] = useState(PETTY_CASH_CATEGORIES[1]);
  const [pcConcept, setPcConcept] = useState('');
  const [pcAmount, setPcAmount] = useState('');
  const [pcReceipt, setPcReceipt] = useState('');
  const [pcResponsible, setPcResponsible] = useState(() =>
    resolveActorDisplayName(userSession)
  );
  const [pcNotes, setPcNotes] = useState('');
  const [isSavingPc, setIsSavingPc] = useState(false);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 3500);
  };

  useEffect(() => {
    const unsubExp = subscribeToCRMExpenses(setExpenses);
    const unsubSales = subscribeToCRMSales(setSales);
    const unsubBatches = subscribeToSalesBatches(setSalesBatches);
    const unsubWithdrawals = subscribeToSalesCashWithdrawals(setCashWithdrawals);
    const unsubOrders = subscribeToCRMOrders(setOrders);
    const unsubCats = subscribeToCostCategories((cats) => {
      if (Array.isArray(cats) && cats.length > 0) {
        setCostCategories(cats.map(sanitizeObjectEncoding));
      }
    });
    const unsubChecks = subscribeToFinancialChecks(setChecks);
    const unsubPc = subscribeToPettyCashMovements(setPettyCash);
    const unsubInv = subscribeToExpenseInvoices(setInvoices);
    const unsubSupProf = subscribeToSupplierCostProfiles(setSupplierProfiles);
    const unsubAcc = subscribeToAccountingAccounts(setAccountingAccounts);
    const unsubBranches = subscribeToFirestoreBranches((list) => {
      if (Array.isArray(list) && list.length > 0) setRemoteBranches(list);
    });
    const unsubKanban = subscribeToKanbanColumns((data) => {
      if (Array.isArray(data.companies) && data.companies.length > 0) {
        setCompanyColumns(data.companies);
      }
    });
    const unsubReads = subscribeToReadNotifications(notifUserKey, setReadNotifIds);
    const unsubPriceItems = subscribeToPriceListItems(setPriceListItems);
    const unsubPricingCfg = subscribeToPricingModuleConfig(setPricingConfig);
    const unsubCashFloor = subscribeToBranchCashFloorConfig((cfg) => {
      if (cfg) setCashFloorConfig(normalizeBranchCashFloorConfig(cfg));
    });
    const unsubSupplierAfip = subscribeToSupplierPendingAfipInvoices(setSupplierAfipInvoices);
    return () => {
      unsubExp();
      unsubSales();
      unsubBatches();
      unsubWithdrawals();
      unsubOrders();
      unsubCats();
      unsubChecks();
      unsubPc();
      unsubInv();
      unsubSupProf();
      unsubAcc();
      unsubBranches();
      unsubKanban();
      unsubReads();
      unsubPriceItems();
      unsubPricingCfg();
      unsubCashFloor();
      unsubSupplierAfip();
    };
  }, [notifUserKey]);

  const marginOverview = useMemo(() => {
    const activeWithCost = priceListItems.filter((it) => !it.hidden && Number(it.costo || 0) > 0);
    if (activeWithCost.length === 0) {
      return { count: 0, avgLista: 0, avgEmp: 0, lowCount: 0 };
    }
    let sumLista = 0;
    let sumEmp = 0;
    let lowCount = 0;
    activeWithCost.forEach((it) => {
      const refLista = getSyncedItemPrice(it, pricingConfig) || Number(it.lista || 0);
      const mL = computeGrossMarginPct(it.costo, refLista);
      const mE = computeGrossMarginPct(it.costo, it.empSinIva);
      sumLista += mL;
      sumEmp += mE;
      if (mE < 20) lowCount += 1;
    });
    return {
      count: activeWithCost.length,
      avgLista: Number((sumLista / activeWithCost.length).toFixed(1)),
      avgEmp: Number((sumEmp / activeWithCost.length).toFixed(1)),
      lowCount,
    };
  }, [priceListItems, pricingConfig]);

  const branchOptions = useMemo(() => {
    const source = (remoteBranches && remoteBranches.length > 0 ? remoteBranches : propBranches) || [];
    return getConfiguredBranchNames(source);
  }, [remoteBranches, propBranches]);

  const branchMatches = (recordBranch: string | undefined, targetBranch: string): boolean => {
    if (targetBranch === 'todas') return true;
    const a = normalizeBranchKey(recordBranch || '');
    const b = normalizeBranchKey(targetBranch);
    if (!a || !b) return false;
    return a === b || a.includes(b) || b.includes(a);
  };

  const { employees: staffEmployees, activeOperator: activePcOperator } = useIndividualCollaborators();
  const isBranchPC = isBranchAccountSession(userSession, staffEmployees);
  const activeOperatorName = resolveActorDisplayName(userSession, activePcOperator, staffEmployees);

  // --- LIVE FINANCIAL NOTIFICATIONS (Facturas + Cheques + Pedidos sin Monto) ---
  interface FinancialAlertItem {
    id: string;
    kind:
      | 'invoice_overdue'
      | 'invoice_soon'
      | 'check_overdue'
      | 'check_soon'
      | 'check_rejected'
      | 'missing_order_amount';
    severity: 'high' | 'medium';
    title: string;
    detail: string;
    date: string;
    amount: number;
    targetTab: CostsSubTab;
    invoiceRef?: ExpenseInvoiceRecord;
  }

  const normalizeColKey = (val?: string): string =>
    (val || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const resolveOrderColumnId = (ord: CRMOrder): string => {
    const raw = String((ord as any).columnId || ord.status || '').trim();
    const normRaw = normalizeColKey(raw);
    if (normRaw === 'cancelado') return 'cancelado';
    const matched = companyColumns.find(
      (c) => c.id === raw || normalizeColKey(c.id) === normRaw || normalizeColKey(c.label) === normRaw
    );
    return matched ? matched.id : (companyColumns[0]?.id || 'cotizacion');
  };

  const approvedStartIndex = useMemo(() => {
    const idx = companyColumns.findIndex((c) => {
      const idN = normalizeColKey(c.id);
      const lbN = normalizeColKey(c.label);
      return idN.includes('sena') || idN.includes('aprob') || lbN.includes('sena') || lbN.includes('aprob');
    });
    return idx >= 0 ? idx : Math.min(1, Math.max(0, companyColumns.length - 1));
  }, [companyColumns]);

  const userAssignedBranch = useMemo(() => {
    const emp = resolveEmployeeRecord(userSession);
    const raw = String((userSession as any)?.branch || emp?.branch || '').trim();
    if (!raw) return '';
    const norm = raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    const roleKind = (userSession as any)?.sellerRole || emp?.sellerRole;
    if (
      ['todas', 'todos', 'all', 'administracion central', 'gran mendoza'].includes(norm) ||
      roleKind === 'encargado'
    ) {
      return '';
    }
    return resolveConfiguredBranchName(raw, remoteBranches, false);
  }, [userSession, remoteBranches]);

  const financialAlerts = useMemo<FinancialAlertItem[]>(() => {
    const list: FinancialAlertItem[] = [];

    // Pedidos desde Aprobado / SEÑA 50% inclusive en adelante sin monto cargado
    // Solo se notifica a la sucursal encargada del pedido (o administración general sin sucursal fija)
    orders.forEach((ord) => {
      if (userAssignedBranch && !branchMatches(ord.branch, userAssignedBranch)) return;
      const colId = resolveOrderColumnId(ord);
      if (colId === 'cancelado') return;
      const stageIdx = companyColumns.findIndex((c) => c.id === colId);
      if (stageIdx < approvedStartIndex) return;
      if ((Number(ord.totalEstimated) || 0) > 0) return;
      const stageLabel = fixUtf8Encoding(companyColumns[stageIdx]?.label || colId);
      const code = ord.trackingCode || ord.orderNumber || `#${ord.id.slice(-6)}`;
      list.push({
        id: `ord_no_amt_${ord.id}_${colId}`,
        kind: 'missing_order_amount',
        severity: stageIdx > approvedStartIndex ? 'high' : 'medium',
        title: `Cargar monto de pedido: ${fixUtf8Encoding(ord.clientName)} (${code})`,
        detail: `Etapa: ${stageLabel} · Sucursal: ${fixUtf8Encoding(resolveConfiguredBranchName(ord.branch, remoteBranches, false))} · Asesor: ${ord.seller || 'Sin asignar'}`,
        date: (ord.date || todayIso).slice(0, 10),
        amount: 0,
        targetTab: 'dashboard',
      });
    });

    invoices.forEach((inv) => {
      if (inv.status !== 'pendiente' || !inv.dueDate) return;
      const days = getDaysDiffFromToday(inv.dueDate, todayIso);
      const warnWindow = typeof inv.notifyDaysBefore === 'number' ? inv.notifyDaysBefore : 5;

      if (days < 0) {
        list.push({
          id: `inv_over_${inv.id}_${inv.dueDate}`,
          kind: 'invoice_overdue',
          severity: 'high',
          title: `Factura vencida hace ${Math.abs(days)} día(s): ${fixUtf8Encoding(inv.supplierOrEntity)}`,
          detail: `${inv.invoiceType} #${inv.invoiceNumber} · ${fixUtf8Encoding(inv.branch)} · Venció ${inv.dueDate}`,
          date: inv.dueDate,
          amount: Number(inv.amount) || 0,
          targetTab: 'invoices',
          invoiceRef: inv,
        });
      } else if (days <= warnWindow) {
        list.push({
          id: `inv_soon_${inv.id}_${inv.dueDate}`,
          kind: 'invoice_soon',
          severity: days <= 2 ? 'high' : 'medium',
          title:
            days === 0
              ? `Vence HOY: ${fixUtf8Encoding(inv.supplierOrEntity)}`
              : `Vence en ${days} día(s): ${fixUtf8Encoding(inv.supplierOrEntity)}`,
          detail: `${inv.invoiceType} #${inv.invoiceNumber} · ${fixUtf8Encoding(inv.branch)} · Vto ${inv.dueDate}`,
          date: inv.dueDate,
          amount: Number(inv.amount) || 0,
          targetTab: 'invoices',
          invoiceRef: inv,
        });
      }
    });

    checks.forEach((chk) => {
      if (chk.status === 'rechazado') {
        list.push({
          id: `chk_rej_${chk.id}`,
          kind: 'check_rejected',
          severity: 'high',
          title: `Cheque rechazado #${chk.checkNumber} (${fixUtf8Encoding(chk.bank)})`,
          detail: `${fixUtf8Encoding(chk.partyName)} · ${fixUtf8Encoding(chk.branch)}`,
          date: chk.dueDate,
          amount: Number(chk.amount) || 0,
          targetTab: 'checks',
        });
        return;
      }

      const isActive =
        chk.status === 'en_cartera' || chk.status === 'depositado' || chk.status === 'pendiente_debito';
      if (!isActive || !chk.dueDate) return;

      const days = getDaysDiffFromToday(chk.dueDate, todayIso);
      if (days < 0) {
        list.push({
          id: `chk_over_${chk.id}_${chk.dueDate}`,
          kind: 'check_overdue',
          severity: 'high',
          title: `Cheque ${chk.direction === 'emitido' ? 'emitido' : 'recibido'} vencido #${chk.checkNumber}`,
          detail: `${fixUtf8Encoding(chk.partyName)} · ${fixUtf8Encoding(chk.bank)} · Venció ${chk.dueDate}`,
          date: chk.dueDate,
          amount: Number(chk.amount) || 0,
          targetTab: 'checks',
        });
      } else if (days <= 5) {
        list.push({
          id: `chk_soon_${chk.id}_${chk.dueDate}`,
          kind: 'check_soon',
          severity: days <= 1 ? 'high' : 'medium',
          title:
            days === 0
              ? `Cheque #${chk.checkNumber} vence HOY`
              : `Cheque #${chk.checkNumber} vence en ${days} día(s)`,
          detail: `${chk.direction === 'emitido' ? 'Débito' : 'Cobro'} · ${fixUtf8Encoding(chk.partyName)} (${fixUtf8Encoding(chk.bank)})`,
          date: chk.dueDate,
          amount: Number(chk.amount) || 0,
          targetTab: 'checks',
        });
      }
    });

    return list.sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
      return (a.date || '').localeCompare(b.date || '');
    });
  }, [orders, companyColumns, approvedStartIndex, remoteBranches, invoices, checks, todayIso]);

  const unreadAlertsCount = useMemo(
    () => financialAlerts.filter((a) => !readNotifIds.includes(a.id)).length,
    [financialAlerts, readNotifIds]
  );

  const markAlertAsRead = async (id: string) => {
    if (readNotifIds.includes(id)) return;
    const next = [...readNotifIds, id];
    setReadNotifIds(next);
    await saveReadNotifications(notifUserKey, next);
  };

  const markAllAlertsRead = async () => {
    const next = Array.from(new Set([...readNotifIds, ...financialAlerts.map((a) => a.id)]));
    setReadNotifIds(next);
    await saveReadNotifications(notifUserKey, next);
  };

  const salesSyncResult = useMemo(
    () =>
      mergeSalesWithVentaBatches(sales, salesBatches, (raw) =>
        resolveConfiguredBranchName(raw, remoteBranches, false)
      ),
    [sales, salesBatches, remoteBranches]
  );
  const effectiveSales = salesSyncResult.mergedSales;

  // --- DASHBOARD METRICS ---
  const dashboardStats = useMemo(() => {
    const matchMonth = (dateStr?: string) => !dashMonth || (dateStr || '').startsWith(dashMonth);

    const periodSales = effectiveSales.filter((s) => matchMonth(s.date) && branchMatches(s.branch, dashBranch));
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

    // Petty Cash cumulative balance across configured branches
    const filteredPc = pettyCash.filter((m) => branchMatches(m.branch, dashBranch));
    const totalPettyCashBalance = filteredPc.reduce(
      (acc, m) => acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)),
      0
    );

    // Checks Liquidity
    const filteredChecks = checks.filter((c) => branchMatches(c.branch, dashBranch));
    const receivedActiveChecks = filteredChecks
      .filter((c) => c.direction === 'recibido' && (c.status === 'en_cartera' || c.status === 'depositado'))
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const receivedCashedChecks = filteredChecks
      .filter((c) => c.direction === 'recibido' && c.status === 'cobrado')
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const issuedPendingChecks = filteredChecks
      .filter((c) => c.direction === 'emitido' && c.status === 'pendiente_debito')
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const rejectedChecksCount = filteredChecks.filter((c) => c.status === 'rechazado').length;

    // Unpaid Invoices Commitments
    const filteredInvoices = invoices.filter((i) => branchMatches(i.branch, dashBranch));
    const pendingInvoices = filteredInvoices.filter((i) => i.status === 'pendiente');
    const pendingInvoicesTotal = pendingInvoices.reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
    const overdueInvoicesCount = pendingInvoices.filter((i) => (i.dueDate || '') < todayIso).length;
    const overdueInvoicesTotal = pendingInvoices
      .filter((i) => (i.dueDate || '') < todayIso)
      .reduce((acc, i) => acc + (Number(i.amount) || 0), 0);

    const netLiquidity =
      totalPettyCashBalance + receivedActiveChecks - issuedPendingChecks - pendingInvoicesTotal + operatingResult;

    // Pipeline CRM (desglose por pasos de Seguimiento de Pedidos)
    const branchFilteredOrders = orders.filter(
      (o) => resolveOrderColumnId(o) !== 'cancelado' && branchMatches(o.branch, dashBranch)
    );

    const pipelineStages = companyColumns.map((col, idx) => {
      const stageOrders = branchFilteredOrders.filter((o) => resolveOrderColumnId(o) === col.id);
      const totalAmount = stageOrders.reduce((acc, o) => acc + (Number(o.totalEstimated) || 0), 0);
      const missingAmountCount = stageOrders.filter((o) => !(Number(o.totalEstimated) > 0)).length;
      const isClosedCol =
        normalizeColKey(col.id) === 'entregado' ||
        normalizeColKey(col.label).includes('entregado') ||
        normalizeColKey(col.label).includes('cerrado');
      return {
        id: col.id,
        label: fixUtf8Encoding(col.label),
        color: col.color || '#18231C',
        count: stageOrders.length,
        totalAmount,
        missingAmountCount,
        isClosedCol,
        isApprovedOrLater: idx >= approvedStartIndex,
      };
    });

    const activeOrders = branchFilteredOrders.filter((o) => {
      const colId = resolveOrderColumnId(o);
      const stg = pipelineStages.find((s) => s.id === colId);
      return !stg?.isClosedCol;
    });
    const pipelineTotal = activeOrders.reduce((acc, o) => acc + (Number(o.totalEstimated) || 0), 0);

    // Branch breakdown
    const branchBreakdown = branchOptions.map((bName) => {
      const bPc = pettyCash
        .filter((m) => branchMatches(m.branch, bName))
        .reduce((acc, m) => acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)), 0);
      const bSales = effectiveSales
        .filter((s) => matchMonth(s.date) && branchMatches(s.branch, bName))
        .reduce((acc, s) => acc + (Number(s.amount ?? s.totalDaily) || 0), 0);
      const bCosts = expenses
        .filter((e) => matchMonth(e.date) && branchMatches(e.branch, bName))
        .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      const bInvoicesDue = invoices
        .filter((i) => i.status === 'pendiente' && branchMatches(i.branch, bName))
        .reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
      const bChecksIn = checks
        .filter((c) => c.direction === 'recibido' && (c.status === 'en_cartera' || c.status === 'depositado') && branchMatches(c.branch, bName))
        .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
      const bChecksOut = checks
        .filter((c) => c.direction === 'emitido' && c.status === 'pendiente_debito' && branchMatches(c.branch, bName))
        .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
      return {
        branch: bName,
        pettyCashBalance: bPc,
        sales: bSales,
        costs: bCosts,
        netResult: bSales - bCosts,
        pendingInvoices: bInvoicesDue,
        checksNet: bChecksIn - bChecksOut,
      };
    });

    // Combined upcoming maturities (15 days + overdue) for invoices & checks
    const in15Days = new Date();
    in15Days.setDate(in15Days.getDate() + 15);
    const in15Iso = in15Days.toISOString().split('T')[0];

    const upcomingMaturities: Array<{
      id: string;
      kind: 'invoice' | 'check';
      dueDate: string;
      label: string;
      number: string;
      entity: string;
      branch: string;
      statusLabel: string;
      amount: number;
      isInflow: boolean;
    }> = [];

    filteredInvoices
      .filter((i) => i.status === 'pendiente' && (i.dueDate || '') <= in15Iso)
      .forEach((i) => {
        upcomingMaturities.push({
          id: `mat_inv_${i.id}`,
          kind: 'invoice',
          dueDate: i.dueDate,
          label: `Factura (${i.invoiceType})`,
          number: i.invoiceNumber,
          entity: i.supplierOrEntity,
          branch: i.branch,
          statusLabel: 'Pendiente pago',
          amount: Number(i.amount) || 0,
          isInflow: false,
        });
      });

    filteredChecks
      .filter(
        (c) =>
          (c.status === 'en_cartera' || c.status === 'depositado' || c.status === 'pendiente_debito') &&
          (c.dueDate || '') <= in15Iso
      )
      .forEach((c) => {
        upcomingMaturities.push({
          id: `mat_chk_${c.id}`,
          kind: 'check',
          dueDate: c.dueDate,
          label: c.direction === 'recibido' ? 'Cheque Recibido' : 'Cheque Emitido',
          number: c.checkNumber,
          entity: `${c.partyName} · ${c.bank}`,
          branch: c.branch,
          statusLabel: CHECK_STATUS_LABELS[c.status],
          amount: Number(c.amount) || 0,
          isInflow: c.direction === 'recibido',
        });
      });

    upcomingMaturities.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

    return {
      totalSales,
      fixedCosts,
      variableCosts,
      totalCosts,
      operatingResult,
      marginPct,
      totalPettyCashBalance,
      receivedActiveChecks,
      receivedCashedChecks,
      issuedPendingChecks,
      rejectedChecksCount,
      pendingInvoicesCount: pendingInvoices.length,
      pendingInvoicesTotal,
      overdueInvoicesCount,
      overdueInvoicesTotal,
      netLiquidity,
      activeOrdersCount: activeOrders.length,
      pipelineTotal,
      pipelineStages,
      allOrdersCount: branchFilteredOrders.length,
      allOrdersTotal: branchFilteredOrders.reduce((acc, o) => acc + (Number(o.totalEstimated) || 0), 0),
      branchBreakdown,
      upcomingMaturities,
    };
  }, [effectiveSales, expenses, orders, checks, pettyCash, invoices, dashMonth, dashBranch, branchOptions, companyColumns, approvedStartIndex, todayIso]);

  const mergedAccountingChart = useMemo(
    () => mergeChartOfAccounts(accountingAccounts),
    [accountingAccounts]
  );

  // Facturas de compra de mercadería disponibles para vincular un flete/transporte
  const purchaseInvoicesForFreightLink = useMemo(() => {
    return invoices
      .filter((inv) => {
        if (inv.status === 'anulada') return false;
        if (inv.id === editingInvoice?.id) return false;
        const hasItems = Array.isArray(inv.purchasedItems) && inv.purchasedItems.length > 0;
        const isPurchaseRole =
          inv.invoiceRole === 'compra_mercaderia' ||
          (inv.category || '').toLowerCase().includes('compra') ||
          (inv.category || '').toLowerCase().includes('mercader');
        return hasItems || isPurchaseRole;
      })
      .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  }, [invoices, editingInvoice]);

  const applyInvoiceRolePreset = (nextRole: ExpenseInvoiceRole) => {
    setInvRole(nextRole);
    if (nextRole === 'compra_mercaderia') {
      const purchaseCat =
        costCategories.find(
          (c) =>
            c.name.toLowerCase().includes('compra') ||
            c.name.toLowerCase().includes('mercader')
        )?.name || 'Mercadería / Proveedores';
      setInvType('Factura A');
      setInvCategory(purchaseCat);
      setInvCostType('Variable');
      setInvAccountCode('5.1.01');
      setInvLinkedPurchaseId('');
      setInvDirectDraft(createEmptyDirectAllocationDraft('indirecto'));
    } else if (nextRole === 'transporte_flete') {
      const freightCat =
        costCategories.find(
          (c) =>
            c.name.toLowerCase().includes('flete') ||
            c.name.toLowerCase().includes('transporte') ||
            c.name.toLowerCase().includes('logística') ||
            c.name.toLowerCase().includes('logistica')
        )?.name || 'Logística / Fletes';
      setInvType('Factura A');
      setInvCategory(freightCat);
      setInvCostType('Variable');
      setInvAccountCode('5.1.02');
      setInvFreightExcludeVat21(true);
      setInvDirectDraft(createEmptyDirectAllocationDraft('directo'));
    } else {
      const serviceCat =
        costCategories.find((c) => c.defaultType === 'Fijo')?.name ||
        'Servicios (Luz / Agua / Gas / Internet)';
      setInvType('Servicio / Impuesto');
      setInvCategory(serviceCat);
      setInvCostType('Fijo');
      setInvAccountCode(inferAccountCodeForCategory(serviceCat, 'gasto_servicio', mergedAccountingChart));
      setInvLinkedPurchaseId('');
      setInvDirectDraft(createEmptyDirectAllocationDraft('indirecto'));
    }
  };

  const applySupplierProfileToInvoiceForm = (
    supName: string,
    cuitVal?: string,
    issueDateVal?: string
  ) => {
    const profile = findSupplierCostProfile(supplierProfiles, supName, cuitVal);
    if (!profile) {
      setInvAppliedProfileName(null);
      return false;
    }
    const defaults = applySupplierProfileDefaults(profile, issueDateVal || invIssueDate || todayIso);
    setInvRole(defaults.invoiceRole);
    if (defaults.invoiceType) setInvType(defaults.invoiceType);
    if (defaults.category) setInvCategory(defaults.category);
    setInvCostType(defaults.costType);
    if (defaults.branch) {
      const resolved = resolveConfiguredBranchName(defaults.branch, remoteBranches, false);
      if (resolved) setInvBranch(resolved);
    }
    if (defaults.dueDate) setInvDueDate(defaults.dueDate);
    if (defaults.paymentMethod) setInvPaymentMethod(defaults.paymentMethod);
    if (defaults.accountCode) setInvAccountCode(defaults.accountCode);
    if (defaults.cuit && !cuitVal) setInvCuit(defaults.cuit);
    setInvFreightExcludeVat21(defaults.excludeVat21);
    setInvDirectDraft((prev) => ({
      ...prev,
      costNature: defaults.costNature,
      excludeVat21: defaults.excludeVat21,
    }));
    setInvAppliedProfileName(profile.supplierName);
    return true;
  };

  const loadedSupplierAfipKeys = useMemo(() => {
    const keys = new Set<string>();
    invoices.forEach((inv) => {
      if (inv.status === 'anulada') return;
      const withCuit = buildSupplierAfipMatchKey({
        cuit: inv.cuit,
        comprobanteOrNumber: inv.invoiceNumber,
      });
      if (withCuit) keys.add(withCuit);
      if (!inv.cuit) {
        const noCuit = buildSupplierAfipMatchKey({
          comprobanteOrNumber: inv.invoiceNumber,
        });
        if (noCuit) keys.add(noCuit);
      }
    });
    return keys;
  }, [invoices]);

  const pendingSupplierAfipOptions = useMemo(() => {
    return supplierAfipInvoices
      .filter((inv) => {
        if (inv.status !== 'pendiente') return false;
        const matchKey = getAfipInvoiceMatchKey(inv, 'recibidos');
        if (matchKey && loadedSupplierAfipKeys.has(matchKey)) return false;
        const noCuitKey = buildSupplierAfipMatchKey({ comprobanteOrNumber: inv.comprobante });
        if (noCuitKey && loadedSupplierAfipKeys.has(noCuitKey)) return false;
        return true;
      })
      .sort((a, b) => (b.fechaIso || '').localeCompare(a.fechaIso || ''));
  }, [supplierAfipInvoices, loadedSupplierAfipKeys]);

  const selectedSupplierAfipInvoice = useMemo(
    () => supplierAfipInvoices.find((x) => x.id === selectedSupplierAfipId) || null,
    [supplierAfipInvoices, selectedSupplierAfipId]
  );

  // --- INVOICE HANDLERS ---
  const openNewInvoiceModal = (
    preset?: 'compra_mercaderia' | 'transporte_flete' | 'gasto_fijo'
  ) => {
    setEditingInvoice(null);
    setSelectedSupplierAfipId('');
    setAllowDuplicateInvoiceOverride(false);
    setInvNumber('');
    setInvSupplier('');
    setInvCuit('');
    setInvPurchasedItems([]);
    setInvPurchasedSearch('');
    setInvLinkedPurchaseId('');
    setInvSaveAsSupplierProfile(false);
    setInvAppliedProfileName(null);
    setScanFeedback(null);

    if (preset === 'compra_mercaderia') {
      applyInvoiceRolePreset('compra_mercaderia');
    } else if (preset === 'transporte_flete') {
      applyInvoiceRolePreset('transporte_flete');
    } else {
      applyInvoiceRolePreset('gasto_servicio');
    }
    setInvBranch(branchOptions[0] || 'Pampero Maipú');
    setInvIssueDate(todayIso);
    setInvDueDate(todayIso);
    setInvAmount('');
    setInvStatus('pendiente');
    setInvNotifyDays('5');
    setInvPaymentMethod('Transferencia');
    setInvPaidDate(todayIso);
    setInvAttachmentUrl('');
    setInvAttachmentName('');
    setInvSyncExpense(true);
    setInvSyncCalendar(true);
    setInvNotes('');
    setShowInvoiceModal(true);
  };

  const openNewInvoiceFromAfipPending = (afipInv: SalesPendingAfipInvoice) => {
    setEditingInvoice(null);
    setSelectedSupplierAfipId(afipInv.id);
    setAllowDuplicateInvoiceOverride(false);
    setInvPurchasedItems([]);
    setInvPurchasedSearch('');
    setInvLinkedPurchaseId('');
    setInvSaveAsSupplierProfile(false);
    setScanFeedback(null);
    setInvStatus('pendiente');
    setInvNotifyDays('5');
    setInvPaidDate(todayIso);
    setInvAttachmentUrl('');
    setInvAttachmentName('');
    setInvSyncExpense(true);
    setInvSyncCalendar(true);

    const issueDateIso = afipInv.fechaIso || todayIso;
    const cuitDisplay = afipInv.cuitFormatted || afipInv.cuitRaw || '';

    // Aplicar parámetros guardados del proveedor si existen; si no, preset por defecto de compra de mercadería
    const matchedProfile = applySupplierProfileToInvoiceForm(
      afipInv.razonSocial,
      cuitDisplay,
      issueDateIso
    );
    if (!matchedProfile) {
      applyInvoiceRolePreset('compra_mercaderia');
      setInvBranch(branchOptions[0] || 'Pampero Maipú');
      setInvDueDate(issueDateIso);
      setInvPaymentMethod('Transferencia');
    }

    // Sobrescribir siempre con los datos exactos del comprobante de AFIP / ARCA
    setInvType(mapAfipTipoToExpenseInvoiceType(afipInv.tipoComprobanteRaw, afipInv.tipoCodigo));
    setInvNumber(formatAfipInvoiceNumberOnly(afipInv.puntoVenta, afipInv.numeroDesde));
    setInvSupplier(afipInv.razonSocial || '');
    setInvCuit(cuitDisplay);
    setInvIssueDate(issueDateIso);
    setInvAmount(String(afipInv.impTotal || ''));

    const afipSummaryParts = [
      `Pre-carga ARCA/AFIP (${afipInv.comprobante})`,
      afipInv.netoGravadoTotal ? `Neto: ${formatARS(afipInv.netoGravadoTotal)}` : '',
      afipInv.totalIva ? `IVA: ${formatARS(afipInv.totalIva)}` : '',
      afipInv.cae ? `CAE: ${afipInv.cae}` : '',
    ].filter(Boolean);
    setInvNotes(afipSummaryParts.join(' · '));
    setShowInvoiceModal(true);
  };

  const openEditInvoiceModal = (inv: ExpenseInvoiceRecord) => {
    setEditingInvoice(inv);
    setSelectedSupplierAfipId('');
    const inferredRole: ExpenseInvoiceRole =
      inv.invoiceRole ||
      (inv.linkedPurchaseInvoiceId ||
      (inv.category || '').toLowerCase().includes('flete') ||
      (inv.category || '').toLowerCase().includes('transporte')
        ? 'transporte_flete'
        : (inv.purchasedItems && inv.purchasedItems.length > 0) ||
          (inv.category || '').toLowerCase().includes('mercader') ||
          (inv.category || '').toLowerCase().includes('compra')
        ? 'compra_mercaderia'
        : 'gasto_servicio');

    setInvRole(inferredRole);
    setInvType(inv.invoiceType || 'Factura A');
    setInvNumber(inv.invoiceNumber || '');
    setInvSupplier(inv.supplierOrEntity || '');
    setInvCuit(inv.cuit || '');
    setInvCategory(inv.category || costCategories[0]?.name || 'Otros Gastos');
    setInvCostType(inv.costType || 'Fijo');
    setInvBranch(
      resolveConfiguredBranchName(inv.branch, remoteBranches, false) ||
        branchOptions[0] ||
        'Pampero Maipú'
    );
    setInvAccountCode(
      inv.accountCode ||
        inferAccountCodeForCategory(inv.category, inferredRole, mergedAccountingChart)
    );
    setInvIssueDate(inv.issueDate || todayIso);
    setInvDueDate(inv.dueDate || todayIso);
    setInvAmount(String(inv.amount || ''));
    setInvStatus(inv.status || 'pendiente');
    setInvNotifyDays(String(typeof inv.notifyDaysBefore === 'number' ? inv.notifyDaysBefore : 5));
    setInvPaymentMethod(inv.paymentMethod || 'Transferencia');
    setInvPaidDate(inv.paidDate || todayIso);
    setInvAttachmentUrl(inv.attachmentUrl || '');
    setInvAttachmentName(inv.attachmentName || '');
    setInvSyncExpense(Boolean(inv.linkedExpenseId));
    setInvSyncCalendar(inv.syncToCalendar !== false);
    setInvNotes(inv.notes || '');
    setInvDirectDraft(draftFromDirectAllocation(inv.costNature, inv.directAllocation));
    setInvPurchasedItems(Array.isArray(inv.purchasedItems) ? inv.purchasedItems : []);
    setInvPurchasedSearch('');
    setInvLinkedPurchaseId(
      inv.linkedPurchaseInvoiceId || inv.directAllocation?.linkedPurchaseInvoiceId || ''
    );
    setInvFreightExcludeVat21(inv.directAllocation?.excludeVat21 ?? true);
    setInvSaveAsSupplierProfile(false);
    setInvAppliedProfileName(null);
    setScanFeedback(null);
    setShowInvoiceModal(true);
  };

  const handleInvoiceCategoryChange = (catName: string) => {
    setInvCategory(catName);
    const matched = costCategories.find((c) => c.name.toLowerCase() === catName.toLowerCase());
    if (matched) {
      setInvCostType(matched.defaultType);
    }
    setInvAccountCode(inferAccountCodeForCategory(catName, invRole, mergedAccountingChart));
    const suggestedNature = inferDefaultNatureForCategory(catName, costCategories);
    setInvDirectDraft((prev) => ({
      ...prev,
      costNature: invRole === 'transporte_flete' ? 'directo' : suggestedNature,
    }));
  };

  const handleScanInvoiceFile = async (file: File) => {
    const maxScanBytes = 9 * 1024 * 1024;
    if (file.size > maxScanBytes) {
      setScanFeedback({
        type: 'err',
        text: 'El archivo supera los 9 MB. Comprimilo o sacale una foto más liviana para escanearlo.',
      });
      return;
    }

    setIsScanningInvoice(true);
    setScanFeedback(null);
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
        reader.readAsDataURL(file);
      });

      // Adjuntar automáticamente si entra dentro del límite liviano de Firestore
      if (file.size <= 850 * 1024) {
        setInvAttachmentUrl(dataUrl);
        setInvAttachmentName(file.name);
      }

      const resp = await fetch('/api/finance/scan-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64Data: dataUrl,
          mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          fileName: file.name,
          knownSuppliers: Array.from(
            new Set([
              ...supplierProfiles.map((p) => p.supplierName),
              ...directorySuppliers.map((s) => s.name),
            ])
          ).slice(0, 60),
          knownCategories: costCategories.map((c) => fixUtf8Encoding(c.name)),
        }),
      });

      const payload = await resp.json().catch(() => ({}));
      if (!resp.ok || !payload?.data) {
        throw new Error(payload?.error || 'No se pudo analizar la factura.');
      }

      const d = payload.data;
      if (d.invoiceType) setInvType(String(d.invoiceType));
      if (d.invoiceNumber) setInvNumber(String(d.invoiceNumber));
      if (d.supplierName) setInvSupplier(String(d.supplierName));
      if (d.cuit) setInvCuit(String(d.cuit));
      if (d.issueDate && /^\d{4}-\d{2}-\d{2}$/.test(d.issueDate)) {
        setInvIssueDate(d.issueDate);
      }
      if (d.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(d.dueDate)) {
        setInvDueDate(d.dueDate);
      }
      if (Number(d.totalAmount) > 0) {
        setInvAmount(String(Math.round(Number(d.totalAmount) * 100) / 100));
      }
      if (d.notes) setInvNotes(String(d.notes));

      // Primero intentamos aplicar perfil guardado del proveedor; si no existe, usamos la clasificación de la IA
      const appliedProfile = applySupplierProfileToInvoiceForm(
        String(d.supplierName || ''),
        String(d.cuit || ''),
        d.issueDate || todayIso
      );

      if (!appliedProfile) {
        const aiKind: ExpenseInvoiceRole =
          d.suggestedKind === 'compra_mercaderia' ||
          d.suggestedKind === 'transporte_flete' ||
          d.suggestedKind === 'gasto_servicio'
            ? d.suggestedKind
            : 'gasto_servicio';
        setInvRole(aiKind);
        if (d.suggestedCategory) {
          const matchedCat = costCategories.find(
            (c) =>
              fixUtf8Encoding(c.name).toLowerCase() === String(d.suggestedCategory).toLowerCase()
          );
          const nextCat = matchedCat ? matchedCat.name : String(d.suggestedCategory);
          setInvCategory(nextCat);
          setInvAccountCode(inferAccountCodeForCategory(nextCat, aiKind, mergedAccountingChart));
        } else {
          setInvAccountCode(inferAccountCodeForCategory(invCategory, aiKind, mergedAccountingChart));
        }
        if (aiKind === 'transporte_flete') {
          setInvCostType('Variable');
          setInvDirectDraft((prev) => ({ ...prev, costNature: 'directo' }));
        } else if (aiKind === 'compra_mercaderia') {
          setInvCostType('Variable');
          setInvDirectDraft((prev) => ({ ...prev, costNature: 'indirecto' }));
        }
      }

      // Si vinieron ítems de productos escaneados, emparejarlos contra la lista de precios
      let matchedItemsCount = 0;
      if (Array.isArray(d.items) && d.items.length > 0) {
        const matchedItems = matchScannedItemsToPriceList(d.items, priceListItems);
        if (matchedItems.length > 0) {
          setInvPurchasedItems(matchedItems);
          matchedItemsCount = matchedItems.length;
        }
      }

      setScanFeedback({
        type: 'ok',
        text: `Datos extraídos con IA (confianza ${d.confidence || 'media'})${
          appliedProfile ? ' · Perfil de proveedor aplicado automáticamente' : ''
        }${matchedItemsCount > 0 ? ` · ${matchedItemsCount} artículo(s) detectados` : ''}. Revisá y guardá.`,
      });
    } catch (err: any) {
      setScanFeedback({
        type: 'err',
        text: err?.message || 'No se pudo escanear la factura. Podés completar los campos manualmente.',
      });
    } finally {
      setIsScanningInvoice(false);
    }
  };

  const handleInvoiceAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 850 * 1024) {
      showToast('El archivo adjunto no debe superar 850 KB (para escanear archivos más grandes usá el botón Escanear con IA arriba).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setInvAttachmentUrl(reader.result);
        setInvAttachmentName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const duplicateInvoiceMatch = useMemo(
    () =>
      findDuplicateInvoice(invoices, {
        cuit: invCuit,
        supplierOrEntity: invSupplier,
        invoiceType: invType,
        invoiceNumber: invNumber,
        excludeId: editingInvoice?.id,
      }),
    [invoices, invCuit, invSupplier, invType, invNumber, editingInvoice?.id]
  );

  useEffect(() => {
    setAllowDuplicateInvoiceOverride(false);
  }, [invNumber, invSupplier, invType, editingInvoice?.id, showInvoiceModal]);

  useEffect(() => {
    if (!initialEditInvoiceId || consumedInitialEditId === initialEditInvoiceId) return;
    const found = invoices.find((i) => i.id === initialEditInvoiceId);
    if (found) {
      setActiveTab('invoices');
      openEditInvoiceModal(found);
      setConsumedInitialEditId(initialEditInvoiceId);
    }
  }, [initialEditInvoiceId, invoices, consumedInitialEditId]);

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invNumber.trim() || !invSupplier.trim() || !(Number(invAmount) > 0)) return;
    if (duplicateInvoiceMatch && !allowDuplicateInvoiceOverride) {
      showToast(
        `Posible factura duplicada: ya existe ${duplicateInvoiceMatch.invoiceType} #${duplicateInvoiceMatch.invoiceNumber} de ${duplicateInvoiceMatch.supplierOrEntity}. Revisala o tildá la confirmación para cargarla igual.`
      );
      return;
    }
    const parsedAmount = Math.max(0, Number(invAmount) || 0);
    const signedAmount = invType === 'Nota de Crédito' ? -parsedAmount : parsedAmount;

    let finalDirectAllocation: ExpenseInvoiceRecord['directAllocation'] = undefined;
    let finalCostNature: ExpenseInvoiceRecord['costNature'] = invDirectDraft.costNature;
    let finalLinkedPurchaseId: string | undefined = undefined;
    let finalLinkedPurchaseLabel: string | undefined = undefined;

    if (invRole === 'transporte_flete' && invLinkedPurchaseId) {
      const targetPurchase = invoices.find((i) => i.id === invLinkedPurchaseId);
      if (!targetPurchase) {
        showToast('No se encontró la factura de compra seleccionada.');
        return;
      }
      const linked = buildFreightAllocationFromPurchaseInvoice({
        freightAmount: Math.abs(signedAmount),
        freightSupplierOrConcept: invSupplier.trim() || 'Transporte / Flete',
        purchaseInvoice: targetPurchase,
        excludeVat21: invFreightExcludeVat21,
      });
      if (!linked.ok || !linked.allocation) {
        showToast(linked.error || 'No se pudo vincular el flete a la factura de compra.');
        return;
      }
      finalDirectAllocation = linked.allocation;
      finalCostNature = 'directo';
      finalLinkedPurchaseId = targetPurchase.id;
      finalLinkedPurchaseLabel = linked.label;
    } else if (invRole !== 'gasto_servicio' && invDirectDraft.costNature === 'directo') {
      const directValidation = validateDirectAllocationInput({
        costNature: invDirectDraft.costNature,
        amount: parsedAmount,
        scope: invDirectDraft.scope,
        products: invDirectDraft.products,
        supplierName: invDirectDraft.supplierName,
        sector: invDirectDraft.sector,
        totalUnits: Number(invDirectDraft.totalUnits) || 0,
      });
      if (!directValidation.ok) {
        showToast(directValidation.error || 'Completá la imputación directa de la factura.');
        return;
      }
      finalDirectAllocation = buildDirectCostAllocation({
        amount: Math.abs(signedAmount),
        scope: invDirectDraft.scope,
        transportOrConcept: invDirectDraft.transportOrConcept || invSupplier.trim() || invCategory,
        supplierName: invDirectDraft.supplierName,
        sector: invDirectDraft.sector,
        products: invDirectDraft.products,
        totalUnits: Number(invDirectDraft.totalUnits) || 0,
        excludeVat21: invDirectDraft.excludeVat21,
      });
      finalCostNature = 'directo';
    } else {
      finalCostNature = 'indirecto';
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para registrar o editar esta factura.'
    );
    if (!auth.ok) return;
    const actorName = isBranchPC && auth.operatorName ? auth.operatorName : activeOperatorName;

    setIsSavingInvoice(true);
    try {
      const invId =
        editingInvoice?.id || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const resolvedAccountCode =
        invAccountCode ||
        inferAccountCodeForCategory(invCategory, invRole, mergedAccountingChart);

      let linkedExpenseId = editingInvoice?.linkedExpenseId;

      if (invSyncExpense && invStatus !== 'anulada') {
        const expId = linkedExpenseId || `exp-inv-${invId}`;
        const expRecord: CRMExpense = sanitizeObjectEncoding({
          id: expId,
          date: invStatus === 'pagada' ? invPaidDate || todayIso : invIssueDate || todayIso,
          branch: invBranch,
          type: invCostType,
          costNature: finalCostNature,
          directAllocation: finalDirectAllocation,
          category: invCategory,
          accountCode: resolvedAccountCode,
          amount: signedAmount,
          detail: `${invType} #${invNumber.trim()} · ${invSupplier.trim()}`,
          registeredBy: actorName,
          createdAt: editingInvoice?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        await saveCRMExpense(expRecord);
        linkedExpenseId = expId;
      } else if (linkedExpenseId && (invStatus === 'anulada' || !invSyncExpense)) {
        await deleteCRMExpense(linkedExpenseId).catch(() => {});
        linkedExpenseId = undefined;
      }

      const cleanPurchasedItems =
        invRole === 'compra_mercaderia'
          ? invPurchasedItems.filter((p) => Number(p.units) > 0)
          : undefined;

      const record: ExpenseInvoiceRecord = sanitizeObjectEncoding({
        id: invId,
        invoiceType: invType,
        invoiceNumber: invNumber.trim(),
        invoiceRole: invRole,
        supplierOrEntity: invSupplier.trim(),
        cuit: invCuit.trim() || undefined,
        category: invCategory,
        costType: invCostType,
        costNature: finalCostNature,
        directAllocation: finalDirectAllocation,
        purchasedItems: cleanPurchasedItems,
        linkedPurchaseInvoiceId: finalLinkedPurchaseId,
        linkedPurchaseInvoiceLabel: finalLinkedPurchaseLabel,
        accountCode: resolvedAccountCode,
        branch: invBranch,
        issueDate: invIssueDate || todayIso,
        dueDate: invDueDate || invIssueDate || todayIso,
        amount: parsedAmount,
        paidAmount:
          invStatus === 'pagada'
            ? parsedAmount
            : editingInvoice?.paidAmount || 0,
        payments: editingInvoice?.payments,
        status: invStatus,
        notifyDaysBefore: Math.max(0, Number(invNotifyDays) || 0),
        paidDate: invStatus === 'pagada' ? invPaidDate || todayIso : undefined,
        paymentMethod: invStatus === 'pagada' ? invPaymentMethod : editingInvoice?.paymentMethod,
        linkedExpenseId,
        syncToCalendar: invSyncCalendar,
        attachmentUrl: invAttachmentUrl || undefined,
        attachmentName: invAttachmentName || undefined,
        notes: invNotes.trim() || undefined,
        registeredBy: actorName,
        createdAt: editingInvoice?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      setInvoices((prev) => [record, ...prev.filter((x) => x.id !== record.id)]);
      await saveExpenseInvoice(record);
      await upsertInvoiceDueCalendarEvent(record, actorName, userSession.email);

      // Si el comprobante estaba en la pre-carga ARCA/AFIP de proveedores, quitarlo automáticamente
      const { remaining: remainingSupplierAfip, removedCount } =
        removeLoadedAfipInvoiceFromPending(supplierAfipInvoices, {
          selectedId: selectedSupplierAfipId,
          comprobanteOrNumber: invNumber.trim(),
          cuit: invCuit.trim(),
          mode: 'recibidos',
        });
      if (removedCount > 0) {
        setSupplierAfipInvoices(remainingSupplierAfip);
        await saveSupplierPendingAfipInvoices(remainingSupplierAfip);
      }
      setSelectedSupplierAfipId('');

      // Si el usuario tildó guardar esta configuración como parámetro fijo del proveedor
      if (invSaveAsSupplierProfile && invSupplier.trim()) {
        const diffDays = Math.max(
          0,
          Math.round(
            (new Date(`${invDueDate || todayIso}T12:00:00Z`).getTime() -
              new Date(`${invIssueDate || todayIso}T12:00:00Z`).getTime()) /
              (1000 * 60 * 60 * 24)
          ) || 15
        );
        const existingProf = findSupplierCostProfile(
          supplierProfiles,
          invSupplier.trim(),
          invCuit.trim()
        );
        await saveSupplierCostProfile({
          id: existingProf?.id || buildSupplierProfileId(invSupplier.trim()),
          supplierName: invSupplier.trim(),
          cuit: invCuit.trim() || existingProf?.cuit,
          defaultInvoiceRole: invRole,
          defaultInvoiceType: invType,
          defaultCategory: invCategory,
          defaultCostType: invCostType,
          defaultCostNature: finalCostNature || 'indirecto',
          defaultBranch: invBranch,
          defaultPaymentTermDays: diffDays,
          defaultPaymentMethod: invPaymentMethod || 'Transferencia',
          defaultAccountCode: resolvedAccountCode,
          defaultExcludeVat21: invFreightExcludeVat21,
          updatedBy: actorName,
          createdAt: existingProf?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }

      setShowInvoiceModal(false);
      showToast(
        editingInvoice
          ? 'Factura actualizada correctamente'
          : invSaveAsSupplierProfile
          ? 'Factura registrada y parámetros del proveedor guardados'
          : 'Factura y vencimiento registrados'
      );
    } finally {
      setIsSavingInvoice(false);
    }
  };

  const handleBulkImportInvoices = async (
    records: ExpenseInvoiceRecord[],
    syncToExpenses: boolean
  ) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para importar facturas masivamente desde Excel.'
    );
    if (!auth.ok) return;
    const actorName = isBranchPC && auth.operatorName ? auth.operatorName : activeOperatorName;

    const savedRecords: ExpenseInvoiceRecord[] = [];
    for (const rawRec of records) {
      let linkedExpenseId: string | undefined;
      if (syncToExpenses && rawRec.status !== 'anulada') {
        const expId = `exp-inv-${rawRec.id}`;
        await saveCRMExpense(
          sanitizeObjectEncoding({
            id: expId,
            date: rawRec.paidDate || rawRec.issueDate,
            branch: rawRec.branch,
            type: rawRec.costType,
            costNature: rawRec.costNature || 'indirecto',
            category: rawRec.category,
            accountCode: rawRec.accountCode,
            amount: rawRec.amount,
            detail: `${rawRec.invoiceType} #${rawRec.invoiceNumber} · ${rawRec.supplierOrEntity}`,
            registeredBy: actorName,
            createdAt: rawRec.createdAt,
            updatedAt: rawRec.updatedAt,
          })
        );
        linkedExpenseId = expId;
      }
      const cleanRec = sanitizeObjectEncoding({
        ...rawRec,
        linkedExpenseId,
        registeredBy: actorName,
      });
      await saveExpenseInvoice(cleanRec);
      await upsertInvoiceDueCalendarEvent(cleanRec, actorName, userSession.email);
      savedRecords.push(cleanRec);
    }
    setInvoices((prev) => [...savedRecords, ...prev]);
    showToast(`Se importaron ${savedRecords.length} facturas desde Excel correctamente`);
  };

  const openPayInvoiceModal = (inv: ExpenseInvoiceRecord, suggestedRemaining?: number) => {
    const snap = computeInvoiceBalance(inv, todayIso);
    const rem =
      typeof suggestedRemaining === 'number' && suggestedRemaining > 0
        ? suggestedRemaining
        : snap.remainingBalance > 0
        ? snap.remainingBalance
        : Number(inv.amount) || 0;
    setPayInvoiceTarget(inv);
    setPayDate(todayIso);
    setPayAmount(String(Math.round(rem * 100) / 100));
    setPayMethod(inv.paymentMethod || 'Transferencia');
    setPayNotes('');
    setPayDeductPettyCash(false);
    setPayRegisterExpense(!inv.linkedExpenseId);
  };

  const handleConfirmPayInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoiceTarget) return;
    const numericPayAmount = Math.max(0, Number(payAmount) || 0);
    if (!(numericPayAmount > 0)) {
      showToast('Ingresá un monto de pago mayor a $0.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para registrar el pago de esta factura.'
    );
    if (!auth.ok) return;
    const actorName = isBranchPC && auth.operatorName ? auth.operatorName : activeOperatorName;

    setIsPayingInvoice(true);
    try {
      let linkedExpenseId = payInvoiceTarget.linkedExpenseId;

      if (payRegisterExpense && !linkedExpenseId) {
        const expId = `exp-inv-${payInvoiceTarget.id}`;
        const expRecord: CRMExpense = sanitizeObjectEncoding({
          id: expId,
          date: payDate || todayIso,
          branch: payInvoiceTarget.branch,
          type: payInvoiceTarget.costType,
          costNature: payInvoiceTarget.costNature,
          directAllocation: payInvoiceTarget.directAllocation,
          category: payInvoiceTarget.category,
          accountCode: payInvoiceTarget.accountCode,
          amount: Number(payInvoiceTarget.amount) || 0,
          detail: `${payInvoiceTarget.invoiceType} #${payInvoiceTarget.invoiceNumber} · ${payInvoiceTarget.supplierOrEntity}`,
          registeredBy: actorName,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        await saveCRMExpense(expRecord);
        linkedExpenseId = expId;
      }

      if (payDeductPettyCash) {
        const pcMovement: PettyCashMovement = sanitizeObjectEncoding({
          id: `pc-inv-${payInvoiceTarget.id}-${Date.now()}`,
          branch: payInvoiceTarget.branch,
          date: payDate || todayIso,
          movementType: 'egreso',
          category: 'Pago de Factura / Servicio',
          concept: `Pago ${payInvoiceTarget.invoiceType} #${payInvoiceTarget.invoiceNumber} (${payInvoiceTarget.supplierOrEntity})`,
          amount: numericPayAmount,
          receiptNumber: payInvoiceTarget.invoiceNumber,
          responsible: actorName,
          notes: payNotes.trim() || 'Pago registrado desde Facturas y Cuenta Corriente',
          registeredBy: actorName,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        setPettyCash((prev) => [pcMovement, ...prev]);
        await savePettyCashMovement(pcMovement);
      }

      const withPayment = applyPaymentToInvoice(payInvoiceTarget, {
        date: payDate || todayIso,
        amount: numericPayAmount,
        method: payMethod,
        notes: payNotes.trim() || undefined,
        registeredBy: actorName,
      });

      const updated: ExpenseInvoiceRecord = {
        ...withPayment,
        linkedExpenseId,
      };
      setInvoices((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      await saveExpenseInvoice(updated);
      await upsertInvoiceDueCalendarEvent(updated, actorName, userSession.email);
      setPayInvoiceTarget(null);
      showToast(
        updated.status === 'pagada'
          ? `Factura #${updated.invoiceNumber} saldada por completo`
          : `Pago parcial de ${formatARS(numericPayAmount)} registrado en #${updated.invoiceNumber}`
      );
    } finally {
      setIsPayingInvoice(false);
    }
  };

  const handleDeleteInvoice = async (id: string) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para eliminar esta factura.'
    );
    if (!auth.ok) return;
    const target = invoices.find((i) => i.id === id);
    setInvoices((prev) => prev.filter((i) => i.id !== id));
    setConfirmDeleteInvId(null);
    await deleteExpenseInvoice(id);
    if (target?.linkedExpenseId) {
      await deleteCRMExpense(target.linkedExpenseId).catch(() => {});
    }
    showToast('Factura eliminada');
  };

  const invoiceSummary = useMemo(() => {
    let pendingTotal = 0;
    let pendingCount = 0;
    let overdueTotal = 0;
    let overdueCount = 0;
    let soonTotal = 0;
    let soonCount = 0;
    let paidMonthTotal = 0;
    let paidMonthCount = 0;

    invoices.forEach((inv) => {
      const amt = Number(inv.amount) || 0;
      if (inv.status === 'pendiente') {
        pendingTotal += amt;
        pendingCount += 1;
        const days = getDaysDiffFromToday(inv.dueDate, todayIso);
        if (days < 0) {
          overdueTotal += amt;
          overdueCount += 1;
        } else if (days <= 7) {
          soonTotal += amt;
          soonCount += 1;
        }
      } else if (inv.status === 'pagada' && (inv.paidDate || inv.issueDate || '').startsWith(currentMonthStr)) {
        paidMonthTotal += amt;
        paidMonthCount += 1;
      }
    });

    return {
      pendingTotal,
      pendingCount,
      overdueTotal,
      overdueCount,
      soonTotal,
      soonCount,
      paidMonthTotal,
      paidMonthCount,
    };
  }, [invoices, todayIso, currentMonthStr]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (invCostTypeFilter !== 'all' && inv.costType !== invCostTypeFilter) return false;
      if (!branchMatches(inv.branch, invBranchFilter)) return false;

      if (invStatusFilter === 'pendiente' && inv.status !== 'pendiente') return false;
      if (invStatusFilter === 'pagada' && inv.status !== 'pagada') return false;
      if (invStatusFilter === 'anulada' && inv.status !== 'anulada') return false;
      if (invStatusFilter === 'vencidas') {
        if (inv.status !== 'pendiente' || getDaysDiffFromToday(inv.dueDate, todayIso) >= 0) return false;
      }
      if (invStatusFilter === 'por_vencer') {
        const d = getDaysDiffFromToday(inv.dueDate, todayIso);
        if (inv.status !== 'pendiente' || d < 0 || d > 7) return false;
      }

      if (invSearch.trim()) {
        const q = invSearch.toLowerCase();
        const hit =
          (inv.supplierOrEntity || '').toLowerCase().includes(q) ||
          (inv.invoiceNumber || '').toLowerCase().includes(q) ||
          (inv.cuit || '').toLowerCase().includes(q) ||
          (inv.category || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [invoices, invStatusFilter, invCostTypeFilter, invBranchFilter, invSearch, todayIso]);

  // --- CHECKS HANDLERS ---
  const openNewCheckModal = (defaultDir: FinancialCheckDirection = 'recibido') => {
    setEditingCheck(null);
    setChkDirection(defaultDir);
    setChkMode('diferido');
    setChkNumber('');
    setChkBank('');
    setChkIssueDate(todayIso);
    setChkDueDate(todayIso);
    setChkPartyName('');
    setChkCuit('');
    setChkBranch(branchOptions[0] || 'Pampero Maipú');
    setChkAmount('');
    setChkStatus(defaultDir === 'emitido' ? 'pendiente_debito' : 'en_cartera');
    setChkNotes('');
    setShowCheckModal(true);
  };

  const openEditCheckModal = (c: FinancialCheckRecord) => {
    setEditingCheck(c);
    setChkDirection(c.direction);
    setChkMode(c.checkMode);
    setChkNumber(c.checkNumber);
    setChkBank(c.bank);
    setChkIssueDate(c.issueDate);
    setChkDueDate(c.dueDate);
    setChkPartyName(c.partyName);
    setChkCuit(c.cuitOrDni || '');
    setChkBranch(resolveConfiguredBranchName(c.branch, remoteBranches, false) || branchOptions[0] || 'Pampero Maipú');
    setChkAmount(String(c.amount || ''));
    setChkStatus(c.status);
    setChkNotes(c.notes || '');
    setShowCheckModal(true);
  };

  const handleSaveCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chkNumber.trim() || !chkBank.trim() || !chkPartyName.trim()) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para guardar este cheque.'
    );
    if (!auth.ok) return;
    const actorName = (isBranchPC && auth.operatorName) ? auth.operatorName : activeOperatorName;

    setIsSavingCheck(true);
    try {
      const record: FinancialCheckRecord = sanitizeObjectEncoding({
        id: editingCheck?.id || `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        direction: chkDirection,
        checkMode: chkMode,
        checkNumber: chkNumber.trim(),
        bank: chkBank.trim(),
        issueDate: chkIssueDate || todayIso,
        dueDate: chkDueDate || chkIssueDate || todayIso,
        partyName: chkPartyName.trim(),
        cuitOrDni: chkCuit.trim() || undefined,
        branch: resolveConfiguredBranchName(chkBranch, remoteBranches, false) || branchOptions[0] || 'Pampero Maipú',
        amount: Math.max(0, Number(chkAmount) || 0),
        status: chkStatus,
        notes: chkNotes.trim() || undefined,
        registeredBy: actorName,
        createdAt: editingCheck?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      setChecks((prev) => [record, ...prev.filter((c) => c.id !== record.id)]);
      await saveFinancialCheck(record);
      setShowCheckModal(false);
      showToast(editingCheck ? 'Cheque actualizado correctamente' : 'Cheque registrado en cartera');
    } finally {
      setIsSavingCheck(false);
    }
  };

  const handleQuickCheckStatus = async (c: FinancialCheckRecord, nextStatus: FinancialCheckStatus) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para cambiar el estado de este cheque.'
    );
    if (!auth.ok) return;
    const updated: FinancialCheckRecord = {
      ...c,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    setChecks((prev) => prev.map((x) => (x.id === c.id ? updated : x)));
    await saveFinancialCheck(updated);
    showToast(`Cheque #${c.checkNumber} marcado como "${CHECK_STATUS_LABELS[nextStatus]}"`);
  };

  const handleDeleteCheck = async (id: string) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para eliminar este cheque.'
    );
    if (!auth.ok) return;
    setChecks((prev) => prev.filter((c) => c.id !== id));
    setConfirmDeleteCheckId(null);
    await deleteFinancialCheck(id);
    showToast('Cheque eliminado');
  };

  const filteredChecks = useMemo(() => {
    return checks.filter((c) => {
      if (checkDirectionFilter !== 'all' && c.direction !== checkDirectionFilter) return false;
      if (checkStatusFilter !== 'all' && c.status !== checkStatusFilter) return false;
      if (!branchMatches(c.branch, checkBranchFilter)) return false;
      if (checkSearch.trim()) {
        const q = checkSearch.toLowerCase();
        const hit =
          (c.checkNumber || '').toLowerCase().includes(q) ||
          (c.bank || '').toLowerCase().includes(q) ||
          (c.partyName || '').toLowerCase().includes(q) ||
          (c.cuitOrDni || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [checks, checkDirectionFilter, checkStatusFilter, checkBranchFilter, checkSearch]);

  // --- PETTY CASH HANDLERS ---
  const openNewPcModal = (defaultType: PettyCashMovementType, branchOverride?: string) => {
    setEditingPc(null);
    setPcBranch(
      resolveConfiguredBranchName(
        branchOverride || (pcBranchFilter !== 'todas' ? pcBranchFilter : branchOptions[0]),
        remoteBranches,
        false
      ) || branchOptions[0] || 'Pampero Maipú'
    );
    setPcDate(todayIso);
    setPcType(defaultType);
    setPcCategory(defaultType === 'ingreso' ? 'Reposición de Caja' : PETTY_CASH_CATEGORIES[1]);
    setPcConcept('');
    setPcAmount('');
    setPcReceipt('');
    setPcResponsible(activeOperatorName);
    setPcNotes('');
    setShowPcModal(true);
  };

  const openEditPcModal = (m: PettyCashMovement) => {
    setEditingPc(m);
    setPcBranch(resolveConfiguredBranchName(m.branch, remoteBranches, false) || branchOptions[0] || 'Pampero Maipú');
    setPcDate(m.date);
    setPcType(m.movementType);
    setPcCategory(m.category);
    setPcConcept(m.concept);
    setPcAmount(String(m.amount || ''));
    setPcReceipt(m.receiptNumber || '');
    setPcResponsible(m.responsible || activeOperatorName);
    setPcNotes(m.notes || '');
    setShowPcModal(true);
  };

  const handleSavePc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pcConcept.trim() || !(Number(pcAmount) > 0)) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para registrar este movimiento de caja chica.'
    );
    if (!auth.ok) return;
    const actorName = (isBranchPC && auth.operatorName) ? auth.operatorName : activeOperatorName;

    setIsSavingPc(true);
    try {
      const record: PettyCashMovement = sanitizeObjectEncoding({
        id: editingPc?.id || `pc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        branch: pcBranch,
        date: pcDate || todayIso,
        movementType: pcType,
        category: pcCategory,
        concept: pcConcept.trim(),
        amount: Math.max(0, Number(pcAmount) || 0),
        receiptNumber: pcReceipt.trim() || undefined,
        responsible: (isBranchPC && auth.operatorName) ? auth.operatorName : (pcResponsible.trim() || activeOperatorName),
        notes: pcNotes.trim() || undefined,
        registeredBy: actorName,
        createdAt: editingPc?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      setPettyCash((prev) => [record, ...prev.filter((m) => m.id !== record.id)]);
      await savePettyCashMovement(record);
      setShowPcModal(false);
      showToast(editingPc ? 'Movimiento de caja actualizado' : 'Movimiento de caja chica registrado');
    } finally {
      setIsSavingPc(false);
    }
  };

  const handleDeletePc = async (id: string) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para eliminar este movimiento de caja chica.'
    );
    if (!auth.ok) return;
    setPettyCash((prev) => prev.filter((m) => m.id !== id));
    setConfirmDeletePcId(null);
    await deletePettyCashMovement(id);
    showToast('Movimiento eliminado de caja chica');
  };

  const branchPettyCashSummaries = useMemo(() => {
    return branchOptions.map((bName) => {
      const rows = pettyCash.filter((m) => branchMatches(m.branch, bName));
      const ingresos = rows
        .filter((m) => m.movementType === 'ingreso')
        .reduce((acc, m) => acc + (Number(m.amount) || 0), 0);
      const egresos = rows
        .filter((m) => m.movementType === 'egreso')
        .reduce((acc, m) => acc + (Number(m.amount) || 0), 0);
      return {
        branch: bName,
        ingresos,
        egresos,
        balance: ingresos - egresos,
        count: rows.length,
        lastDate: rows[0]?.date || '-',
      };
    });
  }, [pettyCash, branchOptions]);

  const filteredPettyCash = useMemo(() => {
    return pettyCash.filter((m) => {
      if (!branchMatches(m.branch, pcBranchFilter)) return false;
      if (pcTypeFilter !== 'all' && m.movementType !== pcTypeFilter) return false;
      if (pcSearch.trim()) {
        const q = pcSearch.toLowerCase();
        const hit =
          (m.concept || '').toLowerCase().includes(q) ||
          (m.category || '').toLowerCase().includes(q) ||
          (m.responsible || '').toLowerCase().includes(q) ||
          (m.receiptNumber || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [pettyCash, pcBranchFilter, pcTypeFilter, pcSearch]);

  const invoicesColumns = useMemo<ExcelColumnDef<ExpenseInvoiceRecord>[]>(
    () => [
      { key: 'comprobante', label: 'Comprobante', getValue: (inv) => `${fixUtf8Encoding(inv.invoiceType)} N° ${inv.invoiceNumber || ''}` },
      { key: 'supplier', label: 'Proveedor / Ente', getValue: (inv) => fixUtf8Encoding(inv.supplierOrEntity || '') },
      {
        key: 'category',
        label: 'Rubro y Tipo',
        getValue: (inv) =>
          `${fixUtf8Encoding(inv.category || '')} · ${inv.costType || ''} · ${resolveExpenseCostNature(inv) === 'directo' ? 'Directo' : 'Indirecto'}`,
      },
      { key: 'branch', label: 'Sucursal', getValue: (inv) => fixUtf8Encoding(inv.branch || '') },
      { key: 'dueDate', label: 'Emisión / Vto.', getValue: (inv) => inv.dueDate || inv.issueDate || '', isDate: true },
      { key: 'amount', label: 'Monto', getValue: (inv) => String(Number(inv.amount) || 0), isNumeric: true, align: 'right' },
      {
        key: 'status',
        label: 'Estado',
        getValue: (inv) =>
          inv.status === 'pagada' ? 'Pagada' : inv.status === 'anulada' ? 'Anulada' : 'Pendiente',
      },
    ],
    []
  );
  const invoicesTable = useExcelTableFilters(filteredInvoices, invoicesColumns, {
    defaultThClassName: 'py-3 px-3',
  });

  const checksColumns = useMemo<ExcelColumnDef<FinancialCheckRecord>[]>(
    () => [
      {
        key: 'direction',
        label: 'Dirección / Mod.',
        getValue: (c) => `${c.direction === 'recibido' ? 'Recibido' : 'Emitido'} · ${CHECK_MODE_LABELS[c.checkMode] || c.checkMode}`,
      },
      { key: 'checkNumber', label: 'N° Cheque', getValue: (c) => c.checkNumber || '' },
      { key: 'bank', label: 'Banco', getValue: (c) => fixUtf8Encoding(c.bank || '') },
      { key: 'dueDate', label: 'Emisión / Vto.', getValue: (c) => c.dueDate || c.issueDate || '', isDate: true },
      { key: 'partyName', label: 'Librador / Beneficiario', getValue: (c) => fixUtf8Encoding(c.partyName || '') },
      { key: 'branch', label: 'Sucursal', getValue: (c) => fixUtf8Encoding(c.branch || '') },
      { key: 'amount', label: 'Monto', getValue: (c) => String(Number(c.amount) || 0), isNumeric: true, align: 'right' },
      { key: 'status', label: 'Estado', getValue: (c) => CHECK_STATUS_LABELS[c.status] || c.status },
    ],
    []
  );
  const checksTable = useExcelTableFilters(filteredChecks, checksColumns, {
    defaultThClassName: 'py-3 px-3',
  });

  const pettyCashColumns = useMemo<ExcelColumnDef<PettyCashMovement>[]>(
    () => [
      { key: 'date', label: 'Fecha', getValue: (m) => m.date || '', isDate: true },
      { key: 'branch', label: 'Local', getValue: (m) => fixUtf8Encoding(m.branch || '') },
      { key: 'type', label: 'Tipo', getValue: (m) => (m.movementType === 'ingreso' ? 'Ingreso / Reposición' : 'Egreso / Gasto') },
      { key: 'category', label: 'Rubro', getValue: (m) => fixUtf8Encoding(m.category || '') },
      { key: 'concept', label: 'Concepto', getValue: (m) => fixUtf8Encoding(m.concept || '') },
      { key: 'receipt', label: 'Comprobante', getValue: (m) => m.receiptNumber || '' },
      { key: 'responsible', label: 'Responsable', getValue: (m) => fixUtf8Encoding(m.responsible || '') },
      { key: 'amount', label: 'Monto', getValue: (m) => String(Number(m.amount) || 0), isNumeric: true, align: 'right' },
    ],
    []
  );
  const pettyCashTable = useExcelTableFilters(filteredPettyCash, pettyCashColumns, {
    defaultThClassName: 'py-3 px-3',
  });

  const defaultBranch = userSession.branch && userSession.branch !== 'Todas'
    ? userSession.branch
    : branchOptions[0] || 'Maipú';

  const rawCostsTabs: Array<{
    key: CostsSubTab;
    category: string;
    label: string;
    icon: any;
    badge: number;
  }> = [
    {
      key: 'invoices',
      category: 'Gestión de Costos',
      label: '1. Facturas & Proveedores',
      icon: FileText,
      badge: invoiceSummary.overdueCount + invoiceSummary.soonCount,
    },
    {
      key: 'costs',
      category: 'Gestión de Costos',
      label: '2. Gastos & Estructura',
      icon: Receipt,
      badge: 0,
    },
    {
      key: 'margins',
      category: 'Análisis de Costos',
      label: '3. Márgenes Reales',
      icon: BarChart2,
      badge: marginOverview.lowCount,
    },
  ];

  const allowedCostsTabSet = useMemo(
    () => new Set(getCostsAllowedTabs(userSession)),
    [userSession]
  );

  const orderedCostsTabs = applyOrderedFilter(
    rawCostsTabs.filter((t) => allowedCostsTabSet.has(t.key as any)),
    (t) => t.key,
    theme?.costsTabOrder,
    theme?.costsHiddenTabs
  );

  const costsNavCategories: Array<{
    title: string;
    tabs: Array<{ key: CostsSubTab; label: string; icon: any; badge: number }>;
  }> = [];
  orderedCostsTabs.forEach((tab) => {
    const last = costsNavCategories[costsNavCategories.length - 1];
    if (last && last.title === tab.category) {
      last.tabs.push(tab);
    } else {
      costsNavCategories.push({ title: tab.category, tabs: [tab] });
    }
  });

  const effectiveSidebarKey: CostsSubTab = activeTab;

  useEffect(() => {
    if (
      activeTab !== 'dashboard' &&
      activeTab !== 'margins' &&
      activeTab !== 'checks' &&
      orderedCostsTabs.length > 0 &&
      !orderedCostsTabs.some((t) => t.key === activeTab)
    ) {
      setActiveTab(orderedCostsTabs[0].key);
    }
  }, [activeTab, orderedCostsTabs.map((t) => t.key).join('|')]);

  const canOpenDashboard = Boolean(onOpenDashboards) && hasDashboardsAccess(userSession);
  const canOpenSalesModule = Boolean(onOpenSales) && hasSalesAccess(userSession);

  const activeTabMeta = (() => {
    for (const cat of costsNavCategories) {
      const found = cat.tabs.find((t) => t.key === effectiveSidebarKey);
      if (found) return { category: cat.title, ...found };
    }
    return {
      category: 'Gestión Diaria',
      key: 'invoices' as CostsSubTab,
      label: '1. Facturas & Proveedores',
      icon: FileText,
      badge: 0,
    };
  })();
  const ActiveTabIcon = activeTabMeta.icon;

  const sidebarBg = theme?.sidebarBgColor || theme?.primaryColor || '#18231C';
  const isSidebarDark = isColorDark(sidebarBg);
  const sidebarText = theme?.sidebarTextColor || (isSidebarDark ? '#DCD4C9' : '#18231C');
  const sidebarActiveBg = theme?.sidebarActiveBgColor || (isSidebarDark ? '#2B3B30' : '#ECE5DC');
  const sidebarAccent = theme?.sidebarAccentColor || theme?.accentColor || '#FDB813';
  const sidebarMutedText = isSidebarDark ? '#A69E94' : '#6F6860';
  const sidebarBorderClass = isSidebarDark ? 'border-white/10' : 'border-black/10';

  const costsPageBg = theme?.costsPageBgColor || '#FAF8F5';
  const costsHeaderBg = theme?.costsHeaderBgColor || '#FFFFFF';
  const costsHeaderText = theme?.costsHeaderTextColor || '#18231C';
  const costsCardBg = theme?.costsCardBgColor || '#FFFFFF';
  const costsCardBorder = theme?.costsCardBorderColor || '#DCD4C9';
  const costsAccent = theme?.costsAccentColor || accent;
  const costsBtnBg = theme?.costsButtonBg || '#18231C';
  const costsBtnText = theme?.costsButtonTextColor || '#FDB813';

  return (
    <div
      style={{ backgroundColor: costsPageBg }}
      className="fixed inset-0 z-50 flex flex-col md:flex-row text-[#18231C] w-screen h-screen overflow-hidden animate-fadeIn font-sans"
    >
      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/60 z-30 backdrop-blur-2xs"
        />
      )}

      {/* SIDEBAR NAVIGATION (Unified & Collapsible) */}
      <aside
        style={{
          backgroundColor: costsSidebarOv?.bgColor || sidebarBg,
          color: costsSidebarOv?.textColor || sidebarText,
          ...(costsSidebarOv?.borderColor ? { borderColor: costsSidebarOv.borderColor } : {}),
        }}
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col h-full transition-all duration-200 ease-in-out shrink-0 ${
          isMobileSidebarOpen ? 'translate-x-0 w-72 max-w-[85vw]' : '-translate-x-full md:translate-x-0'
        } ${
          isDesktopSidebarCollapsed
            ? 'md:w-0 md:overflow-hidden md:border-r-0'
            : 'md:w-60 border-r border-black/30'
        } ${isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''}`}
      >
        {/* Sidebar Brand Header */}
        <div
          onClick={() => {
            if (isEditMode) {
              selectElement({
                id: 'costs.sidebar',
                label: 'Barra Lateral Costos',
                defaultLabel: st?.costsTitle || 'Costos & Finanzas',
              });
            }
          }}
          className={`p-3 border-b ${sidebarBorderClass} flex items-center justify-between gap-2 ${
            isEditMode ? 'cursor-pointer hover:bg-white/5' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={theme?.logoHeight ? Math.min(theme.logoHeight, 30) : 26}
              size="sm"
              onDarkBackground={isSidebarDark}
              variant={isSidebarDark ? 'light' : 'dark'}
              navBgColor={costsSidebarOv?.bgColor || sidebarBg}
            />
            <div className="min-w-0 flex-1">
              <h2
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[12px] uppercase tracking-wide whitespace-normal leading-tight"
              >
                {costsSidebarOv?.label || 'Módulo Costos'}
              </h2>
              <span
                style={{ color: costsSidebarOv?.textColor || sidebarText }}
                className="text-[10px] opacity-80 block whitespace-normal leading-tight mt-0.5"
              >
                {costsSidebarOv?.subtitle || 'Facturas · Gastos · Márgenes'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            style={{ color: costsSidebarOv?.textColor || sidebarText }}
            className="hidden md:inline-flex p-1.5 hover:bg-black/15 rounded-xs cursor-pointer shrink-0 transition-colors"
            title="Ocultar barra lateral"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            style={{ color: costsSidebarOv?.textColor || sidebarText }}
            className="md:hidden p-1.5 hover:bg-black/15 rounded-xs cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Grouped Navigation (Live Visual Editor) */}
        <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-4 scrollbar-thin">
          {costsNavCategories.map((cat, catIdx) => (
            <EditableSidebarNavGroup
              key={cat.title}
              groupId={`costs.${catIdx}`}
              title={cat.title}
              items={cat.tabs.map((tab): SidebarNavItemConfig => ({
                key: tab.key,
                label: tab.label,
                icon: tab.icon,
                alertBadge: tab.badge > 0 ? tab.badge : undefined,
                active: effectiveSidebarKey === tab.key,
                onClick: () => {
                  setActiveTab(tab.key);
                  setIsMobileSidebarOpen(false);
                },
              }))}
              sidebarText={sidebarText}
              sidebarMutedText={sidebarMutedText}
              sidebarAccent={sidebarAccent}
              sidebarActiveBg={sidebarActiveBg}
            />
          ))}

          {(canOpenDashboard || canOpenSalesModule || Boolean(onOpenFinance) || Boolean(onOpenAccounting)) && (
            <div className="space-y-1 pt-2.5 border-t border-white/10">
              <span
                style={{ color: sidebarMutedText }}
                className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] block"
              >
                Accesos Directos
              </span>
              <div className="space-y-0.5">
                {onOpenFinance && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      onOpenFinance('overview');
                    }}
                    style={{ color: sidebarText }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xs text-xs font-bold hover:bg-black/15 transition-all cursor-pointer text-left"
                  >
                    <CreditCard style={{ color: sidebarAccent }} className="w-4 h-4 shrink-0" />
                    <span className="truncate">Ir a Finanzas</span>
                  </button>
                )}
                {onOpenAccounting && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      onOpenAccounting();
                    }}
                    style={{ color: sidebarText }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xs text-xs font-bold hover:bg-black/15 transition-all cursor-pointer text-left"
                  >
                    <BookOpen style={{ color: sidebarAccent }} className="w-4 h-4 shrink-0" />
                    <span className="truncate">Ir a Contabilidad</span>
                  </button>
                )}
                {canOpenDashboard && onOpenDashboards && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      onOpenDashboards('costos');
                    }}
                    style={{ color: sidebarText }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xs text-xs font-bold hover:bg-black/15 transition-all cursor-pointer text-left"
                  >
                    <LayoutDashboard style={{ color: sidebarAccent }} className="w-4 h-4 shrink-0" />
                    <span className="truncate">{st?.costsDashBridgeBtnText || st?.costsTabDashboardText || 'Dashboard Costos'}</span>
                  </button>
                )}
                {canOpenSalesModule && onOpenSales && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileSidebarOpen(false);
                      onOpenSales();
                    }}
                    style={{ color: sidebarText }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xs text-xs font-bold hover:bg-black/15 transition-all cursor-pointer text-left"
                  >
                    <Receipt className="w-4 h-4 shrink-0 text-amber-400" />
                    <span className="truncate">{st?.costsSalesBridgeBtnText || 'Ir a Módulo Venta'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar Bottom Operator, Quick Task & Return */}
        <div className={`p-2.5 border-t ${sidebarBorderClass} space-y-2 bg-black/15`}>
          <div className={`px-2 py-1.5 rounded-xs bg-white/5 border ${sidebarBorderClass}`}>
            <span
              style={{ color: sidebarMutedText }}
              className="text-[9px] font-bold uppercase tracking-wider block"
            >
              Acceso Autorizado
            </span>
            <span
              style={{ color: isSidebarDark ? '#FFFFFF' : '#18231C' }}
              className="text-xs font-bold truncate block mt-0.5"
            >
              {activeOperatorName}
            </span>
          </div>

          <QuickTaskSidebarButton variant="sidebar" moduleLabel="Costos" />

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: isSidebarDark ? '#FAF8F5' : '#18231C' }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{st?.costsBackBtnText || 'Volver al Hub'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN WORKSPACE CONTENT AREA (Locked 100% Width Across All 5 Tabs) */}
      <div
        style={{ backgroundColor: costsPageBg }}
        className="flex-1 flex flex-col h-full min-w-0"
      >
        {/* Top White Workspace Bar (Single-line compact) */}
        <header
          style={{
            backgroundColor: costsHeaderOv?.bgColor || costsHeaderBg,
            borderColor: costsHeaderOv?.borderColor || costsCardBorder,
            color: costsHeaderOv?.textColor || costsHeaderText,
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'costs.header',
                label: 'Barra Superior Costos',
                defaultLabel: activeTabMeta.label,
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
              style={{ color: costsHeaderOv?.textColor || costsHeaderText }}
              className="md:hidden p-1.5 hover:bg-black/5 rounded-xs cursor-pointer"
              title="Abrir menú lateral"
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
              <h1
                style={{ color: costsHeaderOv?.textColor || costsHeaderText }}
                className="font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-normal py-0.5 truncate"
              >
                <ActiveTabIcon className="w-4 h-4 shrink-0" />
                <span className="truncate">{activeTabMeta.label}</span>
              </h1>
              <span className="hidden lg:inline-flex items-center gap-1 text-[10px] opacity-70 uppercase font-bold tracking-wider shrink-0">
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{activeTabMeta.category}</span>
              </span>
            </div>
          </div>

          <InternalHeaderActions
            moduleLabel="Costos"
            helpModule="costs"
            helpSubTab={activeTab}
            onBackToHub={onClose}
            backLabel={st?.costsBackBtnText || 'Volver al Hub'}
            onOpenNotifications={() => setShowNotifModal(true)}
            notificationsCount={unreadAlertsCount}
            onOpenDashboards={
              canOpenDashboard && onOpenDashboards ? () => onOpenDashboards('costos') : undefined
            }
            extraMenuItems={
              canOpenSalesModule && onOpenSales
                ? [
                    {
                      label: st?.costsSalesBridgeBtnText || 'Ir a Módulo Venta',
                      onClick: onOpenSales,
                      icon: <Receipt className="w-3.5 h-3.5 text-amber-600" />,
                    },
                  ]
                : []
            }
            rightSlot={
              <>
                {feedbackMsg && (
                  <div className="px-2.5 py-1 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xs text-xs font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    <span className="truncate max-w-[200px]">{feedbackMsg}</span>
                  </div>
                )}
                <CustomActionButtonsBar
                  buttons={theme?.costsCustomButtons}
                  fallbackWhatsapp={theme?.whatsappNumber}
                  compact
                />
              </>
            }
          />
        </header>

        {/* Scrollable Viewport (Full width, compact padding) */}
        <div className="flex-1 overflow-y-scroll min-w-0">
          <div className="w-full px-3 py-2.5 sm:px-4 sm:py-3 space-y-3">
        {/* === SUB-TAB 1: DASHBOARD & LIQUIDEZ === */}
        {activeTab === 'dashboard' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Filters */}
            <div
              style={{ backgroundColor: costsCardBg, borderColor: costsCardBorder }}
              className="border rounded-xs p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#18231C]">
                  {st?.costsDashTitle || 'Tablero Ejecutivo de Situación y Liquidez'}
                </h3>
                <p className="text-[11px] text-[#6F6860] mt-0.5">
                  {st?.costsDashSubtitle ||
                    'Consolidado en vivo de caja chica, cartera de cheques, facturas a pagar, ventas y gráficos financieros.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-[#6F6860]">Período:</span>
                  <input
                    type="month"
                    value={dashMonth}
                    onChange={(e) => setDashMonth(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                  />
                  {dashMonth && (
                    <button
                      type="button"
                      onClick={() => setDashMonth('')}
                      className="px-2 py-1.5 text-[11px] font-bold border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                    >
                      Ver Todo
                    </button>
                  )}
                </div>

                <select
                  value={dashBranch}
                  onChange={(e) => setDashBranch(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold text-[#18231C] outline-none cursor-pointer"
                >
                  <option value="todas">Sucursal: Todas</option>
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Primary Liquidity KPI Strip (uniform 4-col grid matching all other tabs) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div
                style={{ backgroundColor: costsBtnBg, borderColor: costsBtnBg }}
                className="text-white border rounded-xs p-4 space-y-1"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#DCD4C9] block">
                  Liquidez Neta Proyectada
                </span>
                <div className="text-xl font-bold font-mono tabular-nums" style={{ color: costsAccent }}>
                  {formatARS(dashboardStats.netLiquidity)}
                </div>
                <p className="text-[11px] text-[#DCD4C9]/85 leading-snug">
                  Cajas + Cheques a cobrar − Emitidos − Facturas impagas + Resultado
                </p>
              </div>

              <div
                style={{ backgroundColor: costsCardBg, borderColor: costsCardBorder }}
                className="border rounded-xs p-4 space-y-1"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
                  Saldo Cajas Chicas (Locales)
                </span>
                <div className="text-xl font-bold font-mono tabular-nums text-[#18231C]">
                  {formatARS(dashboardStats.totalPettyCashBalance)}
                </div>
                <p className="text-[11px] text-[#6F6860]">
                  Efectivo acumulado en {branchOptions.length} sucursal(es)
                </p>
              </div>

              <div
                style={{ backgroundColor: costsCardBg, borderColor: costsCardBorder }}
                className="border rounded-xs p-4 space-y-1"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
                  Cartera de Cheques (Neto)
                </span>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-700">
                  {formatARS(dashboardStats.receivedActiveChecks - dashboardStats.issuedPendingChecks)}
                </div>
                <p className="text-[11px] text-[#6F6860] tabular-nums">
                  A cobrar: {formatARS(dashboardStats.receivedActiveChecks)} · Emitidos: {formatARS(dashboardStats.issuedPendingChecks)}
                </p>
              </div>

              <div
                style={{ backgroundColor: costsCardBg, borderColor: costsCardBorder }}
                className="border rounded-xs p-4 space-y-1"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
                  Facturas Pendientes de Pago
                </span>
                <div className={`text-xl font-bold font-mono tabular-nums ${dashboardStats.overdueInvoicesCount > 0 ? 'text-rose-700' : 'text-[#18231C]'}`}>
                  {formatARS(dashboardStats.pendingInvoicesTotal)}
                </div>
                <p className="text-[11px] text-[#6F6860] tabular-nums">
                  {dashboardStats.overdueInvoicesCount > 0
                    ? `${dashboardStats.overdueInvoicesCount} vencida(s) (${formatARS(dashboardStats.overdueInvoicesTotal)})`
                    : `${dashboardStats.pendingInvoicesCount} comprobante(s) por vencer`}
                </p>
              </div>
            </div>

            {/* Interactive Donut & Bar Charts */}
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

            {/* How the business is performing: Operating summary & CRM Pipeline */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-[#ECE5DC] pb-2.5 flex-wrap">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C]">
                      Resultado Operativo y Desempeño por Local
                    </h4>
                    <span className="text-[11px] text-[#6F6860] block">
                      {dashMonth ? `Período seleccionado: ${dashMonth}` : 'Acumulado histórico'}
                      {salesSyncResult.ventaSyncedCount > 0 &&
                        ` · Sincronizado con Módulo Venta (${salesSyncResult.ventaSyncedCount} cierre(s))`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('costs')}
                    className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer transition-colors"
                  >
                    Cargar Costos / Ventas
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Ingresos Ventas</span>
                    <span className="text-base font-bold font-mono tabular-nums text-emerald-700">
                      {formatARS(dashboardStats.totalSales)}
                    </span>
                  </div>
                  <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Costos Fijos</span>
                    <span className="text-base font-bold font-mono tabular-nums text-[#18231C]">
                      {formatARS(dashboardStats.fixedCosts)}
                    </span>
                  </div>
                  <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Costos Variables</span>
                    <span className="text-base font-bold font-mono tabular-nums text-[#18231C]">
                      {formatARS(dashboardStats.variableCosts)}
                    </span>
                  </div>
                  <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Resultado / Margen</span>
                    <span
                      className={`text-base font-bold font-mono tabular-nums ${
                        dashboardStats.operatingResult >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatARS(dashboardStats.operatingResult)} ({dashboardStats.marginPct}%)
                    </span>
                  </div>
                </div>

                {/* Branch Performance Table */}
                <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase text-[#18231C]">
                      <tr>
                        <th className="py-2.5 px-3">Sucursal / Local</th>
                        <th className="py-2.5 px-3 text-right">Caja Chica</th>
                        <th className="py-2.5 px-3 text-right">Ventas</th>
                        <th className="py-2.5 px-3 text-right">Costos</th>
                        <th className="py-2.5 px-3 text-right">Facturas Pend.</th>
                        <th className="py-2.5 px-3 text-right">Resultado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {dashboardStats.branchBreakdown.map((row) => (
                        <tr key={row.branch} className="hover:bg-[#FAF8F5]/60">
                          <td className="py-2.5 px-3 font-bold text-[#18231C]">{row.branch}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#18231C]">
                            {formatARS(row.pettyCashBalance)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                            {formatARS(row.sales)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                            {formatARS(row.costs)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#4A453F]">
                            {formatARS(row.pendingInvoices)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${
                              row.netResult >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatARS(row.netResult)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Pipeline & Quick Financial Actions */}
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 border-b border-[#ECE5DC] pb-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C]">
                      Pipeline Comercial Activo (Gestión)
                    </h4>
                    <select
                      value={pipelineStageFilter}
                      onChange={(e) => setPipelineStageFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-bold text-[#18231C] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none cursor-pointer focus:border-[#B9522F]"
                      aria-label="Filtrar pipeline por etapa de seguimiento de pedidos"
                    >
                      <option value="activos">
                        Todas las etapas activas ({dashboardStats.activeOrdersCount})
                      </option>
                      {dashboardStats.pipelineStages.map((stg) => (
                        <option key={stg.id} value={stg.id}>
                          {stg.label} ({stg.count})
                        </option>
                      ))}
                      <option value="todas">
                        Todas las etapas incl. Entregado ({dashboardStats.allOrdersCount})
                      </option>
                    </select>
                  </div>

                  {(() => {
                    const selectedStage =
                      pipelineStageFilter !== 'activos' && pipelineStageFilter !== 'todas'
                        ? dashboardStats.pipelineStages.find((s) => s.id === pipelineStageFilter)
                        : null;
                    const displayAmount = selectedStage
                      ? selectedStage.totalAmount
                      : pipelineStageFilter === 'todas'
                        ? dashboardStats.allOrdersTotal
                        : dashboardStats.pipelineTotal;
                    const displayCount = selectedStage
                      ? selectedStage.count
                      : pipelineStageFilter === 'todas'
                        ? dashboardStats.allOrdersCount
                        : dashboardStats.activeOrdersCount;
                    const displayMissing = selectedStage
                      ? selectedStage.missingAmountCount
                      : dashboardStats.pipelineStages
                          .filter((s) => (pipelineStageFilter === 'todas' || !s.isClosedCol) && s.isApprovedOrLater)
                          .reduce((acc, s) => acc + s.missingAmountCount, 0);

                    return (
                      <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1">
                        <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                          {selectedStage
                            ? selectedStage.label
                            : pipelineStageFilter === 'todas'
                              ? 'Total Seguimiento de Pedidos'
                              : 'Pedidos en Cotización / Taller / Listos'}
                        </span>
                        <div className="text-xl font-bold font-mono tabular-nums text-[#18231C]">
                          {formatARS(displayAmount)}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#6F6860] tabular-nums">
                          <span>
                            {displayCount} operación(es) {selectedStage ? 'en esta etapa' : 'en curso'}
                          </span>
                          {displayMissing > 0 && (
                            <span className="text-amber-700 font-semibold">
                              {displayMissing} sin monto ($ 0)
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Desglose resumido por cada paso de Seguimiento de Pedidos */}
                  <div className="space-y-1">
                    {dashboardStats.pipelineStages.map((stg) => {
                      const isSelected = pipelineStageFilter === stg.id;
                      return (
                        <button
                          key={stg.id}
                          type="button"
                          onClick={() =>
                            setPipelineStageFilter((prev) => (prev === stg.id ? 'activos' : stg.id))
                          }
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xs text-[11px] border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#18231C] text-white border-[#18231C]'
                              : 'bg-white hover:bg-[#FAF8F5] text-[#18231C] border-[#ECE5DC]'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: stg.color }}
                            />
                            <span className="truncate font-semibold">{stg.label}</span>
                            <span
                              className={`text-[10px] font-mono tabular-nums ${
                                isSelected ? 'text-white/75' : 'text-[#6F6860]'
                              }`}
                            >
                              ({stg.count})
                            </span>
                          </span>
                          <span className="font-mono font-bold tabular-nums shrink-0">
                            {formatARS(stg.totalAmount)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[#ECE5DC]">
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                    Accesos Rápidos de Tesorería
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('invoices');
                      openNewInvoiceModal();
                    }}
                    className="w-full py-2 px-3 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase rounded-xs flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <span>Cargar Factura / Vencimiento</span>
                    <FileText className="w-3.5 h-3.5" style={{ color: accent }} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('checks');
                      openNewCheckModal('recibido');
                    }}
                    className="w-full py-2 px-3 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <span>Registrar Cheque Recibido</span>
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('checks');
                      openNewCheckModal('emitido');
                    }}
                    className="w-full py-2 px-3 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <span>Registrar Cheque Emitido</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('petty_cash');
                      openNewPcModal('egreso');
                    }}
                    className="w-full py-2 px-3 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <span>Movimiento de Caja Chica</span>
                    <Store className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Combined Upcoming Maturities: Invoices + Checks */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#18231C]" />
                  <span>Agenda de Vencimientos Próximos (Facturas y Cheques a 15 días + Vencidos)</span>
                </h4>
                <div className="flex items-center gap-3 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setActiveTab('invoices')}
                    className="text-[#18231C] hover:underline cursor-pointer"
                  >
                    Ver Facturas →
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('checks')}
                    className="text-[#18231C] hover:underline cursor-pointer"
                  >
                    Ver Cheques →
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase text-[#18231C]">
                    <tr>
                      <th className="py-2.5 px-3">Vencimiento</th>
                      <th className="py-2.5 px-3">Instrumento</th>
                      <th className="py-2.5 px-3">N° Comprobante</th>
                      <th className="py-2.5 px-3">Proveedor / Cliente</th>
                      <th className="py-2.5 px-3">Sucursal</th>
                      <th className="py-2.5 px-3">Estado</th>
                      <th className="py-2.5 px-3 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {dashboardStats.upcomingMaturities.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[#6F6860]">
                          Sin facturas ni cheques pendientes con vencimiento en los próximos 15 días.
                        </td>
                      </tr>
                    ) : (
                      dashboardStats.upcomingMaturities.map((item) => {
                        const isOverdue = (item.dueDate || '') < todayIso;
                        return (
                          <tr key={item.id} className="hover:bg-[#FAF8F5]/70">
                            <td className={`py-2.5 px-3 font-mono font-bold tabular-nums whitespace-nowrap ${isOverdue ? 'text-rose-700' : 'text-[#18231C]'}`}>
                              {item.dueDate}
                              {isOverdue && (
                                <span className="ml-1.5 text-[10px] uppercase font-sans font-bold text-rose-700">
                                  (Vencido)
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-bold whitespace-nowrap">
                              <span className={item.isInflow ? 'text-emerald-700' : 'text-rose-700'}>
                                {item.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-[#18231C] whitespace-nowrap">
                              {item.number}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-[#18231C]">
                              {fixUtf8Encoding(item.entity)}
                            </td>
                            <td className="py-2.5 px-3 text-[#6F6860] whitespace-nowrap">
                              {fixUtf8Encoding(item.branch)}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-[#18231C] whitespace-nowrap">
                              {item.statusLabel}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#18231C] whitespace-nowrap">
                              {formatARS(item.amount)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Resumen de Rentabilidad & Márgenes de Listas de Precios */}
            <div
              style={{ backgroundColor: costsCardBg, borderColor: costsCardBorder }}
              className="border rounded-xs p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-[#B9522F]" />
                  Análisis de Costos & Márgenes de Productos ({marginOverview.count} artículos con costo)
                </h4>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#6F6860] font-mono tabular-nums">
                  <span>
                    Margen Lista: <strong className="text-emerald-700">{marginOverview.avgLista}%</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Margen Emp. s/IVA: <strong className="text-[#18231C]">{marginOverview.avgEmp}%</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={marginOverview.lowCount > 0 ? 'text-rose-700 font-bold' : ''}>
                    Alertas &lt;20%: {marginOverview.lowCount}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('margins')}
                className="px-3.5 py-2 bg-[#18231C] hover:brightness-110 text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <BarChart2 className="w-3.5 h-3.5" />
                Abrir Rentabilidad & Márgenes
              </button>
            </div>
          </div>
        )}

        {/* === PILAR 2 & 3: GASTOS & ESTRUCTURA / RENTABILIDAD & MÁRGENES === */}
        {(activeTab === 'costs' || activeTab === 'margins') && (
          <div className="space-y-4 animate-fadeIn">
            {activeTab === 'costs' && (
              <div className="bg-white border border-[#DCD4C9] rounded-xs px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6F6860]">
                <span>
                  Tip: Si ya cargaste una factura en <strong>1. Facturas & Proveedores</strong>, se sincroniza acá sola (no hace falta cargarla dos veces). Usá esta pantalla para gastos rápidos sin factura o revisar totales.
                </span>
              </div>
            )}

            {activeTab === 'costs' ? (
              <CRMCostsTab
                accentColor={accent}
                userRole="admin"
                defaultBranch={defaultBranch}
                orders={orders}
                embeddedInCostsHub={true}
                userSession={userSession}
              />
            ) : (
              <CostsMarginAnalysisTab
                cardBg={costsCardBg}
                cardBorder={costsCardBorder}
                expenses={expenses}
                invoices={invoices}
                salesBatches={salesBatches}
                priceItems={priceListItems}
                pricingConfig={pricingConfig}
                branches={branchOptions}
              />
            )}
          </div>
        )}

        {/* === PILAR 1: FACTURAS & PROVEEDORES (FACTURAS + CTA CTE + PARÁMETROS) === */}
        {activeTab === 'invoices' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Switcher limpio de 3 vistas dentro de Facturas & Proveedores */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setInvoicesSubView('list')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                    invoicesSubView === 'list'
                      ? 'bg-[#18231C] text-white'
                      : 'text-[#6F6860] hover:bg-[#FAF8F5] hover:text-[#18231C]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Facturas ({invoices.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInvoicesSubView('profiles')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                    invoicesSubView === 'profiles'
                      ? 'bg-[#18231C] text-white'
                      : 'text-[#6F6860] hover:bg-[#FAF8F5] hover:text-[#18231C]'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Parámetros Proveedores ({supplierProfiles.length})</span>
                </button>
                {onOpenFinance && (
                  <button
                    type="button"
                    onClick={() => onOpenFinance('cc_suppliers')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xs cursor-pointer transition-colors bg-sky-50 text-[#0F4C5C] border border-sky-200 hover:bg-sky-100"
                    title="Abrir Cuenta Corriente Proveedores en Módulo Finanzas"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Cta. Cte. Proveedores (Finanzas)</span>
                    {invoiceSummary.overdueCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-black">
                        {invoiceSummary.overdueCount} venc.
                      </span>
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowMonthlyFixedModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#fdfaf3] hover:bg-[#f5ecd7] border border-[#e6dec8] text-[#7a5a18] text-xs font-bold rounded-xs cursor-pointer transition-colors"
                  title="Generar en 1 clic las facturas de gastos fijos mensuales sin duplicar"
                >
                  <CalendarClock className="w-3.5 h-3.5 text-[#a85124]" />
                  <span>Generar Fijos del Mes</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBulkExcelModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold rounded-xs cursor-pointer transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Carga Masiva Excel (Gastos)</span>
                </button>
                <button
                  type="button"
                  onClick={() => openNewInvoiceModal('gasto_fijo')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#18231C] hover:bg-black text-white text-xs font-bold rounded-xs cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#FDB813]" />
                  <span>Cargar / Escanear Factura</span>
                </button>
              </div>
            </div>

            {invoicesSubView === 'cuenta_corriente' && (
              <SupplierCuentaCorrientePanel
                invoices={invoices}
                onRegisterPayment={(inv, rem) => openPayInvoiceModal(inv, rem)}
                onEditInvoice={(inv) => openEditInvoiceModal(inv)}
              />
            )}

            {invoicesSubView === 'profiles' && (
              <SupplierCostProfilesPanel
                profiles={supplierProfiles}
                invoices={invoices}
                categories={costCategories}
                accountingAccounts={accountingAccounts}
                branches={branchOptions}
                knownSupplierNames={directorySuppliers.map((s) => s.name)}
                operatorName={activeOperatorName}
              />
            )}

            {invoicesSubView === 'list' && (
              <>
            {/* Pre-carga ARCA / AFIP — Mis Comprobantes Recibidos (Proveedores) */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-3.5 shadow-xs space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xs bg-[#18231C] text-[#FDB813] shrink-0">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-black uppercase tracking-wider text-[#18231C]">
                        Pre-carga Facturas Proveedores (ARCA / AFIP)
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-xs border tabular-nums ${
                          pendingSupplierAfipOptions.length > 0
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {pendingSupplierAfipOptions.length} pendiente{pendingSupplierAfipOptions.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6F6860]">
                      Elegí un comprobante pendiente para precargar proveedor, CUIT, número, fecha e importe. Al guardarlo sale de la lista.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowSupplierAfipModal(true)}
                  className="px-3.5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Subir Excel / Pegar ARCA</span>
                </button>
              </div>

              <select
                aria-label="Seleccionar factura de proveedor pendiente AFIP / ARCA"
                value=""
                onChange={(e) => {
                  const pickedId = e.target.value;
                  if (!pickedId) return;
                  const found = pendingSupplierAfipOptions.find((x) => x.id === pickedId);
                  if (found) openNewInvoiceFromAfipPending(found);
                }}
                className="w-full bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-3 py-2 text-xs font-medium text-[#18231C] focus:outline-none focus:border-[#18231C]"
              >
                <option value="">
                  {pendingSupplierAfipOptions.length > 0
                    ? `— Seleccionar factura pendiente para cargar (${pendingSupplierAfipOptions.length}) —`
                    : '— Sin facturas pendientes en pre-carga (subí el Excel de ARCA) —'}
                </option>
                {pendingSupplierAfipOptions.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.fechaDisplay} · {inv.comprobante} · {inv.razonSocial} · {formatARS(inv.impTotal)}
                  </option>
                ))}
              </select>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                  Total Pendiente de Pago
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-[#18231C] block">
                  {formatARS(invoiceSummary.pendingTotal)}
                </span>
                <span className="text-[11px] text-[#6F6860] block tabular-nums">
                  {invoiceSummary.pendingCount} factura(s) impaga(s)
                </span>
              </div>

              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                  Facturas Vencidas (Alerta)
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-rose-700 block">
                  {formatARS(invoiceSummary.overdueTotal)}
                </span>
                <span className="text-[11px] text-rose-700 font-semibold block tabular-nums">
                  {invoiceSummary.overdueCount} comprobante(s) fuera de término
                </span>
              </div>

              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                  Próximas a Vencer (≤ 7 días)
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-amber-700 block">
                  {formatARS(invoiceSummary.soonTotal)}
                </span>
                <span className="text-[11px] text-[#6F6860] block tabular-nums">
                  {invoiceSummary.soonCount} vencimiento(s) inminente(s)
                </span>
              </div>

              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">
                  Pagadas en el Mes Actual
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-emerald-700 block">
                  {formatARS(invoiceSummary.paidMonthTotal)}
                </span>
                <span className="text-[11px] text-[#6F6860] block tabular-nums">
                  {invoiceSummary.paidMonthCount} comprobante(s) abonado(s)
                </span>
              </div>
            </div>

            {/* Filter & Action Toolbar */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex-wrap">
                  {(
                    [
                      { key: 'all', label: 'Todas' },
                      { key: 'pendiente', label: 'Pendientes' },
                      { key: 'vencidas', label: 'Vencidas' },
                      { key: 'por_vencer', label: 'Por Vencer (7d)' },
                      { key: 'pagada', label: 'Pagadas' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setInvStatusFilter(opt.key)}
                      className={`px-2.5 py-1 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                        invStatusFilter === opt.key
                          ? 'bg-[#18231C] text-white'
                          : 'text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <select
                  value={invCostTypeFilter}
                  onChange={(e) => setInvCostTypeFilter(e.target.value as 'all' | ExpenseType)}
                  className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                >
                  <option value="all">Costo: Fijo y Variable</option>
                  <option value="Fijo">Solo Costo Fijo</option>
                  <option value="Variable">Solo Costo Variable</option>
                </select>

                <select
                  value={invBranchFilter}
                  onChange={(e) => setInvBranchFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                >
                  <option value="todas">Sucursal: Todas</option>
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="Administración Central">Administración Central</option>
                </select>

                <div className="relative flex-1 min-w-[230px]">
                  <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={invSearch}
                    onChange={(e) => setInvSearch(e.target.value)}
                    placeholder="Proveedor, N° factura, rubro..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none w-full"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => openNewInvoiceModal('compra_mercaderia')}
                  className="px-3 py-2 bg-[#19281e] hover:bg-black text-white text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Package className="w-3.5 h-3.5 text-[#FDB813]" />
                  <span>Compra Mercadería</span>
                </button>
                <button
                  type="button"
                  onClick={() => openNewInvoiceModal('transporte_flete')}
                  className="px-3 py-2 bg-[#B9522F] hover:bg-[#9E3E1E] text-white text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Transporte / Flete</span>
                </button>
                <button
                  type="button"
                  onClick={() => openNewInvoiceModal('gasto_fijo')}
                  className="px-3 py-2 bg-white hover:bg-[#FAF8F5] border border-[#18231C] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Servicio / Gasto</span>
                </button>
              </div>
            </div>

            {/* Invoices Table */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
              <ExcelTableFilterBar table={invoicesTable} totalCount={filteredInvoices.length} />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase tracking-wider text-[#18231C]">
                    <tr>
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('comprobante')} />
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('supplier')} />
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('category')} />
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('branch')} />
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('dueDate')} />
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('amount')} />
                      <ExcelColumnHeader {...invoicesTable.getHeaderProps('status')} />
                      <th className="py-3 px-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {invoicesTable.rows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-[#6F6860]">
                          No hay facturas de costos o gastos registradas con este filtro.
                        </td>
                      </tr>
                    ) : (
                      invoicesTable.rows.map((inv) => {
                        const days = getDaysDiffFromToday(inv.dueDate, todayIso);
                        const isOverdue = inv.status === 'pendiente' && days < 0;
                        const warnWindow = typeof inv.notifyDaysBefore === 'number' ? inv.notifyDaysBefore : 5;
                        const isDueSoon = inv.status === 'pendiente' && days >= 0 && days <= warnWindow;

                        return (
                          <tr key={inv.id} className="hover:bg-[#FAF8F5]/70">
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-bold text-[#18231C]">{fixUtf8Encoding(inv.invoiceType)}</div>
                              <div className="font-mono text-[11px] text-[#6F6860]">N° {inv.invoiceNumber}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-[#18231C]">{fixUtf8Encoding(inv.supplierOrEntity)}</div>
                              {inv.cuit && <div className="text-[10px] font-mono text-[#6F6860]">CUIT: {inv.cuit}</div>}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-semibold text-[#18231C]">{fixUtf8Encoding(inv.category)}</div>
                              <div className="text-[10px] font-bold uppercase text-[#6F6860] flex items-center gap-1.5">
                                <span>Costo {inv.costType}</span>
                                <span
                                  className={
                                    resolveExpenseCostNature(inv) === 'directo'
                                      ? 'text-[#B9522F]'
                                      : 'text-[#6F6860]'
                                  }
                                >
                                  · {resolveExpenseCostNature(inv) === 'directo' ? 'Directo' : 'Indirecto'}
                                </span>
                                {inv.linkedExpenseId && (
                                  <span className="text-emerald-700 font-semibold">· En Costos</span>
                                )}
                                {inv.accountCode && (
                                  <span className="font-mono text-[#18231C]/75">· Cta {inv.accountCode}</span>
                                )}
                              </div>
                              {inv.linkedPurchaseInvoiceLabel && (
                                <div className="text-[10px] font-semibold text-[#B9522F] flex items-center gap-1 mt-0.5">
                                  <Link2 className="w-3 h-3 shrink-0" />
                                  <span>Flete → {inv.linkedPurchaseInvoiceLabel}</span>
                                </div>
                              )}
                              {Array.isArray(inv.purchasedItems) && inv.purchasedItems.length > 0 && (
                                <div className="text-[10px] font-semibold text-[#19281e] mt-0.5">
                                  {inv.purchasedItems.length} art. ·{' '}
                                  {inv.purchasedItems.reduce((a, p) => a + (Number(p.units) || 0), 0)} u. cargadas
                                </div>
                              )}
                              {inv.directAllocation && inv.directAllocation.totalUnits > 0 && (
                                <div className="text-[10px] font-mono text-[#6F6860]">
                                  {inv.directAllocation.transportOrConcept || 'Directo'} ·{' '}
                                  {inv.directAllocation.totalUnits} u. (+$
                                  {Number(inv.directAllocation.unitCost || 0).toLocaleString('es-AR', {
                                    maximumFractionDigits: 2,
                                  })}
                                  /u{inv.directAllocation.excludeVat21 ? ' s/IVA' : ''})
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[#4A453F] whitespace-nowrap">
                              {fixUtf8Encoding(inv.branch)}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] whitespace-nowrap">
                              <div className="text-[#6F6860]">Em: {inv.issueDate}</div>
                              <div className={`font-bold ${isOverdue ? 'text-rose-700' : isDueSoon ? 'text-amber-700' : 'text-[#18231C]'}`}>
                                Vto: {inv.dueDate}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#18231C] whitespace-nowrap">
                              <div>{formatARS(inv.amount)}</div>
                              {inv.status === 'pendiente' && Number(inv.paidAmount || 0) > 0 && (
                                <div className="text-[10px] font-semibold text-amber-800">
                                  Saldo: {formatARS(Math.max(0, Number(inv.amount || 0) - Number(inv.paidAmount || 0)))}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {inv.status === 'pagada' ? (
                                <div>
                                  <span className="font-bold text-emerald-700">Pagada</span>
                                  <div className="text-[10px] text-[#6F6860]">
                                    {inv.paidDate} · {inv.paymentMethod || 'Transferencia'}
                                  </div>
                                </div>
                              ) : inv.status === 'anulada' ? (
                                <span className="font-bold text-[#6F6860]">Anulada</span>
                              ) : Number(inv.paidAmount || 0) > 0 ? (
                                <div>
                                  <span className="font-bold text-amber-800">Pago parcial</span>
                                  <div className="text-[10px] text-[#6F6860]">
                                    Pagado: {formatARS(Number(inv.paidAmount || 0))}
                                  </div>
                                </div>
                              ) : isOverdue ? (
                                <span className="font-bold text-rose-700">
                                  Vencida ({Math.abs(days)}d)
                                </span>
                              ) : isDueSoon ? (
                                <span className="font-bold text-amber-700">
                                  {days === 0 ? 'Vence HOY' : `Por vencer (${days}d)`}
                                </span>
                              ) : (
                                <span className="font-semibold text-[#18231C]">
                                  Pendiente ({days}d)
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {confirmDeleteInvId === inv.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteInvoice(inv.id)}
                                    className="px-2 py-1 bg-red-600 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteInvId(null)}
                                    className="px-2 py-1 bg-white border border-[#DCD4C9] text-[10px] font-bold rounded-xs cursor-pointer"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  {inv.status === 'pendiente' && (
                                    <button
                                      type="button"
                                      onClick={() => openPayInvoiceModal(inv)}
                                      className="px-2 py-1 bg-[#18231C] hover:bg-black text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer mr-1"
                                      title="Registrar pago de factura"
                                    >
                                      Pagar
                                    </button>
                                  )}
                                  {inv.attachmentUrl && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewInvoice(inv)}
                                      className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                                      title="Ver comprobante adjunto"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditInvoiceModal(inv)}
                                    className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                                    title="Editar factura"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteInvId(inv.id)}
                                    className="p-1.5 text-[#6F6860] hover:text-red-700 hover:bg-red-50 rounded-xs cursor-pointer"
                                    title="Eliminar factura"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
              </>
            )}
          </div>
        )}

        {/* === PILAR 3: CAJA & CHEQUES (SWITCHER UNIFICADO) === */}
        {(activeTab === 'checks' || activeTab === 'petty_cash') && (
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-2 flex items-center gap-1.5 mb-4">
            <button
              type="button"
              onClick={() => setActiveTab('petty_cash')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                activeTab === 'petty_cash'
                  ? 'bg-[#18231C] text-white'
                  : 'text-[#6F6860] hover:bg-[#FAF8F5] hover:text-[#18231C]'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Caja Chica & Retiros</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('checks')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                activeTab === 'checks'
                  ? 'bg-[#18231C] text-white'
                  : 'text-[#6F6860] hover:bg-[#FAF8F5] hover:text-[#18231C]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Cheques Emitidos y Recibidos ({checks.length})</span>
            </button>
          </div>
        )}

        {/* === SUB-TAB 4: CHEQUES EMITIDOS Y RECIBIDOS === */}
        {activeTab === 'checks' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Recibidos en Cartera / Depositados</span>
                <span className="text-xl font-bold font-mono tabular-nums text-emerald-700 block">
                  {formatARS(
                    checks
                      .filter((c) => c.direction === 'recibido' && (c.status === 'en_cartera' || c.status === 'depositado'))
                      .reduce((a, c) => a + (Number(c.amount) || 0), 0)
                  )}
                </span>
              </div>
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Emitidos Pendientes de Débito</span>
                <span className="text-xl font-bold font-mono tabular-nums text-rose-700 block">
                  {formatARS(
                    checks
                      .filter((c) => c.direction === 'emitido' && c.status === 'pendiente_debito')
                      .reduce((a, c) => a + (Number(c.amount) || 0), 0)
                  )}
                </span>
              </div>
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Cheques Cobrados (Histórico)</span>
                <span className="text-xl font-bold font-mono tabular-nums text-[#18231C] block">
                  {formatARS(
                    checks
                      .filter((c) => c.direction === 'recibido' && c.status === 'cobrado')
                      .reduce((a, c) => a + (Number(c.amount) || 0), 0)
                  )}
                </span>
              </div>
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Cheques Debitados (Histórico)</span>
                <span className="text-xl font-bold font-mono tabular-nums text-[#18231C] block">
                  {formatARS(
                    checks
                      .filter((c) => c.direction === 'emitido' && c.status === 'debitado')
                      .reduce((a, c) => a + (Number(c.amount) || 0), 0)
                  )}
                </span>
              </div>
            </div>

            {/* Filter & Action Toolbar */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  {(
                    [
                      { key: 'all', label: 'Todos' },
                      { key: 'recibido', label: 'Recibidos' },
                      { key: 'emitido', label: 'Emitidos' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setCheckDirectionFilter(opt.key)}
                      className={`px-3 py-1 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                        checkDirectionFilter === opt.key
                          ? 'bg-[#18231C] text-white'
                          : 'text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <select
                  value={checkStatusFilter}
                  onChange={(e) => setCheckStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                >
                  <option value="all">Estado: Todos</option>
                  {Object.entries(CHECK_STATUS_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>

                <select
                  value={checkBranchFilter}
                  onChange={(e) => setCheckBranchFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                >
                  <option value="todas">Sucursal: Todas</option>
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="Administración Central">Administración Central</option>
                </select>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={checkSearch}
                    onChange={(e) => setCheckSearch(e.target.value)}
                    placeholder="Buscar N°, banco, empresa..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none w-52"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewCheckModal('recibido')}
                  className="px-3.5 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" style={{ color: accent }} />
                  <span>Cargar Cheque</span>
                </button>
              </div>
            </div>

            {/* Checks Ledger Table */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
              <ExcelTableFilterBar table={checksTable} totalCount={filteredChecks.length} />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase tracking-wider text-[#18231C]">
                    <tr>
                      <ExcelColumnHeader {...checksTable.getHeaderProps('direction')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('checkNumber')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('bank')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('dueDate')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('partyName')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('branch')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('amount')} />
                      <ExcelColumnHeader {...checksTable.getHeaderProps('status')} />
                      <th className="py-3 px-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {checksTable.rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-[#6F6860]">
                          No hay cheques registrados que coincidan con el filtro actual.
                        </td>
                      </tr>
                    ) : (
                      checksTable.rows.map((c) => (
                        <tr key={c.id} className="hover:bg-[#FAF8F5]/70">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`font-bold ${c.direction === 'recibido' ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {c.direction === 'recibido' ? 'Recibido' : 'Emitido'}
                            </span>
                            <span className="text-[#6F6860]"> · {CHECK_MODE_LABELS[c.checkMode] || c.checkMode}</span>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-[#18231C] whitespace-nowrap">
                            {c.checkNumber}
                          </td>
                          <td className="py-2.5 px-3 text-[#18231C] font-medium whitespace-nowrap">
                            {fixUtf8Encoding(c.bank)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] whitespace-nowrap">
                            <div className="text-[#6F6860]">Em: {c.issueDate}</div>
                            <div className="font-bold text-[#18231C]">Vto: {c.dueDate}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-[#18231C]">{fixUtf8Encoding(c.partyName)}</div>
                            {c.cuitOrDni && (
                              <div className="text-[10px] font-mono text-[#6F6860]">CUIT/DNI: {c.cuitOrDni}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[#4A453F] whitespace-nowrap">
                            {fixUtf8Encoding(c.branch)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#18231C] whitespace-nowrap">
                            {formatARS(c.amount)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <select
                              value={c.status}
                              onChange={(e) => handleQuickCheckStatus(c, e.target.value as FinancialCheckStatus)}
                              className="px-2 py-1 text-[11px] font-bold border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] text-[#18231C] outline-none cursor-pointer"
                            >
                              {Object.entries(CHECK_STATUS_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {confirmDeleteCheckId === c.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCheck(c.id)}
                                  className="px-2 py-1 bg-red-600 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCheckId(null)}
                                  className="px-2 py-1 bg-white border border-[#DCD4C9] text-[10px] font-bold rounded-xs cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditCheckModal(c)}
                                  className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                                  title="Editar cheque"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCheckId(c.id)}
                                  className="p-1.5 text-[#6F6860] hover:text-red-700 hover:bg-red-50 rounded-xs cursor-pointer"
                                  title="Eliminar cheque"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* === SUB-TAB 5: CAJA CHICA POR LOCAL === */}
        {activeTab === 'petty_cash' && (
          <div className="space-y-4 animate-fadeIn">
            {userSession.role === 'admin' && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-4 py-2.5">
                <span className="text-xs font-bold text-[#18231C]">
                  Retiro automático al cerrar caja:{' '}
                  <strong className={cashFloorConfig.autoWithdrawalEnabled ? 'text-emerald-700' : 'text-[#6F6860]'}>
                    {cashFloorConfig.autoWithdrawalEnabled ? 'ACTIVO' : 'DESACTIVADO'}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowCashFloorConfig((v) => !v)}
                  className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs cursor-pointer"
                >
                  {showCashFloorConfig ? 'Ocultar Fondo Fijo' : 'Configurar Fondo Fijo por Local'}
                </button>
              </div>
            )}

            {userSession.role === 'admin' && showCashFloorConfig && (
              <BranchCashFloorConfigCard
                branches={remoteBranches.length > 0 ? remoteBranches : propBranches}
                updatedBy={activeOperatorName}
                compact
              />
            )}

            {/* Branch Petty Cash Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {branchPettyCashSummaries.map((bSum) => {
                const isSelected = pcBranchFilter !== 'todas' && branchMatches(bSum.branch, pcBranchFilter);
                const targetFloor = resolveBranchCashFloor(cashFloorConfig, bSum.branch);
                return (
                  <div
                    key={bSum.branch}
                    className={`bg-white border rounded-xs p-4 space-y-3 transition-colors ${
                      isSelected ? 'border-[#18231C]' : 'border-[#DCD4C9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setPcBranchFilter(isSelected ? 'todas' : bSum.branch)}
                        className="text-left cursor-pointer"
                      >
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
                          Caja Chica Local
                        </span>
                        <h4 className="text-sm font-bold uppercase text-[#18231C]">
                          {bSum.branch}
                        </h4>
                      </button>
                      <span
                        className={`text-xl font-bold font-mono tabular-nums ${
                          bSum.balance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatARS(bSum.balance)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#6F6860] border-t border-[#ECE5DC] pt-2 tabular-nums">
                      <span>Ingresos: <strong className="text-[#18231C] font-mono">{formatARS(bSum.ingresos)}</strong></span>
                      <span>Egresos: <strong className="text-[#18231C] font-mono">{formatARS(bSum.egresos)}</strong></span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs px-2.5 py-1.5 tabular-nums">
                      <span className="text-[#6F6860] font-semibold">Fondo fijo objetivo:</span>
                      <strong className="text-[#18231C] font-mono">
                        {targetFloor > 0 ? formatARS(targetFloor) : 'Sin piso ($0)'}
                      </strong>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openNewPcModal('ingreso', bSum.branch)}
                        className="px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer transition-colors"
                      >
                        + Reposición
                      </button>
                      <button
                        type="button"
                        onClick={() => openNewPcModal('egreso', bSum.branch)}
                        className="px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer transition-colors"
                      >
                        - Gasto Local
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Filters */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={pcBranchFilter}
                  onChange={(e) => setPcBranchFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                >
                  <option value="todas">Sucursal: Todas</option>
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1 p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  {(
                    [
                      { key: 'all', label: 'Todos' },
                      { key: 'ingreso', label: 'Ingresos / Reposiciones' },
                      { key: 'egreso', label: 'Egresos / Gastos' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPcTypeFilter(opt.key)}
                      className={`px-3 py-1 text-xs font-bold rounded-xs cursor-pointer transition-colors ${
                        pcTypeFilter === opt.key
                          ? 'bg-[#18231C] text-white'
                          : 'text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={pcSearch}
                    onChange={(e) => setPcSearch(e.target.value)}
                    placeholder="Concepto, comprobante, responsable..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none w-56"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewPcModal('ingreso')}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer transition-colors whitespace-nowrap"
                >
                  + Ingreso / Reposición
                </button>
                <button
                  type="button"
                  onClick={() => openNewPcModal('egreso')}
                  className="px-3.5 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase rounded-xs cursor-pointer transition-colors whitespace-nowrap"
                >
                  - Registrar Gasto
                </button>
              </div>
            </div>

            {/* Petty Cash Movements Table */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
              <ExcelTableFilterBar table={pettyCashTable} totalCount={filteredPettyCash.length} />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase tracking-wider text-[#18231C]">
                    <tr>
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('date')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('branch')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('type')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('category')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('concept')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('receipt')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('responsible')} />
                      <ExcelColumnHeader {...pettyCashTable.getHeaderProps('amount')} />
                      <th className="py-3 px-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {pettyCashTable.rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-[#6F6860]">
                          No hay movimientos de caja chica cargados para este filtro.
                        </td>
                      </tr>
                    ) : (
                      pettyCashTable.rows.map((m) => (
                        <tr key={m.id} className="hover:bg-[#FAF8F5]/70">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[#18231C] whitespace-nowrap">
                            {m.date}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-[#18231C] whitespace-nowrap">
                            {fixUtf8Encoding(m.branch)}
                          </td>
                          <td className="py-2.5 px-3 font-bold whitespace-nowrap">
                            {m.movementType === 'ingreso' ? (
                              <span className="text-emerald-700">Ingreso / Reposición</span>
                            ) : (
                              <span className="text-rose-700">Egreso / Gasto</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[#4A453F]">{fixUtf8Encoding(m.category)}</td>
                          <td className="py-2.5 px-3 font-semibold text-[#18231C]">{fixUtf8Encoding(m.concept)}</td>
                          <td className="py-2.5 px-3 font-mono text-[#6F6860]">{m.receiptNumber || '-'}</td>
                          <td className="py-2.5 px-3 text-[#4A453F]">{fixUtf8Encoding(m.responsible)}</td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              m.movementType === 'ingreso' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {m.movementType === 'ingreso' ? '+' : '-'} {formatARS(m.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {confirmDeletePcId === m.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeletePc(m.id)}
                                  className="px-2 py-1 bg-red-600 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePcId(null)}
                                  className="px-2 py-1 bg-white border border-[#DCD4C9] text-[10px] font-bold rounded-xs cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditPcModal(m)}
                                  className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                                  title="Editar movimiento"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePcId(m.id)}
                                  className="p-1.5 text-[#6F6860] hover:text-red-700 hover:bg-red-50 rounded-xs cursor-pointer"
                                  title="Eliminar movimiento"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Retiros de Efectivo desde Módulo Venta (referencia en vivo con confirmación) */}
            {cashWithdrawals.length > 0 && (
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE5DC] pb-2.5">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C]">
                      Planilla de Retiros de Caja y Entregas (Módulo Venta)
                    </h4>
                    <p className="text-[11px] text-[#6F6860]">
                      Seguimiento de retiros apartados en caja, entregas a administración y confirmación de recepción ({cashWithdrawals.filter((w) => branchMatches(w.local, pcBranchFilter)).length} registro(s)).
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#18231C]">
                    Total registrado:{' '}
                    {formatARS(
                      cashWithdrawals
                        .filter((w) => branchMatches(w.local, pcBranchFilter))
                        .reduce((acc, w) => acc + (Number(w.amount) || 0), 0)
                    )}
                  </span>
                </div>

                <div className="overflow-x-auto max-h-60 border border-[#DCD4C9] rounded-xs">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase text-[#18231C] sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Fecha Retiro</th>
                        <th className="py-2 px-3">Local</th>
                        <th className="py-2 px-3">Entregado a</th>
                        <th className="py-2 px-3">Motivo</th>
                        <th className="py-2 px-3 text-right">Monto</th>
                        <th className="py-2 px-3">Confirmación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {cashWithdrawals
                        .filter((w) => branchMatches(w.local, pcBranchFilter))
                        .slice(0, 20)
                        .map((w) => {
                          const isConfirmed =
                            w.status === 'confirmado' ||
                            Boolean(w.confirmedBy || w.confirmedAtIso || w.signatureDataUrl);
                          const isDelivered =
                            !isConfirmed && (w.status === 'entregado' || Boolean(w.deliveredTo));
                          return (
                            <tr key={w.id} className="hover:bg-[#FAF8F5]/70">
                              <td className="py-2 px-3 font-mono whitespace-nowrap">
                                {w.fecha} · {w.hora}
                              </td>
                              <td className="py-2 px-3 font-bold text-[#18231C] whitespace-nowrap">{w.local}</td>
                              <td className="py-2 px-3 font-semibold text-[#18231C]">
                                {w.deliveredTo || (isConfirmed ? w.responsible : 'Pendiente en local')}
                                {w.deliveredFecha && (
                                  <span className="block text-[10px] font-mono text-[#6F6860]">
                                    Entregado: {w.deliveredFecha} {w.deliveredHora || ''}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-[#4A453F]">{w.concept}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-[#18231C] whitespace-nowrap">
                                {formatARS(w.amount)}
                              </td>
                              <td className="py-2 px-3 text-[11px]">
                                {isConfirmed ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xs font-bold">
                                    Confirmado por {w.confirmedBy || w.deliveredTo || w.responsible}
                                  </span>
                                ) : isDelivered ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-xs font-bold">
                                    Esperando confirmación
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold text-[#6F6860]">
                                    En local
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
          </div>
        </div>
      </div>

      {/* Modal Alertas y Notificaciones de Vencimiento */}
      {showNotifModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#FDB813]" />
                <div>
                  <h4 className="font-bold text-sm uppercase tracking-wider">
                    Centro de Alertas y Vencimientos Financieros
                  </h4>
                  <span className="text-[11px] text-[#DCD4C9] block">
                    Facturas vencidas o por vencer, cheques y pedidos aprobados sin monto
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNotifModal(false)}
                className="text-white/70 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-2.5 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between text-xs">
              <span className="font-bold text-[#18231C]">
                {financialAlerts.length} alerta(s) activa(s) · {unreadAlertsCount} sin leer
              </span>
              {unreadAlertsCount > 0 && (
                <button
                  type="button"
                  onClick={markAllAlertsRead}
                  className="text-[11px] font-bold text-[#18231C] hover:underline cursor-pointer"
                >
                  Marcar todas como leídas
                </button>
              )}
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5">
              {financialAlerts.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#6F6860] space-y-1">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="font-bold text-[#18231C]">Todo al día</p>
                  <p>No hay facturas ni cheques vencidos o por vencer en los próximos días.</p>
                </div>
              ) : (
                financialAlerts.map((alert) => {
                  const isRead = readNotifIds.includes(alert.id);
                  return (
                    <div
                      key={alert.id}
                      className={`p-3 border rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        isRead
                          ? 'bg-white border-[#ECE5DC] opacity-75'
                          : alert.severity === 'high'
                            ? 'bg-rose-50/70 border-rose-300'
                            : 'bg-amber-50/70 border-amber-300'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            alert.severity === 'high' ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        />
                        <div>
                          <div className="text-xs font-bold text-[#18231C]">{alert.title}</div>
                          <div className="text-[11px] text-[#4A453F] mt-0.5">{alert.detail}</div>
                          <div className="text-xs font-mono font-bold tabular-nums text-[#18231C] mt-1">
                            {alert.kind === 'missing_order_amount'
                              ? 'Monto pendiente de carga ($ 0)'
                              : `Monto: ${formatARS(alert.amount)}`}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {alert.invoiceRef && (
                          <button
                            type="button"
                            onClick={() => {
                              markAlertAsRead(alert.id);
                              setShowNotifModal(false);
                              setActiveTab('invoices');
                              openPayInvoiceModal(alert.invoiceRef!);
                            }}
                            className="px-2.5 py-1.5 bg-[#18231C] hover:bg-black text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                          >
                            Pagar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            markAlertAsRead(alert.id);
                            setShowNotifModal(false);
                            if (alert.targetTab === 'dashboard' && onOpenDashboards) {
                              onOpenDashboards('costos');
                            } else {
                              setActiveTab(alert.targetTab === 'dashboard' ? 'costs' : alert.targetTab);
                            }
                          }}
                          className="px-2.5 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                        >
                          {alert.kind === 'missing_order_amount' ? 'Ver en Dashboard' : 'Ir al listado'}
                        </button>
                        {!isRead && (
                          <button
                            type="button"
                            onClick={() => markAlertAsRead(alert.id)}
                            className="px-2 py-1.5 text-[10px] font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                          >
                            Leída
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Cargar / Editar Factura de Costos o Gastos */}
      {showInvoiceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#FDB813]" />
                <h4 className="font-bold text-sm uppercase tracking-wider">
                  {editingInvoice
                    ? `Editar ${editingInvoice.invoiceType} #${editingInvoice.invoiceNumber}`
                    : 'Cargar Factura / Comprobante con Vencimiento'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowInvoiceModal(false)}
                className="text-white/70 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveInvoice} className="p-5 space-y-3.5 text-xs overflow-y-auto">
              {/* BANNER REFERENCIA PRE-CARGA AFIP/ARCA */}
              {selectedSupplierAfipInvoice && !editingInvoice && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider bg-[#18231C] text-[#FDB813] px-2 py-0.5 rounded-xs">
                        Pre-carga ARCA / AFIP
                      </span>
                      <span className="font-mono font-bold text-[#18231C]">
                        {selectedSupplierAfipInvoice.comprobante}
                      </span>
                      <span className="text-[11px] text-[#6F6860]">
                        · Fecha {selectedSupplierAfipInvoice.fechaDisplay}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#18231C] font-medium flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                      <span>Neto: <strong>{formatARS(selectedSupplierAfipInvoice.netoGravadoTotal)}</strong></span>
                      <span>IVA: <strong>{formatARS(selectedSupplierAfipInvoice.totalIva)}</strong></span>
                      <span>Total AFIP: <strong>{formatARS(selectedSupplierAfipInvoice.impTotal)}</strong></span>
                    </div>
                    <p className="text-[10px] text-amber-800">
                      Al guardar esta factura saldrá automáticamente de la lista de pendientes.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSupplierAfipId('')}
                    className="text-[10px] font-bold uppercase text-amber-800 hover:text-[#18231C] underline self-start sm:self-center cursor-pointer shrink-0"
                  >
                    Desvincular
                  </button>
                </div>
              )}

              {/* ESCÁNER IA DE FACTURA (PDF O FOTO) */}
              <div className="p-3.5 bg-[#f4f7f5] border border-[#c7d9cc] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-lg bg-[#18231C] text-[#FDB813] shrink-0">
                    {isScanningInvoice ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <div className="font-black text-[#18231C] text-xs">
                      Escanear Factura con IA (PDF o Foto)
                    </div>
                    <p className="text-[11px] text-[#556158]">
                      Subí el PDF o foto y completamos solos proveedor, CUIT, número, fechas, importe y artículos.
                    </p>
                  </div>
                </div>
                <label
                  className={`px-3.5 py-2 rounded-lg text-[11px] font-black uppercase tracking-wider cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors ${
                    isScanningInvoice
                      ? 'bg-[#6F6860] text-white pointer-events-none'
                      : 'bg-[#18231C] hover:bg-black text-[#FDB813]'
                  }`}
                >
                  {isScanningInvoice ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Leyendo...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Subir y Escanear</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    disabled={isScanningInvoice}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleScanInvoiceFile(f);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {scanFeedback && (
                <div
                  className={`p-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-2 border ${
                    scanFeedback.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {scanFeedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{scanFeedback.text}</span>
                </div>
              )}

              {duplicateInvoiceMatch && (
                <div className="p-3 rounded-lg bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-snug">
                      <span className="font-black uppercase">Factura posiblemente duplicada:</span>{' '}
                      ya existe{' '}
                      <strong>
                        {duplicateInvoiceMatch.invoiceType} #{duplicateInvoiceMatch.invoiceNumber}
                      </strong>{' '}
                      de <strong>{duplicateInvoiceMatch.supplierOrEntity}</strong> (fecha{' '}
                      {duplicateInvoiceMatch.issueDate} · {formatARS(duplicateInvoiceMatch.amount)} ·{' '}
                      estado {duplicateInvoiceMatch.status}).
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowDuplicateInvoiceOverride}
                      onChange={(e) => setAllowDuplicateInvoiceOverride(e.target.checked)}
                    />
                    <span>Confirmo que NO es duplicada y quiero guardarla igual</span>
                  </label>
                </div>
              )}

              {/* SELECTOR CLARO DE TIPO DE OPERACIÓN (3 MODOS) */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1.5">
                  ¿Qué tipo de factura estás cargando?
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'compra_mercaderia' as ExpenseInvoiceRole,
                        label: 'Compra Mercadería',
                        sub: 'Registra productos del envío',
                        icon: Package,
                      },
                      {
                        id: 'transporte_flete' as ExpenseInvoiceRole,
                        label: 'Transporte / Flete',
                        sub: 'Se vincula a una compra',
                        icon: Truck,
                      },
                      {
                        id: 'gasto_servicio' as ExpenseInvoiceRole,
                        label: 'Gasto / Servicio',
                        sub: 'Luz, alquiler, impuestos',
                        icon: Receipt,
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = invRole === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => applyInvoiceRolePreset(opt.id)}
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[#18231C] text-white border-[#18231C]'
                            : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:border-[#18231C]/50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-[11px]">
                          <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#FDB813]' : 'text-[#B9522F]'}`} />
                          <span>{opt.label}</span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${active ? 'text-white/75' : 'text-[#6F6860]'}`}>
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Tipo Comprobante *</label>
                  <select
                    value={invType}
                    onChange={(e) => setInvType(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] font-bold outline-none cursor-pointer"
                  >
                    {INVOICE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">N° Factura / Referencia *</label>
                  <input
                    type="text"
                    required
                    value={invNumber}
                    onChange={(e) => setInvNumber(e.target.value)}
                    placeholder="Ej: 0003-00451289"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none focus:border-[#18231C]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Monto Total (ARS) *</label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={invAmount}
                    onChange={(e) => setInvAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono tabular-nums outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860]">
                      Proveedor / Ente Emisor *
                    </label>
                    {invAppliedProfileName && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        Parámetros aplicados ({invAppliedProfileName})
                      </span>
                    )}
                  </div>
                  <SupplierDirectorySelector
                    value={invSupplier}
                    required
                    onChange={(nextName) => {
                      setInvSupplier(nextName);
                      const matched = directorySuppliers.find(
                        (s) => s.name.toLowerCase() === nextName.trim().toLowerCase()
                      );
                      if (matched?.cuitOrDni && !invCuit.trim()) {
                        setInvCuit(matched.cuitOrDni);
                      }
                      if (nextName.trim().length >= 3) {
                        applySupplierProfileToInvoiceForm(nextName, matched?.cuitOrDni || invCuit);
                      }
                    }}
                    onSelectSupplier={(sup) => {
                      setInvSupplier(sup.supplierName);
                      if (sup.cuit) {
                        setInvCuit(sup.cuit);
                      }
                      applySupplierProfileToInvoiceForm(sup.supplierName, sup.cuit);
                      if (
                        invDirectDraft.costNature === 'directo' &&
                        invDirectDraft.scope === 'proveedor' &&
                        !invDirectDraft.supplierName.trim()
                      ) {
                        setInvDirectDraft((prev) => ({
                          ...prev,
                          supplierName: sup.supplierName,
                        }));
                      }
                    }}
                    prefill={{
                      cuit: invCuit,
                      branch:
                        invBranch && invBranch !== 'Administración Central'
                          ? invBranch
                          : undefined,
                    }}
                    actorName={activeOperatorName}
                    branchOptions={branchOptions}
                    placeholder="Elegí un proveedor o escribí el nombre..."
                    onCreatedNotice={showToast}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">CUIT (opcional)</label>
                  <input
                    type="text"
                    value={invCuit}
                    onChange={(e) => setInvCuit(e.target.value)}
                    placeholder="30-00000000-0"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Rubro / Categoría *</label>
                  <select
                    value={invCategory}
                    onChange={(e) => handleInvoiceCategoryChange(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                  >
                    {costCategories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {fixUtf8Encoding(cat.name)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Tipo de Costo *</label>
                  <select
                    value={invCostType}
                    onChange={(e) => setInvCostType(e.target.value as ExpenseType)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white font-bold outline-none cursor-pointer"
                  >
                    <option value="Fijo">Costo Fijo</option>
                    <option value="Variable">Costo Variable</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Sucursal *</label>
                  <select
                    value={invBranch}
                    onChange={(e) => setInvBranch(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                  >
                    {branchOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value="Administración Central">Administración Central</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Cuenta Contable</label>
                  <select
                    value={invAccountCode}
                    onChange={(e) => setInvAccountCode(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                  >
                    {mergedAccountingChart.map((acc) => (
                      <option key={acc.code} value={acc.code}>
                        {acc.code} · {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* SECCIÓN ESPECIAL: COMPRA DE MERCADERÍA -> PRODUCTOS RECIBIDOS EN ESTA FACTURA */}
              {invRole === 'compra_mercaderia' && (
                <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-lg space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-black uppercase text-[#18231C] flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-[#B9522F]" />
                        Productos incluidos en esta factura de compra
                      </div>
                      <p className="text-[10px] text-[#6F6860]">
                        Cargalos acá (o escaneá el PDF arriba) para que después los fletes de transporte se repartan SOLO entre estos artículos.
                      </p>
                    </div>
                    <span className="text-[11px] font-black text-[#18231C] bg-white border border-[#DCD4C9] px-2 py-1 rounded">
                      {invPurchasedItems.reduce((a, p) => a + (Number(p.units) || 0), 0)} u. totales
                    </span>
                  </div>

                  {/* Buscador rápido en lista de precios */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={invPurchasedSearch}
                      onChange={(e) => setInvPurchasedSearch(e.target.value)}
                      placeholder="Buscar producto por código o nombre para agregar a esta factura..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                    />
                  </div>
                  {invPurchasedSearch.trim().length >= 2 && (
                    <div className="max-h-36 overflow-y-auto bg-white border border-[#DCD4C9] rounded-xs divide-y divide-[#ECE5DC]">
                      {priceListItems
                        .filter((p) => {
                          const q = invPurchasedSearch.toLowerCase();
                          return (
                            (p.code || '').toLowerCase().includes(q) ||
                            (p.name || '').toLowerCase().includes(q)
                          );
                        })
                        .slice(0, 10)
                        .map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setInvPurchasedItems((prev) => {
                                if (prev.some((x) => x.priceItemId === item.id)) return prev;
                                return [
                                  ...prev,
                                  {
                                    priceItemId: item.id,
                                    code: item.code,
                                    name: item.name,
                                    units: 10,
                                  },
                                ];
                              });
                              setInvPurchasedSearch('');
                            }}
                            className="w-full px-3 py-1.5 text-left hover:bg-[#FAF8F5] flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="truncate font-semibold text-[#18231C]">
                              <span className="font-mono text-[#B9522F] mr-1.5">{item.code}</span>
                              {item.name}
                            </span>
                            <span className="text-[10px] font-bold text-[#18231C] shrink-0">+ Agregar</span>
                          </button>
                        ))}
                    </div>
                  )}

                  {invPurchasedItems.length > 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {invPurchasedItems.map((item, idx) => (
                        <div
                          key={`${item.priceItemId}-${idx}`}
                          className="flex items-center justify-between gap-2 bg-white border border-[#DCD4C9] px-2.5 py-1.5 rounded-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-mono text-[10px] font-bold text-[#B9522F] mr-1.5">
                              {item.code}
                            </span>
                            <span className="text-[11px] font-semibold text-[#18231C] truncate">
                              {item.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <label className="text-[10px] text-[#6F6860]">Unid.</label>
                            <input
                              type="number"
                              min={1}
                              value={item.units}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setInvPurchasedItems((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, units: val } : x))
                                );
                              }}
                              className="w-16 px-2 py-1 text-xs font-mono font-bold text-right border border-[#DCD4C9] rounded-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setInvPurchasedItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-[#6F6860] hover:text-rose-700"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SECCIÓN ESPECIAL: TRANSPORTE / FLETE -> VINCULAR A FACTURA DE COMPRA */}
              {invRole === 'transporte_flete' && (
                <div className="p-3.5 bg-[#fdf5ef] border border-[#ecc9b2] rounded-lg space-y-3">
                  <div className="flex items-start gap-2">
                    <Link2 className="w-4 h-4 text-[#B9522F] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-[11px] font-black uppercase text-[#8f3a18]">
                        Vincular flete a una Factura de Compra
                      </div>
                      <p className="text-[11px] text-[#7a4b35]">
                        El costo de este transporte se prorrateará <strong>únicamente</strong> entre los productos que venían en la factura de compra elegida.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#8f3a18] mb-1">
                      Factura de Compra Relacionada
                    </label>
                    <select
                      value={invLinkedPurchaseId}
                      onChange={(e) => setInvLinkedPurchaseId(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold bg-white border border-[#e3b99f] rounded-xs outline-none"
                    >
                      <option value="">— Seleccionar factura de compra (o usar imputación manual abajo) —</option>
                      {purchaseInvoicesForFreightLink.map((pInv) => (
                        <option key={pInv.id} value={pInv.id}>
                          {formatPurchaseInvoiceLabel(pInv)} ({pInv.issueDate})
                          {!(pInv.purchasedItems && pInv.purchasedItems.length > 0)
                            ? ' [Sin productos cargados aún]'
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {invLinkedPurchaseId && (() => {
                    const selectedPurchase = invoices.find((i) => i.id === invLinkedPurchaseId);
                    const preview = selectedPurchase
                      ? buildFreightAllocationFromPurchaseInvoice({
                          freightAmount: Number(invAmount) || 0,
                          freightSupplierOrConcept: invSupplier || 'Transporte',
                          purchaseInvoice: selectedPurchase,
                          excludeVat21: invFreightExcludeVat21,
                        })
                      : null;

                    return (
                      <div className="space-y-2">
                        <label className="flex items-center gap-2 text-[11px] font-semibold text-[#18231C] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={invFreightExcludeVat21}
                            onChange={(e) => setInvFreightExcludeVat21(e.target.checked)}
                            className="accent-[#B9522F]"
                          />
                          <span>Descontar 21% IVA del flete al prorratear al costo unitario (Factura A)</span>
                        </label>

                        {preview?.ok && preview.allocation ? (
                          <div className="p-2.5 bg-white border border-[#ecc9b2] rounded-xs space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-[#18231C]">
                                Impacto exacto en {preview.allocation.products?.length || 0} producto(s) · {preview.allocation.totalUnits} u.
                              </span>
                              <span className="font-mono font-black text-[#B9522F]">
                                + $ {Number(preview.allocation.unitCost || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })} / unidad
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {(preview.allocation.products || []).slice(0, 8).map((p, idx) => (
                                <span
                                  key={`${p.priceItemId}-${idx}`}
                                  className="px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded text-[10px] text-[#18231C]"
                                >
                                  <strong>{p.code}</strong> ({p.units} u.)
                                </span>
                              ))}
                              {(preview.allocation.products || []).length > 8 && (
                                <span className="text-[10px] text-[#6F6860] self-center">
                                  +{(preview.allocation.products || []).length - 8} más
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xs text-[11px] text-amber-800 font-semibold">
                            {preview?.error || 'Esa factura de compra todavía no tiene productos cargados.'}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Solo mostrar imputación directa manual si NO vinculó una factura de compra */}
                  {!invLinkedPurchaseId && (
                    <DirectCostAllocationPanel
                      draft={invDirectDraft}
                      onChange={setInvDirectDraft}
                      amount={Number(invAmount) || 0}
                      priceItems={priceListItems}
                      pricingConfig={pricingConfig}
                      extraSuppliers={directorySuppliers.map((s) => s.name)}
                      compact={true}
                      idPrefix="invoice-direct"
                    />
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha de Emisión *</label>
                  <input
                    type="date"
                    required
                    value={invIssueDate}
                    onChange={(e) => setInvIssueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha de Vencimiento *</label>
                  <input
                    type="date"
                    required
                    value={invDueDate}
                    onChange={(e) => setInvDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Notificar días antes</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={invNotifyDays}
                    onChange={(e) => setInvNotifyDays(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono tabular-nums outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Estado *</label>
                  <select
                    value={invStatus}
                    onChange={(e) => setInvStatus(e.target.value as ExpenseInvoiceStatus)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-bold outline-none cursor-pointer"
                  >
                    <option value="pendiente">Pendiente de pago</option>
                    <option value="pagada">Pagada</option>
                    <option value="anulada">Anulada</option>
                  </select>
                </div>

                {invStatus === 'pagada' && (
                  <>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha de Pago</label>
                      <input
                        type="date"
                        value={invPaidDate}
                        onChange={(e) => setInvPaidDate(e.target.value)}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Medio de Pago</label>
                      <select
                        value={invPaymentMethod}
                        onChange={(e) => setInvPaymentMethod(e.target.value)}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              {/* Attachment upload */}
              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <Paperclip className="w-4 h-4 text-[#6F6860]" />
                  <div>
                    <div className="font-bold text-[#18231C]">
                      {invAttachmentName ? `Adjunto: ${invAttachmentName}` : 'Adjuntar archivo de respaldo (PDF o imagen, máx 850 KB)'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {invAttachmentUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvAttachmentUrl('');
                        setInvAttachmentName('');
                      }}
                      className="px-2 py-1 text-[10px] font-bold text-rose-700 hover:underline cursor-pointer"
                    >
                      Quitar
                    </button>
                  )}
                  <label className="px-3 py-1.5 bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{invAttachmentUrl ? 'Cambiar archivo' : 'Adjuntar'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handleInvoiceAttachmentChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Automation toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <label className="flex items-center gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invSyncExpense}
                    onChange={(e) => setInvSyncExpense(e.target.checked)}
                    className="accent-[#18231C]"
                  />
                  <span className="text-[11px] font-semibold text-[#18231C]">
                    Sincronizar en Costos
                  </span>
                </label>
                <label className="flex items-center gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invSyncCalendar}
                    onChange={(e) => setInvSyncCalendar(e.target.checked)}
                    className="accent-[#18231C]"
                  />
                  <span className="text-[11px] font-semibold text-[#18231C]">
                    Agendar vencimiento
                  </span>
                </label>
                <label className="flex items-center gap-2 p-2.5 bg-[#f4f7f5] border border-[#c7d9cc] rounded-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invSaveAsSupplierProfile}
                    onChange={(e) => setInvSaveAsSupplierProfile(e.target.checked)}
                    className="accent-[#18231C]"
                  />
                  <span className="text-[11px] font-bold text-[#18231C]">
                    Guardar parámetros de proveedor
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Observaciones</label>
                <textarea
                  rows={2}
                  value={invNotes}
                  onChange={(e) => setInvNotes(e.target.value)}
                  placeholder="CBU de pago, número de cliente de servicio, detalle de ítems..."
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none resize-none focus:border-[#18231C]"
                />
              </div>

              <div className="pt-3 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingInvoice}
                  className="px-4 py-2 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  {isSavingInvoice ? 'Guardando...' : editingInvoice ? 'Guardar Cambios' : 'Registrar Factura'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Registrar Pago de Factura (Soporta Pago Total o Parcial) */}
      {payInvoiceTarget && (() => {
        const paySnap = computeInvoiceBalance(payInvoiceTarget, todayIso);
        const enteredAmount = Math.max(0, Number(payAmount) || 0);
        const willBePartial = enteredAmount > 0 && enteredAmount < paySnap.remainingBalance - 0.01;
        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-md w-full overflow-hidden shadow-2xl">
              <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#FDB813]" />
                  <h4 className="font-bold text-sm uppercase tracking-wider">
                    Registrar Pago (Total o Parcial)
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setPayInvoiceTarget(null)}
                  className="text-white/70 hover:text-white cursor-pointer p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmPayInvoice} className="p-5 space-y-3.5 text-xs">
                <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1">
                  <div className="font-bold text-[#18231C]">
                    {fixUtf8Encoding(payInvoiceTarget.supplierOrEntity)} · {payInvoiceTarget.invoiceType} #{payInvoiceTarget.invoiceNumber}
                  </div>
                  <div className="text-[11px] text-[#6F6860]">
                    Sucursal: {fixUtf8Encoding(payInvoiceTarget.branch)} · Vto: {payInvoiceTarget.dueDate}
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-[#ECE5DC] mt-1.5">
                    <div>
                      <span className="block text-[10px] text-[#6F6860] uppercase">Total</span>
                      <span className="font-mono font-bold text-[#18231C]">{formatARS(payInvoiceTarget.amount)}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-[#6F6860] uppercase">Ya pagado</span>
                      <span className="font-mono font-bold text-emerald-700">{formatARS(paySnap.paidAmount)}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-[#B9522F] uppercase">Saldo</span>
                      <span className="font-mono font-black text-[#B9522F]">{formatARS(paySnap.remainingBalance)}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860]">
                      Importe a Pagar Ahora (ARS) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(paySnap.remainingBalance))}
                      className="text-[10px] font-bold text-[#18231C] underline cursor-pointer"
                    >
                      Completar saldo total
                    </button>
                  </div>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono text-sm font-black tabular-nums outline-none focus:border-[#18231C]"
                  />
                  {willBePartial && (
                    <div className="text-[11px] text-amber-800 font-semibold mt-1">
                      Se registrará como <strong>pago parcial</strong>. Quedará un saldo pendiente de{' '}
                      {formatARS(Math.max(0, paySnap.remainingBalance - enteredAmount))}.
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha de Pago *</label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Medio de Pago *</label>
                    <select
                      value={payMethod}
                      onChange={(e) => {
                        const next = e.target.value;
                        setPayMethod(next);
                        if (next === 'Caja Chica') setPayDeductPettyCash(true);
                      }}
                      className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Referencia / Nota de pago (opcional)
                  </label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Ej: Transf. Banco Nación #4821 / Entrega a cuenta"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none"
                  />
                </div>

                <label className="flex items-center gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={payDeductPettyCash}
                    onChange={(e) => setPayDeductPettyCash(e.target.checked)}
                    className="accent-[#18231C]"
                  />
                  <span className="text-[11px] font-semibold text-[#18231C]">
                    Descontar automáticamente de Caja Chica ({fixUtf8Encoding(payInvoiceTarget.branch)})
                  </span>
                </label>

                {!payInvoiceTarget.linkedExpenseId && (
                  <label className="flex items-center gap-2 p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={payRegisterExpense}
                      onChange={(e) => setPayRegisterExpense(e.target.checked)}
                      className="accent-[#18231C]"
                    />
                    <span className="text-[11px] font-semibold text-[#18231C]">
                      Impactar también como gasto en Costos y Ventas
                    </span>
                  </label>
                )}

                <div className="pt-3 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPayInvoiceTarget(null)}
                    className="px-4 py-2 border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isPayingInvoice}
                    className="px-4 py-2 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase rounded-xs cursor-pointer"
                  >
                    {isPayingInvoice ? 'Procesando...' : willBePartial ? 'Registrar Pago Parcial' : 'Confirmar Pago'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Modal Carga Masiva Excel (Facturas No-Mercadería) */}
      <BulkInvoicesExcelModal
        isOpen={showBulkExcelModal}
        onClose={() => setShowBulkExcelModal(false)}
        profiles={supplierProfiles}
        existingInvoices={invoices}
        defaultBranch={defaultBranch}
        operatorName={activeOperatorName}
        onImportInvoices={handleBulkImportInvoices}
      />

      {/* Modal Pre-carga ARCA / AFIP — Mis Comprobantes Recibidos (Proveedores) */}
      <SalesAfipPendingModal
        mode="recibidos"
        isOpen={showSupplierAfipModal}
        onClose={() => setShowSupplierAfipModal(false)}
        existingInvoices={supplierAfipInvoices}
        loadedComprobanteKeys={loadedSupplierAfipKeys}
        actorName={activeOperatorName}
        onSaveInvoices={async (nextList) => {
          setSupplierAfipInvoices(nextList);
          await saveSupplierPendingAfipInvoices(nextList);
          showToast(`Pre-carga de proveedores actualizada (${nextList.length} pendiente${nextList.length === 1 ? '' : 's'})`);
        }}
        onSelectInvoice={(inv) => {
          setShowSupplierAfipModal(false);
          openNewInvoiceFromAfipPending(inv);
        }}
      />

      {/* Modal Generador de Gastos Fijos del Mes */}
      <MonthlyFixedBillsModal
        isOpen={showMonthlyFixedModal}
        onClose={() => setShowMonthlyFixedModal(false)}
        profiles={supplierProfiles}
        existingInvoices={invoices}
        branches={branchOptions}
        defaultBranch={defaultBranch}
        operatorName={activeOperatorName}
        onGenerateInvoices={handleBulkImportInvoices}
      />

      {/* Modal Previsualizar Adjunto de Factura */}
      {previewInvoice && previewInvoice.attachmentUrl && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-3xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-5 py-3.5 flex items-center justify-between text-white">
              <div className="text-xs font-bold uppercase tracking-wider truncate">
                {previewInvoice.invoiceType} #{previewInvoice.invoiceNumber} · {previewInvoice.supplierOrEntity}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewInvoice.attachmentUrl}
                  download={previewInvoice.attachmentName || `factura-${previewInvoice.invoiceNumber}`}
                  className="px-2.5 py-1 bg-[#FDB813] text-[#18231C] text-[10px] font-bold uppercase rounded-xs"
                >
                  Descargar
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewInvoice(null)}
                  className="text-white/70 hover:text-white cursor-pointer p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 bg-[#FAF8F5] flex-1 overflow-auto flex items-center justify-center">
              {previewInvoice.attachmentUrl.startsWith('data:application/pdf') ? (
                <iframe
                  src={previewInvoice.attachmentUrl}
                  title="Comprobante PDF"
                  className="w-full h-[70vh] border border-[#DCD4C9] bg-white"
                />
              ) : (
                <img
                  src={previewInvoice.attachmentUrl}
                  alt={previewInvoice.attachmentName || 'Comprobante'}
                  className="max-w-full max-h-[70vh] object-contain border border-[#DCD4C9]"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Crear / Editar Cheque */}
      {showCheckModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#FDB813]" />
                <h4 className="font-bold text-sm uppercase tracking-wider">
                  {editingCheck ? `Editar Cheque #${editingCheck.checkNumber}` : 'Registrar Cheque Emitido / Recibido'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckModal(false)}
                className="text-white/70 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCheck} className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Tipo *</label>
                  <select
                    value={chkDirection}
                    onChange={(e) => {
                      const next = e.target.value as FinancialCheckDirection;
                      setChkDirection(next);
                      if (!editingCheck) {
                        setChkStatus(next === 'emitido' ? 'pendiente_debito' : 'en_cartera');
                      }
                    }}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] font-bold outline-none cursor-pointer"
                  >
                    <option value="recibido">Cheque Recibido (Cliente)</option>
                    <option value="emitido">Cheque Emitido (Pago propio)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Modalidad *</label>
                  <select
                    value={chkMode}
                    onChange={(e) => setChkMode(e.target.value as FinancialCheckMode)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] font-semibold outline-none cursor-pointer"
                  >
                    <option value="comun">Común</option>
                    <option value="diferido">Pago Diferido</option>
                    <option value="echeq">E-Cheq</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">N° Cheque *</label>
                  <input
                    type="text"
                    required
                    value={chkNumber}
                    onChange={(e) => setChkNumber(e.target.value)}
                    placeholder="Ej: 45890123"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none focus:border-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Banco *</label>
                  <input
                    type="text"
                    required
                    value={chkBank}
                    onChange={(e) => setChkBank(e.target.value)}
                    placeholder="Ej: Banco Galicia / Nación"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Monto (ARS) *</label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={chkAmount}
                    onChange={(e) => setChkAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono tabular-nums outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha Emisión *</label>
                  <input
                    type="date"
                    required
                    value={chkIssueDate}
                    onChange={(e) => setChkIssueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha Vencimiento / Cobro *</label>
                  <input
                    type="date"
                    required
                    value={chkDueDate}
                    onChange={(e) => setChkDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    {chkDirection === 'recibido' ? 'Librador / Empresa Cliente *' : 'Beneficiario / Proveedor *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={chkPartyName}
                    onChange={(e) => setChkPartyName(e.target.value)}
                    placeholder="Razón social o nombre completo"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">CUIT / DNI (opcional)</label>
                  <input
                    type="text"
                    value={chkCuit}
                    onChange={(e) => setChkCuit(e.target.value)}
                    placeholder="30-00000000-0"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Sucursal / Caja *</label>
                  <select
                    value={chkBranch}
                    onChange={(e) => setChkBranch(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                  >
                    {branchOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value="Administración Central">Administración Central</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Estado Actual *</label>
                  <select
                    value={chkStatus}
                    onChange={(e) => setChkStatus(e.target.value as FinancialCheckStatus)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                  >
                    {Object.entries(CHECK_STATUS_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Observaciones</label>
                <textarea
                  rows={2}
                  value={chkNotes}
                  onChange={(e) => setChkNotes(e.target.value)}
                  placeholder="Pedido vinculado, orden de compra, cuenta de depósito..."
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none resize-none focus:border-[#18231C]"
                />
              </div>

              <div className="pt-3 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCheckModal(false)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingCheck}
                  className="px-4 py-2 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  {isSavingCheck ? 'Guardando...' : editingCheck ? 'Guardar Cambios' : 'Registrar Cheque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Movimiento Caja Chica */}
      {showPcModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-[#FDB813]" />
                <h4 className="font-bold text-sm uppercase tracking-wider">
                  {editingPc ? 'Editar Movimiento de Caja Chica' : 'Nuevo Movimiento de Caja Chica'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowPcModal(false)}
                className="text-white/70 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePc} className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Local / Sucursal *</label>
                  <select
                    value={pcBranch}
                    onChange={(e) => setPcBranch(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] font-bold outline-none cursor-pointer"
                  >
                    {branchOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Tipo *</label>
                  <select
                    value={pcType}
                    onChange={(e) => setPcType(e.target.value as PettyCashMovementType)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] font-bold outline-none cursor-pointer"
                  >
                    <option value="egreso">Egreso / Gasto de Caja</option>
                    <option value="ingreso">Ingreso / Reposición de Fondo</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={pcDate}
                    onChange={(e) => setPcDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Monto (ARS) *</label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={pcAmount}
                    onChange={(e) => setPcAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono tabular-nums outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Rubro *</label>
                  <select
                    value={pcCategory}
                    onChange={(e) => setPcCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-semibold outline-none cursor-pointer"
                  >
                    {PETTY_CASH_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">N° Comprobante (opcional)</label>
                  <input
                    type="text"
                    value={pcReceipt}
                    onChange={(e) => setPcReceipt(e.target.value)}
                    placeholder="Ej: FC-00124"
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white font-mono outline-none focus:border-[#18231C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Concepto / Detalle *</label>
                <input
                  type="text"
                  required
                  value={pcConcept}
                  onChange={(e) => setPcConcept(e.target.value)}
                  placeholder="Ej: Compra de café y vasos para salón / Reposición semanal"
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Responsable *</label>
                <input
                  type="text"
                  required
                  value={pcResponsible}
                  onChange={(e) => setPcResponsible(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Notas adicionales</label>
                <textarea
                  rows={2}
                  value={pcNotes}
                  onChange={(e) => setPcNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none resize-none focus:border-[#18231C]"
                />
              </div>

              <div className="pt-3 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPcModal(false)}
                  className="px-4 py-2 border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingPc}
                  className="px-4 py-2 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white text-xs font-bold uppercase rounded-xs cursor-pointer"
                >
                  {isSavingPc ? 'Guardando...' : editingPc ? 'Guardar Cambios' : 'Registrar Movimiento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
