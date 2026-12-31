import React, { useState, useEffect, useRef } from 'react';
import { 
  UserSession, 
  ThemeConfig, 
  CRMOrder, 
  CRMOrderStatus, 
  LeadVisit, 
  SupplierOrder, 
  SizingCampaign, 
  EmployeeSizeEntry,
  Seller,
  EmployeeAccount,
  ObservationHistoryEntry,
  Product,
  CRMOrderShortageItem,
  CategoryHierarchyItem,
  InternalChatThread,
  CRMTask,
  PriceListItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  QuoteExpectedPaymentMethod,
} from '../../types';
import { 
  subscribeToCRMOrders, 
  saveCRMOrder, 
  deleteCRMOrder,
  subscribeToLeadVisits,
  saveLeadVisit,
  subscribeToSupplierOrders,
  saveSupplierOrder,
  subscribeToSizingCampaigns,
  saveSizingCampaign,
  subscribeToEmployeeSizeEntries,
  saveEmployeeSizeEntry,
  subscribeToKanbanColumns,
  DEFAULT_COMPANY_COLUMNS,
  DEFAULT_VISIT_COLUMNS,
  DEFAULT_TASK_COLUMNS,
  KanbanColumnConfig,
  getNextCorrelativeOrderNumber,
  getNextStructuredTrackingCode,
  ensureOrdersHaveStructuredTrackingCodes,
  isValidStructuredTrackingCode,
  upsertObservationReminderCalendarEvent,
  recordAuditLog,
  subscribeToReadNotifications,
  saveReadNotifications,
  saveCRMOrderShortage,
  deleteCRMOrderShortage,
  subscribeToCRMTasks,
  subscribeToCRMOrderShortages,
  getChatParticipantKey,
} from '../../services/firebase';
import { isColorDark } from '../../context/ThemeContext';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import { formatDateTime } from '../../utils/dateUtils';
import { filterVisibleTasksForUser } from '../../utils/taskVisibility';
import {
  getCrmAllowedTabs,
  hasCRMAccess,
  isCustomRestrictedAdmin,
} from '../../utils/permissions';
import { HistoryFolderBrowser } from './HistoryFolderBrowser';
import { buildDateBranchHistoryFolders, REJECTED_HISTORY_FOLDER_KEY } from '../../utils/historyFolders';
import {
  EditableZone,
  QuickTaskSidebarButton,
  useVisualEditor,
} from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';
import { EditableSidebarNavGroup, SidebarNavItemConfig } from '../shared/EditableSidebarNav';
import { ActionDropdownMenu } from '../shared/ActionDropdownMenu';
import { 
  LayoutDashboard, 
  Filter, 
  Plus, 
  Search, 
  X, 
  Save, 
  ChevronDown, 
  AlertTriangle, 
  Clock, 
  Building2, 
  User, 
  Bell, 
  Truck, 
  Shirt, 
  CheckCircle2, 
  MessageCircle, 
  Calendar,
  Layers,
  Phone,
  ArrowRight,
  ShieldCheck,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  CheckSquare,
  MapPin,
  ExternalLink,
  Eye,
  Edit3,
  MessageSquarePlus,
  PackageX,
  Menu,
  ChevronRight,
  ChevronLeft,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Lock,
  Archive,
  RotateCcw,
  BarChart3,
  CreditCard,
  SlidersHorizontal,
  Ban,
} from 'lucide-react';
import { exportOrdersToExcel, importOrdersFromExcel } from '../../utils/kanbanExcelUtils';
import {
  normalizeCRMOrder,
  normalizeLeadVisit,
  normalizeSupplierOrder,
  normalizeClientApprovalStatus,
} from '../../utils/crmNormalizers';
import { PamperoLogo } from '../PamperoLogo';
import { CRMNotificationsModal, CRMNotificationItem } from './CRMNotificationsModal';
import { CRMOverviewTab } from './CRMOverviewTab';
import { CRMVisitsTab } from './CRMVisitsTab';
import { CRMTasksTab } from './CRMTasksTab';
import { CRMCalendarTab } from './CRMCalendarTab';
import { CRMSupplierOrdersTab } from './CRMSupplierOrdersTab';
import { CRMObservationsModal } from './CRMObservationsModal';
import { CRMRejectReasonModal } from './CRMRejectReasonModal';
import {
  applyOrderRejectionState,
  clearOrderRejectionState,
  getOrderRejectionReason,
  isOrderActiveOnBoard,
  isOrderInHistory,
  isOrderRejected,
  matchesRejectionFilter,
  RejectionFilterMode,
} from '../../utils/crmRejection';
import { CRMOrderShortagesModal } from './CRMOrderShortagesModal';
import { CompanyQuoteRevisionCard } from './CompanyQuoteRevisionCard';
import { CompanyDirectorySelector } from '../shared/CompanyDirectorySelector';
import { CompactFilterBar, ActiveFilterChip } from './CompactFilterBar';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { branchMatches, formatCompactBranchLabel } from '../../utils/rrhhBranches';
import { shouldGrantHeadquartersCrmScope } from '../../utils/headquartersHelpers';
import { findLinkedQuoteForOrder } from '../../utils/quoteRevisionEngine';
import {
  getOrderAllTags,
  matchesOrderFilters,
  OrderBlockFilter,
  OrderDelayFilter,
  OrderQuoteFilter,
} from '../../utils/crmFilterHelpers';
import {
  savePriceQuote,
  subscribeToPriceListItems,
  subscribeToPriceQuotes,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import {
  EXPECTED_PAYMENT_METHOD_OPTIONS,
  formatExpectedPaymentSummary,
  getExpectedPaymentOption,
  mapExpectedPaymentToCrmPaymentMethod,
  normalizeExpectedPaymentMethod,
} from '../../utils/paymentMethodHelpers';
import { DEFAULT_PRICING_MODULE_CONFIG } from '../../utils/pricingEngine';
import {
  DashboardHubSectionKey,
  hasDashboardsAccess,
} from '../../utils/permissions';
import {
  useIndividualCollaborators,
  useBranchOperatorIdleTimeoutSeconds,
  isBranchAccountSession,
  ensureBranchOperatorSession,
  requestBranchOperatorUnlock,
  resolveActorDisplayName,
} from '../../utils/staffHelpers';
import {
  buildSyncedSellerFilterOptions,
  sellerMatchesFilter,
} from '../../utils/teamAccountsRules';
import { formatOperatorIdleTimeoutLabel } from '../../utils/branchOperatorTimeout';
import {
  AdminManagementNotifMode,
  isArrivedAtBranchColumn,
  isCompletedOrderColumn,
} from '../../utils/hubNotifications';

interface CRMTabErrorBoundaryProps {
  tabKey: string;
  onRetry?: () => void;
  children: React.ReactNode;
}

interface CRMTabErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class CRMTabErrorBoundary extends React.Component<
  CRMTabErrorBoundaryProps,
  CRMTabErrorBoundaryState
> {
  declare props: CRMTabErrorBoundaryProps;
  declare state: CRMTabErrorBoundaryState;
  declare setState: (
    next: Partial<CRMTabErrorBoundaryState> | ((prev: CRMTabErrorBoundaryState) => Partial<CRMTabErrorBoundaryState>)
  ) => void;

  constructor(props: CRMTabErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: any): CRMTabErrorBoundaryState {
    return { hasError: true, errorMsg: error?.message || String(error) || 'Error inesperado en la pestaña.' };
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, errorMsg: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 bg-white border-2 border-red-300 rounded-xs shadow-sm text-center space-y-3 max-w-xl mx-auto my-8">
          <AlertTriangle className="w-8 h-8 text-red-600 mx-auto" />
          <h3 className="font-bold text-sm uppercase text-[#18231C]">
            Se detectó un problema al mostrar esta sección
          </h3>
          <p className="text-xs text-[#6F6860] break-words">{this.state.errorMsg}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, errorMsg: '' });
              if (this.props.onRetry) this.props.onRetry();
            }}
            className="px-4 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
          >
            Reintentar cargar pestaña
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface DynamicBoardColumn {
  id: string;
  label: string;
  color: string;
  bgColor: string;
}

export interface BoardFieldConfig {
  showOrderNumber: boolean;
  showSeller: boolean;
  showBranch: boolean;
  showEstimatedUnits: boolean;
  showEstimatedAmount: boolean;
  showObservations: boolean;
  showDeliveryDate: boolean;
  showEmbroideryNotes: boolean;
}

export type CRMTabKey = 'overview' | 'visits' | 'board' | 'tasks' | 'calendar' | 'suppliers';

interface CRMViewProps {
  userSession: UserSession | null;
  onClose: () => void;
  theme: ThemeConfig;
  products?: Product[];
  categories?: CategoryHierarchyItem[];
  unreadChatThreads?: InternalChatThread[];
  onOpenChat?: (threadId?: string) => void;
  onOpenAuth?: () => void;
  initialTab?: CRMTabKey;
  activeTab?: CRMTabKey;
  onTabChange?: (tab: CRMTabKey) => void;
  onOpenDashboards?: (section?: DashboardHubSectionKey) => void;
}

const STATUS_COLUMNS: { id: CRMOrderStatus; label: string; color: string; bgColor: string }[] = [
  { id: 'cotizacion', label: 'Cotización Recibida', color: '#FDB813', bgColor: '#FFF8E1' },
  { id: 'sena_50', label: 'Aprobado / Seña 50%', color: '#F97316', bgColor: '#FFF7ED' },
  { id: 'produccion', label: 'En Bordados / Taller', color: '#8B5CF6', bgColor: '#F5F3FF' },
  { id: 'listo', label: 'Listo para Retirar', color: '#10B981', bgColor: '#ECFDF5' },
  { id: 'entregado', label: 'Entregado / Cerrado', color: '#3B82F6', bgColor: '#EFF6FF' },
];

export const CRMView: React.FC<CRMViewProps> = ({
  userSession,
  onClose,
  theme,
  products,
  categories,
  unreadChatThreads = [],
  onOpenChat,
  onOpenAuth,
  initialTab,
  activeTab: activeTabProp,
  onTabChange: onTabChangeProp,
  onOpenDashboards,
}) => {
  const [orders, setOrders] = useState<CRMOrder[]>([]);
  const [visits, setVisits] = useState<LeadVisit[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrder[]>([]);
  const [tasks, setTasks] = useState<CRMTask[]>([]);
  const [visitsSubView, setVisitsSubView] = useState<'active' | 'history'>('active');
  const [tasksSubView, setTasksSubView] = useState<'active' | 'history'>('active');
  const [suppliersSubView, setSuppliersSubView] = useState<'shortages' | 'orders'>('shortages');
  const { getElementOverride } = useVisualEditor();
  const [allShortages, setAllShortages] = useState<CRMOrderShortageItem[]>([]);
  const [sizingCampaigns, setSizingCampaigns] = useState<SizingCampaign[]>([]);
  const [employeeSizes, setEmployeeSizes] = useState<EmployeeSizeEntry[]>([]);

  // Dynamic Kanban Columns for Visitas, Seguimiento Empresas & Tareas
  const [visitColumns, setVisitColumns] = useState<KanbanColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_kanban_visits_cols');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(sanitizeObjectEncoding);
      }
    } catch {}
    return DEFAULT_VISIT_COLUMNS;
  });
  const [taskColumns, setTaskColumns] = useState<KanbanColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_kanban_tasks_cols');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(sanitizeObjectEncoding);
      }
    } catch {}
    return DEFAULT_TASK_COLUMNS;
  });
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_kanban_company_cols');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(sanitizeObjectEncoding);
      }
    } catch {}
    return DEFAULT_COMPANY_COLUMNS;
  });

  useEffect(() => {
    const unsub = subscribeToKanbanColumns((data) => {
      if (Array.isArray(data.visits) && data.visits.length > 0) {
        setVisitColumns(data.visits);
      }
      if (Array.isArray(data.companies) && data.companies.length > 0) {
        setCompanyColumns(data.companies);
      }
      if (Array.isArray(data.tasks) && data.tasks.length > 0) {
        setTaskColumns(data.tasks);
      }
    });
    return () => unsub();
  }, []);

  const {
    collaborators: individualCollaborators,
    employees: allStaffEmployees,
    staffAccounts,
    registeredUsers,
    activeOperator,
    remainingSeconds,
    lockOperatorNow,
  } = useIndividualCollaborators({ trackCountdown: true });
  const idleTimeoutSeconds = useBranchOperatorIdleTimeoutSeconds();
  const activeStaffUser = resolveActorDisplayName(userSession, activeOperator, allStaffEmployees);

  // RBAC Access Control: Check if logged in staff has CRM permissions (Firestore first, localStorage fallback)
  const currentEmployee: EmployeeAccount | null = React.useMemo(() => {
    if (userSession?.role !== 'employee') return null;
    const emailLow = String(userSession.email || '').toLowerCase().trim();
    if (Array.isArray(allStaffEmployees) && allStaffEmployees.length > 0) {
      const fromFs = allStaffEmployees.find(
        (e) =>
          (userSession.id && e.id === userSession.id) ||
          (emailLow && String(e.email || '').toLowerCase().trim() === emailLow)
      );
      if (fromFs) return fromFs;
    }
    try {
      const saved = localStorage.getItem('pampero_employees');
      if (saved) {
        const list = JSON.parse(saved);
        return list.find((e: any) =>
          (emailLow && String(e.email || '').toLowerCase().trim() === emailLow) || e.id === userSession.id
        ) || null;
      }
    } catch {}
    return null;
  }, [userSession?.id, userSession?.email, userSession?.role, allStaffEmployees]);

  const isStaff = userSession?.role === 'admin' || userSession?.role === 'employee';
  const hasCrmPermission = hasCRMAccess(userSession);
  const canAccess = Boolean(isStaff && hasCrmPermission);

  const {
    branches: configuredBranches,
    branchNames: configuredBranchNames,
    resolveBranch: resolveConfiguredBranch,
  } = useConfiguredBranches();

  const isCurrentBranchAccount = isBranchAccountSession(userSession, allStaffEmployees);

  const rawAssignedBranch = String(
    (userSession as any)?.branch ||
      currentEmployee?.branch ||
      (isCurrentBranchAccount ? currentEmployee?.name || userSession?.name || '' : '')
  ).trim();
  const isAllBranchesUser =
    !rawAssignedBranch ||
    [
      'todas',
      'todos',
      'all',
      'rotativo',
      'sin local fijo',
      'administracion central',
      'administración central',
      'gran mendoza',
    ].includes(
      rawAssignedBranch
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    );
  const assignedBranch = isAllBranchesUser ? '' : resolveConfiguredBranch(rawAssignedBranch, false);
  const effectiveSellerRole = (userSession as any)?.sellerRole || currentEmployee?.sellerRole;

  // La sucursal designada como Casa Central (por defecto Ciudad de Mendoza) ve TODOS los Seguimientos, Visitas y Calendario
  const isHeadquartersUser = React.useMemo(
    () =>
      userSession?.role !== 'admin' &&
      shouldGrantHeadquartersCrmScope({
        userSession,
        employeeRecord: currentEmployee,
        assignedBranch,
        branches: configuredBranches,
      }),
    [userSession, currentEmployee, assignedBranch, configuredBranches]
  );

  // Visibilidad de Gestión: 'admin', 'encargado' o usuario de Casa Central ven tablero completo;
  // las cuentas de sucursal NO Casa Central (Maipú, Luján) quedan estrictamente bloqueadas a su sucursal.
  const crmScope: 'all' | 'branch_only' | 'own_only' =
    userSession?.role === 'admin' ||
    (!isCurrentBranchAccount && effectiveSellerRole === 'encargado') ||
    isHeadquartersUser ||
    (!isCurrentBranchAccount &&
      isAllBranchesUser &&
      ((userSession as any)?.crmScope === 'all' || currentEmployee?.crmScope === 'all' || isAllBranchesUser))
      ? 'all'
      : isCurrentBranchAccount
        ? 'branch_only'
        : ((userSession as any)?.crmScope === 'own_only' || currentEmployee?.crmScope === 'own_only'
            ? 'own_only'
            : 'branch_only');

  const assignedSellerName =
    (userSession as any)?.sellerName || currentEmployee?.sellerName || userSession?.clientData?.fullName || '';

  // Lista sincronizada de vendedores activos a partir de cuentas personales reales
  const sellersList: Seller[] = React.useMemo(
    () =>
      staffAccounts.map((acc) => ({
        id: acc.id,
        name: acc.name,
        email: acc.email || undefined,
        branch: acc.branch || '',
        active: true,
        role: acc.sellerRole || (acc.role === 'admin' ? 'admin' : 'vendedor'),
      })),
    [staffAccounts]
  );

  // Detectar si el usuario activo es Administrador, Encargado General o Encargado del Local
  const isManager = React.useMemo(() => {
    if (userSession?.role === 'admin') return true;
    if (effectiveSellerRole === 'local' || effectiveSellerRole === 'encargado') return true;

    const emailLow = (userSession?.email || '').toLowerCase();
    const nameLow = (assignedSellerName || '').toLowerCase();
    const matchedSeller: any = sellersList.find(
      (s: any) =>
        (emailLow && s.email?.toLowerCase() === emailLow) ||
        (nameLow && s.name?.toLowerCase() === nameLow)
    );
    if (matchedSeller?.role === 'local' || matchedSeller?.role === 'encargado' || matchedSeller?.role === 'admin') return true;

    const regMatch = registeredUsers.find(
      (u) => emailLow && (u.email || '').toLowerCase() === emailLow
    );
    if (regMatch?.sellerRole === 'local' || regMatch?.sellerRole === 'encargado' || regMatch?.role === 'admin') return true;

    return false;
  }, [userSession, effectiveSellerRole, assignedSellerName, sellersList, registeredUsers]);

  // Allowed CRM tabs based on Admin or Employee Permissions
  const crmTabsStr = currentEmployee?.crmTabs?.join(',') || '';
  const sessionCrmTabsStr = userSession?.crmTabs?.join(',') || '';
  const crmTasksConfigured = Boolean(currentEmployee?.crmTasksConfigured);
  const crmCalendarConfigured = Boolean(currentEmployee?.crmCalendarConfigured);
  const isRestrictedAdmin = isCustomRestrictedAdmin(userSession);
  const allowedCrmTabs: CRMTabKey[] = React.useMemo(() => {
    if (userSession?.role === 'admin') {
      if (!isRestrictedAdmin) {
        return ['overview', 'visits', 'board', 'tasks', 'calendar', 'suppliers'];
      }
      const adminTabs = getCrmAllowedTabs(userSession);
      return (adminTabs.length > 0 ? ['overview', ...adminTabs] : ['overview']) as CRMTabKey[];
    }
    if (currentEmployee?.crmTabs && Array.isArray(currentEmployee.crmTabs) && currentEmployee.crmTabs.length > 0) {
      const nextTabs: string[] = currentEmployee.crmTabs.filter((t) => t !== 'costs');
      if (!crmTasksConfigured && !nextTabs.includes('tasks')) {
        nextTabs.push('tasks');
      }
      if (!crmCalendarConfigured && !nextTabs.includes('calendar')) {
        nextTabs.push('calendar');
      }
      const withOverview = nextTabs.includes('overview') ? nextTabs : ['overview', ...nextTabs];
      return withOverview as CRMTabKey[];
    }
    return ['overview', 'visits', 'board', 'tasks', 'calendar', 'suppliers'];
  }, [userSession, isRestrictedAdmin, sessionCrmTabsStr, crmTabsStr, crmTasksConfigured, crmCalendarConfigured]);

  const canControlTasks = Boolean(
    (userSession?.role === 'admin' && !isRestrictedAdmin) ||
    (userSession?.role === 'admin' && isRestrictedAdmin && Boolean(userSession?.canControlTasks)) ||
    (userSession?.role !== 'admin' && (isManager || userSession?.canControlTasks || currentEmployee?.canControlTasks))
  );

  const [internalActiveTab, setInternalActiveTab] = useState<CRMTabKey>(initialTab || 'overview');
  const activeTab = activeTabProp ?? internalActiveTab;
  const setActiveTab = React.useCallback(
    (tab: CRMTabKey) => {
      setInternalActiveTab(tab);
      onTabChangeProp?.(tab);
    },
    [onTabChangeProp]
  );
  const [colSortDir, setColSortDir] = useState<Record<string, 'desc' | 'asc'>>({});
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const boardBodyScrollRef = React.useRef<HTMLDivElement>(null);
  const boardTopScrollRef = React.useRef<HTMLDivElement>(null);
  const isSyncingBoardScrollRef = React.useRef(false);
  const [boardScrollContentWidth, setBoardScrollContentWidth] = useState(1400);

  useEffect(() => {
    if (activeTab !== 'board') return;
    const bodyEl = boardBodyScrollRef.current;
    if (!bodyEl) return;
    const syncWidth = () => {
      setBoardScrollContentWidth(Math.max(bodyEl.scrollWidth, 1100));
    };
    syncWidth();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncWidth) : null;
    ro?.observe(bodyEl);
    window.addEventListener('resize', syncWidth);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncWidth);
    };
  }, [activeTab, companyColumns.length, isDesktopSidebarCollapsed]);

  useEffect(() => {
    if (allowedCrmTabs.length > 0 && !allowedCrmTabs.includes(activeTab)) {
      setActiveTab(allowedCrmTabs[0]);
    }
  }, [allowedCrmTabs, activeTab]);

  const [sellerFilter, setSellerFilter] = useState(() => {
    if (crmScope === 'own_only' && assignedSellerName) return assignedSellerName;
    return 'todos';
  });

  // Promote visit that passes "Previo a cotización" directly into "Seguimiento empresas"
  const handlePromoteVisitToCompanyOrder = async (visit: LeadVisit) => {
    try {
      const auth = await ensureBranchOperatorSession(
        userSession,
        allStaffEmployees,
        'Validá tu contraseña de colaborador para pasar esta visita a Seguimiento de Pedidos.'
      );
      if (!auth.ok) return;

      const firstColId = companyColumns[0]?.id || 'cotizacion';
      const { number: orderNum } = await getNextCorrelativeOrderNumber();
      const visitRegDate = visit.createdAt ? new Date(visit.createdAt) : new Date();
      const trackingCode = isValidStructuredTrackingCode(visit.trackingCode)
        ? visit.trackingCode!
        : await getNextStructuredTrackingCode(
            'empresa',
            visit.branch || 'Maipú',
            !Number.isNaN(visitRegDate.getTime()) ? visitRegDate : new Date()
          );

      const nowIso = new Date().toISOString();
      const orderId = `PED-${orderNum}`;
      const lastVisitColId = visitColumns[visitColumns.length - 1]?.id || 'convertida';
      const updatedVisit: LeadVisit = sanitizeObjectEncoding({
        ...visit,
        trackingCode,
        status: 'cerrada',
        columnId: lastVisitColId,
        step: lastVisitColId,
        kanbanStep: lastVisitColId,
        archivedToHistory: true,
        archivedAt: visit.archivedAt || nowIso,
        restoredFromHistory: false,
        promotedOrderId: orderId,
        promotedAt: visit.promotedAt || nowIso,
        updatedAt: nowIso,
      });
      setVisits((prev) => [updatedVisit, ...prev.filter((v) => v.id !== visit.id)]);
      await saveLeadVisit(updatedVisit);

      const newOrder: CRMOrder = sanitizeObjectEncoding({
        id: orderId,
        date: nowIso,
        quoteId: trackingCode,
        orderNumber: trackingCode,
        trackingCode,
        originVisitId: visit.id,
        clientName: visit.companyName,
        clientType: 'empresa',
        clientPhone: visit.phone || '',
        clientEmail: visit.email || '',
        companyLocation: visit.companyLocation || undefined,
        locationUrl: visit.locationUrl || undefined,
        status: firstColId as CRMOrderStatus,
        columnId: firstColId,
        seller: visit.seller || 'Sin asignar',
        secondaryCollaborator:
          (isCurrentBranchAccount ? auth.operatorName : undefined) ||
          visit.secondaryCollaborator ||
          activeOperator ||
          undefined,
        registeredByBranchAccount:
          visit.registeredByBranchAccount || (isCurrentBranchAccount ? activeStaffUser : undefined),
        branch: visit.branch || 'Maipú',
        totalUnits: visit.estimatedUnits || 1,
        totalEstimated: 0,
        observations: `[Avanzado desde Visitas Comerciales] Contacto: ${visit.contactName || '-'} · Tel: ${visit.phone || '-'} · Ubicación: ${visit.companyLocation || '-'} · Objetivo: ${visit.objective || '-'} · Notas: ${visit.notes || '-'}`,
        observationDate: visit.observationDate,
        reminderDate: visit.reminderDate,
        reminderTime: visit.reminderTime,
        reminderNote: visit.reminderNote,
        observationHistory: visit.observationHistory,
        updatedAt: nowIso,
      });

      // Immediate local state update
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
      await saveCRMOrder(newOrder);
      setExcelNotice(`"${visit.companyName}" pasó a Seguimiento Empresas y quedó resguardada en Historial Visitas (sin borrarse).`);
      setTimeout(() => setExcelNotice(null), 5000);
      setActiveTab('board');
    } catch (err) {
      console.error('Error promoviendo visita a orden:', err);
    }
  };
  const [branchFilter, setBranchFilter] = useState(() => {
    if (crmScope !== 'all' && assignedBranch) return assignedBranch;
    return 'todos';
  });
  const didInitHqScopeRef = useRef(crmScope === 'all');
  useEffect(() => {
    if (crmScope === 'all') {
      if (!didInitHqScopeRef.current) {
        didInitHqScopeRef.current = true;
        if (isHeadquartersUser && assignedBranch && branchFilter === assignedBranch) {
          setBranchFilter('todos');
        }
      }
    } else {
      didInitHqScopeRef.current = false;
      if (assignedBranch && branchFilter !== assignedBranch) {
        setBranchFilter(assignedBranch);
      }
    }
  }, [crmScope, isHeadquartersUser, assignedBranch]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDelayedOnly, setFilterDelayedOnly] = useState(false);
  const [orderTagFilter, setOrderTagFilter] = useState('todos');
  const [orderDelayFilter, setOrderDelayFilter] = useState<OrderDelayFilter>('all');
  const [orderBlockFilter, setOrderBlockFilter] = useState<OrderBlockFilter>('all');
  const [orderStageFilter, setOrderStageFilter] = useState('todas');
  const [orderQuoteFilter, setOrderQuoteFilter] = useState<OrderQuoteFilter>('all');
  const [orderClientTypeFilter, setOrderClientTypeFilter] = useState('todos');
  const [orderRejectionFilter, setOrderRejectionFilter] = useState<RejectionFilterMode>('todos');
  const [rejectingOrder, setRejectingOrder] = useState<CRMOrder | null>(null);
  const [requestedOrderHistoryFolder, setRequestedOrderHistoryFolder] = useState<{
    key: string;
    nonce: number;
  } | null>(null);
  const [compactView, setCompactView] = useState(false);
  const [boardSubTab, setBoardSubTab] = useState<'active' | 'history'>('active');

  // Cotizaciones y lista de precios para actualizar cotización vinculada desde Ficha de Empresa
  const [priceQuotes, setPriceQuotes] = useState<PriceQuoteRecord[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(DEFAULT_PRICING_MODULE_CONFIG);

  useEffect(() => {
    const u1 = subscribeToPriceQuotes((list) => setPriceQuotes(Array.isArray(list) ? list : []));
    const u2 = subscribeToPriceListItems((list) => setPriceListItems(Array.isArray(list) ? list : []));
    const u3 = subscribeToPricingModuleConfig((cfg) => setPricingConfig(cfg));
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);
  const [showNewOrderModal, setShowNewOrderModal] = useState(false);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [adminNotifMode, setAdminNotifMode] = useState<AdminManagementNotifMode>(() => {
    try {
      const saved = localStorage.getItem('pampero_hub_admin_notif_mode');
      return saved === 'all' ? 'all' : 'smart';
    } catch {
      return 'smart';
    }
  });
  const isCrmAdminUser =
    userSession.role === 'admin' ||
    (userSession as { type?: string }).type === 'admin' ||
    userSession.sellerRole === 'admin';
  const handleToggleAdminNotifMode = () => {
    setAdminNotifMode((prev) => {
      const next: AdminManagementNotifMode = prev === 'smart' ? 'all' : 'smart';
      try {
        localStorage.setItem('pampero_hub_admin_notif_mode', next);
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [viewingOrder, setViewingOrder] = useState<CRMOrder | null>(null);
  const [quickPaidChecked, setQuickPaidChecked] = useState(false);
  const [quickAmountPaid, setQuickAmountPaid] = useState('');
  const [quickPaymentMethod, setQuickPaymentMethod] = useState('Transferencia');
  const [savingQuickPayment, setSavingQuickPayment] = useState(false);
  const [quickPaymentFeedback, setQuickPaymentFeedback] = useState<string | null>(null);
  const [showObsModal, setShowObsModal] = useState(false);

  useEffect(() => {
    if (!viewingOrder) {
      setQuickPaidChecked(false);
      setQuickAmountPaid('');
      setQuickPaymentMethod('Transferencia');
      setQuickPaymentFeedback(null);
      return;
    }
    const amt = Math.max(0, Number(viewingOrder.amountPaid) || 0);
    const isPaidInit = amt > 0 || viewingOrder.paymentStatus === 'parcial' || viewingOrder.paymentStatus === 'total';
    const linkedQ = findLinkedQuoteForOrder(viewingOrder, priceQuotes);
    const expectedMapped = mapExpectedPaymentToCrmPaymentMethod(
      viewingOrder.expectedPaymentMethod || linkedQ?.expectedPaymentMethod
    );
    setQuickPaidChecked(isPaidInit);
    setQuickAmountPaid(amt > 0 ? String(amt) : '');
    setQuickPaymentMethod(viewingOrder.paymentMethod || expectedMapped || 'Transferencia');
    setQuickPaymentFeedback(null);
  }, [viewingOrder?.id, viewingOrder?.amountPaid, viewingOrder?.paymentStatus, viewingOrder?.paymentMethod, viewingOrder?.expectedPaymentMethod]);
  const [showShortagesModal, setShowShortagesModal] = useState(false);
  const [selectedOrderForDetail, setSelectedOrderForDetail] = useState<CRMOrder | null>(null);
  const [excelNotice, setExcelNotice] = useState<string | null>(null);
  const [isExcelProcessing, setIsExcelProcessing] = useState(false);
  const fileInputOrdersRef = React.useRef<HTMLInputElement>(null);

  const catalogProducts = React.useMemo<Product[]>(() => {
    if (Array.isArray(products) && products.length > 0) return products;
    try {
      const raw = localStorage.getItem('pampero_catalog_products');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }, [products]);

  const knownSuppliers = React.useMemo<string[]>(() => {
    const set = new Set<string>(['Macata', 'Pampero Central', 'Calzado Confort']);
    supplierOrders.forEach((so) => {
      if (so.supplierName) set.add(so.supplierName);
    });
    orders.forEach((o) => {
      if (Array.isArray(o.shortages)) {
        o.shortages.forEach((s) => {
          if (s.supplier) set.add(s.supplier);
        });
      }
    });
    return Array.from(set);
  }, [supplierOrders, orders]);

  const notifUserKey = (userSession?.email || userSession?.id || 'admin').toLowerCase().trim();
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);

  useEffect(() => {
    const unsubReads = subscribeToReadNotifications(notifUserKey, (ids) => {
      setReadNotifIds(ids);
    });
    return () => unsubReads();
  }, [notifUserKey]);

  const handleExportOrders = () => {
    exportOrdersToExcel(filteredOrders.length > 0 ? filteredOrders : orders);
  };

  const handleImportOrders = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsExcelProcessing(true);
    try {
      const res = await importOrdersFromExcel(file, orders);
      setOrders(res.orders);
      setExcelNotice(`¡Excel sincronizado con éxito! Se actualizaron ${res.updatedCount} pedidos y se crearon ${res.newCount} en Cloud Firestore.`);
      setTimeout(() => setExcelNotice(null), 6000);
    } catch (err: any) {
      alert(`Error al importar Excel: ${err?.message || err}`);
    } finally {
      setIsExcelProcessing(false);
      if (fileInputOrdersRef.current) fileInputOrdersRef.current.value = '';
    }
  };

  const accent = theme?.accentColor || '#FDB813';

  // Real-time Firestore Subscriptions with clean encoding, normalization and equality guards
  useEffect(() => {
    const unsubOrders = subscribeToCRMOrders((fetched) => {
      const normalized = fetched.map((o, idx) => normalizeCRMOrder(o, idx));
      setOrders((prev) => {
        if (prev.length === normalized.length) {
          const hasDiff = normalized.some(
            (o, i) =>
              !prev[i] ||
              prev[i].id !== o.id ||
              prev[i].status !== o.status ||
              prev[i].columnId !== o.columnId ||
              prev[i].updatedAt !== o.updatedAt ||
              prev[i].clientApprovalStatus !== o.clientApprovalStatus ||
              prev[i].clientRejectionReason !== o.clientRejectionReason ||
              prev[i].quotePdfUrl !== o.quotePdfUrl ||
              prev[i].blockReason !== o.blockReason ||
              Boolean(prev[i].archivedToHistory) !== Boolean(o.archivedToHistory) ||
              prev[i].retiredAt !== o.retiredAt
          );
          if (!hasDiff) return prev;
        }
        return normalized;
      });
    });
    const unsubVisits = subscribeToLeadVisits((fetched) => {
      const normalized = fetched.map((v, idx) => normalizeLeadVisit(v, idx));
      setVisits((prev) => {
        if (prev.length === normalized.length) {
          const hasDiff = normalized.some(
            (v, i) =>
              !prev[i] ||
              prev[i].id !== v.id ||
              prev[i].status !== v.status ||
              prev[i].updatedAt !== v.updatedAt ||
              prev[i].phone !== v.phone ||
              Boolean(prev[i].archivedToHistory) !== Boolean(v.archivedToHistory) ||
              prev[i].promotedOrderId !== v.promotedOrderId
          );
          if (!hasDiff) return prev;
        }
        return normalized;
      });
    });
    const unsubSuppliers = subscribeToSupplierOrders((fetched) =>
      setSupplierOrders(fetched.map((o, idx) => normalizeSupplierOrder(o, idx)))
    );
    const unsubTasks = subscribeToCRMTasks((fetched) => setTasks(fetched.map(sanitizeObjectEncoding)));
    const unsubShortages = subscribeToCRMOrderShortages((fetched) => setAllShortages(fetched.map(sanitizeObjectEncoding)));
    const unsubCampaigns = subscribeToSizingCampaigns((fetched) => setSizingCampaigns(fetched.map(sanitizeObjectEncoding)));
    const unsubSizes = subscribeToEmployeeSizeEntries('all', (fetched) => setEmployeeSizes(fetched.map(sanitizeObjectEncoding)));

    return () => {
      unsubOrders();
      unsubVisits();
      unsubSuppliers();
      unsubTasks();
      unsubShortages();
      unsubCampaigns();
      unsubSizes();
    };
  }, []);

  // Asignar automáticamente código estructurado a fichas de Seguimiento Empresas sin código (ej. COT-VIS-*)
  // manteniendo intactos los códigos históricos (#1..#8)
  const backfilledOrderIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    const isLegacyNumber = (num?: string) => /^#\d{1,4}$/.test(String(num || '').trim());
    const missing = orders.filter(
      (o) =>
        o &&
        o.id &&
        !isValidStructuredTrackingCode(o.trackingCode) &&
        !isLegacyNumber(o.orderNumber) &&
        !backfilledOrderIdsRef.current.has(o.id)
    );
    if (missing.length === 0) return;
    missing.forEach((o) => backfilledOrderIdsRef.current.add(o.id));

    let cancelled = false;
    ensureOrdersHaveStructuredTrackingCodes(orders, visits)
      .then((enriched) => {
        if (cancelled) return;
        setOrders(enriched);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [orders, visits]);

  // Drag & Drop handlers
  const handleDragStart = (e: React.DragEvent, orderId: string) => {
    e.dataTransfer.setData('orderId', orderId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDrop = async (e: React.DragEvent, newStatus: CRMOrderStatus) => {
    e.preventDefault();
    setDragOverColumn(null);
    const orderId = e.dataTransfer.getData('orderId');
    if (!orderId) return;
    const order = orders.find((o) => o.id === orderId);
    if (order) {
      const currentOrderCol = (order as any).columnId || order.status;
      if (currentOrderCol !== newStatus) {
        const auth = await ensureBranchOperatorSession(
          userSession,
          allStaffEmployees,
          'Validá tu contraseña de colaborador para mover este pedido de columna.'
        );
        if (!auth.ok) return;

        const baseUpdated = sanitizeObjectEncoding({
          ...order,
          status: newStatus,
          columnId: newStatus,
          ...(isCurrentBranchAccount && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
          updatedAt: new Date().toISOString(),
        });
        const updated = applyAutoArchiveFlags(baseUpdated, newStatus);
        setOrders((prev) => [updated, ...prev.filter((o) => o.id !== orderId)]);
        try {
          await saveCRMOrder(updated);
          await archiveOriginVisitOnOrderAdvance(updated, newStatus);
          if (updated.archivedToHistory) {
            setExcelNotice(
              `Pedido ${updated.trackingCode || updated.orderNumber || updated.id} (${updated.clientName}) marcado como retirado y movido al Historial.`
            );
            setTimeout(() => setExcelNotice(null), 5000);
          }
          recordAuditLog({
            userName: (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser,
            module: 'CRM / Kanban',
            action: 'Mover Tarjeta',
            details: `Pedido #${order.orderNumber || order.id} (${order.clientName || 'Cliente'}) movido a etapa "${newStatus}"`,
            metadata: { orderId: order.id, previousStatus: currentOrderCol, newStatus }
          });
        } catch (err) {
          console.error('Error al actualizar estado en Drag & Drop:', err);
        }
      }
    }
  };

  const handleDragOver = (e: React.DragEvent, columnId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverColumn(columnId);
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  // Scoped Orders & Visits for Notifications matching active user RBAC
  const notifSettings = React.useMemo(() => {
    const defaults = {
      staleQuoteDays: 7,
      notifyNewQuotes: true,
      notifyStaleOrders: true,
      notifyBlockedOrders: true,
      notifyPendingVisits: true,
      notifyMissingOrderAmounts: true,
    };
    try {
      const saved = localStorage.getItem('pampero_notification_settings');
      if (saved) return { ...defaults, ...JSON.parse(saved) };
    } catch {}
    return defaults;
  }, []);

  const normalizeColKey = (val?: string): string =>
    (val || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const resolveOrderColumnId = React.useCallback(
    (ord: CRMOrder): string => {
      const raw = String((ord as any).columnId || ord.status || '').trim();
      const normRaw = normalizeColKey(raw);
      if (normRaw === 'cancelado') return 'cancelado';
      const matched = companyColumns.find(
        (c) => c.id === raw || normalizeColKey(c.id) === normRaw || normalizeColKey(c.label) === normRaw
      );
      return matched ? matched.id : (companyColumns[0]?.id || 'cotizacion');
    },
    [companyColumns]
  );

  const isDeliveredArchiveCol = React.useCallback(
    (colId: string): boolean => {
      const norm = normalizeColKey(colId);
      if (!norm || norm === 'cancelado') return false;
      if (
        norm === 'entregado' ||
        norm.includes('entregad') ||
        norm.includes('retirad') ||
        norm.includes('cerrad') ||
        norm.includes('finaliz')
      ) {
        return true;
      }
      const lastCol = companyColumns[companyColumns.length - 1];
      return Boolean(lastCol && companyColumns.length >= 4 && colId === lastCol.id);
    },
    [companyColumns]
  );

  const applyAutoArchiveFlags = React.useCallback(
    (ord: CRMOrder, targetColId: string): CRMOrder => {
      const now = new Date().toISOString();
      if (isDeliveredArchiveCol(targetColId)) {
        return sanitizeObjectEncoding({
          ...ord,
          archivedToHistory: true,
          archivedAt: ord.archivedAt || now,
          retiredAt: ord.retiredAt || now,
          updatedAt: now,
        });
      }
      if (ord.archivedToHistory) {
        return sanitizeObjectEncoding({
          ...ord,
          archivedToHistory: false,
          updatedAt: now,
        });
      }
      return ord;
    },
    [isDeliveredArchiveCol]
  );

  const archiveOriginVisitOnOrderAdvance = React.useCallback(
    async (ord: CRMOrder, targetColId: string) => {
      if (!targetColId || normalizeColKey(targetColId) === 'cancelado') return;
      const idx = companyColumns.findIndex((c) => c.id === targetColId);
      if (idx < 1) return; // Archivar visita cuando pasa a la 2da columna o superior de Seguimiento
      const match = visits.find(
        (v) =>
          v.id === ord.originVisitId ||
          (ord.trackingCode && v.trackingCode === ord.trackingCode) ||
          v.promotedOrderId === ord.id
      );
      if (!match || match.archivedToHistory || match.restoredFromHistory) return;
      const now = new Date().toISOString();
      const lastVisitColId = visitColumns[visitColumns.length - 1]?.id || 'convertida';
      const archivedVisit = sanitizeObjectEncoding({
        ...match,
        archivedToHistory: true,
        archivedAt: now,
        promotedOrderId: ord.id,
        promotedAt: match.promotedAt || now,
        status: 'cerrada' as const,
        columnId: lastVisitColId,
        step: lastVisitColId,
        kanbanStep: lastVisitColId,
        updatedAt: now,
      });
      setVisits((prev) => [archivedVisit, ...prev.filter((v) => v.id !== archivedVisit.id)]);
      try {
        await saveLeadVisit(archivedVisit);
      } catch (err) {
        console.error('Error archivando visita origen:', err);
      }
    },
    [companyColumns, visits, visitColumns]
  );

  const handleRestoreOrderFromHistory = async (ord: CRMOrder) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      allStaffEmployees,
      'Validá tu contraseña de colaborador para restaurar este pedido al Kanban activo.'
    );
    if (!auth.ok) return;

    const currentColId = resolveOrderColumnId(ord);
    const keepCol = !isDeliveredArchiveCol(currentColId) && currentColId ? currentColId : null;
    const targetCol = keepCol || companyColumns[Math.max(0, companyColumns.length - 2)]?.id || 'listo';
    const baseClean = isOrderRejected(ord) ? clearOrderRejectionState(ord) : ord;
    const restored: CRMOrder = sanitizeObjectEncoding({
      ...baseClean,
      archivedToHistory: false,
      status: targetCol as CRMOrderStatus,
      columnId: targetCol,
      ...(isCurrentBranchAccount && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
      updatedAt: new Date().toISOString(),
    });
    setOrders((prev) => [restored, ...prev.filter((o) => o.id !== restored.id)]);
    try {
      await saveCRMOrder(restored);
      setExcelNotice(`Pedido ${restored.trackingCode || restored.orderNumber || restored.id} restaurado al Kanban activo.`);
      setTimeout(() => setExcelNotice(null), 4000);
      setBoardSubTab('active');
    } catch (err) {
      console.error('Error restaurando pedido desde historial:', err);
    }
  };

  const handleRepeatOrderFromHistory = async (ord: CRMOrder) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      allStaffEmployees,
      'Validá tu contraseña de colaborador para crear un nuevo pedido para esta empresa.'
    );
    if (!auth.ok) return;

    const firstColId = companyColumns[0]?.id || 'cotizacion';
    const { number: orderNum } = await getNextCorrelativeOrderNumber();
    const targetBranch = resolveConfiguredBranch(ord.branch || assignedBranch || '', false);
    const targetClientType = ord.clientType || 'empresa';
    const trackingCode = await getNextStructuredTrackingCode(targetClientType, targetBranch);
    const orderId = `PED-${orderNum}`;
    const now = new Date().toISOString();
    const newOrder: CRMOrder = sanitizeObjectEncoding({
      id: orderId,
      date: now,
      quoteId: trackingCode,
      orderNumber: trackingCode,
      trackingCode,
      originVisitId: ord.originVisitId,
      clientName: ord.clientName,
      clientType: targetClientType,
      clientPhone: ord.clientPhone || '',
      clientEmail: ord.clientEmail || '',
      companyLocation: ord.companyLocation,
      locationUrl: ord.locationUrl,
      status: firstColId as CRMOrderStatus,
      columnId: firstColId,
      seller: ord.seller || assignedSellerName || 'Sin asignar',
      secondaryCollaborator:
        (isCurrentBranchAccount && auth.operatorName ? auth.operatorName : undefined) ||
        ord.secondaryCollaborator,
      registeredByBranchAccount: isCurrentBranchAccount ? activeStaffUser : undefined,
      branch: targetBranch,
      totalUnits: 0,
      totalEstimated: 0,
      observations: `[Re-contacto desde Historial · Ref. anterior: ${ord.trackingCode || ord.orderNumber || ord.id}]`,
      updatedAt: now,
    });

    setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
    try {
      await saveCRMOrder(newOrder);
      setBoardSubTab('active');
      setSelectedOrderForDetail(newOrder);
      setExcelNotice(`Nuevo pedido ${trackingCode} creado para ${fixUtf8Encoding(ord.clientName)}.`);
      setTimeout(() => setExcelNotice(null), 5000);
    } catch (err) {
      console.error('Error creando nuevo pedido desde historial:', err);
    }
  };

  const approvedStartIndex = React.useMemo(() => {
    const idx = companyColumns.findIndex((c) => {
      const idN = normalizeColKey(c.id);
      const lbN = normalizeColKey(c.label);
      return idN.includes('sena') || idN.includes('aprob') || lbN.includes('sena') || lbN.includes('aprob');
    });
    return idx >= 0 ? idx : Math.min(1, Math.max(0, companyColumns.length - 1));
  }, [companyColumns]);

  const scopedOrdersForNotif = React.useMemo(() => {
    return orders.filter((o) => {
      if (assignedBranch && effectiveSellerRole !== 'encargado' && !isHeadquartersUser && !branchMatches(o.branch, assignedBranch)) {
        return false;
      }
      if (crmScope === 'own_only' && assignedSellerName) {
        const target = assignedSellerName.toLowerCase();
        return (
          (o.seller || '').toLowerCase() === target ||
          (o.secondaryCollaborator || '').toLowerCase() === target
        );
      }
      return true;
    });
  }, [orders, crmScope, assignedBranch, effectiveSellerRole, isHeadquartersUser, assignedSellerName]);

  const scopedVisitsForNotif = React.useMemo(() => {
    return visits.filter((v) => {
      if (assignedBranch && effectiveSellerRole !== 'encargado' && !isHeadquartersUser && !branchMatches(v.branch, assignedBranch)) {
        return false;
      }
      if (crmScope === 'own_only' && assignedSellerName) {
        const target = assignedSellerName.toLowerCase();
        return (
          (v.seller || '').toLowerCase() === target ||
          (v.secondaryCollaborator || '').toLowerCase() === target
        );
      }
      return true;
    });
  }, [visits, crmScope, assignedBranch, effectiveSellerRole, isHeadquartersUser, assignedSellerName]);

  const delayedOrdersCount = React.useMemo(() => {
    if (!notifSettings.notifyStaleOrders) return 0;
    return scopedOrdersForNotif.filter((o) => {
      const colId = resolveOrderColumnId(o);
      if (o.archivedToHistory || isDeliveredArchiveCol(colId)) return false;
      const daysOld = Math.floor((Date.now() - new Date(o.date).getTime()) / (1000 * 60 * 60 * 24));
      const colNorm = normalizeColKey(colId);
      return daysOld >= notifSettings.staleQuoteDays && (colNorm === 'cotizacion' || colNorm === 'sena_50');
    }).length;
  }, [scopedOrdersForNotif, notifSettings, resolveOrderColumnId, isDeliveredArchiveCol]);

  const blockedOrdersCount = React.useMemo(() => {
    if (!notifSettings.notifyBlockedOrders) return 0;
    return scopedOrdersForNotif.filter((o) => Boolean(o.blockReason) && !o.archivedToHistory && !isDeliveredArchiveCol(resolveOrderColumnId(o))).length;
  }, [scopedOrdersForNotif, notifSettings, resolveOrderColumnId, isDeliveredArchiveCol]);

  const { crmNotifications, filteredOutRoutineCount } = React.useMemo(() => {
    const todayIso = new Date().toISOString().split('T')[0];
    const items: CRMNotificationItem[] = [];
    // Filtro inteligente anti-ruido activo para TODOS los roles (no solo Admin)
    const useSmartFilter = adminNotifMode === 'smart';
    let routineHidden = 0;
    const nowMs = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const criticalOrderIds = new Set<string>();

    // 0. Tareas devueltas / rechazadas a columna anterior o bloqueadas (MÁXIMA PRIORIDAD)
    const visibleTasksForNotif = filterVisibleTasksForUser(tasks, {
      userSession,
      assignedBranch: assignedBranch || '',
      assignedSellerName: assignedSellerName || userSession?.sellerName || userSession?.name,
      employees: allStaffEmployees,
      registeredUsers: [],
      branches: configuredBranches,
    });

    visibleTasksForNotif.forEach((t) => {
      if (t.archivedToHistory) return;
      const colNorm = normalizeColKey(t.columnId);
      if (colNorm.includes('complet') || colNorm.includes('finaliz') || colNorm.includes('hech') || colNorm === 'done') {
        return;
      }

      if (t.lastReturnedAt) {
        const retMs = new Date(t.lastReturnedAt).getTime();
        const ageDays = Number.isFinite(retMs) ? (nowMs - retMs) / DAY_MS : 0;
        if (ageDays <= 7) {
          const actor = fixUtf8Encoding(t.lastReturnedBy || 'Equipo');
          const fromLbl = fixUtf8Encoding(t.lastReturnedFromLabel || t.lastReturnedFromColumn || 'etapa anterior');
          const toLbl = fixUtf8Encoding(t.lastReturnedToLabel || t.lastReturnedToColumn || t.columnId);
          items.push({
            id: `task-returned-${t.id}-${t.lastReturnedAt}`,
            category: 'task_returned',
            title: `Tarea devuelta: ${fixUtf8Encoding(t.title)}`,
            subtitle: `${actor} la llevó de "${fromLbl}" a "${toLbl}"${
              t.lastReturnReason ? ` · Motivo: ${fixUtf8Encoding(t.lastReturnReason)}` : ''
            }`,
            meta: `${fixUtf8Encoding(t.branch || 'General')}${t.assignedTo ? ` · Resp: ${t.assignedTo}` : ''}`,
            badgeText: 'Tarea devuelta',
            badgeClass: 'bg-rose-100 border-rose-400 text-rose-950',
            taskId: t.id,
          });
        }
      }

      if (t.blockReason && String(t.blockReason).trim()) {
        items.push({
          id: `task-blocked-${t.id}-${String(t.blockReason).slice(0, 24)}`,
          category: 'task_blocked',
          title: `Tarea bloqueada: ${fixUtf8Encoding(t.title)}`,
          subtitle: `Bloqueado: ${fixUtf8Encoding(String(t.blockReason))}`,
          meta: `${fixUtf8Encoding(t.branch || 'General')}${t.assignedTo ? ` · Resp: ${t.assignedTo}` : ''}`,
          badgeText: 'Tarea bloqueada',
          badgeClass: 'bg-red-50 border-red-300 text-red-900',
          taskId: t.id,
        });
      }
    });

    // 1. Recordatorios de observaciones (Seguimiento Empresas)
    scopedOrdersForNotif
      .filter((o) => {
        const colId = resolveOrderColumnId(o);
        return (
          Boolean(o.reminderDate) &&
          (o.reminderDate || '') <= todayIso &&
          !o.archivedToHistory &&
          !isDeliveredArchiveCol(colId) &&
          colId !== 'cancelado'
        );
      })
      .forEach((o) => {
        const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
        items.push({
          id: `rem-ord-${o.id}-${o.reminderDate}`,
          category: 'reminder',
          title: `${fixUtf8Encoding(o.clientName)} (${code})`,
          subtitle: fixUtf8Encoding(o.reminderNote || o.observations || 'Recordatorio de seguimiento programado'),
          meta: `Aviso: ${o.reminderDate}${o.reminderTime ? ` ${o.reminderTime}hs` : ''} · ${o.seller || 'Sin asignar'}`,
          badgeText: 'Recordatorio',
          badgeClass: 'bg-amber-50 border-amber-300 text-amber-900',
          order: o,
        });
      });

    // 2. Recordatorios de observaciones (Visitas Comerciales)
    scopedVisitsForNotif
      .filter((v) => !v.archivedToHistory && Boolean(v.reminderDate) && (v.reminderDate || '') <= todayIso && v.status !== 'cerrada' && v.status !== 'cancelada')
      .forEach((v) => {
        items.push({
          id: `rem-vis-${v.id}-${v.reminderDate}`,
          category: 'reminder',
          title: `${fixUtf8Encoding(v.companyName)}${v.trackingCode ? ` (${v.trackingCode})` : ''}`,
          subtitle: fixUtf8Encoding(v.reminderNote || v.notes || 'Recordatorio de visita comercial'),
          meta: `Aviso: ${v.reminderDate}${v.reminderTime ? ` ${v.reminderTime}hs` : ''} · ${v.seller || 'Sin asignar'}`,
          badgeText: 'Recordatorio Visita',
          badgeClass: 'bg-purple-50 border-purple-300 text-purple-900',
          visit: v,
          whatsappPhone: v.phone,
          whatsappText: v.phone ? `Hola ${v.contactName || ''}, te escribimos de Pampero Mendoza.` : undefined,
        });
      });

    // 3. Pedidos Bloqueados
    if (notifSettings.notifyBlockedOrders) {
      scopedOrdersForNotif
        .filter((o) => Boolean(o.blockReason) && !o.archivedToHistory && !isDeliveredArchiveCol(resolveOrderColumnId(o)))
        .forEach((o) => {
          criticalOrderIds.add(o.id);
          const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
          items.push({
            id: `blocked-${o.id}-${String(o.blockReason).slice(0, 24)}`,
            category: 'blocked',
            title: `${fixUtf8Encoding(o.clientName)} (${code})`,
            subtitle: `Motivo de bloqueo: ${fixUtf8Encoding(String(o.blockReason))}`,
            meta: `Vendedor: ${o.seller || 'Sin asignar'} · Sucursal: ${o.branch || 'Mendoza'}`,
            badgeText: 'Bloqueado',
            badgeClass: 'bg-red-50 border-red-300 text-red-800',
            order: o,
          });
        });
    }

    // 3B. Hitos clave: Llegó al local (últimos 14 días) y Completados (solo modo 'all' o últimos 2 días)
    scopedOrdersForNotif.forEach((o) => {
      if (o.archivedToHistory) return;
      const colId = resolveOrderColumnId(o);
      if (colId === 'cancelado') return;
      const colLabel = fixUtf8Encoding(companyColumns.find((c) => c.id === colId)?.label || colId);
      const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
      const branchLabel = fixUtf8Encoding(resolveConfiguredBranch(o.branch, false));
      const refTs = new Date(o.updatedAt || o.date || 0).getTime();
      const ageDays = Number.isFinite(refTs) ? (nowMs - refTs) / DAY_MS : 99;

      if (isArrivedAtBranchColumn(colId, colLabel)) {
        if (useSmartFilter && ageDays > 14) {
          routineHidden += 1;
          return;
        }
        items.push({
          id: `arrived-branch-${o.id}-${colId}`,
          category: 'arrived_branch',
          title: `${fixUtf8Encoding(o.clientName)} (${code})`,
          subtitle: `Ya llegó a ${branchLabel} ("${colLabel}")`,
          meta: `${o.totalUnits || 0} prendas · Vendedor: ${o.seller || 'Sin asignar'}`,
          badgeText: 'En local',
          badgeClass: 'bg-teal-50 border-teal-300 text-teal-900',
          order: o,
        });
      } else if (isCompletedOrderColumn(colId, colLabel)) {
        if (ageDays <= 3) {
          if (useSmartFilter) {
            routineHidden += 1;
            return;
          }
          items.push({
            id: `completed-order-${o.id}-${colId}`,
            category: 'completed',
            title: `${fixUtf8Encoding(o.clientName)} (${code})`,
            subtitle: `Pedido completado en "${colLabel}"`,
            meta: `${branchLabel} · Vendedor: ${o.seller || 'Sin asignar'}`,
            badgeText: 'Completado',
            badgeClass: 'bg-emerald-50 border-emerald-300 text-emerald-900',
            order: o,
          });
        }
      }
    });

    // 4. Pedidos Demorados (no duplicar si ya salió bloqueado)
    if (notifSettings.notifyStaleOrders) {
      scopedOrdersForNotif
        .filter((o) => {
          if (criticalOrderIds.has(o.id)) return false;
          const colId = resolveOrderColumnId(o);
          if (o.archivedToHistory || isDeliveredArchiveCol(colId)) return false;
          const daysOld = Math.floor((nowMs - new Date(o.updatedAt || o.date).getTime()) / DAY_MS);
          return daysOld >= notifSettings.staleQuoteDays && colId !== 'cancelado';
        })
        .forEach((o) => {
          const daysOld = Math.floor((nowMs - new Date(o.updatedAt || o.date).getTime()) / DAY_MS);
          const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
          const colId = resolveOrderColumnId(o);
          const stageLabel = fixUtf8Encoding(companyColumns.find((c) => c.id === colId)?.label || (o.status === 'cotizacion' ? 'Cotización' : 'Seña 50%'));
          items.push({
            id: `delayed-${o.id}`,
            category: 'delayed',
            title: `${fixUtf8Encoding(o.clientName)} (${code})`,
            subtitle: `Lleva ${daysOld} días sin avanzar de "${stageLabel}"`,
            meta: `${o.totalUnits || 0} prendas · Vendedor: ${o.seller || 'Sin asignar'}`,
            badgeText: `${daysOld}d demora`,
            badgeClass: 'bg-amber-50 border-amber-300 text-amber-800',
            order: o,
            whatsappPhone: o.clientPhone,
            whatsappText: `Hola ${o.clientName}, te escribimos de Pampero Gran Mendoza por la cotización ${code}. ¿Pudiste revisarla?`,
          });
        });
    }

    // 5. Visitas pendientes de seguimiento (en modo smart se ocultan las de rutina sin recordatorio vencido)
    if (notifSettings.notifyPendingVisits) {
      scopedVisitsForNotif
        .filter((v) => !v.archivedToHistory && (v.status === 'programada' || v.status === 'presupuesto_enviado'))
        .forEach((v) => {
          if (useSmartFilter) {
            routineHidden += 1;
            return;
          }
          items.push({
            id: `visit-pending-${v.id}-${v.status}`,
            category: 'visit',
            title: `${fixUtf8Encoding(v.companyName)} (${fixUtf8Encoding(v.contactName || 'Contacto')})`,
            subtitle: fixUtf8Encoding(v.objective || v.nextStep || 'Seguimiento comercial pendiente'),
            meta: `Vendedor: ${v.seller || 'Sin asignar'} · Próx. paso: ${fixUtf8Encoding(v.nextStep || '-')}`,
            badgeText: v.status === 'presupuesto_enviado' ? 'Presupuesto enviado' : 'Visita programada',
            badgeClass: 'bg-blue-50 border-blue-200 text-blue-800',
            visit: v,
            whatsappPhone: v.phone,
            whatsappText: v.phone ? `Hola ${v.contactName || ''}, te escribimos de Pampero Mendoza.` : undefined,
          });
        });
    }

    // 6. Mensajes sin leer en Chat Interno
    const myParticipantKey = getChatParticipantKey(userSession);
    if (Array.isArray(unreadChatThreads) && unreadChatThreads.length > 0 && myParticipantKey) {
      unreadChatThreads.forEach((thread) => {
        const unread = Number(thread.unreadCounts?.[myParticipantKey] || (thread as any).unreadBy?.[myParticipantKey] || 0);
        if (unread <= 0) return;
        const otherParticipant = Array.isArray(thread.participants)
          ? thread.participants.find((p) => p.id !== myParticipantKey)
          : undefined;
        const otherKey = (thread.participantIds || []).find((id) => id !== myParticipantKey) || myParticipantKey;
        const legacyMeta = (thread as any).participantMeta?.[otherKey];
        const senderLabel = otherParticipant?.name || legacyMeta?.name || thread.lastSenderName || 'Contacto';
        const otherRole = otherParticipant?.role || legacyMeta?.role;
        const roleLabel =
          otherRole === 'admin'
            ? 'Administrador'
            : otherRole === 'employee'
              ? 'Colaborador'
              : 'Cliente';
        items.unshift({
          id: `chat-unread-${thread.id}-${thread.lastMessageAt || unread}`,
          category: 'chat',
          title: `Mensaje de ${senderLabel}`,
          subtitle: thread.lastMessageText || 'Nuevo mensaje en el chat interno.',
          meta: `${roleLabel} · ${unread} mensaje${unread === 1 ? '' : 's'} sin leer`,
          badgeText: `Chat (${unread})`,
          badgeClass: 'bg-blue-50 border-blue-300 text-blue-900',
          chatThreadId: thread.id,
        });
      });
    }

    // 6B. Respuestas del Cliente sobre Cotizaciones (Aprobadas últimos 7d o Rechazadas)
    scopedOrdersForNotif.forEach((o) => {
      if (o.archivedToHistory) return;
      const approval = normalizeClientApprovalStatus(o.clientApprovalStatus);
      const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
      if (approval === 'aprobada') {
        const appTs = new Date(o.clientApprovalDate || o.updatedAt || 0).getTime();
        const ageDays = Number.isFinite(appTs) ? (nowMs - appTs) / DAY_MS : 99;
        if (useSmartFilter && ageDays > 7) {
          routineHidden += 1;
          return;
        }
        items.unshift({
          id: `client-approved-${o.id}-${o.clientApprovalDate || o.updatedAt}`,
          category: 'new_quote',
          title: `${fixUtf8Encoding(o.clientName)} (${code})`,
          subtitle: `El cliente APROBÓ la cotización${o.clientApprovalDate ? ` el ${formatDateTime(o.clientApprovalDate)}` : ''}.`,
          meta: `Sucursal: ${fixUtf8Encoding(resolveConfiguredBranch(o.branch, false))} · Asesor: ${o.seller || 'Sin asignar'}`,
          badgeText: 'Cotiz. Aprobada',
          badgeClass: 'bg-emerald-50 border-emerald-400 text-emerald-900',
          order: o,
          whatsappPhone: o.clientPhone,
          whatsappText: `Hola ${o.clientName}, recibimos la confirmación de tu cotización ${code} en Pampero Gran Mendoza. ¡Avanzamos con tu pedido!`,
        });
      } else if (approval === 'rechazada') {
        items.unshift({
          id: `client-rejected-${o.id}-${o.clientRejectionDate || o.updatedAt}`,
          category: 'blocked',
          title: `${fixUtf8Encoding(o.clientName)} (${code})`,
          subtitle: `Cotización RECHAZADA por el cliente${o.clientRejectionReason ? `: "${fixUtf8Encoding(o.clientRejectionReason)}"` : '.'}`,
          meta: `Sucursal: ${fixUtf8Encoding(resolveConfiguredBranch(o.branch, false))} · Asesor: ${o.seller || 'Sin asignar'}`,
          badgeText: 'Cotiz. Rechazada',
          badgeClass: 'bg-rose-50 border-rose-300 text-rose-900',
          order: o,
          whatsappPhone: o.clientPhone,
          whatsappText: `Hola ${o.clientName}, vimos tus comentarios sobre la cotización ${code} en Pampero Gran Mendoza y queremos ajustarla a lo que necesitás.`,
        });
      }
    });

    // 7. Pedidos aprobados (desde Seña 50% inclusive en adelante) sin monto cargado ($ 0)
    if (notifSettings.notifyMissingOrderAmounts !== false) {
      scopedOrdersForNotif.forEach((o) => {
        if (o.archivedToHistory) return;
        const colId = resolveOrderColumnId(o);
        if (colId === 'cancelado' || isDeliveredArchiveCol(colId)) return;
        const stageIdx = companyColumns.findIndex((c) => c.id === colId);
        if (stageIdx < approvedStartIndex) return;
        if (Number(o.totalEstimated) > 0 || Number(o.totalInvoiced) > 0) return;

        const stageLabel = fixUtf8Encoding(companyColumns[stageIdx]?.label || colId);
        const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
        items.unshift({
          id: `missing-amt-${o.id}-${colId}`,
          category: 'missing_amount',
          title: `${fixUtf8Encoding(o.clientName)} (${code})`,
          subtitle: `Pedido en "${stageLabel}" con presupuesto aceptado sin monto cargado ($ 0). Cargá el importe para actualizar el Pipeline.`,
          meta: `Sucursal: ${fixUtf8Encoding(resolveConfiguredBranch(o.branch, false))} · Vendedor: ${o.seller || 'Sin asignar'}`,
          badgeText: 'Cargar Monto',
          badgeClass: 'bg-emerald-50 border-emerald-400 text-emerald-900',
          order: o,
        });
      });
    }

    // 8. Nuevas cotizaciones recibidas (rutina: ocultas por defecto en modo smart para evitar saturación)
    if (notifSettings.notifyNewQuotes) {
      scopedOrdersForNotif
        .filter((o) => !o.archivedToHistory && normalizeColKey(resolveOrderColumnId(o)) === 'cotizacion')
        .forEach((o) => {
          if (useSmartFilter) {
            routineHidden += 1;
            return;
          }
          const code = o.trackingCode || o.orderNumber || `#${o.id.slice(-6)}`;
          items.push({
            id: `new-quote-${o.id}`,
            category: 'new_quote',
            title: `${fixUtf8Encoding(o.clientName)} (${code})`,
            subtitle: 'Nueva solicitud en Cotización esperando presupuesto oficial y asignación.',
            meta: `Sucursal: ${fixUtf8Encoding(resolveConfiguredBranch(o.branch, false))} · Vendedor: ${o.seller || 'Sin asignar'}`,
            badgeText: 'Nueva Cotización',
            badgeClass: 'bg-amber-50 border-amber-300 text-amber-900',
            order: o,
          });
        });
    }

    return { crmNotifications: items, filteredOutRoutineCount: routineHidden };
  }, [scopedOrdersForNotif, scopedVisitsForNotif, tasks, allStaffEmployees, configuredBranches, assignedBranch, assignedSellerName, notifSettings, unreadChatThreads, userSession, companyColumns, approvedStartIndex, resolveOrderColumnId, resolveConfiguredBranch, isDeliveredArchiveCol, adminNotifMode]);

  const readNotifSet = React.useMemo(() => new Set(readNotifIds), [readNotifIds]);
  const unreadNotificationsCount = React.useMemo(
    () => crmNotifications.filter((n) => !readNotifSet.has(n.id)).length,
    [crmNotifications, readNotifSet]
  );

  const handleMarkNotifAsRead = async (id: string) => {
    const next = Array.from(new Set([...readNotifIds, id]));
    setReadNotifIds(next);
    await saveReadNotifications(notifUserKey, next);
  };

  const handleMarkAllNotifsAsRead = async () => {
    const next = Array.from(new Set([...readNotifIds, ...crmNotifications.map((n) => n.id)]));
    setReadNotifIds(next);
    await saveReadNotifications(notifUserKey, next);
  };

  const totalAlertsCount = unreadNotificationsCount;

  // Etiquetas disponibles para filtro en Seguimientos Empresas
  const availableOrderTagOptions = React.useMemo(() => {
    const set = new Set<string>(['En Taller', 'En Bordados', 'Esperando Pedido']);
    orders.forEach((o) => {
      getOrderAllTags(o).forEach((t) => set.add(t));
    });
    return Array.from(set);
  }, [orders]);

  // Filtered orders with strict multi-role and local permissions enforcement
  const filteredOrders = orders.filter((o) => {
    // 1. RBAC Branch & Seller Scope Enforcements
    if (crmScope === 'branch_only' && assignedBranch) {
      if (!branchMatches(o.branch, assignedBranch)) {
        return false;
      }
    } else if (crmScope === 'own_only' && assignedSellerName) {
      if (
        !sellerMatchesFilter(o.seller, assignedSellerName, staffAccounts, configuredBranchNames) &&
        !sellerMatchesFilter(o.secondaryCollaborator, assignedSellerName, staffAccounts, configuredBranchNames)
      ) {
        return false;
      }
    }

    // 2. Interactive UI Filters
    const matchesSeller =
      sellerFilter === 'todos' ||
      sellerMatchesFilter(o.seller, sellerFilter, staffAccounts, configuredBranchNames) ||
      sellerMatchesFilter(o.secondaryCollaborator, sellerFilter, staffAccounts, configuredBranchNames);
    const matchesBranch = branchFilter === 'todos' || branchMatches(o.branch, branchFilter);
    if (!matchesSeller || !matchesBranch) return false;

    const resolvedColId = resolveOrderColumnId(o);
    const hasPendingShortages = getOrderShortagesList(o).some((s) => s.status !== 'recibido');

    if (
      !matchesOrderFilters(
        o,
        {
          search: searchQuery,
          tag: orderTagFilter,
          delay: filterDelayedOnly ? 'delayed_7d' : orderDelayFilter,
          blocked: orderBlockFilter,
          stage: orderStageFilter,
          quoteState: orderQuoteFilter,
          clientType: orderClientTypeFilter,
        },
        resolvedColId,
        hasPendingShortages
      )
    ) {
      return false;
    }

    if (!matchesRejectionFilter(isOrderRejected(o), orderRejectionFilter)) {
      return false;
    }

    return true;
  });

  const rejectedOrdersCount = React.useMemo(
    () => orders.filter((o) => isOrderRejected(o)).length,
    [orders]
  );

  const activeKanbanOrders = filteredOrders.filter((o) =>
    isOrderActiveOnBoard(o, isDeliveredArchiveCol(resolveOrderColumnId(o)))
  );
  const historyOrders = filteredOrders
    .filter((o) => isOrderInHistory(o, isDeliveredArchiveCol(resolveOrderColumnId(o))))
    .sort((a, b) => {
      const ta = new Date(a.rejectedAt || a.retiredAt || a.archivedAt || a.updatedAt || a.date || 0).getTime() || 0;
      const tb = new Date(b.rejectedAt || b.retiredAt || b.archivedAt || b.updatedAt || b.date || 0).getTime() || 0;
      return tb - ta;
    });

  // Lista sincronizada de vendedores para filtros & selects: SOLO cuentas personales activas + sucursales configuradas
  const allOrderSellerNames = React.useMemo(
    () =>
      buildSyncedSellerFilterOptions({
        staffAccounts,
        configuredBranchNames,
        includeBranches: true,
      }),
    [staffAccounts, configuredBranchNames]
  );

  // Create manual order with guaranteed columnId, structured tracking code, and immediate local React update
  const handleCreateManualOrder = async (formData: any) => {
    try {
      const auth = await ensureBranchOperatorSession(
        userSession,
        allStaffEmployees,
        'Validá tu contraseña de colaborador para crear este pedido en la sucursal.'
      );
      if (!auth.ok) return;

      const firstColId = companyColumns[0]?.id || 'cotizacion';
      const { number: orderNum } = await getNextCorrelativeOrderNumber();
      const targetBranch = resolveConfiguredBranch(formData.branch || assignedBranch || '', false);
      const targetClientType = formData.clientType || 'empresa';
      const trackingCode = await getNextStructuredTrackingCode(targetClientType, targetBranch);
      const orderId = `PED-${orderNum}`;
      const verifiedAuthor = (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : '';
      const newOrder: CRMOrder = sanitizeObjectEncoding({
        id: orderId,
        date: new Date().toISOString(),
        quoteId: trackingCode,
        orderNumber: trackingCode,
        trackingCode,
        clientName: formData.clientName,
        clientType: targetClientType,
        clientPhone: formData.clientPhone?.trim() || undefined,
        clientEmail: formData.clientEmail?.trim() || undefined,
        companyLocation: formData.companyLocation?.trim() || undefined,
        locationUrl: formData.locationUrl?.trim() || undefined,
        status: (formData.status || firstColId) as CRMOrderStatus,
        columnId: formData.columnId || formData.status || firstColId,
        seller: String(formData.seller || assignedSellerName || 'Sin asignar').trim(),
        secondaryCollaborator: verifiedAuthor || (isCurrentBranchAccount ? String(formData.secondaryCollaborator ?? activeOperator ?? '').trim() : '') || undefined,
        registeredByBranchAccount: isCurrentBranchAccount ? activeStaffUser : undefined,
        branch: targetBranch,
        totalUnits: Number(formData.totalUnits) || 0,
        totalEstimated: Number(formData.totalEstimated) || 0,
        observations: formData.observations || '',
        observationDate: formData.observations?.trim() || formData.reminderDate ? (formData.observationDate || new Date().toISOString().split('T')[0]) : undefined,
        reminderDate: formData.reminderDate || undefined,
        reminderTime: formData.reminderTime || undefined,
        reminderNote: formData.reminderNote || undefined,
        observationHistory:
          formData.observations?.trim() || formData.reminderDate
            ? [
                {
                  id: `obs-${Date.now()}`,
                  observationDate: formData.observationDate || new Date().toISOString().split('T')[0],
                  text: formData.observations?.trim() || formData.reminderNote || 'Recordatorio programado',
                  reminderDate: formData.reminderDate || undefined,
                  reminderTime: formData.reminderTime || undefined,
                  author: verifiedAuthor || String(formData.seller || assignedSellerName || activeStaffUser).trim(),
                  createdAt: new Date().toISOString(),
                },
              ]
            : undefined,
        updatedAt: new Date().toISOString(),
      });

      // Immediate local React state update so card appears instantly
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);

      await saveCRMOrder(newOrder);
      if (newOrder.reminderDate) {
        await upsertObservationReminderCalendarEvent('order', {
          sourceId: newOrder.id,
          title: `${newOrder.clientName} (${newOrder.trackingCode || newOrder.orderNumber})`,
          reminderDate: newOrder.reminderDate,
          reminderTime: newOrder.reminderTime,
          reminderNote: newOrder.reminderNote || newOrder.observations,
          branch: newOrder.branch,
          seller: newOrder.seller,
          createdBy: verifiedAuthor || activeStaffUser,
          createdByEmail: userSession?.email,
        });
      }
      recordAuditLog({
        userName: verifiedAuthor || activeStaffUser,
        module: 'CRM / Kanban',
        action: 'Crear Pedido',
        details: `Nuevo pedido ${newOrder.trackingCode || newOrder.orderNumber || newOrder.id} (${newOrder.clientName}) creado en etapa "${newOrder.status}"`,
        metadata: { orderId: newOrder.id }
      });
      setShowNewOrderModal(false);
    } catch (err) {
      console.error('Error al registrar pedido manual:', err);
      setShowNewOrderModal(false);
    }
  };

  if (!canAccess) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center p-4 bg-[#FAF8F5]">
        <div className="max-w-md w-full bg-white border border-[#DCD4C9] rounded-xs shadow-2xl p-6 sm:p-8 space-y-6 text-center animate-fadeIn">
          <div className="w-14 h-14 rounded-full bg-[#18231C] text-[#FDB813] flex items-center justify-center mx-auto shadow-sm">
            <LayoutDashboard className="w-7 h-7" />
          </div>
          <div>
            <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#6F6860] block">
              PORTAL INTERNO EXCLUSIVO
            </span>
            <h2 className="font-display text-2xl font-bold text-[#18231C] uppercase tracking-wider mt-1">
              Gestión Pampero · CRM
            </h2>
            <p className="text-xs text-[#6F6860] mt-1.5 leading-relaxed">
              El Tablero de Gestión y los datos de pedidos, clientes y visitas son estrictamente confidenciales. Debés iniciar sesión con una cuenta de administrador o personal autorizado para acceder.
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onOpenAuth) onOpenAuth();
              }}
              className="w-full py-3 px-4 bg-[#18231C] hover:bg-black text-[#F5F2EC] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all hover:scale-[1.01]"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Iniciar Sesión de Personal Pampero</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-4 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
            >
              ← Volver al Inicio
            </button>
          </div>
        </div>
      </div>
    );
  }

  const crmNavItems: Array<{
    key: 'overview' | 'visits' | 'board' | 'tasks' | 'calendar' | 'suppliers';
    label: string;
    category: string;
    icon: any;
  }> = [
    {
      key: 'overview',
      label: (theme?.siteTexts as any)?.crmTabOverviewText || 'Tablero General',
      category: 'Resumen General',
      icon: LayoutDashboard,
    },
    {
      key: 'visits',
      label: theme?.siteTexts?.crmTabVisitsText || '1. Visitas Comerciales',
      category: 'Embudo Comercial',
      icon: Building2,
    },
    {
      key: 'board',
      label: theme?.siteTexts?.crmTabBoardText || '2. Seguimiento Empresas',
      category: 'Embudo Comercial',
      icon: LayoutDashboard,
    },
    {
      key: 'tasks',
      label: theme?.siteTexts?.crmTabTasksText || '3. Tareas',
      category: 'Operación & Agenda',
      icon: CheckSquare,
    },
    {
      key: 'calendar',
      label: theme?.siteTexts?.crmTabCalendarText || '4. Calendario',
      category: 'Operación & Agenda',
      icon: Calendar,
    },
    {
      key: 'suppliers',
      label: theme?.siteTexts?.crmTabSuppliersText || '5. Pedidos Proveedor',
      category: 'Operación & Agenda',
      icon: Truck,
    },
  ];
  const visibleCrmNavItems = applyOrderedFilter(
    crmNavItems.filter((tab) => allowedCrmTabs.includes(tab.key)),
    (tab) => tab.key,
    theme?.crmTabOrder,
    theme?.crmHiddenTabs
  );
  const activeCrmMeta = visibleCrmNavItems.find((t) => t.key === activeTab) || visibleCrmNavItems[0] || crmNavItems[0];
  const ActiveCrmIcon = activeCrmMeta.icon;
  const crmNavGroups: Array<{ title: string; items: typeof visibleCrmNavItems }> = [];
  visibleCrmNavItems.forEach((tab) => {
    const last = crmNavGroups[crmNavGroups.length - 1];
    if (last && last.title === tab.category) {
      last.items.push(tab);
    } else {
      crmNavGroups.push({ title: tab.category, items: [tab] });
    }
  });

  function getOrderShortagesList(ord: CRMOrder): CRMOrderShortageItem[] {
    const map = new Map<string, CRMOrderShortageItem>();
    (Array.isArray(ord.shortages) ? ord.shortages : []).forEach((s) => map.set(s.id, s));
    allShortages
      .filter((s) => s.orderId === ord.id)
      .forEach((s) => map.set(s.id, s));
    return Array.from(map.values());
  }

  const isOrderStage2OrLater = (ord: CRMOrder): boolean => {
    const colId = resolveOrderColumnId(ord);
    if (colId === 'cancelado') return false;
    const idx = companyColumns.findIndex((c) => c.id === colId);
    return idx >= 1;
  };

  const isOrderApprovedOrLater = (ord: CRMOrder): boolean => {
    const colId = resolveOrderColumnId(ord);
    if (colId === 'cancelado') return false;
    const idx = companyColumns.findIndex((c) => c.id === colId);
    return idx >= approvedStartIndex;
  };

  const isOrderInPrepStage = (ord: CRMOrder): boolean => {
    const colId = resolveOrderColumnId(ord);
    if (colId === 'cancelado') return false;
    const stageIdx = companyColumns.findIndex((c) => c.id === colId);
    if (stageIdx === 2) return true;
    if (stageIdx < 2) return false;
    const colNorm = normalizeColKey(colId);
    const colLabelNorm = normalizeColKey(companyColumns[stageIdx]?.label);
    return (
      colNorm.includes('produccion') ||
      colNorm.includes('bordad') ||
      colNorm.includes('taller') ||
      colLabelNorm.includes('produccion') ||
      colLabelNorm.includes('bordad') ||
      colLabelNorm.includes('taller')
    );
  };

  const getOrderMoneyInfo = (ord: CRMOrder) => {
    const isApproved = isOrderApprovedOrLater(ord);
    const canShowBilling = isOrderStage2OrLater(ord);
    const hasInvoicedNum = canShowBilling && (Number(ord.totalInvoiced) || 0) > 0;
    const hasInvoice = canShowBilling && Boolean(ord.invoicePdfUrl || hasInvoicedNum || (ord.billingStatus && ord.billingStatus !== 'sin_facturar'));
    const displayAmount = hasInvoice && hasInvoicedNum ? Number(ord.totalInvoiced) : (ord.totalEstimated || 0);
    const amountLabel = hasInvoice ? 'Monto Facturado' : isApproved ? 'Monto Cotizado' : 'Monto Estimado';
    const shortTag = hasInvoice ? 'Facturado' : isApproved ? 'Cotizado' : 'Est.';
    const billingLabel = !canShowBilling
      ? null
      : ord.billingStatus === 'facturado_total'
        ? 'Facturado Total'
        : ord.billingStatus === 'facturado_parcial'
          ? 'Facturado Parcial'
          : hasInvoice
            ? 'Factura Cargada'
            : null;
    return { isApproved, hasInvoice, displayAmount, amountLabel, shortTag, billingLabel };
  };

  const historyOrderFolders = buildDateBranchHistoryFolders<CRMOrder>(historyOrders, {
    configuredBranchNames,
    getDateIso: (ord) => ord.rejectedAt || ord.retiredAt || ord.archivedAt || ord.date || ord.updatedAt,
    getBranch: (ord) => ord.branch,
    getUnits: (ord) => Number(ord.totalUnits) || 0,
    getAmount: (ord) => getOrderMoneyInfo(ord).displayAmount,
    isRejected: (ord) => isOrderRejected(ord),
    rejectedFolderLabel: 'Rechazados',
    alwaysShowRejectedFolder: true,
    rejectedEmptyMessage:
      'Todavía no hay seguimientos rechazados. Para rechazar uno, abrí su Ficha y tocá el botón Rechazado.',
  });

  const getOrderPaymentInfo = (ord: CRMOrder) => {
    const mi = getOrderMoneyInfo(ord);
    const refTotal = Math.max(0, Number(mi.displayAmount) || 0);
    const rawPaid = Math.max(0, Number(ord.amountPaid) || 0);
    let paidPct = 0;
    if (ord.paymentStatus === 'total') {
      paidPct = 100;
    } else if (refTotal > 0 && rawPaid > 0) {
      paidPct = Math.min(100, Math.round((rawPaid / refTotal) * 100));
    } else if (rawPaid > 0) {
      paidPct = 100;
    }
    const status: 'pendiente' | 'parcial' | 'total' =
      paidPct >= 100 ? 'total' : paidPct > 0 || ord.paymentStatus === 'parcial' ? 'parcial' : 'pendiente';
    const remaining = Math.max(0, refTotal - rawPaid);
    return { refTotal, rawPaid, paidPct, status, remaining };
  };

  const handleSaveQuickPayment = async () => {
    if (!viewingOrder) return;
    setSavingQuickPayment(true);
    setQuickPaymentFeedback(null);
    try {
      const mi = getOrderMoneyInfo(viewingOrder);
      const refTotal = Math.max(0, Number(mi.displayAmount) || 0);
      const parsedPaid = quickPaidChecked ? Math.max(0, Number(quickAmountPaid) || 0) : 0;
      let nextPaymentStatus: 'pendiente' | 'parcial' | 'total' = 'pendiente';
      if (quickPaidChecked && parsedPaid > 0) {
        if (refTotal > 0 && parsedPaid >= refTotal) {
          nextPaymentStatus = 'total';
        } else if (refTotal === 0) {
          nextPaymentStatus = 'total';
        } else {
          nextPaymentStatus = 'parcial';
        }
      }
      const updated = sanitizeObjectEncoding({
        ...viewingOrder,
        amountPaid: parsedPaid,
        paymentStatus: nextPaymentStatus,
        paidAt: parsedPaid > 0 ? new Date().toISOString() : undefined,
        paymentMethod: parsedPaid > 0 ? (quickPaymentMethod || 'Transferencia') : undefined,
        updatedAt: new Date().toISOString(),
      });
      await saveCRMOrder(updated);
      setOrders((prev) => [updated, ...prev.filter((o) => o.id !== updated.id)]);
      setViewingOrder(updated);
      recordAuditLog({
        userName: activeStaffUser,
        module: 'CRM / Cobranza',
        action: 'Registrar Pago en Ficha',
        details: `Pedido ${updated.trackingCode || updated.orderNumber || updated.id} (${updated.clientName}): ${
          nextPaymentStatus === 'pendiente'
            ? 'Marcado sin pago'
            : `$${parsedPaid.toLocaleString('es-AR')} (${nextPaymentStatus === 'total' ? 'Pago Total' : 'Pago Parcial'})`
        }`,
        metadata: { orderId: updated.id, amountPaid: parsedPaid, paymentStatus: nextPaymentStatus },
      });
      setQuickPaymentFeedback('Pago actualizado');
      setTimeout(() => setQuickPaymentFeedback(null), 2500);
    } catch (err) {
      console.error('Error guardando pago rápido:', err);
      setQuickPaymentFeedback('Error al guardar el pago');
    } finally {
      setSavingQuickPayment(false);
    }
  };

  const st = theme?.siteTexts || theme?.screenTexts;
  const sidebarBg = theme?.sidebarBgColor || theme?.primaryColor || '#18231C';
  const isSidebarDark = isColorDark(sidebarBg);
  const sidebarText = theme?.sidebarTextColor || (isSidebarDark ? '#DCD4C9' : '#18231C');
  const sidebarActiveBg = theme?.sidebarActiveBgColor || (isSidebarDark ? '#2B3B30' : '#ECE5DC');
  const sidebarAccent = theme?.sidebarAccentColor || theme?.accentColor || '#FDB813';
  const sidebarMutedText = isSidebarDark ? '#A69E94' : '#6F6860';
  const sidebarBorderClass = isSidebarDark ? 'border-white/10' : 'border-black/10';
  const crmHeaderBg = theme?.crmHeaderBgColor || '#FFFFFF';
  const isCrmHeaderDark = isColorDark(crmHeaderBg);
  const crmHeaderText = theme?.crmHeaderTextColor || (isCrmHeaderDark ? '#F5F2EC' : '#18231C');
  const crmSecondaryText = theme?.crmSecondaryTextColor || (isCrmHeaderDark ? '#DCD4C9' : '#6F6860');
  const crmHeaderBorder = theme?.crmHeaderBorderColor || '#DCD4C9';
  const crmBtnBg = theme?.crmButtonBg || '#18231C';
  const crmBtnText = theme?.crmButtonTextColor || '#FDB813';
  const crmBtnHoverBg = theme?.crmButtonHoverBg || crmBtnBg;

  return (
    <div className="fixed inset-0 z-50 flex flex-col md:flex-row bg-[#FAF8F5] text-[#18231C] w-screen h-screen overflow-hidden animate-fadeIn font-sans">
      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/60 z-30 backdrop-blur-2xs"
        />
      )}

      {/* SIDEBAR NAVIGATION (Unified & Collapsible) */}
      <aside
        style={{ backgroundColor: sidebarBg, color: sidebarText }}
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col h-full transition-all duration-200 ease-in-out shrink-0 ${
          isMobileSidebarOpen ? 'translate-x-0 w-64 max-w-[85vw]' : '-translate-x-full md:translate-x-0'
        } ${
          isDesktopSidebarCollapsed
            ? 'md:w-0 md:overflow-hidden md:border-r-0'
            : 'md:w-60 border-r border-black/30'
        }`}
      >
        <div className={`p-3 border-b ${sidebarBorderClass} flex items-center justify-between gap-2`}>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={theme?.logoHeight ? Math.min(theme.logoHeight, 30) : 26}
              size="sm"
              onDarkBackground={isSidebarDark}
              variant={isSidebarDark ? 'light' : 'dark'}
              navBgColor={sidebarBg}
            />
            <div className="min-w-0 flex-1">
              <h2
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[12px] uppercase tracking-wide whitespace-normal leading-tight"
              >
                {st?.crmTitle || 'Gestión Pampero'}
              </h2>
              <span
                style={{ color: sidebarText }}
                className="text-[10px] opacity-80 block whitespace-normal leading-tight mt-0.5"
              >
                {st?.crmSubtitle || 'Gran Mendoza · Comercial'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            style={{ color: sidebarText }}
            className="hidden md:inline-flex p-1.5 hover:bg-black/15 rounded-xs cursor-pointer shrink-0 transition-colors"
            title="Ocultar barra lateral"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            style={{ color: sidebarText }}
            className="md:hidden p-1.5 hover:bg-black/15 rounded-xs cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-4 scrollbar-thin">
          {crmNavGroups.map((grp, grpIdx) => {
            const navItems: SidebarNavItemConfig[] = grp.items.map((tab) => ({
              key: tab.key,
              label: tab.label,
              icon: tab.icon,
              active: activeTab === tab.key,
              onClick: () => {
                setActiveTab(tab.key);
                setIsMobileSidebarOpen(false);
              },
            }));

            return (
              <EditableSidebarNavGroup
                key={grp.title}
                groupId={`crm.${grpIdx}`}
                title={grp.title}
                items={navItems}
                sidebarText={sidebarText}
                sidebarMutedText={sidebarMutedText}
                sidebarAccent={sidebarAccent}
                sidebarActiveBg={sidebarActiveBg}
              />
            );
          })}
        </div>

        {/* Sidebar Bottom Operator, Quick Task & Hub Return */}
        <div className={`p-2.5 border-t ${sidebarBorderClass} space-y-2 bg-black/15`}>
          <div className={`px-2 py-1.5 rounded-xs bg-white/5 border ${sidebarBorderClass} space-y-0.5`}>
            <span
              style={{ color: sidebarMutedText }}
              className="text-[9px] font-bold uppercase tracking-wider block"
            >
              Usuario Conectado
            </span>
            <div>
              <span
                style={{ color: isSidebarDark ? '#FFFFFF' : '#18231C' }}
                className="text-xs font-bold truncate block"
              >
                {activeStaffUser}
              </span>
              <span style={{ color: sidebarText }} className="text-[10px] opacity-80 block truncate">
                {userSession?.role === 'admin'
                  ? 'Administrador · Todos los Locales'
                  : effectiveSellerRole === 'encargado'
                    ? 'Encargado · Todos los Locales'
                    : assignedBranch || 'Gran Mendoza'}
              </span>
            </div>
          </div>

          <QuickTaskSidebarButton variant="sidebar" moduleLabel="Gestión" />

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: isSidebarDark ? '#FAF8F5' : '#18231C' }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{st?.crmBackBtnText || 'Volver al Hub'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN WORKSPACE CONTENT AREA */}
      <div className="flex-1 flex flex-col h-full min-w-0 bg-[#FAF8F5]">
        {/* Top White Workspace Header (Single-line compact) */}
        <header
          style={{
            backgroundColor: getElementOverride('crm.header')?.bgColor || crmHeaderBg,
            color: getElementOverride('crm.header')?.textColor || crmHeaderText,
            borderColor: getElementOverride('crm.header')?.borderColor || crmHeaderBorder,
          }}
          className="border-b px-3 sm:px-4 py-2 flex items-center justify-between gap-2 shrink-0 shadow-2xs z-10"
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              style={{ color: crmHeaderText }}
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
                style={{ color: crmHeaderText }}
                className="font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-none truncate"
              >
                <ActiveCrmIcon className="w-4 h-4 shrink-0" />
                <span className="truncate">{activeCrmMeta.label}</span>
              </h1>
              <span
                style={{ color: crmSecondaryText }}
                className="hidden lg:inline-flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider opacity-75 shrink-0"
              >
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{activeCrmMeta.category}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {/* Selector de Operador Individual solo en cuentas de sucursal */}
            {isCurrentBranchAccount && (
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xs border text-xs ${
                  !activeOperator
                    ? 'bg-amber-50 border-amber-400 text-amber-950'
                    : 'bg-emerald-50/70 border-emerald-300 text-[#18231C]'
                }`}
                title={`Colaborador validado en esta sucursal (se cierra automáticamente tras ${formatOperatorIdleTimeoutLabel(idleTimeoutSeconds)} sin actividad)`}
              >
                {activeOperator ? (
                  <>
                    <User className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="font-bold text-[#18231C] max-w-[120px] truncate">{activeOperator}</span>
                    <span className="px-1.5 py-0.5 rounded-xs bg-white border border-emerald-200 text-emerald-800 font-mono text-[10px] font-bold flex items-center gap-0.5 tabular-nums">
                      <Clock className="w-2.5 h-2.5" />
                      {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        requestBranchOperatorUnlock({
                          reason: 'Validá tu contraseña personal para cambiar de colaborador.',
                        })
                      }
                      className="px-1.5 py-0.5 bg-[#18231C] text-[#FDB813] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                    >
                      Cambiar
                    </button>
                    <button
                      type="button"
                      onClick={lockOperatorNow}
                      className="px-1.5 py-0.5 bg-white border border-[#DCD4C9] text-[#6F6860] hover:text-red-700 text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                      title="Cerrar sesión de colaborador"
                    >
                      Cerrar
                    </button>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 text-[#B9522F] shrink-0" />
                    <select
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val) {
                          requestBranchOperatorUnlock({
                            preferredCollaborator: val,
                            reason: `Ingresá la contraseña personal de ${val} para operar.`,
                          });
                        }
                      }}
                      className="bg-transparent text-xs font-bold text-[#18231C] outline-none cursor-pointer max-w-[140px]"
                    >
                      <option value="">Identificar colaborador...</option>
                      {individualCollaborators.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        requestBranchOperatorUnlock({
                          reason: 'Ingresá tu usuario y contraseña personal para operar.',
                        })
                      }
                      className="px-2 py-0.5 bg-[#18231C] text-[#FDB813] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                    >
                      Validar
                    </button>
                  </>
                )}
              </div>
            )}

            <CustomActionButtonsBar
              buttons={theme?.crmCustomButtons}
              fallbackWhatsapp={theme?.whatsappNumber}
              compact
            />

            {activeTab === 'board' && (
              <button
                type="button"
                onClick={() => setShowNewOrderModal(true)}
                style={
                  {
                    backgroundColor: crmBtnBg,
                    color: crmBtnText,
                    '--crm-btn-hover': crmBtnHoverBg,
                  } as React.CSSProperties
                }
                className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-[var(--crm-btn-hover)] hover:brightness-110 rounded-xs text-xs font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{st?.crmNewOrderBtnText || 'Nueva Empresa / Pedido'}</span>
              </button>
            )}

            <InternalHeaderActions
              moduleLabel="Gestión"
              helpModule="crm"
              helpSubTab={activeTab}
              onBackToHub={onClose}
              backLabel={st?.crmBackBtnText || 'Volver al Hub'}
              onOpenChat={onOpenChat ? () => onOpenChat() : undefined}
              unreadChatCount={unreadChatThreads.length}
              onOpenNotifications={() => setShowNotificationsModal(true)}
              notificationsCount={unreadNotificationsCount}
              onOpenDashboards={
                onOpenDashboards && hasDashboardsAccess(userSession)
                  ? () => onOpenDashboards('crm')
                  : undefined
              }
            />
          </div>
        </header>

        {/* Main Content Viewport (Full width, compact padding) */}
        <div className="flex-1 overflow-y-scroll min-w-0">
          <div className="w-full px-3 py-2.5 sm:px-4 sm:py-3 min-h-full flex flex-col">
        {/* === OVERVIEW: TABLERO GENERAL === */}
        {activeTab === 'overview' && (
          <CRMOverviewTab
            userSession={userSession}
            orders={orders}
            visits={visits}
            tasks={filterVisibleTasksForUser(tasks, {
              userSession,
              assignedBranch,
              assignedSellerName: assignedSellerName || activeStaffUser,
              crmScope,
              employees: allStaffEmployees,
              registeredUsers,
              staffAccounts,
              branches: configuredBranches,
              configuredBranchNames,
            })}
            shortages={allShortages}
            supplierOrders={supplierOrders}
            visitColumns={visitColumns}
            companyColumns={companyColumns}
            taskColumns={taskColumns}
            crmScope={crmScope}
            assignedBranch={assignedBranch}
            assignedSellerName={assignedSellerName}
            allowedCrmTabs={allowedCrmTabs}
            staleQuoteDays={notifSettings.staleQuoteDays}
            onNavigateTab={(tab) => setActiveTab(tab)}
            onSelectOrder={(ord) => setViewingOrder(ord)}
          />
        )}

        {/* === TAB 1: KANBAN BOARD === */}
        {activeTab === 'board' && (
          <div className="flex flex-col h-full space-y-4">
            {/* Compact Executive Command Bar: Tablero Activo vs Historial + Herramientas */}
            <EditableZone id="crm.board.commandBar" label="Barra Seguimiento">
              <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white px-3 py-2 rounded-xs border border-[#DCD4C9] shadow-2xs">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <div className="inline-flex items-center p-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                    <button
                      type="button"
                      onClick={() => setBoardSubTab('active')}
                      className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
                        boardSubTab === 'active'
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      <LayoutDashboard className="w-3.5 h-3.5" />
                      <span>Tablero ({activeKanbanOrders.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardSubTab('history')}
                      className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
                        boardSubTab === 'history'
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'text-[#6F6860] hover:text-[#18231C]'
                      }`}
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Historial ({historyOrders.length})</span>
                    </button>
                  </div>
                  <span className="hidden xl:inline text-[11px] text-[#6F6860] truncate">
                    Al retirar o entregar un pedido pasa al historial y sigue sumando en el Tablero General.
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="file"
                    ref={fileInputOrdersRef}
                    onChange={handleImportOrders}
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                  />
                  <ActionDropdownMenu
                    label="Herramientas"
                    icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                    items={[
                      {
                        id: 'export-board',
                        label: 'Descargar Excel',
                        icon: <Download className="w-3.5 h-3.5" />,
                        onClick: handleExportOrders,
                        title: 'Descargar tarjetas actuales en Excel',
                      },
                      {
                        id: 'import-board',
                        label: isExcelProcessing ? 'Procesando Excel...' : 'Subir Excel',
                        icon: <Upload className="w-3.5 h-3.5" />,
                        disabled: isExcelProcessing,
                        onClick: () => fileInputOrdersRef.current?.click(),
                        title: 'Subir archivo Excel para actualizar tarjetas',
                      },
                    ]}
                  />
                </div>
              </div>
            </EditableZone>

            {/* Compact Collapsible Filters Bar */}
            {(() => {
              const orderFilterChips: ActiveFilterChip[] = [];
              if (crmScope !== 'own_only' && sellerFilter !== 'todos') {
                orderFilterChips.push({
                  key: 'seller',
                  label: `Vendedor: ${sellerFilter}`,
                  onRemove: () => setSellerFilter('todos'),
                });
              }
              if (crmScope === 'all' && branchFilter !== 'todos') {
                orderFilterChips.push({
                  key: 'branch',
                  label: `Sucursal: ${branchFilter}`,
                  onRemove: () => setBranchFilter('todos'),
                });
              }
              if (orderTagFilter !== 'todos') {
                orderFilterChips.push({
                  key: 'tag',
                  label: `Etiqueta: ${orderTagFilter}`,
                  onRemove: () => setOrderTagFilter('todos'),
                });
              }
              if (filterDelayedOnly || orderDelayFilter !== 'all') {
                const lbl =
                  filterDelayedOnly || orderDelayFilter === 'delayed_7d'
                    ? 'Con demora (>7d)'
                    : orderDelayFilter === 'stale_7d'
                      ? 'Sin movimiento (>7d)'
                      : 'Recordatorio vencido';
                orderFilterChips.push({
                  key: 'delay',
                  label: `Demora: ${lbl}`,
                  onRemove: () => {
                    setFilterDelayedOnly(false);
                    setOrderDelayFilter('all');
                  },
                });
              }
              if (orderBlockFilter !== 'all') {
                orderFilterChips.push({
                  key: 'blocked',
                  label: orderBlockFilter === 'blocked' ? 'Solo bloqueados' : 'Sin bloqueo',
                  onRemove: () => setOrderBlockFilter('all'),
                });
              }
              if (orderStageFilter !== 'todas') {
                const colLabel = companyColumns.find((c) => c.id === orderStageFilter)?.label || orderStageFilter;
                orderFilterChips.push({
                  key: 'stage',
                  label: `Etapa: ${colLabel}`,
                  onRemove: () => setOrderStageFilter('todas'),
                });
              }
              if (orderQuoteFilter !== 'all') {
                const qLabels: Record<string, string> = {
                  with_quote: 'Con cotización',
                  without_quote: 'Sin cotización',
                  client_approved: 'Aprobada por cliente',
                  with_shortages: 'Con faltantes',
                };
                orderFilterChips.push({
                  key: 'quote',
                  label: qLabels[orderQuoteFilter] || orderQuoteFilter,
                  onRemove: () => setOrderQuoteFilter('all'),
                });
              }
              if (orderClientTypeFilter !== 'todos') {
                orderFilterChips.push({
                  key: 'clientType',
                  label: orderClientTypeFilter === 'empresa' ? 'Solo Empresas' : 'Consumidor Final',
                  onRemove: () => setOrderClientTypeFilter('todos'),
                });
              }
              if (orderRejectionFilter !== 'todos') {
                orderFilterChips.push({
                  key: 'rejected',
                  label: orderRejectionFilter === 'rechazados' ? 'Solo Rechazados' : 'Sin Rechazados',
                  onRemove: () => setOrderRejectionFilter('todos'),
                });
              }

              const clearAllOrderFilters = () => {
                setSearchQuery('');
                if (crmScope !== 'own_only') setSellerFilter('todos');
                if (crmScope === 'all') setBranchFilter('todos');
                setFilterDelayedOnly(false);
                setOrderTagFilter('todos');
                setOrderDelayFilter('all');
                setOrderBlockFilter('all');
                setOrderStageFilter('todas');
                setOrderQuoteFilter('all');
                setOrderClientTypeFilter('todos');
                setOrderRejectionFilter('todos');
              };

              return (
                <CompactFilterBar
                  searchValue={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder="Buscar empresa, código, etiqueta, bloqueo..."
                  activeChips={orderFilterChips}
                  onClearAll={clearAllOrderFilters}
                  quickActions={
                    <>
                      {isHeadquartersUser && (
                        <span
                          className="px-2 py-1 text-[10px] font-black uppercase tracking-wider rounded-xs bg-[#18231C] text-[#FDB813] border border-[#18231C]"
                          title="Sucursal designada como Casa Central: acceso global a todos los seguimientos con filtro libre por sucursal"
                        >
                          ★ Casa Central · Vista Global
                        </span>
                      )}
                      {crmScope === 'all' && (
                        <select
                          aria-label="Filtrar seguimientos por sucursal"
                          value={branchFilter}
                          onChange={(e) => setBranchFilter(e.target.value)}
                          className="px-2 py-1.5 text-xs font-bold rounded-xs border border-[#DCD4C9] bg-white text-[#18231C] cursor-pointer outline-none focus:border-[#18231C]"
                          title="Filtrar seguimientos por sucursal"
                        >
                          <option value="todos">Sucursal: Todas</option>
                          {configuredBranchNames.map((b) => (
                            <option key={b} value={b}>
                              {formatCompactBranchLabel(b)}
                            </option>
                          ))}
                        </select>
                      )}
                      {crmScope === 'branch_only' && (
                        <span className="px-2 py-1 text-[10px] bg-blue-100 text-blue-900 font-bold rounded-xs border border-blue-300">
                          Sucursal: {assignedBranch}
                        </span>
                      )}
                      {crmScope === 'own_only' && (
                        <span className="px-2 py-1 text-[10px] bg-amber-100 text-amber-900 font-bold rounded-xs border border-amber-300">
                          Solo mis pedidos
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setFilterDelayedOnly((prev) => !prev);
                          setOrderDelayFilter('all');
                        }}
                        className={`px-2 py-1.5 text-xs font-bold rounded-xs border transition-colors cursor-pointer flex items-center gap-1 ${
                          filterDelayedOnly || orderDelayFilter === 'delayed_7d'
                            ? 'bg-red-100 border-red-300 text-red-800'
                            : 'bg-white border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C]'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                        <span>Demorados ({delayedOrdersCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOrderBlockFilter((prev) => (prev === 'blocked' ? 'all' : 'blocked'))
                        }
                        className={`px-2 py-1.5 text-xs font-bold rounded-xs border transition-colors cursor-pointer flex items-center gap-1 ${
                          orderBlockFilter === 'blocked'
                            ? 'bg-amber-100 border-amber-400 text-amber-950'
                            : 'bg-white border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C]'
                        }`}
                      >
                        <Lock className="w-3 h-3 text-amber-700" />
                        <span>Bloqueados ({blockedOrdersCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOrderRejectionFilter('todos');
                          setBoardSubTab('history');
                          setRequestedOrderHistoryFolder({
                            key: REJECTED_HISTORY_FOLDER_KEY,
                            nonce: Date.now(),
                          });
                        }}
                        className={`px-2 py-1.5 text-xs font-bold rounded-xs border transition-colors cursor-pointer flex items-center gap-1 ${
                          boardSubTab === 'history' && requestedOrderHistoryFolder?.key === REJECTED_HISTORY_FOLDER_KEY
                            ? 'bg-red-700 border-red-800 text-white'
                            : 'bg-white border-[#DCD4C9] text-[#6F6860] hover:text-red-700 hover:border-red-300'
                        }`}
                        title="Abrir carpeta de seguimientos rechazados en el Historial"
                      >
                        <Ban className="w-3 h-3" />
                        <span>Rechazados ({rejectedOrdersCount})</span>
                      </button>
                    </>
                  }
                  rightActions={
                    <>
                      <label
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs border text-xs font-bold cursor-pointer select-none transition-colors ${
                          compactView
                            ? 'bg-[#18231C] text-white border-[#18231C]'
                            : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                        }`}
                        title="Achicar tarjetas para ver solo los nombres de las empresas"
                      >
                        <input
                          type="checkbox"
                          checked={compactView}
                          onChange={(e) => setCompactView(e.target.checked)}
                          className="accent-[#FDB813] w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>Solo nombres</span>
                      </label>
                      <span className="text-[10px] font-bold text-[#8C827A] uppercase tabular-nums pl-1">
                        {boardSubTab === 'history'
                          ? `${historyOrders.length} hist.`
                          : `${activeKanbanOrders.length} activos`}
                      </span>
                    </>
                  }
                >
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Etiqueta</label>
                    <select
                      value={orderTagFilter}
                      onChange={(e) => setOrderTagFilter(e.target.value)}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="todos">Todas las etiquetas</option>
                      {availableOrderTagOptions.map((tg) => (
                        <option key={tg} value={tg}>
                          {tg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Demora / Seguimiento</label>
                    <select
                      value={filterDelayedOnly ? 'delayed_7d' : orderDelayFilter}
                      onChange={(e) => {
                        setFilterDelayedOnly(false);
                        setOrderDelayFilter(e.target.value as OrderDelayFilter);
                      }}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="all">Todas las demoras</option>
                      <option value="delayed_7d">Con demora (&gt;7 días en cotiz./seña)</option>
                      <option value="stale_7d">Sin movimiento (&gt;7 días)</option>
                      <option value="reminder_due">Recordatorio vencido / hoy</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Bloqueo</label>
                    <select
                      value={orderBlockFilter}
                      onChange={(e) => setOrderBlockFilter(e.target.value as OrderBlockFilter)}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="all">Todos</option>
                      <option value="blocked">Solo bloqueados / trabados</option>
                      <option value="unblocked">Solo sin bloqueo</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Estado Rechazo</label>
                    <select
                      value={orderRejectionFilter}
                      onChange={(e) => setOrderRejectionFilter(e.target.value as RejectionFilterMode)}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="todos">Todos</option>
                      <option value="activos">Solo no rechazados</option>
                      <option value="rechazados">Solo rechazados</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Cotización / Faltantes</label>
                    <select
                      value={orderQuoteFilter}
                      onChange={(e) => setOrderQuoteFilter(e.target.value as OrderQuoteFilter)}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="all">Todos los estados</option>
                      <option value="with_quote">Con cotización vinculada/PDF</option>
                      <option value="without_quote">Sin cotización</option>
                      <option value="client_approved">Aprobada por cliente</option>
                      <option value="with_shortages">Con faltantes pendientes</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Vendedor</label>
                    <select
                      value={sellerFilter}
                      disabled={crmScope === 'own_only'}
                      onChange={(e) => setSellerFilter(e.target.value)}
                      className={`w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 font-medium text-[#18231C] ${
                        crmScope === 'own_only' ? 'bg-neutral-100 cursor-not-allowed opacity-80' : 'bg-white'
                      }`}
                    >
                      {crmScope !== 'own_only' && <option value="todos">Todos los vendedores</option>}
                      {allOrderSellerNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Sucursal</label>
                    <select
                      value={branchFilter}
                      disabled={crmScope !== 'all'}
                      onChange={(e) => setBranchFilter(e.target.value)}
                      className={`w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 font-medium text-[#18231C] ${
                        crmScope !== 'all' ? 'bg-neutral-100 cursor-not-allowed opacity-80' : 'bg-white'
                      }`}
                    >
                      {crmScope === 'all' && <option value="todos">Todas las sucursales</option>}
                      {configuredBranchNames.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Etapa Kanban</label>
                    <select
                      value={orderStageFilter}
                      onChange={(e) => setOrderStageFilter(e.target.value)}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="todas">Todas las etapas</option>
                      {companyColumns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Tipo de Cliente</label>
                    <select
                      value={orderClientTypeFilter}
                      onChange={(e) => setOrderClientTypeFilter(e.target.value)}
                      className="w-full text-xs border border-[#DCD4C9] rounded-xs px-2 py-1.5 bg-white text-[#18231C] font-medium"
                    >
                      <option value="todos">Todos</option>
                      <option value="empresa">Empresas</option>
                      <option value="consumidor_final">Consumidor Final</option>
                    </select>
                  </div>
                </CompactFilterBar>
              );
            })()}

            {/* Excel Notification Banner */}
            {excelNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs flex items-center justify-between gap-2 text-xs text-emerald-950 animate-fadeIn">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold">{excelNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setExcelNotice(null)}
                  className="text-emerald-700 hover:text-emerald-900 font-bold text-xs cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {boardSubTab === 'history' ? (
              <HistoryFolderBrowser<CRMOrder>
                testId="orders-history-folders"
                title="Historial de Seguimientos (Cerrados y Rechazados)"
                subtitle="Explorá los seguimientos cerrados por fecha y local, o abrí la carpeta Rechazados para revisar los descartados con su motivo."
                totalCount={historyOrders.length}
                itemLabelSingular="pedido"
                itemLabelPlural="pedidos"
                topLevelKind="date"
                subLevelKind="branch"
                topLevelLabelPlural="carpetas"
                subLevelLabelPlural="locales"
                folders={historyOrderFolders}
                allItems={historyOrders}
                requestedTopFolder={requestedOrderHistoryFolder}
                emptyMessage="No hay pedidos cerrados o rechazados en el historial con los filtros actuales."
                showUnitsSummary
                showMoneySummary
                renderItems={(items) => (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-[#DCD4C9] bg-[#FAF8F5] text-[10px] uppercase text-[#6F6860]">
                          <th className="py-2.5 px-3 font-bold">Emisión / Estado</th>
                          <th className="py-2.5 px-3 font-bold">Código / Empresa</th>
                          <th className="py-2.5 px-3 font-bold">Sucursal / Asesor</th>
                          <th className="py-2.5 px-3 font-bold text-right">Unid.</th>
                          <th className="py-2.5 px-3 font-bold text-right">Monto</th>
                          <th className="py-2.5 px-3 font-bold text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE5DC]">
                        {items.map((ord) => {
                          const moneyInfo = getOrderMoneyInfo(ord);
                          const ordRejected = isOrderRejected(ord);
                          const ordRejectionReason = getOrderRejectionReason(ord);
                          const retiredIso = ord.retiredAt || ord.archivedAt || ord.updatedAt;
                          const rejectedIso = ord.rejectedAt || ord.clientRejectionDate || ord.updatedAt;
                          const cleanPhone = String(ord.clientPhone || '').replace(/\D/g, '');
                          const waHref = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(
                            `Hola ${ord.clientName}, te escribimos de Pampero Gran Mendoza por tu pedido anterior ${ord.trackingCode || ord.orderNumber || `#${ord.id.slice(-6)}`}. ¿Cómo viene el stock de indumentaria? ¿Necesitás cotizar reposición?`
                          )}`;
                          return (
                            <tr key={ord.id} className={ordRejected ? 'bg-red-50/35 hover:bg-red-50/70' : 'hover:bg-[#FAF8F5]'}>
                              <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-[#4A453F]">
                                <div>{ord.date ? String(ord.date).slice(0, 10) : '-'}</div>
                                {ordRejected ? (
                                  <div className="text-[10px] text-red-700 font-bold">
                                    Rech.: {rejectedIso ? String(rejectedIso).slice(0, 10) : '-'}
                                  </div>
                                ) : (
                                  retiredIso && (
                                    <div className="text-[10px] text-emerald-700 font-semibold">
                                      Ret.: {String(retiredIso).slice(0, 10)}
                                    </div>
                                  )
                                )}
                              </td>
                              <td className="py-2.5 px-3 min-w-[200px]">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813]">
                                    {ord.trackingCode || ord.orderNumber || `#${ord.id.slice(-6)}`}
                                  </span>
                                  {ordRejected && (
                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-red-700 text-white inline-flex items-center gap-1">
                                      <Ban className="w-2.5 h-2.5" />
                                      <span>Rechazado</span>
                                    </span>
                                  )}
                                  {ord.quotePdfUrl && (
                                    <span className="text-[9px] font-bold px-1 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[#4A453F]">
                                      PDF
                                    </span>
                                  )}
                                  {ord.invoicePdfUrl && (
                                    <span className="text-[9px] font-bold px-1 py-0.5 rounded-xs bg-emerald-50 border border-emerald-300 text-emerald-800">
                                      FAC
                                    </span>
                                  )}
                                </div>
                                <div className="font-bold text-[#18231C] mt-0.5">{fixUtf8Encoding(ord.clientName)}</div>
                                {ordRejected && ordRejectionReason && (
                                  <div className="text-[10px] text-red-800 italic mt-0.5 max-w-[320px]">
                                    Motivo: &ldquo;{fixUtf8Encoding(ordRejectionReason)}&rdquo;
                                    {ord.rejectedBy ? ` · ${fixUtf8Encoding(ord.rejectedBy)}` : ''}
                                  </div>
                                )}
                                {ord.companyLocation && (
                                  <div className="text-[10px] text-[#6F6860] truncate max-w-[240px]">
                                    {fixUtf8Encoding(ord.companyLocation)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-[11px]">
                                <div className="font-semibold text-[#18231C]">{fixUtf8Encoding(ord.branch || 'Maipú')}</div>
                                <div className="text-[#6F6860]">
                                  {fixUtf8Encoding(ord.seller || 'Sin asignar')}
                                  {ord.secondaryCollaborator ? ` · ${fixUtf8Encoding(ord.secondaryCollaborator)}` : ''}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#18231C]">
                                {ord.totalUnits || 0} u.
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                                <div className="font-bold text-[#18231C]">
                                  $ {moneyInfo.displayAmount.toLocaleString('es-AR')}
                                </div>
                                <div className="text-[9px] font-sans uppercase text-[#6F6860]">
                                  {moneyInfo.billingLabel || moneyInfo.shortTag}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xs text-[10px] font-bold inline-flex items-center gap-1"
                                    title="Re-contactar al cliente por WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>Re-contactar</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleRepeatOrderFromHistory(ord)}
                                    className="px-2 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    title="Crear una nueva cotización/pedido para este cliente"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>Nuevo Pedido</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setViewingOrder(ord)}
                                    className="px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Ficha</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOrderForDetail(ord)}
                                    className="px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Editar</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRestoreOrderFromHistory(ord)}
                                    className="px-2 py-1 bg-[#FAF8F5] hover:bg-amber-50 border border-[#DCD4C9] text-[#B9522F] rounded-xs text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    title="Volver a mostrar este pedido en el Kanban activo"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Restaurar</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              />
            ) : (
            <>
            {/* Top Horizontal Scrollbar Controls for Kanban */}
            <div className="bg-white border border-[#DCD4C9] rounded-xs px-3 py-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    boardBodyScrollRef.current?.scrollBy({ left: -340, behavior: 'smooth' })
                  }
                  className="p-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer shrink-0 transition-colors"
                  title="Desplazar tablero hacia la izquierda"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div
                  ref={boardTopScrollRef}
                  onScroll={() => {
                    if (isSyncingBoardScrollRef.current) return;
                    if (boardBodyScrollRef.current && boardTopScrollRef.current) {
                      isSyncingBoardScrollRef.current = true;
                      boardBodyScrollRef.current.scrollLeft = boardTopScrollRef.current.scrollLeft;
                      requestAnimationFrame(() => {
                        isSyncingBoardScrollRef.current = false;
                      });
                    }
                  }}
                  className="overflow-x-auto overflow-y-hidden h-3 bg-[#FAF8F5] rounded-xs border border-[#ECE5DC] flex-1"
                  title="Barra de desplazamiento horizontal del tablero"
                >
                  <div style={{ width: `${boardScrollContentWidth}px`, height: '1px' }} />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    boardBodyScrollRef.current?.scrollBy({ left: 340, behavior: 'smooth' })
                  }
                  className="p-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer shrink-0 transition-colors"
                  title="Desplazar tablero hacia la derecha"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Kanban Board Columns */}
            <div
              ref={boardBodyScrollRef}
              onScroll={() => {
                if (isSyncingBoardScrollRef.current) return;
                if (boardTopScrollRef.current && boardBodyScrollRef.current) {
                  isSyncingBoardScrollRef.current = true;
                  boardTopScrollRef.current.scrollLeft = boardBodyScrollRef.current.scrollLeft;
                  requestAnimationFrame(() => {
                    isSyncingBoardScrollRef.current = false;
                  });
                }
              }}
              className="flex-1 overflow-x-auto pb-4"
            >
              <div
                className={`grid gap-4 w-full ${
                  companyColumns.length <= 4 ? 'min-w-[880px]' : 'min-w-[1150px]'
                }`}
                style={{
                  gridTemplateColumns:
                    companyColumns.length <= 4
                      ? `repeat(${companyColumns.length}, minmax(0, 1fr))`
                      : `repeat(${companyColumns.length}, minmax(280px, 1fr))`,
                }}
              >
                {companyColumns.map((col) => {
                  const sortDir = colSortDir[col.id] || 'desc';
                  const isArchiveCol = isDeliveredArchiveCol(col.id);
                  const columnOrders = activeKanbanOrders
                    .filter((o) => resolveOrderColumnId(o) === col.id)
                    .sort((a, b) => {
                      const ta = new Date(a.date || a.createdAt || 0).getTime() || 0;
                      const tb = new Date(b.date || b.createdAt || 0).getTime() || 0;
                      return sortDir === 'desc' ? tb - ta : ta - tb;
                    });
                  const isDragOver = dragOverColumn === col.id;
                  return (
                    <div
                      key={col.id}
                      data-board-col-id={col.id}
                      className={`rounded-sm border flex flex-col min-h-[520px] transition-colors min-w-0 ${
                        isDragOver
                          ? 'border-[#18231C] bg-[#18231C]/5'
                          : 'border-[#DCD4C9] bg-[#ECE5DC]/35'
                      }`}
                      onDragOver={(e) => handleDragOver(e, col.id)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleDrop(e, col.id as CRMOrderStatus)}
                    >
                      {/* Uniform-Height Column Header */}
                      <div className="h-[84px] px-3.5 py-2.5 border-b border-[#DCD4C9] rounded-t-sm bg-white flex flex-col justify-between shrink-0">
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                              style={{ backgroundColor: col.color }}
                            />
                            <span
                              title={fixUtf8Encoding(col.label)}
                              className="font-bold text-xs uppercase tracking-wider text-[#18231C] leading-tight line-clamp-2"
                            >
                              {fixUtf8Encoding(col.label)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setColSortDir((prev) => ({
                                  ...prev,
                                  [col.id]: sortDir === 'desc' ? 'asc' : 'desc',
                                }))
                              }
                              className="p-1 rounded-xs bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C] cursor-pointer transition-colors"
                              title={
                                sortDir === 'desc'
                                  ? 'Ordenado: Más nuevo primero (clic para cambiar a más viejo primero)'
                                  : 'Ordenado: Más viejo primero (clic para cambiar a más nuevo primero)'
                              }
                            >
                              {sortDir === 'desc' ? (
                                <ArrowDown className="w-3 h-3" />
                              ) : (
                                <ArrowUp className="w-3 h-3" />
                              )}
                            </button>
                            <span className="px-2 py-0.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[11px] font-mono font-bold tabular-nums shrink-0">
                              {columnOrders.length}
                            </span>
                          </div>
                        </div>
                        <p
                          title={col.description ? fixUtf8Encoding(col.description) : undefined}
                          className="text-[10px] text-[#6F6860] leading-snug line-clamp-2"
                        >
                          {col.description ? fixUtf8Encoding(col.description) : '\u00A0'}
                        </p>
                      </div>

                      {/* Cards */}
                      <div className="p-2.5 flex-1 overflow-y-auto space-y-2.5 min-h-[300px]">
                        {columnOrders.map((order) => {
                          const daysOld = Math.floor(
                            (Date.now() - new Date(order.date).getTime()) / (1000 * 60 * 60 * 24)
                          );
                          const isDelayed =
                            daysOld > 7 && (order.status === 'cotizacion' || order.status === 'sena_50');

                          const paymentInfo = getOrderPaymentInfo(order);

                          if (compactView) {
                            return (
                              <div
                                key={order.id}
                                draggable
                                onDragStart={(e) => handleDragStart(e, order.id)}
                                onClick={() => setViewingOrder(order)}
                                className={`relative overflow-hidden bg-white rounded-sm px-3 py-2 border hover:border-[#18231C] shadow-2xs transition-all cursor-pointer flex items-center justify-between gap-2 select-none ${
                                  isDelayed
                                    ? 'border-rose-300'
                                    : paymentInfo.paidPct >= 100
                                    ? 'border-emerald-400'
                                    : 'border-[#DCD4C9]'
                                }`}
                              >
                                {paymentInfo.paidPct > 0 && (
                                  <div
                                    aria-hidden="true"
                                    style={{ width: `${paymentInfo.paidPct}%`, backgroundColor: '#DCFCE7' }}
                                    className={`absolute inset-y-0 left-0 pointer-events-none transition-all duration-300 z-0 ${
                                      paymentInfo.paidPct < 100 ? 'border-r border-emerald-300/80' : ''
                                    }`}
                                  />
                                )}
                                <div className="relative z-10 min-w-0 flex-1">
                                  <span className="font-bold text-xs text-[#18231C] block truncate uppercase">
                                    {fixUtf8Encoding(order.clientName)}
                                  </span>
                                  <div className="flex items-center gap-2 text-[10px] font-mono text-[#6F6860] truncate">
                                    <span className="truncate">
                                      {order.trackingCode || order.orderNumber || `#${order.id.slice(-6)}`}
                                    </span>
                                    {paymentInfo.paidPct > 0 && (
                                      <span className="text-emerald-800 font-bold shrink-0">
                                        · Pagado {paymentInfo.paidPct}%
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setViewingOrder(order);
                                  }}
                                  className="relative z-10 p-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] rounded-xs text-[#18231C] border border-[#DCD4C9] cursor-pointer shrink-0"
                                  title="Ver ficha completa"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          }

                          const orderShortages = getOrderShortagesList(order);
                          const pendingShortagesCount = orderShortages.filter((s) => s.status !== 'recibido').length;
                          const allShortagesArrived = orderShortages.length > 0 && pendingShortagesCount === 0;
                          const inPrepStage = isOrderInPrepStage(order);
                          const effectivePrepTags = Array.from(
                            new Set([
                              ...(Array.isArray(order.prepTags) ? order.prepTags : []),
                              ...(pendingShortagesCount > 0 ? ['esperando_pedido'] : []),
                            ])
                          );
                          const moneyInfo = getOrderMoneyInfo(order);

                          const normalizedApproval = normalizeClientApprovalStatus(order.clientApprovalStatus);
                          const orderRejected = isOrderRejected(order);
                          const orderRejectionDetail = getOrderRejectionReason(order);

                          const hasCalmDetails = Boolean(
                            order.companyLocation ||
                            order.locationUrl ||
                            order.blockReason ||
                            order.observations ||
                            order.reminderDate ||
                            orderShortages.length > 0 ||
                            moneyInfo.billingLabel ||
                            normalizedApproval === 'aprobada' ||
                            orderRejected
                          );

                          return (
                            <div
                              key={order.id}
                              draggable
                              onDragStart={(e) => handleDragStart(e, order.id)}
                              onClick={() => setViewingOrder(order)}
                              className={`relative overflow-hidden p-3 rounded-sm border bg-white shadow-2xs cursor-grab active:cursor-grabbing hover:shadow-sm transition-all select-none ${
                                orderRejected
                                  ? 'border-red-500 hover:border-red-700 bg-red-50/25'
                                  : isDelayed
                                  ? 'border-rose-300 hover:border-rose-500'
                                  : paymentInfo.paidPct >= 100
                                  ? 'border-emerald-400 hover:border-emerald-700'
                                  : normalizedApproval === 'aprobada'
                                  ? 'border-emerald-300 hover:border-emerald-600'
                                  : 'border-[#DCD4C9] hover:border-[#18231C]'
                              }`}
                            >
                              {paymentInfo.paidPct > 0 && (
                                <div
                                  aria-hidden="true"
                                  style={{ width: `${paymentInfo.paidPct}%`, backgroundColor: '#DCFCE7' }}
                                  className={`absolute inset-y-0 left-0 pointer-events-none transition-all duration-300 z-0 ${
                                    paymentInfo.paidPct < 100 ? 'border-r border-emerald-300/80' : ''
                                  }`}
                                />
                              )}
                              <div className="relative z-10 space-y-2">
                              {/* Line 1: Tracking Code + Quiet Status Flags */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {order.clientType === 'empresa' ? (
                                    <Building2 className="w-3 h-3 text-[#6F6860] shrink-0" />
                                  ) : (
                                    <User className="w-3 h-3 text-[#6F6860] shrink-0" />
                                  )}
                                  <span
                                    className={`text-[10px] font-mono font-bold truncate ${
                                      isValidStructuredTrackingCode(order.trackingCode)
                                        ? 'px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813]'
                                        : 'text-[#6F6860]'
                                    }`}
                                    title={order.trackingCode ? `Código: ${order.trackingCode}` : undefined}
                                  >
                                    {order.trackingCode || order.orderNumber || `#${order.id.slice(-6)}`}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 text-[10px] font-semibold shrink-0">
                                  {order.quotePdfUrl && (
                                    <span className="text-[#4A453F]" title="Cotización oficial en PDF adjunta">
                                      PDF
                                    </span>
                                  )}
                                  {isOrderStage2OrLater(order) && order.invoicePdfUrl && (
                                    <span className="text-emerald-800 font-bold" title="Factura adjunta">
                                      FAC
                                    </span>
                                  )}
                                  {normalizedApproval === 'aprobada' && (
                                    <span className="px-1.5 py-0.5 rounded-xs bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                                      ✓ Aceptada
                                    </span>
                                  )}
                                  {normalizedApproval === 'rechazada' && (
                                    <span className="px-1.5 py-0.5 rounded-xs bg-rose-50 border border-rose-200 text-rose-800 font-bold">
                                      ✕ Rechazada
                                    </span>
                                  )}
                                  {isDelayed && (
                                    <span className="text-rose-700 font-bold tabular-nums">
                                      {daysOld}d demorado
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Line 2: Client Title + Single Summary Row */}
                              <div>
                                <h4 className="font-bold text-sm text-[#18231C] leading-snug">
                                  {fixUtf8Encoding(order.clientName)}
                                </h4>
                                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#6F6860]">
                                  <span className="truncate">
                                    <strong className="text-[#18231C] font-semibold tabular-nums">
                                      {order.totalUnits} u.
                                    </strong>
                                    {' · '}
                                    {fixUtf8Encoding(order.seller || 'Sin asignar')}
                                    {order.secondaryCollaborator ? ` · Col.: ${fixUtf8Encoding(order.secondaryCollaborator)}` : ''}
                                    {order.branch ? ` · ${fixUtf8Encoding(order.branch)}` : ''}
                                  </span>
                                  <span className="font-mono font-bold text-[#18231C] tabular-nums shrink-0" title={moneyInfo.amountLabel}>
                                    <span className="text-[9px] font-sans uppercase text-[#6F6860] mr-1">
                                      {moneyInfo.shortTag}
                                    </span>
                                    $ {moneyInfo.displayAmount.toLocaleString('es-AR')}
                                  </span>
                                </div>

                                {paymentInfo.paidPct > 0 && (
                                  <div
                                    className="mt-1 flex items-center justify-between gap-2 text-[10px] font-bold text-emerald-900"
                                    title={`Pagado: $${paymentInfo.rawPaid.toLocaleString('es-AR')} de $${paymentInfo.refTotal.toLocaleString('es-AR')}`}
                                  >
                                    <span className="inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                                      <span>
                                        {paymentInfo.paidPct >= 100
                                          ? 'Pagado 100%'
                                          : `Pagado ${paymentInfo.paidPct}%`}
                                      </span>
                                    </span>
                                    <span className="font-mono tabular-nums text-emerald-950">
                                      $ {paymentInfo.rawPaid.toLocaleString('es-AR')}
                                    </span>
                                  </div>
                                )}

                                {(() => {
                                  const linkedQuoteForCard = findLinkedQuoteForOrder(order, priceQuotes);
                                  const effPayMethod = normalizeExpectedPaymentMethod(
                                    order.expectedPaymentMethod || linkedQuoteForCard?.expectedPaymentMethod
                                  );
                                  const effPayNotes = (
                                    order.expectedPaymentNotes ||
                                    linkedQuoteForCard?.expectedPaymentNotes ||
                                    ''
                                  ).trim();
                                  if (effPayMethod === 'a_definir' && !effPayNotes) return null;
                                  const payOpt = getExpectedPaymentOption(effPayMethod);
                                  return (
                                    <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                                      <span
                                        title={`Medio de pago previsto: ${formatExpectedPaymentSummary(effPayMethod, effPayNotes)}`}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 border rounded-xs text-[9px] font-bold uppercase ${payOpt.badgeClass}`}
                                      >
                                        <CreditCard className="w-2.5 h-2.5 shrink-0" />
                                        <span>{payOpt.shortLabel}</span>
                                        {effPayNotes && (
                                          <span className="normal-case font-semibold opacity-80 truncate max-w-[120px]">
                                            · {effPayNotes}
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                  );
                                })()}

                                {/* Prep tags solo activos en Producción (Etapa 3) */}
                                {inPrepStage && effectivePrepTags.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1.5">
                                    {effectivePrepTags.includes('en_taller') && (
                                      <span className="px-1.5 py-0.5 rounded-xs text-[9px] font-bold uppercase bg-indigo-50 border border-indigo-200 text-indigo-900">
                                        En taller
                                      </span>
                                    )}
                                    {effectivePrepTags.includes('en_bordados') && (
                                      <span className="px-1.5 py-0.5 rounded-xs text-[9px] font-bold uppercase bg-purple-50 border border-purple-200 text-purple-900">
                                        En bordados
                                      </span>
                                    )}
                                    {effectivePrepTags.includes('esperando_pedido') && (
                                      <span className="px-1.5 py-0.5 rounded-xs text-[9px] font-bold uppercase bg-amber-50 border border-amber-300 text-amber-950">
                                        Esperando pedido
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Line 3: Single Quiet Neutral Details Block */}
                              {hasCalmDetails && (
                                <div className={`${paymentInfo.paidPct > 0 ? 'bg-white/80' : 'bg-[#FAF8F5]'} border border-[#ECE5DC] rounded-xs px-2.5 py-2 space-y-1 text-[11px] text-[#4A453F]`}>
                                  {normalizedApproval === 'aprobada' && (
                                    <div className="flex items-center gap-1.5 text-emerald-800 font-bold text-[10px]">
                                      <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-600" />
                                      <span>
                                        Cliente aceptó cotización
                                        {order.clientApprovalDate ? ` (${formatDateTime(order.clientApprovalDate)})` : ''}
                                      </span>
                                    </div>
                                  )}

                                  {orderRejected && (
                                    <div className="text-red-800 text-[10px] space-y-0.5 bg-red-50/90 border border-red-200 rounded-xs px-2 py-1">
                                      <div className="flex items-center gap-1.5 font-black uppercase tracking-wide">
                                        <Ban className="w-3 h-3 shrink-0 text-red-600" />
                                        <span>Rechazado</span>
                                      </div>
                                      {orderRejectionDetail && (
                                        <p className="line-clamp-2 italic text-red-900 pl-4">
                                          "{fixUtf8Encoding(orderRejectionDetail)}"
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  {moneyInfo.billingLabel && (
                                    <div className="flex items-center justify-between gap-1.5 text-[10px] font-bold text-emerald-800">
                                      <span className="flex items-center gap-1">
                                        <Receipt className="w-3 h-3 shrink-0" />
                                        <span>{moneyInfo.billingLabel}</span>
                                      </span>
                                      {order.invoicePdfUrl && <span>PDF adjunto</span>}
                                    </div>
                                  )}

                                  {allShortagesArrived && (
                                    <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-[10px]">
                                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                                      <span>Mercadería faltante recibida ({orderShortages.length})</span>
                                    </div>
                                  )}

                                  {pendingShortagesCount > 0 && (() => {
                                    const pendingTemplate = (st?.crmShortagePendingText || 'faltante(s) pendiente(s) de recepción').trim();
                                    const pendingText = pendingTemplate.includes('{n}')
                                      ? pendingTemplate.replace(/\{n\}/g, String(pendingShortagesCount))
                                      : `${pendingShortagesCount} ${pendingTemplate}`;
                                    return (
                                      <div className="flex items-center gap-1.5 text-amber-900 font-semibold text-[10px]">
                                        <PackageX className="w-3 h-3 shrink-0 text-amber-700" />
                                        <span>{pendingText}</span>
                                      </div>
                                    );
                                  })()}

                                  {(order.companyLocation || order.locationUrl) && (
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span className="truncate flex items-center gap-1.5">
                                        <MapPin className="w-3 h-3 text-[#6F6860] shrink-0" />
                                        <span className="truncate">{fixUtf8Encoding(order.companyLocation || 'Ubicación cargada')}</span>
                                      </span>
                                      {order.locationUrl && (
                                        <a
                                          href={order.locationUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="text-[#18231C] hover:underline font-bold shrink-0 flex items-center gap-0.5 text-[10px]"
                                        >
                                          <span>Mapa</span>
                                          <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      )}
                                    </div>
                                  )}

                                  {order.blockReason && (
                                    <div className="flex items-start gap-1.5 text-rose-700 font-semibold">
                                      <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                                      <span className="line-clamp-2">
                                        Bloqueado: {fixUtf8Encoding(order.blockReason)}
                                      </span>
                                    </div>
                                  )}

                                  {order.observations && !order.blockReason && (
                                    <div className="flex items-start gap-1.5 text-[#4A453F]">
                                      <MessageSquare className="w-3 h-3 text-[#6F6860] shrink-0 mt-0.5" />
                                      <span className="line-clamp-2 leading-snug">
                                        {order.observationDate ? `${order.observationDate} · ` : ''}
                                        {fixUtf8Encoding(order.observations)}
                                      </span>
                                    </div>
                                  )}

                                  {order.reminderDate && (
                                    <div className="flex items-center gap-1.5 text-[#18231C] font-semibold">
                                      <Bell className="w-3 h-3 text-[#6F6860] shrink-0" />
                                      <span className="truncate tabular-nums">
                                        Recordatorio: {order.reminderDate}{order.reminderTime ? ` ${order.reminderTime}hs` : ''}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Line 4: Unified Calm Button Bar */}
                              <div className="pt-2 border-t border-[#ECE5DC] flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-1 min-w-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setViewingOrder(order);
                                    }}
                                    className="px-1.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer flex items-center gap-1 text-[10px] font-bold transition-colors"
                                    title="Ver ficha completa"
                                  >
                                    <Eye className="w-3 h-3 shrink-0" />
                                    <span>Ficha</span>
                                  </button>
                                  <a
                                    href={`https://wa.me/?text=${encodeURIComponent(`Hola ${order.clientName}, te escribimos de Pampero Gran Mendoza para actualizarte sobre tu pedido ${order.trackingCode || order.orderNumber || `#${order.id.slice(-6)}`} (Estado: ${col.label}). ${moneyInfo.amountLabel}: $${moneyInfo.displayAmount.toLocaleString('es-AR')}. ¿Tenés alguna consulta?`)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="px-1.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-[10px] font-bold flex items-center gap-1 transition-colors"
                                    title="Avisar al cliente por WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3 text-[#18231C] shrink-0" />
                                    <span>WhatsApp</span>
                                  </a>
                                </div>

                                {(() => {
                                  const currentOrderCol = resolveOrderColumnId(order);
                                  const currentIndex = companyColumns.findIndex((c) => c.id === currentOrderCol);
                                  const nextCol = currentIndex >= 0 && currentIndex < companyColumns.length - 1 ? companyColumns[currentIndex + 1] : null;
                                  if (!nextCol) return null;
                                  const rawFirst = fixUtf8Encoding(nextCol.label.split('/')[0].replace(/^En\s+/i, '').trim().split(' ')[0]);
                                  return (
                                    <button
                                      type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          const auth = await ensureBranchOperatorSession(
                                            userSession,
                                            allStaffEmployees,
                                            `Validá tu contraseña de colaborador para avanzar el pedido a "${fixUtf8Encoding(nextCol.label)}".`
                                          );
                                          if (!auth.ok) return;
                                          const baseUpdated = sanitizeObjectEncoding({
                                            ...order,
                                            status: nextCol.id as CRMOrderStatus,
                                            columnId: nextCol.id,
                                            ...(isCurrentBranchAccount && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
                                            updatedAt: new Date().toISOString(),
                                          });
                                          const updated = applyAutoArchiveFlags(baseUpdated, nextCol.id);
                                          setOrders((prev) => [updated, ...prev.filter((o) => o.id !== order.id)]);
                                          saveCRMOrder(updated).catch(console.error);
                                          archiveOriginVisitOnOrderAdvance(updated, nextCol.id).catch(console.error);
                                          if (updated.archivedToHistory) {
                                            setExcelNotice(
                                              `Pedido ${updated.trackingCode || updated.orderNumber || updated.id} (${updated.clientName}) marcado como retirado y movido al Historial.`
                                            );
                                            setTimeout(() => setExcelNotice(null), 5000);
                                          }
                                          recordAuditLog({
                                            userName: (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser,
                                            module: 'CRM / Kanban',
                                            action: 'Avanzar Fase',
                                            details: `Pedido ${order.trackingCode || order.orderNumber || order.id} (${order.clientName || 'Cliente'}) avanzado a etapa "${nextCol.label}"`,
                                            metadata: { orderId: order.id, toStatus: nextCol.id }
                                          });
                                        }}
                                      className="px-2.5 py-1 bg-[#18231C] hover:bg-black text-white rounded-xs text-[10px] font-bold uppercase tracking-tight flex items-center gap-1 transition-colors cursor-pointer shrink-0 max-w-full ml-auto"
                                      title={`Avanzar a ${fixUtf8Encoding(nextCol.label)}`}
                                    >
                                      <span className="truncate">{rawFirst}</span>
                                      <ArrowRight className="w-2.5 h-2.5 shrink-0 text-[#FDB813]" />
                                    </button>
                                  );
                                })()}
                              </div>
                              </div>
                            </div>
                          );
                        })}

                        {columnOrders.length === 0 && (
                          <div
                            className={`p-6 text-center text-[11px] text-[#8C827A] border border-dashed rounded-sm space-y-2 ${
                              isDragOver ? 'border-[#18231C] bg-[#18231C]/5' : 'border-[#DCD4C9]'
                            }`}
                          >
                            <div>
                              {isDragOver
                                ? 'Soltar aquí'
                                : isArchiveCol
                                  ? 'Soltá aquí un pedido retirado para enviarlo al Historial'
                                  : 'Sin pedidos en esta fase'}
                            </div>
                            {isArchiveCol && historyOrders.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setBoardSubTab('history')}
                                className="px-2.5 py-1 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-bold text-[#18231C] cursor-pointer inline-flex items-center gap-1"
                              >
                                <Archive className="w-3 h-3 text-[#B9522F]" />
                                <span>Ver en Historial ({historyOrders.length})</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </>
            )}
          </div>
        )}

        {/* === TAB 1: VISITAS COMERCIALES (KANBAN) === */}
        {activeTab === 'visits' && (
          <CRMTabErrorBoundary
            tabKey="visits"
            onRetry={() => {
              try {
                const raw = JSON.parse(localStorage.getItem('pampero_lead_visits') || '[]');
                if (Array.isArray(raw)) {
                  setVisits(raw.map((v, idx) => normalizeLeadVisit(v, idx)));
                }
              } catch {
                setVisits([]);
              }
            }}
          >
            <CRMVisitsTab
              visits={visits}
              accentColor={accent}
              userSession={userSession}
              crmScope={crmScope}
              isHeadquartersUser={isHeadquartersUser}
              assignedBranch={assignedBranch}
              assignedSellerName={assignedSellerName}
              activeOperatorName={activeOperator}
              collaboratorOptions={individualCollaborators}
              onPromoteToCompanies={handlePromoteVisitToCompanyOrder}
              onVisitsUpdated={setVisits}
              theme={theme}
              externalSubTab={visitsSubView}
              onExternalSubTabChange={setVisitsSubView}
            />
          </CRMTabErrorBoundary>
        )}

        {/* === TAB 3: TAREAS DEL EQUIPO (KANBAN) === */}
        {activeTab === 'tasks' && (
          <CRMTasksTab
            userSession={userSession}
            sellersList={sellersList}
            assignedBranch={assignedBranch}
            assignedSellerName={assignedSellerName}
            activeStaffUser={activeStaffUser}
            activeOperatorName={isCurrentBranchAccount ? activeOperator : ''}
            collaboratorOptions={individualCollaborators}
            isManager={isManager}
            canControlTasks={canControlTasks}
            crmScope={crmScope}
            isHeadquartersUser={isHeadquartersUser}
            theme={theme}
            externalSubTab={tasksSubView}
            onExternalSubTabChange={setTasksSubView}
          />
        )}

        {/* === TAB 4: CALENDARIO DE GESTIÓN === */}
        {activeTab === 'calendar' && (
          <CRMCalendarTab
            userSession={userSession}
            sellersList={sellersList}
            assignedBranch={assignedBranch}
            assignedSellerName={assignedSellerName}
            activeStaffUser={activeStaffUser}
            isManager={isManager}
            crmScope={crmScope}
            isHeadquartersUser={isHeadquartersUser}
            orders={orders}
            visits={visits}
            theme={theme}
            onNavigateTab={(tab) => setActiveTab(tab)}
            onOpenOrder={(ord) => {
              setActiveTab('board');
              setSelectedOrderForDetail(ord);
            }}
          />
        )}

        {/* === TAB 5: PEDIDOS A PROVEEDOR === */}
        {activeTab === 'suppliers' && (
          <CRMSupplierOrdersTab
            orders={supplierOrders}
            crmOrders={orders}
            accentColor={accent}
            theme={theme}
            products={catalogProducts}
            categories={categories}
            activeStaffUser={(isCurrentBranchAccount && activeOperator) ? activeOperator : activeStaffUser}
            externalSubTab={suppliersSubView}
            onExternalSubTabChange={setSuppliersSubView}
            onUpdateCrmOrder={(updated) =>
              setOrders((prev) => [updated, ...prev.filter((o) => o.id !== updated.id)])
            }
          />
        )}
          </div>
        </div>
      </div>

      {/* Notifications Popover / Panel */}
      <CRMNotificationsModal
        isOpen={showNotificationsModal}
        onClose={() => setShowNotificationsModal(false)}
        notifications={crmNotifications}
        readIds={readNotifIds}
        onMarkAsRead={handleMarkNotifAsRead}
        onMarkAllAsRead={handleMarkAllNotifsAsRead}
        onSelectOrder={(ord) => {
          const isMissingAmt = (Number(ord.totalEstimated) || 0) <= 0;
          if (isMissingAmt) {
            setSelectedOrderForDetail(ord);
          } else {
            setViewingOrder(ord);
          }
        }}
        onGoToVisits={() => setActiveTab('visits')}
        onGoToTasks={() => setActiveTab('tasks')}
        onOpenChat={onOpenChat}
        theme={theme}
        isAdmin={isCrmAdminUser}
        adminManagementMode={adminNotifMode}
        onToggleAdminMode={handleToggleAdminNotifMode}
        filteredOutRoutineCount={filteredOutRoutineCount}
      />

      {/* Read-Only Order Ficha Modal (with internal Editar Ficha button) */}
      {viewingOrder && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C]">
                    {viewingOrder.trackingCode || viewingOrder.orderNumber || `#${viewingOrder.id.slice(-6)}`}
                  </span>
                  <span className="text-[10px] uppercase font-bold text-[#DCD4C9]">
                    {fixUtf8Encoding(viewingOrder.branch || 'Maipú')}
                  </span>
                </div>
                <h4 className="font-bold text-base uppercase tracking-wider truncate mt-1">
                  {fixUtf8Encoding(viewingOrder.clientName)}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setViewingOrder(null)}
                className="text-white/70 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase text-[#8C827A]">Código de Seguimiento</span>
                <span className="font-mono font-black text-xs px-2 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813]">
                  {viewingOrder.trackingCode || viewingOrder.orderNumber || `#${viewingOrder.id.slice(-6)}`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 bg-[#FAF8F5] p-3 rounded-xs border border-[#DCD4C9]">
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Etapa / Estado</span>
                  <span className="font-bold text-[#18231C]">
                    {fixUtf8Encoding(
                      companyColumns.find((c) => c.id === ((viewingOrder as any).columnId || viewingOrder.status))?.label ||
                        viewingOrder.status
                    )}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Vendedor / Colaborador</span>
                  <span className="font-bold text-[#18231C]">{fixUtf8Encoding(viewingOrder.seller || 'Sin asignar')}</span>
                  {viewingOrder.secondaryCollaborator && (
                    <span className="block text-[11px] font-semibold text-indigo-800 mt-0.5">
                      Col. Individual: {fixUtf8Encoding(viewingOrder.secondaryCollaborator)}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block">Prendas</span>
                  <span className="font-bold text-[#18231C]">{viewingOrder.totalUnits || 0} unidades</span>
                </div>
                <div>
                  {(() => {
                    const mi = getOrderMoneyInfo(viewingOrder);
                    return (
                      <>
                        <span className="text-[10px] font-bold uppercase text-[#8C827A] block">{mi.amountLabel}</span>
                        <span className="font-bold text-emerald-700">$ {mi.displayAmount.toLocaleString('es-AR')}</span>
                        {mi.billingLabel && (
                          <span className="block text-[10px] font-bold text-emerald-800 mt-0.5">{mi.billingLabel}</span>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Control Rápido de Pago (Cobranza) */}
              {(() => {
                const mi = getOrderMoneyInfo(viewingOrder);
                const refTotal = Math.max(0, Number(mi.displayAmount) || 0);
                const livePaidNum = quickPaidChecked ? Math.max(0, Number(quickAmountPaid) || 0) : 0;
                const livePct =
                  refTotal > 0
                    ? Math.min(100, Math.round((livePaidNum / refTotal) * 100))
                    : livePaidNum > 0
                    ? 100
                    : 0;
                const liveRemaining = Math.max(0, refTotal - livePaidNum);
                return (
                  <div className="p-3 bg-white border border-emerald-200 rounded-xs space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={quickPaidChecked}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setQuickPaidChecked(checked);
                            if (checked && (!quickAmountPaid || Number(quickAmountPaid) <= 0) && refTotal > 0) {
                              setQuickAmountPaid(String(refTotal));
                            }
                            if (!checked) {
                              setQuickAmountPaid('');
                            }
                          }}
                          className="w-4 h-4 accent-emerald-700 cursor-pointer"
                        />
                        <span className="text-[11px] font-black uppercase text-[#18231C]">
                          ¿Se pagó este pedido?
                        </span>
                      </label>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-xs border ${
                          livePct >= 100
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            : livePct > 0
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-[#FAF8F5] text-[#6F6860] border-[#DCD4C9]'
                        }`}
                      >
                        {livePct >= 100 ? 'Pagado Total (100%)' : livePct > 0 ? `Pagado Parcial (${livePct}%)` : 'Sin pago registrado'}
                      </span>
                    </div>

                    {/* Preview barra de llenado proporcional */}
                    <div className="relative h-5 w-full rounded-xs border border-[#DCD4C9] bg-white overflow-hidden">
                      <div
                        style={{ width: `${livePct}%`, backgroundColor: '#DCFCE7' }}
                        className="absolute inset-y-0 left-0 transition-all duration-300"
                      />
                      <div className="relative z-10 h-full px-2 flex items-center justify-between text-[10px] font-bold text-[#18231C]">
                        <span>Abonado: $ {livePaidNum.toLocaleString('es-AR')}</span>
                        <span className="font-mono">
                          {refTotal > 0 ? `Resta: $ ${liveRemaining.toLocaleString('es-AR')} (${livePct}%)` : `${livePct}%`}
                        </span>
                      </div>
                    </div>

                    {quickPaidChecked && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                            ¿Cuánto se pagó? ($)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={quickAmountPaid}
                            onChange={(e) => setQuickAmountPaid(e.target.value)}
                            placeholder={refTotal > 0 ? String(refTotal) : '0'}
                            className="w-full px-2.5 py-1.5 text-xs font-mono font-bold border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-emerald-700"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                            Medio de pago
                          </label>
                          <select
                            value={quickPaymentMethod}
                            onChange={(e) => setQuickPaymentMethod(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white outline-none"
                          >
                            <option value="Transferencia">Transferencia</option>
                            <option value="Efectivo">Efectivo</option>
                            <option value="Cheque al día">Cheque al día</option>
                            <option value="Cheque diferido">Cheque diferido</option>
                            <option value="Cheque">Cheque</option>
                            <option value="Tarjeta de Débito">Tarjeta de Débito</option>
                            <option value="Tarjeta de Crédito">Tarjeta de Crédito</option>
                            <option value="Tarjeta">Tarjeta</option>
                            <option value="Cuenta Corriente">Cuenta Corriente</option>
                            <option value="Mixto">Mixto</option>
                            <option value="Otro">Otro</option>
                          </select>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                      <div className="flex items-center gap-1.5">
                        {refTotal > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setQuickPaidChecked(true);
                                setQuickAmountPaid(String(Math.round(refTotal * 0.5)));
                              }}
                              className="px-2 py-1 text-[10px] font-bold uppercase bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] text-[#18231C] rounded-xs cursor-pointer"
                            >
                              50% Seña
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setQuickPaidChecked(true);
                                setQuickAmountPaid(String(refTotal));
                              }}
                              className="px-2 py-1 text-[10px] font-bold uppercase bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] text-emerald-900 rounded-xs cursor-pointer"
                            >
                              100% Total
                            </button>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2 ml-auto">
                        {quickPaymentFeedback && (
                          <span className="text-[10px] font-bold text-emerald-700">{quickPaymentFeedback}</span>
                        )}
                        <button
                          type="button"
                          disabled={savingQuickPayment}
                          onClick={handleSaveQuickPayment}
                          className="px-3 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-white rounded-xs text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1"
                        >
                          <Save className="w-3 h-3 text-[#FDB813]" />
                          <span>{savingQuickPayment ? 'Guardando...' : 'Guardar Pago'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const viewShortages = getOrderShortagesList(viewingOrder);
                const pendingCount = viewShortages.filter((s) => s.status !== 'recibido').length;
                const viewInPrepStage = isOrderInPrepStage(viewingOrder);
                const viewPrepTags = Array.from(
                  new Set([
                    ...(Array.isArray(viewingOrder.prepTags) ? viewingOrder.prepTags : []),
                    ...(pendingCount > 0 ? ['esperando_pedido'] : []),
                  ])
                );
                return (
                  <>
                    {viewInPrepStage && viewPrepTags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {viewPrepTags.includes('en_taller') && (
                          <span className="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase bg-indigo-50 border border-indigo-200 text-indigo-900">
                            En taller
                          </span>
                        )}
                        {viewPrepTags.includes('en_bordados') && (
                          <span className="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase bg-purple-50 border border-purple-200 text-purple-900">
                            En bordados
                          </span>
                        )}
                        {viewPrepTags.includes('esperando_pedido') && (
                          <span className="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase bg-amber-50 border border-amber-300 text-amber-950">
                            Esperando pedido
                          </span>
                        )}
                      </div>
                    )}
                    {viewShortages.length > 0 && (
                      <div className={`p-2.5 rounded-xs border text-[11px] space-y-1 ${pendingCount === 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-950'}`}>
                        <div className="font-bold uppercase text-[10px] flex items-center justify-between">
                          <span>{pendingCount === 0 ? '✓ Faltantes recibidos en sucursal' : `Faltantes (${pendingCount} pendiente/s)`}</span>
                          <span>Total: {viewShortages.length}</span>
                        </div>
                        {viewShortages.slice(0, 4).map((sh) => (
                          <div key={sh.id} className="flex items-center justify-between text-[10px]">
                            <span className="truncate">{sh.quantity}x {sh.productName} ({sh.size}/{sh.color})</span>
                            <span className={`font-bold uppercase ${sh.status === 'recibido' ? 'text-emerald-700' : 'text-amber-800'}`}>
                              {sh.status === 'recibido' ? 'Recibido' : sh.status === 'pedido' ? 'Pedido' : 'Pendiente'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}

              {(viewingOrder.companyLocation || viewingOrder.locationUrl) && (
                <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xs space-y-1.5">
                  <span className="text-[10px] font-black uppercase text-blue-900 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-blue-700" />
                    <span>Ubicación de la Empresa (Entrega / Logística)</span>
                  </span>
                  <p className="text-xs font-semibold text-blue-950">
                    {fixUtf8Encoding(viewingOrder.companyLocation || 'Ubicación registrada')}
                  </p>
                  {viewingOrder.locationUrl && (
                    <a
                      href={viewingOrder.locationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-700 hover:bg-blue-800 text-white rounded-xs text-[11px] font-bold"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Abrir Ubicación en Google Maps</span>
                    </a>
                  )}
                </div>
              )}

              {viewingOrder.blockReason && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-xs text-red-900 font-semibold">
                  ⚠ Bloqueado: {fixUtf8Encoding(viewingOrder.blockReason)}
                </div>
              )}

              {(viewingOrder.observations || viewingOrder.reminderDate || (viewingOrder.observationHistory && viewingOrder.observationHistory.length > 0)) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase text-[#8C827A]">
                      Observaciones {viewingOrder.observationDate ? `(${viewingOrder.observationDate})` : ''}
                    </span>
                    {viewingOrder.reminderDate && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 text-amber-950 border border-amber-300 rounded-xs flex items-center gap-1">
                        <Bell className="w-3 h-3 text-[#B9522F]" />
                        Recordatorio: {viewingOrder.reminderDate} {viewingOrder.reminderTime || ''}
                      </span>
                    )}
                  </div>
                  {viewingOrder.observations && (
                    <p className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#18231C] whitespace-pre-wrap">
                      {fixUtf8Encoding(viewingOrder.observations)}
                    </p>
                  )}
                  {Array.isArray(viewingOrder.observationHistory) && viewingOrder.observationHistory.length > 1 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto pt-1">
                      <span className="text-[9px] font-bold uppercase text-[#8C827A] block">Historial de observaciones:</span>
                      {viewingOrder.observationHistory.map((h) => (
                        <div key={h.id} className="text-[10px] p-1.5 bg-white border border-[#ECE5DC] rounded-xs">
                          <span className="font-bold text-[#18231C]">{h.observationDate} · {fixUtf8Encoding(h.author)}:</span>{' '}
                          <span className="text-[#4A453F]">{fixUtf8Encoding(h.text)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(() => {
                const viewApproval = normalizeClientApprovalStatus(viewingOrder.clientApprovalStatus);
                if (viewApproval === 'aprobada') {
                  return (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xs text-emerald-950 flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="text-xs">
                          <span className="font-bold block">✓ Cotización Aceptada por el Cliente</span>
                          {viewingOrder.clientApprovalDate && (
                            <span className="text-[10px] text-emerald-700">
                              Confirmada el {formatDateTime(viewingOrder.clientApprovalDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }
                const viewRejected = isOrderRejected(viewingOrder);
                const viewRejectDetail = getOrderRejectionReason(viewingOrder);
                if (viewRejected) {
                  return (
                    <div className="p-2.5 bg-red-50 border border-red-300 rounded-xs text-red-950 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-xs font-black uppercase text-red-900">
                          <Ban className="w-4 h-4 text-red-600 shrink-0" />
                          <span>Seguimiento Rechazado</span>
                          {(viewingOrder.rejectedAt || viewingOrder.clientRejectionDate) && (
                            <span className="text-[10px] font-normal normal-case text-red-700">
                              ({formatDateTime(viewingOrder.rejectedAt || viewingOrder.clientRejectionDate || '')})
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setRejectingOrder(viewingOrder)}
                          className="px-2 py-0.5 text-[10px] font-bold uppercase bg-white hover:bg-red-100 border border-red-300 text-red-800 rounded-xs cursor-pointer"
                        >
                          Editar / Quitar
                        </button>
                      </div>
                      {viewRejectDetail && (
                        <p className="text-[11px] italic bg-white/85 border border-red-200 rounded-xs p-2 text-red-950">
                          "{fixUtf8Encoding(viewRejectDetail)}"
                        </p>
                      )}
                      {viewingOrder.rejectedBy && (
                        <p className="text-[10px] text-red-700 font-semibold">
                          Registrado por: {fixUtf8Encoding(viewingOrder.rejectedBy)}
                        </p>
                      )}
                    </div>
                  );
                }
                return null;
              })()}

              {(() => {
                const linkedQuote = findLinkedQuoteForOrder(viewingOrder, priceQuotes);
                if (!linkedQuote) {
                  const effPayMethod = normalizeExpectedPaymentMethod(viewingOrder.expectedPaymentMethod);
                  const effPayNotes = (viewingOrder.expectedPaymentNotes || '').trim();
                  if (effPayMethod === 'a_definir' && !effPayNotes) return null;
                  const payOpt = getExpectedPaymentOption(effPayMethod);
                  return (
                    <div className={`p-2.5 rounded-xs border text-xs flex flex-wrap items-center justify-between gap-2 ${payOpt.panelClass}`}>
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        <CreditCard className="w-3.5 h-3.5 shrink-0" />
                        <span>Medio de pago previsto:</span>
                        <span>{formatExpectedPaymentSummary(effPayMethod, effPayNotes)}</span>
                      </span>
                      <span className="text-[10px] font-bold uppercase opacity-85">
                        {payOpt.commercialHeadline}
                      </span>
                    </div>
                  );
                }
                return (
                  <CompanyQuoteRevisionCard
                    order={viewingOrder}
                    linkedQuote={linkedQuote}
                    priceItems={priceListItems}
                    pricingConfig={pricingConfig}
                    userSession={userSession}
                    employees={allStaffEmployees}
                    activeOperator={isCurrentBranchAccount ? activeOperator : ''}
                    onUpdated={(updatedOrder, updatedQuote) => {
                      setViewingOrder(updatedOrder);
                      setOrders((prev) => [updatedOrder, ...prev.filter((o) => o.id !== updatedOrder.id)]);
                      setPriceQuotes((prev) => [updatedQuote, ...prev.filter((q) => q.id !== updatedQuote.id)]);
                    }}
                  />
                );
              })()}

              {viewingOrder.quotePdfUrl && (
                <div className="p-2.5 bg-purple-50 border border-purple-200 rounded-xs flex items-center justify-between">
                  <span className="font-bold text-purple-950 truncate">Cotización: {viewingOrder.quotePdfName || 'Cotizacion_Oficial.pdf'}</span>
                  <a
                    href={viewingOrder.quotePdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    download={viewingOrder.quotePdfName || 'Cotizacion_Oficial.pdf'}
                    className="px-2.5 py-1 bg-white border border-purple-300 rounded-xs font-bold text-purple-900 shrink-0"
                  >
                    Ver PDF
                  </a>
                </div>
              )}

              {isOrderStage2OrLater(viewingOrder) && viewingOrder.invoicePdfUrl && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xs flex items-center justify-between">
                  <span className="font-bold text-emerald-950 truncate">Factura: {viewingOrder.invoicePdfName || 'Factura.pdf'}</span>
                  <a
                    href={viewingOrder.invoicePdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    download={viewingOrder.invoicePdfName || 'Factura.pdf'}
                    className="px-2.5 py-1 bg-white border border-emerald-300 rounded-xs font-bold text-emerald-900 shrink-0"
                  >
                    Ver Factura
                  </a>
                </div>
              )}

              {Array.isArray(viewingOrder.linkedSalesInvoices) && viewingOrder.linkedSalesInvoices.length > 0 && (
                <div className="p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-xs space-y-1.5">
                  <span className="text-[10px] font-black uppercase text-emerald-900 block">
                    Facturas vinculadas desde Ventas ({viewingOrder.linkedSalesInvoices.length})
                  </span>
                  {viewingOrder.linkedSalesInvoices.map((inv, idx) => (
                    <div
                      key={`${inv.comprobante}-${idx}`}
                      className="flex items-center justify-between gap-2 text-[11px] bg-white px-2 py-1.5 rounded-xs border border-emerald-100"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-[#18231C]">{inv.comprobante}</span>
                        <span className="text-[#6F6860] ml-1.5">({inv.fecha})</span>
                        <span className="block text-[10px] text-emerald-800 font-semibold">
                          Total: $ {Number(inv.montoTotal || 0).toLocaleString('es-AR')}
                          {inv.montoPagado > 0 ? ` · Abonado: $ ${Number(inv.montoPagado).toLocaleString('es-AR')}` : ' · A Cuenta Corriente'}
                        </span>
                      </div>
                      {inv.pdfUrl && (
                        <a
                          href={inv.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          download={inv.pdfName || `Factura_${inv.comprobante}.pdf`}
                          className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xs text-[10px] font-bold text-emerald-900 shrink-0"
                        >
                          PDF
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {Array.isArray(viewingOrder.items) && viewingOrder.items.length > 0 && (
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#8C827A] block mb-1">
                    Artículos ({viewingOrder.items.length})
                  </span>
                  <div className="bg-[#FAF8F5] p-2.5 rounded-xs border border-[#DCD4C9] space-y-1 max-h-32 overflow-y-auto">
                    {viewingOrder.items.map((it: any, idx: number) => (
                      <div key={idx} className="flex justify-between text-[11px] border-b border-neutral-200/60 pb-0.5 last:border-none">
                        <span>{it.quantity}x {it.product?.name || it.name || 'Artículo'} ({it.selectedSize || it.size || 'U'})</span>
                        <span className="font-semibold">${(it.unitPrice || it.product?.price || 0) * it.quantity}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-[#DCD4C9] bg-[#FAF8F5] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowObsModal(true)}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 text-[#18231C]" />
                  <span className="tabular-nums">
                    {st?.crmObservationsBtnText || 'Observaciones'} ({Array.isArray(viewingOrder.observationHistory) ? viewingOrder.observationHistory.length : viewingOrder.observations ? 1 : 0})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowShortagesModal(true)}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <PackageX className="w-3.5 h-3.5 text-[#18231C]" />
                  <span className="tabular-nums">
                    {st?.crmShortagesBtnText || 'Faltantes'} ({getOrderShortagesList(viewingOrder).filter((s) => s.status !== 'recibido').length})
                  </span>
                </button>

                <a
                  href={`https://wa.me/${viewingOrder.clientPhone ? String(viewingOrder.clientPhone).replace(/\D/g, '') : ''}?text=${encodeURIComponent(`Hola ${viewingOrder.clientName}, te escribimos de Pampero Gran Mendoza por tu pedido ${viewingOrder.trackingCode || viewingOrder.orderNumber || `#${viewingOrder.id.slice(-6)}`}. ${getOrderMoneyInfo(viewingOrder).amountLabel}: $${getOrderMoneyInfo(viewingOrder).displayAmount.toLocaleString('es-AR')}.`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#18231C]" />
                  <span>WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() => setRejectingOrder(viewingOrder)}
                  className={`px-3 py-2 border text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isOrderRejected(viewingOrder)
                      ? 'bg-red-700 hover:bg-red-800 border-red-800 text-white'
                      : 'bg-white hover:bg-red-50 border-red-300 text-red-700'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{isOrderRejected(viewingOrder) ? 'Rechazado ✓' : 'Rechazado'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = viewingOrder;
                    setViewingOrder(null);
                    setSelectedOrderForDetail(target);
                  }}
                  className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#18231C]" />
                  <span>Editar Ficha</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewingOrder(null)}
                className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs cursor-pointer transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal Observaciones para Seguimiento Empresas */}
      {viewingOrder && (
        <CRMObservationsModal
          isOpen={showObsModal}
          onClose={() => setShowObsModal(false)}
          entityTitle={viewingOrder.clientName}
          trackingCode={viewingOrder.trackingCode || viewingOrder.orderNumber}
          branch={viewingOrder.branch}
          currentObservation={viewingOrder.observations}
          currentObservationDate={viewingOrder.observationDate}
          currentReminderDate={viewingOrder.reminderDate}
          currentReminderTime={viewingOrder.reminderTime}
          currentReminderNote={viewingOrder.reminderNote}
          history={viewingOrder.observationHistory}
          activeStaffUser={(isCurrentBranchAccount && activeOperator) ? activeOperator : activeStaffUser}
          onSaveObservation={async (payload) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              allStaffEmployees,
              'Validá tu contraseña de colaborador para guardar esta observación en la ficha.'
            );
            if (!auth.ok) return;
            const authorOverride = isCurrentBranchAccount && auth.operatorName ? auth.operatorName : undefined;
            const nextHistory =
              authorOverride && Array.isArray(payload.observationHistory) && payload.observationHistory.length > 0
                ? payload.observationHistory.map((h, i) => (i === 0 ? { ...h, author: authorOverride } : h))
                : payload.observationHistory;
            const updated = sanitizeObjectEncoding({
              ...viewingOrder,
              observations: payload.observations,
              observationDate: payload.observationDate,
              reminderDate: payload.reminderDate,
              reminderTime: payload.reminderTime,
              reminderNote: payload.reminderNote,
              observationHistory: nextHistory,
              ...(authorOverride ? { secondaryCollaborator: authorOverride } : {}),
              updatedAt: new Date().toISOString(),
            });
            setViewingOrder(updated);
            setOrders((prev) => [updated, ...prev.filter((o) => o.id !== updated.id)]);
            await saveCRMOrder(updated);
            if (payload.reminderDate) {
              await upsertObservationReminderCalendarEvent('order', {
                sourceId: updated.id,
                title: `${updated.clientName} (${updated.trackingCode || updated.orderNumber || updated.id})`,
                reminderDate: payload.reminderDate,
                reminderTime: payload.reminderTime,
                reminderNote: payload.reminderNote || payload.observations,
                branch: updated.branch,
                seller: updated.seller,
                createdBy: authorOverride || activeStaffUser,
                createdByEmail: userSession?.email,
              });
            }
          }}
        />
      )}

      {/* Sub-modal Tabla de Faltantes para Seguimiento Empresas */}
      {viewingOrder && (
        <CRMOrderShortagesModal
          isOpen={showShortagesModal}
          onClose={() => setShowShortagesModal(false)}
          order={viewingOrder}
          products={catalogProducts}
          categories={categories}
          knownSuppliers={knownSuppliers}
          activeStaffUser={(isCurrentBranchAccount && activeOperator) ? activeOperator : activeStaffUser}
          theme={theme}
          onUpdateShortages={async (ord, nextShortages, removedIds) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              allStaffEmployees,
              'Validá tu contraseña de colaborador para actualizar los faltantes de este pedido.'
            );
            if (!auth.ok) return;
            const updated: CRMOrder = sanitizeObjectEncoding({
              ...ord,
              shortages: nextShortages,
              ...(isCurrentBranchAccount && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
              updatedAt: new Date().toISOString(),
            });
            setViewingOrder(updated);
            setOrders((prev) => [updated, ...prev.filter((o) => o.id !== updated.id)]);
            await saveCRMOrder(updated);
            await Promise.all(nextShortages.map((s) => saveCRMOrderShortage(s)));
            if (Array.isArray(removedIds) && removedIds.length > 0) {
              await Promise.all(removedIds.map((rid) => deleteCRMOrderShortage(rid)));
            }
          }}
        />
      )}

      {/* Detail & Edit Order Modal */}
      {selectedOrderForDetail && (
        <OrderDetailModal
          order={selectedOrderForDetail}
          onClose={() => setSelectedOrderForDetail(null)}
          theme={theme}
          activeStaffUser={activeStaffUser}
          activeOperatorName={isCurrentBranchAccount ? activeOperator : ''}
          isBranchAccount={isCurrentBranchAccount}
          collaboratorOptions={individualCollaborators}
          sellersList={sellersList}
          sellerOptions={allOrderSellerNames}
          companyColumns={companyColumns}
          branchOptions={configuredBranchNames}
          resolveBranch={(val) => resolveConfiguredBranch(val, true)}
          onSave={async (updated) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              allStaffEmployees,
              'Validá tu contraseña de colaborador para guardar cambios en este pedido.'
            );
            if (!auth.ok) return;
            const baseUpdated = sanitizeObjectEncoding({
              ...updated,
              ...(isCurrentBranchAccount && auth.operatorName ? { secondaryCollaborator: auth.operatorName } : {}),
            });
            const resolvedCol = resolveOrderColumnId(baseUpdated);
            const cleanUpdated = applyAutoArchiveFlags(baseUpdated, resolvedCol);
            setOrders((prev) => [cleanUpdated, ...prev.filter((o) => o.id !== cleanUpdated.id)]);
            try {
              await saveCRMOrder(cleanUpdated);
              const linkedQ = findLinkedQuoteForOrder(cleanUpdated, priceQuotes);
              if (
                linkedQ &&
                ((cleanUpdated.expectedPaymentMethod || 'a_definir') !== (linkedQ.expectedPaymentMethod || 'a_definir') ||
                  (cleanUpdated.expectedPaymentNotes || '').trim() !== (linkedQ.expectedPaymentNotes || '').trim())
              ) {
                const syncedQuote: PriceQuoteRecord = sanitizeObjectEncoding({
                  ...linkedQ,
                  expectedPaymentMethod: cleanUpdated.expectedPaymentMethod || 'a_definir',
                  expectedPaymentNotes: (cleanUpdated.expectedPaymentNotes || '').trim(),
                  updatedAt: new Date().toISOString(),
                });
                savePriceQuote(syncedQuote).catch(() => {});
                setPriceQuotes((prev) => [syncedQuote, ...prev.filter((q) => q.id !== syncedQuote.id)]);
              }
              await archiveOriginVisitOnOrderAdvance(cleanUpdated, resolvedCol);
              if (cleanUpdated.archivedToHistory && !updated.archivedToHistory) {
                setExcelNotice(
                  `Pedido ${cleanUpdated.trackingCode || cleanUpdated.orderNumber || cleanUpdated.id} (${cleanUpdated.clientName}) marcado como retirado y movido al Historial.`
                );
                setTimeout(() => setExcelNotice(null), 5000);
              }
              await upsertObservationReminderCalendarEvent('order', {
                sourceId: cleanUpdated.id,
                title: `${cleanUpdated.clientName} (${cleanUpdated.trackingCode || cleanUpdated.orderNumber || cleanUpdated.id})`,
                reminderDate: cleanUpdated.reminderDate || '',
                reminderTime: cleanUpdated.reminderTime,
                reminderNote: cleanUpdated.reminderNote || cleanUpdated.observations,
                branch: cleanUpdated.branch,
                seller: cleanUpdated.seller,
                createdBy: (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser,
                createdByEmail: userSession?.email,
              });
              recordAuditLog({
                userEmail: userSession?.email || 'operador@pampero.com.ar',
                userName: (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser,
                userRole: userSession?.role || 'employee',
                module: 'CRM',
                action: 'Editar',
                details: `Modificó pedido ${cleanUpdated.orderNumber || cleanUpdated.id} (${cleanUpdated.clientName}) - Fase: ${cleanUpdated.status}, Sucursal: ${cleanUpdated.branch}, Asesor: ${cleanUpdated.seller}${cleanUpdated.secondaryCollaborator ? `, Col.: ${cleanUpdated.secondaryCollaborator}` : ''}${cleanUpdated.quotePdfUrl ? ' [PDF cargado]' : ''}`,
              });
            } catch (err) {
              console.error('Error al guardar orden:', err);
            }
            setSelectedOrderForDetail(null);
          }}
          onDelete={async (id) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              allStaffEmployees,
              'Validá tu contraseña de colaborador para eliminar este pedido.'
            );
            if (!auth.ok) return;
            const ord = orders.find((o) => o.id === id);
            const operatorLabel = (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser;
            setOrders((prev) => prev.filter((o) => o.id !== id));
            try {
              await deleteCRMOrder(id, 'Eliminado desde Gestión', ord, operatorLabel);
              recordAuditLog({
                userEmail: userSession?.email || 'operador@pampero.com.ar',
                userName: operatorLabel,
                userRole: userSession?.role || 'employee',
                module: 'Gestión',
                action: 'Eliminar',
                details: `Eliminó pedido ${ord?.orderNumber || id} (${ord?.clientName || 'Cliente'}) de Gestión`,
              });
            } catch (err) {
              console.error('Error al eliminar orden:', err);
            }
            setSelectedOrderForDetail(null);
          }}
        />
      )}

      {/* Modal: Marcar Seguimiento como Rechazado con detalle obligatorio */}
      <CRMRejectReasonModal
        open={Boolean(rejectingOrder)}
        entityLabel="Seguimiento"
        subjectName={
          rejectingOrder
            ? `${rejectingOrder.trackingCode || rejectingOrder.orderNumber || ''} · ${fixUtf8Encoding(rejectingOrder.clientName)}`
            : ''
        }
        isCurrentlyRejected={isOrderRejected(rejectingOrder)}
        initialReason={getOrderRejectionReason(rejectingOrder)}
        rejectedBy={rejectingOrder?.rejectedBy}
        rejectedAt={rejectingOrder?.rejectedAt || rejectingOrder?.clientRejectionDate}
        onClose={() => setRejectingOrder(null)}
        onConfirmReject={async (reason) => {
          if (!rejectingOrder) return;
          const auth = await ensureBranchOperatorSession(
            userSession,
            allStaffEmployees,
            'Validá tu contraseña de colaborador para marcar este seguimiento como rechazado.'
          );
          if (!auth.ok) return;
          const actor = (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser;
          const updated = sanitizeObjectEncoding(
            applyOrderRejectionState(rejectingOrder, reason, actor)
          );
          setOrders((prev) => [updated, ...prev.filter((o) => o.id !== updated.id)]);
          if (viewingOrder?.id === updated.id) setViewingOrder(updated);
          await saveCRMOrder(updated);
          setExcelNotice(
            `Seguimiento ${updated.trackingCode || updated.orderNumber || ''} marcado como rechazado y movido a Historial → Rechazados.`
          );
          setTimeout(() => setExcelNotice(null), 5000);
          recordAuditLog({
            userEmail: userSession?.email || 'operador@pampero.com.ar',
            userName: actor,
            userRole: userSession?.role || 'employee',
            module: 'CRM / Seguimiento',
            action: 'Marcar Rechazado',
            details: `Marcó como rechazado el seguimiento ${updated.trackingCode || updated.orderNumber || updated.id} (${updated.clientName}). Motivo: "${reason}"`,
            metadata: { orderId: updated.id, rejectionReason: reason },
          });
        }}
        onClearRejection={async () => {
          if (!rejectingOrder) return;
          const auth = await ensureBranchOperatorSession(
            userSession,
            allStaffEmployees,
            'Validá tu contraseña de colaborador para quitar el estado de rechazado.'
          );
          if (!auth.ok) return;
          const actor = (isCurrentBranchAccount && auth.operatorName) ? auth.operatorName : activeStaffUser;
          const updated = sanitizeObjectEncoding(clearOrderRejectionState(rejectingOrder));
          setOrders((prev) => [updated, ...prev.filter((o) => o.id !== updated.id)]);
          if (viewingOrder?.id === updated.id) setViewingOrder(updated);
          await saveCRMOrder(updated);
          setExcelNotice(
            `Se quitó el rechazo de ${updated.trackingCode || updated.orderNumber || updated.clientName} y volvió al Tablero Activo.`
          );
          setTimeout(() => setExcelNotice(null), 4500);
          recordAuditLog({
            userEmail: userSession?.email || 'operador@pampero.com.ar',
            userName: actor,
            userRole: userSession?.role || 'employee',
            module: 'CRM / Seguimiento',
            action: 'Quitar Rechazo',
            details: `Quitó el estado rechazado del seguimiento ${updated.trackingCode || updated.orderNumber || updated.id} (${updated.clientName})`,
            metadata: { orderId: updated.id },
          });
        }}
      />

      {/* Modal: New Manual Order */}
      {showNewOrderModal && (
        <NewOrderModal
          onClose={() => setShowNewOrderModal(false)}
          onSave={handleCreateManualOrder}
          accent={accent}
          branchOptions={configuredBranchNames}
          activeOperatorName={isCurrentBranchAccount ? activeOperator : ''}
          isBranchAccount={isCurrentBranchAccount}
          collaboratorOptions={individualCollaborators}
          sellerOptions={allOrderSellerNames}
          defaultSeller={assignedSellerName || individualCollaborators[0] || ''}
        />
      )}
    </div>
  );
};

/* ============================================ */
/*  MODAL: Detalle y Estado del Pedido          */
/* ============================================ */
const OrderDetailModal: React.FC<{
  order: CRMOrder;
  onClose: () => void;
  onSave: (order: CRMOrder) => void;
  onDelete: (id: string) => void;
  theme?: ThemeConfig;
  activeStaffUser?: string;
  activeOperatorName?: string;
  isBranchAccount?: boolean;
  collaboratorOptions?: string[];
  sellersList?: Seller[];
  sellerOptions?: string[];
  companyColumns: KanbanColumnConfig[];
  branchOptions: string[];
  resolveBranch: (val?: string) => string;
}> = ({ order, onClose, onSave, onDelete, theme, activeStaffUser = 'Personal Pampero', activeOperatorName = '', isBranchAccount = false, collaboratorOptions = [], sellersList = [], sellerOptions = [], companyColumns, branchOptions, resolveBranch }) => {
  const resolveCol = (raw?: string): string => {
    const val = String(raw || '').trim();
    const norm = val.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (norm === 'cancelado') return 'cancelado';
    const match = companyColumns.find(
      (c) =>
        c.id === val ||
        c.id.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() === norm ||
        c.label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() === norm
    );
    return match ? match.id : (companyColumns[0]?.id || 'cotizacion');
  };
  const [clientName, setClientName] = useState(order.clientName || '');
  const [clientType, setClientType] = useState<'empresa' | 'consumidor_final'>(order.clientType || 'empresa');
  const [clientPhone, setClientPhone] = useState(order.clientPhone || '');
  const [clientEmail, setClientEmail] = useState(order.clientEmail || '');
  const [totalUnits, setTotalUnits] = useState(String(order.totalUnits || ''));
  const [orderDateInput, setOrderDateInput] = useState(() => {
    const raw = String(order.date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    return new Date().toISOString().split('T')[0];
  });
  const [status, setStatus] = useState<string>(() => resolveCol((order as any).columnId || order.status));
  const [seller, setSeller] = useState(order.seller || 'Sin asignar');
  const [secondaryCollaborator, setSecondaryCollaborator] = useState(order.secondaryCollaborator || '');
  const [branch, setBranch] = useState(() => resolveBranch(order.branch) || branchOptions[0] || 'Pampero Ciudad de Mendoza');
  const [companyLocation, setCompanyLocation] = useState(order.companyLocation || '');
  const [locationUrl, setLocationUrl] = useState(order.locationUrl || '');
  const [totalEstimated, setTotalEstimated] = useState(String(order.totalEstimated || ''));
  const [totalInvoiced, setTotalInvoiced] = useState(String(order.totalInvoiced || ''));
  const [billingStatus, setBillingStatus] = useState<'sin_facturar' | 'facturado_parcial' | 'facturado_total'>(
    order.billingStatus || 'sin_facturar'
  );
  const [isPaid, setIsPaid] = useState<boolean>(
    Boolean((Number(order.amountPaid) || 0) > 0 || order.paymentStatus === 'parcial' || order.paymentStatus === 'total')
  );
  const [amountPaid, setAmountPaid] = useState<string>(
    (Number(order.amountPaid) || 0) > 0 ? String(order.amountPaid) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState<string>(
    order.paymentMethod ||
      mapExpectedPaymentToCrmPaymentMethod(order.expectedPaymentMethod) ||
      'Transferencia'
  );
  const [expectedPaymentMethod, setExpectedPaymentMethod] = useState<QuoteExpectedPaymentMethod>(
    normalizeExpectedPaymentMethod(order.expectedPaymentMethod)
  );
  const [expectedPaymentNotes, setExpectedPaymentNotes] = useState<string>(
    order.expectedPaymentNotes || ''
  );
  const [prepTags, setPrepTags] = useState<('en_taller' | 'en_bordados' | 'esperando_pedido')[]>(
    Array.isArray(order.prepTags) ? order.prepTags : []
  );
  const [blockReason, setBlockReason] = useState(order.blockReason || '');
  const [observations, setObservations] = useState(order.observations || '');
  const [observationDate, setObservationDate] = useState(order.observationDate || new Date().toISOString().split('T')[0]);
  const [reminderDate, setReminderDate] = useState(order.reminderDate || '');
  const [reminderTime, setReminderTime] = useState(order.reminderTime || '');
  const [reminderNote, setReminderNote] = useState(order.reminderNote || '');
  const [generateReminder, setGenerateReminder] = useState(Boolean(order.reminderDate));
  const [quotePdfUrl, setQuotePdfUrl] = useState<string | undefined>(order.quotePdfUrl);
  const [quotePdfName, setQuotePdfName] = useState<string | undefined>(order.quotePdfName);
  const [invoicePdfUrl, setInvoicePdfUrl] = useState<string | undefined>(order.invoicePdfUrl);
  const [invoicePdfName, setInvoicePdfName] = useState<string | undefined>(order.invoicePdfName);
  const [clientApprovalStatus, setClientApprovalStatus] = useState<'pendiente' | 'aprobada' | 'rechazada'>(
    () => normalizeClientApprovalStatus(order.clientApprovalStatus) || 'pendiente'
  );
  const [clientRejectionReason, setClientRejectionReason] = useState<string>(order.clientRejectionReason || '');

  const stageIndex = companyColumns.findIndex((c) => c.id === status);
  const approvedIdx = (() => {
    const idx = companyColumns.findIndex((c) => {
      const k = (c.id + ' ' + c.label).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return k.includes('sena') || k.includes('aprob');
    });
    return idx >= 0 ? idx : 1;
  })();
  const isApprovedOrLater = status !== 'cancelado' && stageIndex >= approvedIdx;
  const isStage2OrLater = status !== 'cancelado' && stageIndex >= 1;
  const isStage3Produccion =
    status !== 'cancelado' &&
    (stageIndex === 2 ||
      (stageIndex > 1 &&
        (() => {
          const c = companyColumns[stageIndex];
          const k = `${c?.id || ''} ${c?.label || ''}`
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
          return k.includes('produccion') || k.includes('bordad') || k.includes('taller');
        })()));

  const handlePdfFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      alert('Por favor seleccioná un archivo en formato PDF.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      alert('El archivo PDF no debe superar los 12MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setQuotePdfUrl(reader.result as string);
      setQuotePdfName(file.name);
      setClientApprovalStatus('pendiente');
    };
    reader.readAsDataURL(file);
  };

  const handleInvoicePdfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      alert('Por favor seleccioná un archivo en formato PDF.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      alert('El archivo PDF no debe superar los 12MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInvoicePdfUrl(reader.result as string);
      setInvoicePdfName(file.name);
      if (billingStatus === 'sin_facturar') {
        setBillingStatus('facturado_total');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    const activeReminderDate = generateReminder && reminderDate.trim() ? reminderDate.trim() : undefined;
    const activeReminderTime = generateReminder && reminderTime.trim() ? reminderTime.trim() : undefined;
    const cleanObs = observations.trim();
    const activeReminderNote =
      generateReminder && (reminderNote.trim() || cleanObs) ? (reminderNote.trim() || cleanObs) : undefined;

    const prevHistory: ObservationHistoryEntry[] = Array.isArray(order.observationHistory)
      ? order.observationHistory
      : [];
    const obsChanged = cleanObs && cleanObs !== (order.observations || '').trim();
    const remChanged = activeReminderDate && activeReminderDate !== (order.reminderDate || '');
    const nextHistory: ObservationHistoryEntry[] =
      obsChanged || remChanged
        ? [
            {
              id: `obs-${Date.now()}`,
              observationDate: observationDate || new Date().toISOString().split('T')[0],
              text: cleanObs || activeReminderNote || 'Recordatorio programado',
              reminderDate: activeReminderDate,
              reminderTime: activeReminderTime,
              author: activeStaffUser || seller.trim() || 'Equipo Pampero',
              createdAt: new Date().toISOString(),
            },
            ...prevHistory,
          ]
        : prevHistory;

    const nextDateIso = orderDateInput ? `${orderDateInput}T12:00:00.000Z` : order.date;
    const computedEstimated = totalEstimated.trim() === '' ? (order.totalEstimated || 0) : Math.max(0, Number(totalEstimated) || 0);
    const computedInvoiced = isStage2OrLater
      ? (totalInvoiced.trim() === '' ? (order.totalInvoiced || undefined) : Math.max(0, Number(totalInvoiced) || 0))
      : order.totalInvoiced;
    const paymentRefTotal = Math.max(0, Number(computedInvoiced) || computedEstimated || 0);
    const parsedAmountPaid = isPaid ? Math.max(0, Number(amountPaid) || 0) : 0;
    let nextPaymentStatus: 'pendiente' | 'parcial' | 'total' = 'pendiente';
    if (isPaid && parsedAmountPaid > 0) {
      if (paymentRefTotal > 0 && parsedAmountPaid >= paymentRefTotal) {
        nextPaymentStatus = 'total';
      } else if (paymentRefTotal === 0) {
        nextPaymentStatus = 'total';
      } else {
        nextPaymentStatus = 'parcial';
      }
    }

    onSave({
      ...order,
      clientName: clientName.trim() || order.clientName,
      clientType,
      clientPhone: clientPhone.trim() || undefined,
      clientEmail: clientEmail.trim() || undefined,
      totalUnits: totalUnits.trim() === '' ? (order.totalUnits || 0) : Math.max(0, Number(totalUnits) || 0),
      date: nextDateIso,
      status: status as CRMOrderStatus,
      columnId: status,
      seller: seller.trim() || 'Sin asignar',
      secondaryCollaborator: secondaryCollaborator.trim() || undefined,
      branch,
      companyLocation: companyLocation.trim() || undefined,
      locationUrl: locationUrl.trim() || undefined,
      totalEstimated: computedEstimated,
      totalInvoiced: computedInvoiced,
      billingStatus: isStage2OrLater ? billingStatus : (order.billingStatus || 'sin_facturar'),
      amountPaid: parsedAmountPaid,
      paymentStatus: nextPaymentStatus,
      paidAt: parsedAmountPaid > 0 ? (order.paidAt || new Date().toISOString()) : undefined,
      paymentMethod: parsedAmountPaid > 0 ? (paymentMethod || 'Transferencia') : undefined,
      expectedPaymentMethod,
      expectedPaymentNotes: expectedPaymentNotes.trim() || undefined,
      prepTags: isStage3Produccion ? prepTags : (Array.isArray(order.prepTags) ? order.prepTags : []),
      blockReason: blockReason.trim() || undefined,
      observations: cleanObs || undefined,
      observationDate: cleanObs || activeReminderDate ? (observationDate || new Date().toISOString().split('T')[0]) : undefined,
      reminderDate: activeReminderDate,
      reminderTime: activeReminderTime,
      reminderNote: activeReminderNote,
      observationHistory: nextHistory.length > 0 ? nextHistory : undefined,
      quotePdfUrl,
      quotePdfName,
      quotePdfUploadedAt: quotePdfUrl ? (order.quotePdfUploadedAt || new Date().toISOString()) : undefined,
      quotePdfUploadedBy: quotePdfUrl ? (order.quotePdfUploadedBy || activeStaffUser) : undefined,
      invoicePdfUrl: isStage2OrLater ? invoicePdfUrl : order.invoicePdfUrl,
      invoicePdfName: isStage2OrLater ? invoicePdfName : order.invoicePdfName,
      invoicePdfUploadedAt: isStage2OrLater
        ? (invoicePdfUrl ? (order.invoicePdfUploadedAt || new Date().toISOString()) : undefined)
        : order.invoicePdfUploadedAt,
      invoicePdfUploadedBy: isStage2OrLater
        ? (invoicePdfUrl ? (order.invoicePdfUploadedBy || activeStaffUser) : undefined)
        : order.invoicePdfUploadedBy,
      clientApprovalStatus,
      clientRejectionReason: clientRejectionReason.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleContactWhatsApp = () => {
    const text = encodeURIComponent(
      `Hola ${clientName || order.clientName}, nos comunicamos de Pampero Mendoza respecto a la cotización / pedido ${order.trackingCode || order.orderNumber || `#${order.id.slice(-6)}`}. ¿Cómo podemos ayudarte?`
    );
    window.open(`https://wa.me/?text=${text}`, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
      <div 
        style={{
          backgroundColor: theme?.crmCardBgColor || '#FFFFFF',
          borderColor: theme?.crmCardBorderColor || '#DCD4C9',
          color: theme?.crmCardTextColor || '#18231C'
        }}
        className="rounded-xs border shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div 
          style={{ backgroundColor: theme?.crmCardHeaderBg || '#18231C' }}
          className="px-6 py-4 flex items-center justify-between text-white"
        >
          <div>
            <h3 className="font-bold text-sm uppercase tracking-wider flex items-center gap-2">
              <span className="font-mono text-[#FDB813]">{order.trackingCode || order.orderNumber || `#${order.id.slice(-6)}`}</span>
              <span>·</span>
              <span className="truncate max-w-[200px]">{clientName || order.clientName}</span>
            </h3>
            <p className="text-[11px] text-[#DCD4C9]/80 font-mono mt-0.5">
              Registrado el {formatDateTime(order.date)}
            </p>
          </div>
          <button onClick={onClose} className="text-white/60 hover:text-white cursor-pointer p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleUpdate} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Datos principales editables del Pedido */}
          <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                  Empresa / Cliente *
                </label>
                <CompanyDirectorySelector
                  required
                  compact
                  value={clientName}
                  onChange={setClientName}
                  onSelectCompany={(cand) => {
                    setClientName(cand.companyName);
                    if (cand.phone || cand.whatsapp) setClientPhone(cand.phone || cand.whatsapp || '');
                    if (cand.email) setClientEmail(cand.email);
                    if (cand.address) setCompanyLocation(cand.address);
                  }}
                  prefill={{
                    phone: clientPhone,
                    email: clientEmail,
                    address: companyLocation,
                    branch,
                  }}
                  actorName={activeOperatorName || seller || 'Equipo Pampero'}
                  branchOptions={branchOptions}
                  placeholder="Buscar empresa o crear en Contactos..."
                  inputClassName="w-full pl-2.5 pr-7 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-[#18231C]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Tipo</label>
                <select
                  value={clientType}
                  onChange={(e) => setClientType(e.target.value as any)}
                  className="w-full px-2 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-semibold"
                >
                  <option value="empresa">Empresa</option>
                  <option value="consumidor_final">Consumidor Final</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Teléfono</label>
                <input
                  type="text"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="261..."
                  className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Email</label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="correo@empresa.com"
                  className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Prendas</label>
                  <input
                    type="number"
                    min={0}
                    value={totalUnits}
                    onChange={(e) => setTotalUnits(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Fecha</label>
                  <input
                    type="date"
                    value={orderDateInput}
                    onChange={(e) => setOrderDateInput(e.target.value)}
                    className="w-full px-1.5 py-1.5 text-[11px] border border-[#DCD4C9] rounded-xs bg-white outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Fase / Estado
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] outline-none font-bold text-[#18231C]"
              >
                {companyColumns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {fixUtf8Encoding(col.label)}
                  </option>
                ))}
                <option value="cancelado">Cancelado</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                {isApprovedOrLater ? 'Monto Cotizado $' : 'Monto Estimado $'}
              </label>
              <input
                type="number"
                value={totalEstimated}
                onChange={(e) => setTotalEstimated(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] outline-none font-bold text-emerald-700"
              />
            </div>
          </div>

          {/* Etiquetas de Preparación / Taller / Bordados (Solo activas en Etapa 3 - Producción) */}
          <div className={`p-2.5 rounded-xs border space-y-1.5 ${isStage3Produccion ? 'bg-purple-50/60 border-purple-200' : 'bg-[#FAF8F5] border-[#DCD4C9] opacity-80'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="block text-[10px] text-purple-950 uppercase font-bold">
                Etiquetas de Preparación (Taller / Bordado / Proveedor)
              </span>
              {!isStage3Produccion && (
                <span className="text-[10px] font-bold text-[#6F6860] flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>Solo Etapa 3 (Producción)</span>
                </span>
              )}
            </div>
            {isStage3Produccion ? (
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { key: 'en_taller', label: 'En taller' },
                    { key: 'en_bordados', label: 'En bordados' },
                    { key: 'esperando_pedido', label: 'Esperando pedido' },
                  ] as const
                ).map((tag) => {
                  const active = prepTags.includes(tag.key);
                  return (
                    <button
                      key={tag.key}
                      type="button"
                      onClick={() =>
                        setPrepTags((prev) =>
                          active ? prev.filter((t) => t !== tag.key) : [...prev, tag.key]
                        )
                      }
                      className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-white text-[#18231C] border-purple-200 hover:bg-purple-100'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[#6F6860]">
                Las etiquetas de preparación se activan únicamente cuando la ficha se encuentra en Producción (Etapa 3).
              </p>
            )}
          </div>

          {/* Asesor (texto libre con sugerencias) y Sucursal */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] text-[#6F6860] uppercase font-bold">
                  Asesor Comercial (Libre / Editable)
                </label>
                {activeStaffUser && (
                  <button
                    type="button"
                    onClick={() => setSeller(activeStaffUser)}
                    className="text-[9px] text-[#B9522F] hover:underline font-bold cursor-pointer"
                  >
                    Asignarme
                  </button>
                )}
              </div>
              <input
                type="text"
                list="order-detail-sellers-datalist"
                value={seller}
                onChange={(e) => setSeller(e.target.value)}
                placeholder="Nombre del vendedor"
                className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] font-semibold outline-none focus:border-[#FDB813]"
              />
              <datalist id="order-detail-sellers-datalist">
                {activeStaffUser && <option value={activeStaffUser} />}
                {(sellerOptions.length > 0 ? sellerOptions : sellersList.map((s) => s.name)).map((name) => (
                  <option key={name} value={name} />
                ))}
                <option value="Sin asignar" />
              </datalist>
            </div>
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Sucursal Asignada (Editable)
              </label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] font-semibold outline-none focus:border-[#FDB813]"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="Todas">Todas las sucursales</option>
              </select>
            </div>
          </div>

          {/* Colaborador Individual Secundario (solo editable en cuentas Suc.) */}
          {(isBranchAccount || secondaryCollaborator) && (
            <div className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[10px] text-indigo-950 uppercase font-bold">
                  {isBranchAccount
                    ? 'Colaborador Individual (Secundario · Operador de PC)'
                    : 'Registrado desde sucursal por'}
                </label>
                {isBranchAccount && (
                  <button
                    type="button"
                    onClick={() =>
                      requestBranchOperatorUnlock({
                        reason: 'Ingresá tu contraseña personal para validar o cambiar el colaborador activo.',
                      }).then((verified) => {
                        if (verified) setSecondaryCollaborator(verified);
                      })
                    }
                    className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <Lock className="w-2.5 h-2.5" />
                    {activeOperatorName ? 'Cambiar colaborador validado' : 'Validar colaborador con contraseña'}
                  </button>
                )}
              </div>
              {isBranchAccount ? (
                <div className="w-full px-2.5 py-1.5 text-xs border border-indigo-200 rounded-xs bg-white/80 text-[#18231C] font-semibold flex items-center justify-between">
                  <span>
                    {activeOperatorName
                      ? `${activeOperatorName} (validado con contraseña)`
                      : secondaryCollaborator
                      ? `${secondaryCollaborator} (se asociará tu usuario al guardar)`
                      : 'Se solicitará tu contraseña de colaborador al guardar'}
                  </span>
                  <Lock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                </div>
              ) : (
                <div className="text-xs font-bold text-[#18231C]">
                  {secondaryCollaborator}
                </div>
              )}
            </div>
          )}

          {/* Ubicación de la empresa para entregas / cadetería */}
          <div className="p-2.5 bg-blue-50/60 border border-blue-200 rounded-xs space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-[10px] text-blue-950 uppercase font-bold flex items-center gap-1">
                <MapPin className="w-3 h-3 text-blue-700" />
                <span>Ubicación de la Empresa (Entrega / Logística)</span>
              </label>
              {locationUrl && (
                <a
                  href={locationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10px] font-bold text-blue-700 hover:underline flex items-center gap-0.5"
                >
                  <span>Abrir Mapa</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={companyLocation}
                onChange={(e) => setCompanyLocation(e.target.value)}
                placeholder="Dirección o referencia"
                className="w-full px-2.5 py-1.5 text-xs border border-blue-200 rounded-xs bg-white outline-none focus:border-blue-500"
              />
              <input
                type="url"
                value={locationUrl}
                onChange={(e) => setLocationUrl(e.target.value)}
                placeholder="Link Google Maps (opcional)"
                className="w-full px-2.5 py-1.5 text-xs border border-blue-200 rounded-xs bg-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Subir PDF de Cotización Oficial desde Google Sheets */}
          <div className="pt-3 border-t border-[#ECE5DC] space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#B9522F]" />
                <span>Cotización Oficial en PDF</span>
              </label>
              {quotePdfUrl && (
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-xs flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> PDF Cargado
                </span>
              )}
            </div>

            {quotePdfUrl ? (
              <div className="p-3 bg-neutral-50 rounded-xs border border-[#DCD4C9] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 overflow-hidden">
                    <FileSpreadsheet className="w-4 h-4 text-purple-600 shrink-0" />
                    <span className="text-xs font-bold text-[#18231C] truncate font-mono">
                      {quotePdfName || 'Cotizacion_Oficial.pdf'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={quotePdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={quotePdfName || 'Cotizacion_Oficial.pdf'}
                      className="px-2.5 py-1 bg-white hover:bg-neutral-100 border border-[#DCD4C9] text-xs font-bold text-[#18231C] rounded-xs flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Download className="w-3 h-3 text-[#B9522F]" />
                      <span>Ver / Descargar</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setQuotePdfUrl(undefined);
                        setQuotePdfName(undefined);
                        setClientApprovalStatus('pendiente');
                      }}
                      className="p-1 text-red-600 hover:bg-red-50 rounded-xs transition-colors cursor-pointer"
                      title="Quitar archivo PDF"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

              </div>
            ) : (
              <div>
                <label
                  className="w-full py-2.5 px-3 bg-[#FAF8F5] hover:bg-[#ECE5DC] border-2 border-dashed border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] uppercase flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-[#B9522F]" />
                  <span>Subir PDF de Cotización (desde planilla de Google)</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    className="hidden"
                    onChange={handlePdfFileChange}
                  />
                </label>
                <p className="text-[10px] text-[#8C827A] mt-1 text-center">
                  Cargá el archivo PDF generado desde tus planillas de Google para que el cliente pueda revisarlo y confirmar el pedido.
                </p>
              </div>
            )}

            {/* Estado de Aprobación / Rechazo por el Cliente (siempre visible, haya o no PDF adjunto) */}
            <div className="pt-2 border-t border-neutral-200 text-xs">
              {clientApprovalStatus === 'aprobada' ? (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xs text-emerald-900 flex items-center justify-between gap-2 font-medium">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <span className="font-bold">✓ Cotización Aceptada y Confirmada por el Cliente</span>
                      {order.clientApprovalDate && (
                        <span className="text-[10px] text-emerald-700 block">
                          Fecha: {formatDateTime(order.clientApprovalDate)}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setClientApprovalStatus('pendiente')}
                    className="text-[10px] font-bold text-emerald-900 underline hover:text-[#B9522F] cursor-pointer shrink-0"
                  >
                    Reiniciar
                  </button>
                </div>
              ) : clientApprovalStatus === 'rechazada' ? (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-xs text-red-950 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-red-800">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>Cotización Rechazada por el Cliente</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setClientApprovalStatus('pendiente');
                        setClientRejectionReason('');
                      }}
                      className="text-[10px] font-bold text-[#18231C] underline hover:text-[#B9522F] cursor-pointer shrink-0"
                    >
                      Reiniciar ciclo
                    </button>
                  </div>
                  {clientRejectionReason && (
                    <p className="text-[11px] text-red-800 italic bg-white/70 p-2 rounded-xs border border-red-100">
                      "{fixUtf8Encoding(clientRejectionReason)}"
                    </p>
                  )}
                  <p className="text-[10px] text-red-700">
                    Podés ajustar la propuesta o cargar un nuevo PDF corregido para reiniciar el proceso de aprobación.
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-[#6F6860] text-[11px]">
                  <Clock className="w-3.5 h-3.5 text-amber-500" />
                  <span>Esperando respuesta / confirmación del cliente en su panel.</span>
                </div>
              )}
            </div>
          </div>

          {/* Facturación: Monto Facturado, Estado y PDF de Factura (Habilitado a partir de Etapa 2) */}
          <div className={`pt-3 border-t border-[#ECE5DC] space-y-2.5 ${!isStage2OrLater ? 'opacity-80' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-emerald-700" />
                <span>Facturación y Comprobante PDF</span>
              </label>
              {!isStage2OrLater ? (
                <span className="text-[10px] font-bold text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] px-2 py-0.5 rounded-xs flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Disponible desde Etapa 2
                </span>
              ) : (
                invoicePdfUrl && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-xs flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Factura Cargada
                  </span>
                )
              )}
            </div>

            {!isStage2OrLater ? (
              <div className="p-3 bg-[#FAF8F5] border border-dashed border-[#DCD4C9] rounded-xs text-[11px] text-[#6F6860] flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0 text-[#8C827A]" />
                <span>La carga de facturación y comprobante PDF se habilita a partir de la Etapa 2 de Seguimiento.</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                      Estado de Facturación
                    </label>
                    <select
                      value={billingStatus}
                      onChange={(e) => setBillingStatus(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-[#18231C]"
                    >
                      <option value="sin_facturar">Sin facturar</option>
                      <option value="facturado_parcial">Facturado parcial</option>
                      <option value="facturado_total">Facturado el total</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                      Monto Facturado $ (opcional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={totalInvoiced}
                      onChange={(e) => setTotalInvoiced(e.target.value)}
                      placeholder="Si difiere del cotizado"
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-emerald-700"
                    />
                  </div>
                </div>

                {invoicePdfUrl ? (
                  <div className="p-2.5 bg-emerald-50/70 rounded-xs border border-emerald-200 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-950 truncate font-mono">
                      {invoicePdfName || 'Factura.pdf'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={invoicePdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        download={invoicePdfName || 'Factura.pdf'}
                        className="px-2 py-1 bg-white border border-emerald-300 rounded-xs text-[11px] font-bold text-emerald-900"
                      >
                        Descargar
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setInvoicePdfUrl(undefined);
                          setInvoicePdfName(undefined);
                        }}
                        className="p-1 text-red-600 hover:bg-red-50 rounded-xs cursor-pointer"
                        title="Quitar factura PDF"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="w-full py-2 px-3 bg-[#FAF8F5] hover:bg-[#ECE5DC] border-2 border-dashed border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] uppercase flex items-center justify-center gap-2 cursor-pointer transition-colors">
                    <Upload className="w-4 h-4 text-emerald-700" />
                    <span>Subir PDF de Factura</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={handleInvoicePdfChange}
                    />
                  </label>
                )}
              </>
            )}
          </div>

          {/* Control de Pago (Cobranza) — Pinta el fondo verde proporcional en el tablero */}
          {(() => {
            const refTotal = Math.max(
              0,
              (isStage2OrLater && Number(totalInvoiced) > 0 ? Number(totalInvoiced) : 0) ||
                Number(totalEstimated) ||
                Number(order.totalInvoiced) ||
                Number(order.totalEstimated) ||
                0
            );
            const curPaid = isPaid ? Math.max(0, Number(amountPaid) || 0) : 0;
            const pct = refTotal > 0 ? Math.min(100, Math.round((curPaid / refTotal) * 100)) : curPaid > 0 ? 100 : 0;
            return (
              <div className="pt-3 border-t border-[#ECE5DC] space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isPaid}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIsPaid(checked);
                        if (checked && (!amountPaid || Number(amountPaid) <= 0) && refTotal > 0) {
                          setAmountPaid(String(refTotal));
                        }
                        if (!checked) {
                          setAmountPaid('');
                        }
                      }}
                      className="w-4 h-4 accent-emerald-700 cursor-pointer"
                    />
                    <span className="text-[10px] text-[#18231C] uppercase font-black">
                      Control de Pago (Cobranza) — ¿Se pagó?
                    </span>
                  </label>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-xs">
                    {pct >= 100 ? 'Pagado 100%' : pct > 0 ? `Pagado ${pct}%` : 'Pendiente de pago'}
                  </span>
                </div>

                <div className="relative h-5 w-full rounded-xs border border-[#DCD4C9] bg-white overflow-hidden">
                  <div
                    style={{ width: `${pct}%`, backgroundColor: '#DCFCE7' }}
                    className="absolute inset-y-0 left-0 transition-all duration-300"
                  />
                  <div className="relative z-10 h-full px-2 flex items-center justify-between text-[10px] font-bold text-[#18231C]">
                    <span>Abonado: $ {curPaid.toLocaleString('es-AR')}</span>
                    <span className="font-mono">
                      {refTotal > 0 ? `Total ref: $ ${refTotal.toLocaleString('es-AR')} (${pct}%)` : `${pct}%`}
                    </span>
                  </div>
                </div>

                {isPaid && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                          Monto Pagado ($)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={amountPaid}
                          onChange={(e) => setAmountPaid(e.target.value)}
                          placeholder={refTotal > 0 ? String(refTotal) : '0'}
                          className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-mono font-bold text-emerald-800"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                          Medio de Pago
                        </label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none font-bold text-[#18231C]"
                        >
                          <option value="Transferencia">Transferencia</option>
                          <option value="Efectivo">Efectivo</option>
                          <option value="Cheque al día">Cheque al día</option>
                          <option value="Cheque diferido">Cheque diferido</option>
                          <option value="Cheque">Cheque</option>
                          <option value="Tarjeta de Débito">Tarjeta de Débito</option>
                          <option value="Tarjeta de Crédito">Tarjeta de Crédito</option>
                          <option value="Tarjeta">Tarjeta</option>
                          <option value="Cuenta Corriente">Cuenta Corriente</option>
                          <option value="Mixto">Mixto</option>
                          <option value="Otro">Otro</option>
                        </select>
                      </div>
                    </div>
                    {refTotal > 0 && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAmountPaid(String(Math.round(refTotal * 0.5)))}
                          className="px-2 py-1 bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] rounded-xs text-[10px] font-bold uppercase text-[#18231C] cursor-pointer"
                        >
                          Cargar 50% ($ {Math.round(refTotal * 0.5).toLocaleString('es-AR')})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAmountPaid(String(refTotal))}
                          className="px-2 py-1 bg-[#FAF8F5] hover:bg-emerald-50 border border-[#DCD4C9] rounded-xs text-[10px] font-bold uppercase text-emerald-900 cursor-pointer"
                        >
                          Cargar 100% ($ {refTotal.toLocaleString('es-AR')})
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {/* Medio de Pago Previsto (Análisis Comercial · Sincronizado con Cotizador) */}
          {(() => {
            const payOpt = getExpectedPaymentOption(expectedPaymentMethod);
            return (
              <div className={`p-3 border rounded-xs space-y-2 ${payOpt.panelClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5" />
                    Medio de Pago Previsto por la Empresa
                  </span>
                  <span className="text-[10px] font-bold opacity-85">
                    Sincronizado con Cotizador
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={expectedPaymentMethod}
                    onChange={(e) => {
                      const next = e.target.value as QuoteExpectedPaymentMethod;
                      setExpectedPaymentMethod(next);
                      const mapped = mapExpectedPaymentToCrmPaymentMethod(next);
                      if (mapped && !isPaid) setPaymentMethod(mapped);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-bold border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none"
                  >
                    {EXPECTED_PAYMENT_METHOD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={expectedPaymentNotes}
                    onChange={(e) => setExpectedPaymentNotes(e.target.value)}
                    placeholder="Detalle / plazos / cuotas (opcional)"
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none"
                  />
                </div>
                <p className="text-[10px] font-semibold opacity-90">{payOpt.commercialHeadline}</p>
              </div>
            );
          })()}

          <div>
            <label className="block text-[10px] text-red-700 uppercase font-bold mb-1">
              Motivo de Bloqueo (si está trabado)
            </label>
            <input
              type="text"
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Ej: Falta entrega de seña, demora tela Grafa..."
              className="w-full px-2.5 py-1.5 text-xs border border-red-300 rounded-xs bg-red-50/50 outline-none"
            />
          </div>

          <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold">
                Notas y Observaciones
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase text-[#6F6860]">Fecha Obs.:</span>
                <input
                  type="date"
                  value={observationDate}
                  onChange={(e) => setObservationDate(e.target.value)}
                  className="px-2 py-1 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none focus:border-[#B9522F]"
                />
              </div>
            </div>
            <textarea
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              rows={2}
              placeholder="Observaciones de entrega, bordados especiales..."
              className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none resize-none"
            />

            <div className="pt-2 border-t border-[#DCD4C9]/80 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#18231C] text-[11px]">
                <input
                  type="checkbox"
                  checked={generateReminder}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setGenerateReminder(checked);
                    if (checked && !reminderDate) {
                      setReminderDate(new Date().toISOString().split('T')[0]);
                    }
                  }}
                  className="accent-[#B9522F] w-3.5 h-3.5 cursor-pointer"
                />
                <Bell className="w-3.5 h-3.5 text-[#B9522F]" />
                <span>Generar notificación y evento recordatorio en Calendario</span>
              </label>

              {generateReminder && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-0.5">
                      Fecha Recordatorio *
                    </label>
                    <input
                      type="date"
                      required={generateReminder}
                      value={reminderDate}
                      onChange={(e) => setReminderDate(e.target.value)}
                      className="w-full px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-0.5">
                      Hora (opcional)
                    </label>
                    <input
                      type="time"
                      value={reminderTime}
                      onChange={(e) => setReminderTime(e.target.value)}
                      className="w-full px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-[#6F6860] mb-0.5">
                      Texto de Aviso
                    </label>
                    <input
                      type="text"
                      value={reminderNote}
                      onChange={(e) => setReminderNote(e.target.value)}
                      placeholder="Ej: Confirmar seña o entrega"
                      className="w-full px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Items breakdown if present */}
          {Array.isArray(order.items) && order.items.length > 0 && (
            <div className="pt-2 border-t border-[#ECE5DC]">
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1.5">
                Artículos Cotizados ({order.items.length})
              </label>
              <div className="bg-[#FAF8F5] p-2.5 rounded-xs border border-[#ECE5DC] space-y-1 text-xs max-h-36 overflow-y-auto">
                {order.items.map((it: any, idx: number) => (
                  <div key={idx} className="flex justify-between py-0.5 border-b border-neutral-200/60 last:border-none">
                    <span>
                      {it.quantity}x {it.product?.name || it.name || 'Artículo'} (Talle: {it.selectedSize || it.size || 'U'})
                    </span>
                    <span className="font-semibold">${(it.unitPrice || it.product?.price || 0) * it.quantity}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-[#DCD4C9] flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                if (confirm('¿Eliminar este pedido de Gestión?')) onDelete(order.id);
              }}
              className="px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 rounded-xs cursor-pointer"
            >
              Eliminar Pedido
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleContactWhatsApp}
                className="px-3 py-1.5 bg-[#25D366] text-white text-xs font-bold rounded-xs flex items-center gap-1 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#18231C] text-white text-xs font-bold uppercase rounded-xs hover:bg-black cursor-pointer shadow-xs"
              >
                Guardar Cambios
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================ */
/*  MODAL: Crear Pedido Manual                  */
/* ============================================ */
const NewOrderModal: React.FC<{
  onClose: () => void;
  onSave: (data: any) => void;
  accent: string;
  branchOptions: string[];
  activeOperatorName?: string;
  isBranchAccount?: boolean;
  collaboratorOptions?: string[];
  sellerOptions?: string[];
  defaultSeller?: string;
}> = ({ onClose, onSave, branchOptions, activeOperatorName = '', isBranchAccount = false, collaboratorOptions = [], sellerOptions = [], defaultSeller = '' }) => {
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientType, setClientType] = useState<'empresa' | 'consumidor_final'>('empresa');
  const [seller, setSeller] = useState(defaultSeller || collaboratorOptions[0] || '');
  const [secondaryCollaborator, setSecondaryCollaborator] = useState(activeOperatorName || '');
  const [branch, setBranch] = useState(branchOptions[0] || 'Pampero Maipú');
  const [companyLocation, setCompanyLocation] = useState('');
  const [locationUrl, setLocationUrl] = useState('');
  const [totalUnits, setTotalUnits] = useState('');
  const [totalEstimated, setTotalEstimated] = useState('');
  const [observations, setObservations] = useState('');
  const [observationDate, setObservationDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [generateReminder, setGenerateReminder] = useState(false);
  const [reminderDate, setReminderDate] = useState('');
  const [reminderTime, setReminderTime] = useState('');
  const [reminderNote, setReminderNote] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) return;
    onSave({
      clientName,
      clientPhone: clientPhone.trim() || undefined,
      clientEmail: clientEmail.trim() || undefined,
      clientType,
      seller,
      secondaryCollaborator: secondaryCollaborator.trim() || undefined,
      branch,
      companyLocation,
      locationUrl,
      totalUnits,
      totalEstimated,
      observations,
      observationDate,
      reminderDate: generateReminder && reminderDate ? reminderDate : undefined,
      reminderTime: generateReminder && reminderTime ? reminderTime : undefined,
      reminderNote: generateReminder && (reminderNote || observations) ? (reminderNote || observations) : undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-lg w-full overflow-hidden max-h-[92vh] flex flex-col">
        <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
          <h3 className="font-bold text-sm uppercase tracking-wider">Nueva Empresa / Pedido</h3>
          <button onClick={onClose} className="text-white/60 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
              Empresa / Cliente * (Sincronizado con Contactos)
            </label>
            <CompanyDirectorySelector
              required
              compact
              value={clientName}
              onChange={setClientName}
              onSelectCompany={(cand) => {
                setClientName(cand.companyName);
                if (cand.phone || cand.whatsapp) setClientPhone(cand.phone || cand.whatsapp || '');
                if (cand.email) setClientEmail(cand.email);
                if (cand.address) setCompanyLocation(cand.address);
              }}
              prefill={{
                phone: clientPhone,
                email: clientEmail,
                address: companyLocation,
                branch,
              }}
              actorName={activeOperatorName || seller || 'Equipo Pampero'}
              branchOptions={branchOptions}
              placeholder="Buscar empresa o crear en Contactos..."
              inputClassName="w-full pl-3 pr-7 py-2 text-xs bg-white rounded-xs border border-[#DCD4C9] outline-none font-bold text-[#18231C]"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">Tipo</label>
              <select
                value={clientType}
                onChange={(e) => setClientType(e.target.value as any)}
                className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
              >
                <option value="empresa">Empresa</option>
                <option value="consumidor_final">Consumidor Final</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Vendedor Asignado
              </label>
              <input
                type="text"
                list="new-order-sellers-datalist"
                value={seller}
                onChange={(e) => setSeller(e.target.value)}
                placeholder="Nombre del vendedor"
                className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
              />
              <datalist id="new-order-sellers-datalist">
                {(sellerOptions.length > 0 ? sellerOptions : collaboratorOptions).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>

          {isBranchAccount && (
            <div className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[10px] text-indigo-950 uppercase font-bold">
                  Colaborador Individual (Secundario)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    requestBranchOperatorUnlock({
                      reason: 'Validá tu contraseña personal para identificarte en este pedido.',
                    }).then((verified) => {
                      if (verified) setSecondaryCollaborator(verified);
                    })
                  }
                  className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer flex items-center gap-1"
                >
                  <Lock className="w-2.5 h-2.5" />
                  {activeOperatorName ? 'Cambiar colaborador' : 'Validar con contraseña'}
                </button>
              </div>
              <div className="w-full px-2.5 py-1.5 text-xs border border-indigo-200 rounded-xs bg-white/80 font-semibold text-[#18231C] flex items-center justify-between">
                <span>
                  {activeOperatorName
                    ? `${activeOperatorName} (validado con contraseña)`
                    : 'Se solicitará tu contraseña de colaborador al guardar'}
                </span>
                <Lock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#FAF8F5] p-2.5 rounded-xs border border-[#DCD4C9]">
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Ubicación / Dirección (opcional)
              </label>
              <input
                type="text"
                value={companyLocation}
                onChange={(e) => setCompanyLocation(e.target.value)}
                placeholder="Ej: Parque Industrial Las Heras"
                className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Link Google Maps (opcional)
              </label>
              <input
                type="url"
                value={locationUrl}
                onChange={(e) => setLocationUrl(e.target.value)}
                placeholder="https://maps.app.goo.gl/..."
                className="w-full px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Sucursal
              </label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none bg-white"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Prendas
              </label>
              <input
                type="number"
                value={totalUnits}
                onChange={(e) => setTotalUnits(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold mb-1">
                Monto $
              </label>
              <input
                type="number"
                value={totalEstimated}
                onChange={(e) => setTotalEstimated(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none"
              />
            </div>
          </div>

          <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[10px] text-[#6F6860] uppercase font-bold">
                Observaciones
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase text-[#6F6860]">Fecha Obs.:</span>
                <input
                  type="date"
                  value={observationDate}
                  onChange={(e) => setObservationDate(e.target.value)}
                  className="px-2 py-1 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                />
              </div>
            </div>
            <textarea
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              rows={2}
              placeholder="Notas del pedido o detalles de bordado..."
              className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none resize-none"
            />
            <label className="flex items-center gap-2 cursor-pointer font-bold text-[#18231C] text-[11px] pt-1">
              <input
                type="checkbox"
                checked={generateReminder}
                onChange={(e) => {
                  setGenerateReminder(e.target.checked);
                  if (e.target.checked && !reminderDate) {
                    setReminderDate(new Date().toISOString().split('T')[0]);
                  }
                }}
                className="accent-[#B9522F] w-3.5 h-3.5 cursor-pointer"
              />
              <Bell className="w-3.5 h-3.5 text-[#B9522F]" />
              <span>Generar notificación y evento recordatorio en Calendario</span>
            </label>
            {generateReminder && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <input
                  type="date"
                  required={generateReminder}
                  value={reminderDate}
                  onChange={(e) => setReminderDate(e.target.value)}
                  className="px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                />
                <input
                  type="time"
                  value={reminderTime}
                  onChange={(e) => setReminderTime(e.target.value)}
                  className="px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                />
                <input
                  type="text"
                  value={reminderNote}
                  onChange={(e) => setReminderNote(e.target.value)}
                  placeholder="Nota del recordatorio..."
                  className="px-2 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-[11px] outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#DCD4C9]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Save className="w-3.5 h-3.5" />
              Crear Pedido
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
