import React, { useState, useEffect, useMemo } from 'react';
import {
  CRMOrder,
  CRMTask,
  UserSession,
  ThemeConfig,
  InternalChatThread,
  NotificationRoutingConfig,
  PriceListItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
} from '../types';
import { LayoutDashboard, Settings, ShoppingBag, LogOut, ShieldCheck, ShieldAlert, User, ArrowRight, Users, Wallet, Receipt, BookOpen, MessageSquare, Phone, UserCheck, Lock, Clock, TrendingUp, Calculator, BarChart3, ExternalLink, Banknote, History, Pencil, ArrowUp, ArrowDown, GripVertical, ChevronDown } from 'lucide-react';
import { EditableZone, useVisualEditor } from './shared/VisualEditorContext';
import { ContextualHelpTriggerButton } from './shared/ContextualHelpContext';
import {
  DEFAULT_COMPANY_COLUMNS,
  KanbanColumnConfig,
  getChatParticipantKey,
  saveReadNotifications,
  subscribeToCRMOrders,
  subscribeToCRMTasks,
  subscribeToFirestoreEmployees,
  subscribeToKanbanColumns,
  subscribeToNotificationRoutingConfig,
  subscribeToReadNotifications,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToCustomSystemUpdates,
  isMasterAdminSession,
} from '../services/firebase';
import { shouldSessionReceiveNotification } from '../utils/notificationRouting';
import {
  subscribeToPriceListItems,
  subscribeToPriceQuotes,
  subscribeToPricingModuleConfig,
} from '../services/pricingFirebase';
import { hasAdminPanelAccess, hasCRMAccess, hasRRHHAccess, hasCostsAccess, hasFinanceAccess, hasAccountingAccess, hasSalesAccess, hasPricingAccess, hasDashboardsAccess, hasContactsAccess, canApprovePriceQuotes, isEncargadoUser } from '../utils/permissions';
import { PamperoLogo } from './PamperoLogo';
import { isColorDark } from '../context/ThemeContext';
import {
  useIndividualCollaborators,
  isBranchAccountSession,
  requestBranchOperatorUnlock,
  resolveActorDisplayName,
  useBranchOperatorIdleTimeoutSeconds,
} from '../utils/staffHelpers';
import { formatOperatorIdleTimeoutLabel } from '../utils/branchOperatorTimeout';
import { getPendingWithdrawalsForUser } from '../utils/withdrawalHelpers';
import { useConfiguredBranches } from '../utils/useConfiguredBranches';
import { formatARS } from '../utils/salesHelpers';
import { WithdrawalConfirmNotificationModal } from './sales/WithdrawalConfirmNotificationModal';
import { SystemUpdatesModal } from './SystemUpdatesModal';
import {
  AdminManagementNotifMode,
  HubNotificationItem,
  buildHubNotifications,
} from '../utils/hubNotifications';
import { HubNotificationBell } from './HubNotificationBell';
import { PWAInstallButton } from './PWAInstallButton';
import {
  CURRENT_APP_VERSION,
  CURRENT_RELEASE_DATE,
  PENDING_SYSTEM_RELEASE_DRAFTS,
  SYSTEM_CHANGELOG,
  SystemReleaseNote,
  getPendingReleaseDrafts,
  hasUnseenSystemUpdate,
  markSystemUpdateAsSeen,
  mergeSystemReleases,
} from '../utils/systemChangelog';
import { HUB_CARD_DEFAULTS_MAP } from '../utils/hubDefaults';
import { CustomActionButtonsBar } from './CustomActionButtonsBar';
import { buildSafeExternalUrl, buildWhatsAppHref, dispatchInternalModuleNavigate } from '../utils/customOrderHelpers';

interface HubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  onOpenCRM: () => void;
  onOpenRRHH?: () => void;
  onOpenCosts?: () => void;
  onOpenFinance?: () => void;
  onOpenAccounting?: () => void;
  onOpenSales?: () => void;
  onOpenPricing?: () => void;
  onOpenPricingApprovals?: () => void;
  onOpenContacts?: () => void;
  onOpenDashboards?: () => void;
  onOpenAdmin: () => void;
  onOpenAdminPrices?: () => void;
  onOpenCatalog: () => void;
  onLogout: () => void;
  onOpenProfile?: () => void;
  unreadChatCount?: number;
  unreadChatThreads?: InternalChatThread[];
  onOpenChat?: (threadId?: string) => void;
}

interface HubCardDescriptor {
  id: string;
  title: string;
  description: string;
  btnText: string;
  btnId: string;
  onClick: () => void;
  hoverBorderClass: string;
  iconBoxClass: string;
  iconEl: React.ReactNode;
  defaultBtnBg: string;
  defaultBtnText: string;
  defaultArrowColor: string;
  badgeCount?: number;
  externalHref?: string;
  customCardColors?: {
    bg?: string;
    text?: string;
    cardBg?: string;
    border?: string;
    iconBg?: string;
    iconColor?: string;
  };
}

export const HubView: React.FC<HubViewProps> = ({
  userSession,
  theme,
  onOpenCRM,
  onOpenRRHH,
  onOpenCosts,
  onOpenFinance,
  onOpenAccounting,
  onOpenSales,
  onOpenPricing,
  onOpenPricingApprovals,
  onOpenContacts,
  onOpenDashboards,
  onOpenAdmin,
  onOpenAdminPrices,
  onOpenCatalog,
  onLogout,
  onOpenProfile,
  unreadChatCount = 0,
  unreadChatThreads = [],
  onOpenChat,
}) => {
  const accent = theme?.accentColor || '#FDB813';
  const hubBg = theme?.hubBgColor || '#18231C';
  const isHubDark = isColorDark(hubBg);
  const hubText = theme?.hubTextColor || (isHubDark ? '#F5F2EC' : '#18231C');
  const hubSecondaryText = theme?.hubSecondaryTextColor || (isHubDark ? '#DCD4C9' : '#6F6860');
  const {
    canEditVisual,
    isEditMode,
    toggleEditMode,
    getElementOverride,
    selectElement,
    getOrderedIds,
    moveBlock,
    reorderBlockByDrag,
  } = useVisualEditor();
  const hubHeaderOv = getElementOverride('hub.header');
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [hubUserMenuOpen, setHubUserMenuOpen] = useState(false);

  const [livePermTick, setLivePermTick] = useState(0);
  const [priceQuotes, setPriceQuotes] = useState<PriceQuoteRecord[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig | null>(null);
  const [notificationRouting, setNotificationRouting] = useState<NotificationRoutingConfig | null>(null);
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [crmTasks, setCrmTasks] = useState<CRMTask[]>([]);
  const [companyColumns, setCompanyColumns] = useState<KanbanColumnConfig[]>(DEFAULT_COMPANY_COLUMNS);
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);
  const [adminNotifMode, setAdminNotifMode] = useState<AdminManagementNotifMode>(() => {
    try {
      const saved = localStorage.getItem('pampero_hub_admin_notif_mode');
      return saved === 'all' ? 'all' : 'smart';
    } catch {
      return 'smart';
    }
  });
  const [showWithdrawalConfirmModal, setShowWithdrawalConfirmModal] = useState(false);
  const [showUpdatesModal, setShowUpdatesModal] = useState(false);
  const [customSystemReleases, setCustomSystemReleases] = useState<SystemReleaseNote[]>([]);
  const isJoaquinMaster = isMasterAdminSession(userSession);
  const allSystemReleases = useMemo(
    () => mergeSystemReleases(customSystemReleases, SYSTEM_CHANGELOG),
    [customSystemReleases]
  );
  const pendingSystemDrafts = useMemo(
    () =>
      isJoaquinMaster
        ? getPendingReleaseDrafts(PENDING_SYSTEM_RELEASE_DRAFTS, customSystemReleases)
        : [],
    [isJoaquinMaster, customSystemReleases]
  );
  const latestSystemRelease = allSystemReleases[0];
  const latestSystemVersion = latestSystemRelease?.version || CURRENT_APP_VERSION;
  const latestSystemDate = latestSystemRelease?.date || CURRENT_RELEASE_DATE;
  const [hasUnseenUpdate, setHasUnseenUpdate] = useState<boolean>(() =>
    hasUnseenSystemUpdate(CURRENT_APP_VERSION)
  );
  const { collaborators, employees, registeredUsers, activeOperator, remainingSeconds, lockOperatorNow } = useIndividualCollaborators({ trackCountdown: true });
  const { branches: configuredBranches } = useConfiguredBranches();
  const idleTimeoutSeconds = useBranchOperatorIdleTimeoutSeconds();

  useEffect(() => {
    const unsubUpdates = subscribeToCustomSystemUpdates(setCustomSystemReleases);
    return () => unsubUpdates();
  }, []);

  useEffect(() => {
    setHasUnseenUpdate(hasUnseenSystemUpdate(latestSystemVersion));
  }, [latestSystemVersion]);

  useEffect(() => {
    const unsubWithdrawals = subscribeToSalesCashWithdrawals(setCashWithdrawals);
    const unsubRouting = subscribeToNotificationRoutingConfig(setNotificationRouting);
    return () => {
      unsubWithdrawals();
      unsubRouting();
    };
  }, []);

  useEffect(() => {
    if (userSession.role !== 'employee') return;
    const unsubEmp = subscribeToFirestoreEmployees(() => {
      setLivePermTick((n) => n + 1);
    });
    return () => unsubEmp();
  }, [userSession.role]);

  void livePermTick;
  const canSeeCRM = hasCRMAccess(userSession);
  const canSeeRRHH = hasRRHHAccess(userSession) && Boolean(onOpenRRHH);
  const canSeeCosts = hasCostsAccess(userSession) && Boolean(onOpenCosts);
  const canSeeFinance = hasFinanceAccess(userSession) && Boolean(onOpenFinance);
  const canSeeAccounting = hasAccountingAccess(userSession) && Boolean(onOpenAccounting);
  const canSeeSales = hasSalesAccess(userSession) && Boolean(onOpenSales);
  const canSeePricing = hasPricingAccess(userSession) && Boolean(onOpenPricing);
  const canSeeDashboards = hasDashboardsAccess(userSession) && Boolean(onOpenDashboards);
  const canSeeAdminPanel = hasAdminPanelAccess(userSession);
  const canSeeContacts = hasContactsAccess(userSession) && Boolean(onOpenContacts);
  const isAdminSession =
    userSession.role === 'admin' ||
    (userSession as { type?: string }).type === 'admin' ||
    userSession.sellerRole === 'admin';

  const notifUserKey = useMemo(() => {
    const idPart = userSession.email || userSession.id || userSession.name || 'staff';
    return `hub_${idPart}`;
  }, [userSession.email, userSession.id, userSession.name]);

  useEffect(() => {
    const unsubReads = subscribeToReadNotifications(notifUserKey, setReadNotifIds);
    return () => unsubReads();
  }, [notifUserKey]);

  useEffect(() => {
    if (!canSeeCRM) return;
    const unsubOrders = subscribeToCRMOrders(setCrmOrders);
    const unsubTasks = subscribeToCRMTasks(setCrmTasks);
    const unsubCols = subscribeToKanbanColumns((cfg) => {
      if (cfg?.companies && cfg.companies.length > 0) {
        setCompanyColumns(cfg.companies);
      }
    });
    return () => {
      unsubOrders();
      unsubTasks();
      unsubCols();
    };
  }, [canSeeCRM]);

  const isQuoteApprover = useMemo(
    () => canApprovePriceQuotes(userSession, activeOperator, employees),
    [userSession, activeOperator, employees]
  );

  const canSeeClosingSummaries = useMemo(() => {
    if (notificationRouting) {
      return shouldSessionReceiveNotification(
        'cash_closings',
        userSession,
        notificationRouting,
        employees,
        registeredUsers
      );
    }
    return isAdminSession || isEncargadoUser(userSession, activeOperator || undefined, employees);
  }, [notificationRouting, isAdminSession, userSession, activeOperator, employees, registeredUsers]);

  const canSeeStalePriceAlerts = useMemo(() => {
    if (notificationRouting) {
      return shouldSessionReceiveNotification(
        'stale_prices',
        userSession,
        notificationRouting,
        employees,
        registeredUsers
      );
    }
    return isAdminSession;
  }, [notificationRouting, isAdminSession, userSession, employees, registeredUsers]);

  useEffect(() => {
    if (!canSeeClosingSummaries) {
      setSalesBatches([]);
      return;
    }
    const unsubBatches = subscribeToSalesBatches(setSalesBatches);
    return () => unsubBatches();
  }, [canSeeClosingSummaries]);

  useEffect(() => {
    if (!canSeePricing) return;
    const unsubQuotes = subscribeToPriceQuotes(setPriceQuotes);
    return () => unsubQuotes();
  }, [canSeePricing]);

  useEffect(() => {
    if (!canSeeStalePriceAlerts) {
      setPriceListItems([]);
      setPricingConfig(null);
      return;
    }
    const unsubItems = subscribeToPriceListItems(setPriceListItems);
    const unsubCfg = subscribeToPricingModuleConfig(setPricingConfig);
    return () => {
      unsubItems();
      unsubCfg();
    };
  }, [canSeeStalePriceAlerts]);

  const pendingApprovalQuotes = useMemo(
    () => priceQuotes.filter((q) => q.status === 'pendiente_aprobacion'),
    [priceQuotes]
  );

  const myPendingWithdrawals = useMemo(
    () => getPendingWithdrawalsForUser(cashWithdrawals, userSession, activeOperator, employees),
    [cashWithdrawals, userSession, activeOperator, employees]
  );

  const myPendingWithdrawalsTotal = useMemo(
    () => myPendingWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [myPendingWithdrawals]
  );

  const chatParticipantKey = useMemo(() => getChatParticipantKey(userSession), [userSession]);

  const { items: hubNotifications, filteredOutRoutineCount } = useMemo(
    () =>
      buildHubNotifications({
        userSession,
        activeOperator,
        employees,
        registeredUsers,
        branches: configuredBranches,
        pendingWithdrawals: myPendingWithdrawals,
        pendingApprovalQuotes,
        unreadChatThreads,
        chatParticipantKey,
        crmOrders,
        crmTasks,
        companyColumns,
        salesBatches,
        priceItems: priceListItems,
        pricingConfig,
        notificationRouting,
        canSeeClosingSummaries,
        canSeeCRM,
        canSeePricing,
        isQuoteApprover,
        adminManagementMode: adminNotifMode,
      }),
    [
      userSession,
      activeOperator,
      employees,
      registeredUsers,
      configuredBranches,
      myPendingWithdrawals,
      pendingApprovalQuotes,
      unreadChatThreads,
      chatParticipantKey,
      crmOrders,
      crmTasks,
      companyColumns,
      salesBatches,
      priceListItems,
      pricingConfig,
      notificationRouting,
      canSeeClosingSummaries,
      canSeeCRM,
      canSeePricing,
      isQuoteApprover,
      adminNotifMode,
    ]
  );

  const handleChangeAdminNotifMode = (mode: AdminManagementNotifMode) => {
    setAdminNotifMode(mode);
    try {
      localStorage.setItem('pampero_hub_admin_notif_mode', mode);
    } catch {}
  };

  const handleMarkHubNotifRead = async (id: string) => {
    const next = Array.from(new Set([...readNotifIds, id]));
    setReadNotifIds(next);
    await saveReadNotifications(notifUserKey, next);
  };

  const handleMarkAllHubNotifsRead = async () => {
    const next = Array.from(new Set([...readNotifIds, ...hubNotifications.map((n) => n.id)]));
    setReadNotifIds(next);
    await saveReadNotifications(notifUserKey, next);
  };

  const handleHubNotifAction = (item: HubNotificationItem) => {
    if (item.actionType === 'confirm_withdrawal') {
      setShowWithdrawalConfirmModal(true);
    } else if (item.actionType === 'open_pricing_approvals') {
      if (onOpenPricingApprovals) onOpenPricingApprovals();
      else onOpenPricing?.();
    } else if (item.actionType === 'open_admin_prices') {
      if (onOpenAdminPrices) onOpenAdminPrices();
      else onOpenAdmin();
    } else if (item.actionType === 'open_chat') {
      onOpenChat?.(item.chatThreadId);
    } else if (item.actionType === 'open_sales') {
      onOpenSales?.();
    } else {
      onOpenCRM();
    }
  };

  const operatorName = resolveActorDisplayName(userSession, activeOperator, employees);

  const operatorBranch = (userSession as any).branch || 'Gran Mendoza';
  const st = theme?.siteTexts;
  const isBranchPC = isBranchAccountSession(userSession, employees);

  const orderedCards = useMemo(() => {
    const cards: HubCardDescriptor[] = [];

    if (canSeeCRM) {
      cards.push({
        id: 'crm',
        title: st?.hubCrmCardText || 'Gestión',
        description: st?.hubCrmCardDesc || 'Tablero Kanban con cotizaciones entrantes, pedidos en curso, visitas a empresas y seguimiento comercial.',
        btnText: st?.hubCrmBtnText || 'Ir a Gestión',
        btnId: 'btn-hub-crm',
        onClick: onOpenCRM,
        hoverBorderClass: 'hover:border-[#B9522F]',
        iconBoxClass: 'bg-amber-50 text-[#B9522F] border-amber-200',
        iconEl: <LayoutDashboard className="w-8 h-8" />,
        defaultBtnBg: '#B9522F',
        defaultBtnText: '#FFFFFF',
        defaultArrowColor: '#FFFFFF',
      });
    }

    if (canSeeRRHH && onOpenRRHH) {
      cards.push({
        id: 'rrhh',
        title: st?.hubRrhhCardText || 'RRHH',
        description: st?.hubRrhhCardDesc || 'Legajos de personal, fichaje de llegada con horario y GPS exacto por local, horarios y vacaciones.',
        btnText: st?.hubRrhhBtnText || 'Ir a RRHH',
        btnId: 'btn-hub-rrhh',
        onClick: onOpenRRHH,
        hoverBorderClass: 'hover:border-emerald-700',
        iconBoxClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        iconEl: <Users className="w-8 h-8" />,
        defaultBtnBg: '#047857',
        defaultBtnText: '#FFFFFF',
        defaultArrowColor: '#FFFFFF',
      });
    }

    if (canSeeCosts && onOpenCosts) {
      cards.push({
        id: 'costs',
        title: HUB_CARD_DEFAULTS_MAP.costs.defaultTitle,
        description: HUB_CARD_DEFAULTS_MAP.costs.defaultDescription,
        btnText: st?.hubCostsBtnText || HUB_CARD_DEFAULTS_MAP.costs.defaultBtnText,
        btnId: 'btn-hub-costs',
        onClick: onOpenCosts,
        hoverBorderClass: 'hover:border-[#18231C]',
        iconBoxClass: 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]',
        iconEl: <Receipt className="w-8 h-8" />,
        defaultBtnBg: '#18231C',
        defaultBtnText: '#F5F2EC',
        defaultArrowColor: '#FDB813',
      });
    }

    if (canSeeFinance && onOpenFinance) {
      cards.push({
        id: 'finance',
        title: HUB_CARD_DEFAULTS_MAP.finance.defaultTitle,
        description: HUB_CARD_DEFAULTS_MAP.finance.defaultDescription,
        btnText: HUB_CARD_DEFAULTS_MAP.finance.defaultBtnText,
        btnId: 'btn-hub-finance',
        onClick: onOpenFinance,
        hoverBorderClass: 'hover:border-[#0F4C5C]',
        iconBoxClass: 'bg-sky-50 text-[#0F4C5C] border-sky-200',
        iconEl: <Wallet className="w-8 h-8" />,
        defaultBtnBg: HUB_CARD_DEFAULTS_MAP.finance.defaultBtnBg,
        defaultBtnText: HUB_CARD_DEFAULTS_MAP.finance.defaultBtnTextColor,
        defaultArrowColor: HUB_CARD_DEFAULTS_MAP.finance.defaultArrowColor,
      });
    }

    if (canSeeAccounting && onOpenAccounting) {
      cards.push({
        id: 'accounting',
        title: HUB_CARD_DEFAULTS_MAP.accounting.defaultTitle,
        description: HUB_CARD_DEFAULTS_MAP.accounting.defaultDescription,
        btnText: HUB_CARD_DEFAULTS_MAP.accounting.defaultBtnText,
        btnId: 'btn-hub-accounting',
        onClick: onOpenAccounting,
        hoverBorderClass: 'hover:border-[#4C1D95]',
        iconBoxClass: 'bg-violet-50 text-[#4C1D95] border-violet-200',
        iconEl: <BookOpen className="w-8 h-8" />,
        defaultBtnBg: HUB_CARD_DEFAULTS_MAP.accounting.defaultBtnBg,
        defaultBtnText: HUB_CARD_DEFAULTS_MAP.accounting.defaultBtnTextColor,
        defaultArrowColor: HUB_CARD_DEFAULTS_MAP.accounting.defaultArrowColor,
      });
    }

    if (canSeeSales && onOpenSales) {
      cards.push({
        id: 'sales',
        title: st?.hubSalesCardText || HUB_CARD_DEFAULTS_MAP.sales.defaultTitle,
        description: st?.hubSalesCardDesc || HUB_CARD_DEFAULTS_MAP.sales.defaultDescription,
        btnText: st?.hubSalesBtnText || HUB_CARD_DEFAULTS_MAP.sales.defaultBtnText,
        btnId: 'btn-hub-sales',
        onClick: onOpenSales,
        hoverBorderClass: 'hover:border-[#FDB813]',
        iconBoxClass: 'bg-amber-50 text-[#B9522F] border-amber-300',
        iconEl: <TrendingUp className="w-8 h-8" />,
        defaultBtnBg: HUB_CARD_DEFAULTS_MAP.sales.defaultBtnBg,
        defaultBtnText: HUB_CARD_DEFAULTS_MAP.sales.defaultBtnTextColor,
        defaultArrowColor: HUB_CARD_DEFAULTS_MAP.sales.defaultArrowColor,
        badgeCount: myPendingWithdrawals.length > 0 ? myPendingWithdrawals.length : undefined,
      });
    }

    if (canSeePricing && onOpenPricing) {
      cards.push({
        id: 'pricing',
        title: st?.hubPricingCardText || HUB_CARD_DEFAULTS_MAP.pricing.defaultTitle,
        description: st?.hubPricingCardDesc || HUB_CARD_DEFAULTS_MAP.pricing.defaultDescription,
        btnText: st?.hubPricingBtnText || HUB_CARD_DEFAULTS_MAP.pricing.defaultBtnText,
        btnId: 'btn-hub-pricing',
        onClick: onOpenPricing,
        hoverBorderClass: 'hover:border-teal-700',
        iconBoxClass: 'bg-teal-50 text-teal-800 border-teal-200',
        iconEl: <Calculator className="w-8 h-8" />,
        defaultBtnBg: HUB_CARD_DEFAULTS_MAP.pricing.defaultBtnBg,
        defaultBtnText: HUB_CARD_DEFAULTS_MAP.pricing.defaultBtnTextColor,
        defaultArrowColor: HUB_CARD_DEFAULTS_MAP.pricing.defaultArrowColor,
        badgeCount: isQuoteApprover ? pendingApprovalQuotes.length : undefined,
      });
    }

    if (canSeeDashboards && onOpenDashboards) {
      cards.push({
        id: 'dashboards',
        title: st?.hubDashboardsCardText || HUB_CARD_DEFAULTS_MAP.dashboards.defaultTitle,
        description: st?.hubDashboardsCardDesc || HUB_CARD_DEFAULTS_MAP.dashboards.defaultDescription,
        btnText: st?.hubDashboardsBtnText || HUB_CARD_DEFAULTS_MAP.dashboards.defaultBtnText,
        btnId: 'btn-hub-dashboards',
        onClick: onOpenDashboards,
        hoverBorderClass: 'hover:border-[#1E3A8A]',
        iconBoxClass: 'bg-blue-50 text-[#1E3A8A] border-blue-200',
        iconEl: <BarChart3 className="w-8 h-8" />,
        defaultBtnBg: HUB_CARD_DEFAULTS_MAP.dashboards.defaultBtnBg,
        defaultBtnText: HUB_CARD_DEFAULTS_MAP.dashboards.defaultBtnTextColor,
        defaultArrowColor: HUB_CARD_DEFAULTS_MAP.dashboards.defaultArrowColor,
      });
    }

    if (canSeeContacts && onOpenContacts) {
      cards.push({
        id: 'contacts',
        title: st?.hubContactsCardText || 'Contactos',
        description: st?.hubContactsCardDesc || 'Base unificada con filtros dinámicos para colaboradores, clientes, proveedores y cuentas importantes (ARCA, ATM, bancos y servicios).',
        btnText: st?.hubContactsBtnText || 'Ir a Contactos',
        btnId: 'btn-hub-contacts',
        onClick: onOpenContacts,
        hoverBorderClass: 'hover:border-teal-700',
        iconBoxClass: 'bg-teal-50 text-teal-800 border-teal-200',
        iconEl: <Phone className="w-8 h-8" />,
        defaultBtnBg: '#0F766E',
        defaultBtnText: '#FFFFFF',
        defaultArrowColor: '#FFFFFF',
      });
    }

    if (onOpenChat) {
      cards.push({
        id: 'chat',
        title: st?.hubChatCardText || 'Chat Interno',
        description: (st?.hubChatCardDesc || 'Mensajería directa en tiempo real entre administradores, colaboradores de locales y clientes registrados.').replace(/\bempleados\b/gi, 'colaboradores'),
        btnText: st?.hubChatBtnText || 'Abrir Chat',
        btnId: 'btn-hub-chat',
        onClick: () => onOpenChat(),
        hoverBorderClass: 'hover:border-blue-700',
        iconBoxClass: 'bg-blue-50 text-blue-700 border-blue-200',
        iconEl: <MessageSquare className="w-8 h-8" />,
        defaultBtnBg: '#1D4ED8',
        defaultBtnText: '#FFFFFF',
        defaultArrowColor: '#FFFFFF',
        badgeCount: unreadChatCount,
      });
    }

    if (canSeeAdminPanel) {
      cards.push({
        id: 'admin',
        title: st?.hubAdminCardText || 'Panel de Control',
        description: st?.hubAdminCardDesc || 'Administración de catálogo, precios, promociones, operadores, locales y configuración integral.',
        btnText: st?.hubAdminBtnText || 'Panel de Control',
        btnId: 'btn-hub-admin',
        onClick: onOpenAdmin,
        hoverBorderClass: 'hover:border-[#18231C]',
        iconBoxClass: 'bg-neutral-100 text-[#18231C] border-neutral-300',
        iconEl: <Settings className="w-8 h-8" />,
        defaultBtnBg: '#18231C',
        defaultBtnText: '#F5F2EC',
        defaultArrowColor: '#FDB813',
      });
    }

    cards.push({
      id: 'catalog',
      title: st?.hubCatalogCardText || 'Catálogo Público',
      description: st?.hubCatalogCardDesc || 'Acceso directo a la tienda y catálogo de productos para consultar prendas, precios y visualización desde la vista del cliente.',
      btnText: st?.hubCatalogBtnText || 'Ver Catálogo',
      btnId: 'btn-hub-catalog',
      onClick: onOpenCatalog,
      hoverBorderClass: 'hover:border-[#FDB813]',
      iconBoxClass: 'bg-amber-50/60 text-[#18231C] border-amber-300',
      iconEl: <ShoppingBag className="w-8 h-8" style={{ color: accent }} />,
      defaultBtnBg: accent,
      defaultBtnText: '#18231C',
      defaultArrowColor: '#18231C',
    });

    // Custom extra Hub cards created from Panel de Control
    (theme?.hubCustomCards || [])
      .filter((cc) => cc && cc.visible !== false && String(cc.title || '').trim())
      .forEach((cc) => {
        const isExternal = cc.actionType === 'url' || cc.actionType === 'whatsapp';
        const externalHref =
          cc.actionType === 'whatsapp'
            ? buildWhatsAppHref(cc.actionValue, theme?.whatsappNumber)
            : cc.actionType === 'url'
              ? buildSafeExternalUrl(cc.actionValue)
              : undefined;
        cards.push({
          id: cc.id,
          title: cc.title,
          description: cc.description || '',
          btnText: cc.btnText || 'Abrir',
          btnId: `btn-hub-custom-${cc.id}`,
          onClick: () => {
            if (cc.actionType === 'module') {
              dispatchInternalModuleNavigate(cc.actionValue || 'hub');
            }
          },
          externalHref: isExternal ? externalHref : undefined,
          hoverBorderClass: 'hover:border-[#18231C]',
          iconBoxClass: 'bg-amber-50 text-[#18231C] border-amber-200',
          iconEl: <ExternalLink className="w-7 h-7" />,
          defaultBtnBg: cc.bgColor || theme?.hubButtonBg || '#18231C',
          defaultBtnText: cc.textColor || theme?.hubButtonTextColor || '#FDB813',
          defaultArrowColor: cc.textColor || theme?.hubButtonTextColor || '#FDB813',
          customCardColors: {
            bg: cc.bgColor,
            text: cc.textColor,
            cardBg: cc.cardBg,
            border: cc.border,
            iconBg: cc.iconBg,
            iconColor: cc.iconColor,
          },
        });
      });

    const hiddenSet = new Set(Array.isArray(theme?.hubHiddenCards) ? theme.hubHiddenCards : []);
    const visible = cards.filter((c) => !hiddenSet.has(c.id));

    const useAlpha = theme?.hubUseAlphabeticalOrder !== false;
    if (useAlpha) {
      return [...visible].sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }));
    }

    const customOrder = Array.isArray(theme?.hubCardsOrder) ? theme.hubCardsOrder : [];
    return [...visible].sort((a, b) => {
      const ia = customOrder.indexOf(a.id);
      const ib = customOrder.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
    });
  }, [
    canSeeCRM,
    canSeeRRHH,
    canSeeCosts,
    canSeeFinance,
    canSeeAccounting,
    canSeeSales,
    canSeePricing,
    canSeeDashboards,
    canSeeContacts,
    canSeeAdminPanel,
    onOpenCRM,
    onOpenRRHH,
    onOpenCosts,
    onOpenFinance,
    onOpenAccounting,
    onOpenSales,
    onOpenPricing,
    onOpenDashboards,
    onOpenContacts,
    onOpenChat,
    onOpenAdmin,
    onOpenCatalog,
    unreadChatCount,
    myPendingWithdrawals.length,
    isQuoteApprover,
    pendingApprovalQuotes.length,
    accent,
    st,
    theme?.hubHiddenCards,
    theme?.hubUseAlphabeticalOrder,
    theme?.hubCardsOrder,
    theme?.hubCustomCards,
    theme?.hubButtonBg,
    theme?.hubButtonTextColor,
    theme?.whatsappNumber,
  ]);

  const defaultHubCardIds = useMemo(
    () => orderedCards.map((c) => `hub.card.${c.id}`),
    [orderedCards]
  );
  const liveOrderedCards = useMemo(() => {
    const resolvedIds = getOrderedIds('hub.cards', defaultHubCardIds);
    const map = new Map(orderedCards.map((c) => [`hub.card.${c.id}`, c]));
    return resolvedIds
      .map((id) => map.get(id))
      .filter((c): c is HubCardDescriptor => Boolean(c));
  }, [orderedCards, defaultHubCardIds, getOrderedIds]);

  const visibleCardsCount = liveOrderedCards.filter((c) => {
    const ov = getElementOverride(`hub.card.${c.id}`);
    return isEditMode || !ov?.hidden;
  }).length;

  const gridColsClass =
    visibleCardsCount >= 5
      ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6'
      : visibleCardsCount === 4
        ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6'
        : visibleCardsCount === 3
          ? 'grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8'
          : 'grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 max-w-3xl mx-auto w-full';

  const hubPageBg = theme?.hubPageBgColor || '#F5F2EC';
  const isHubPageDark = isColorDark(hubPageBg);

  return (
    <div
      style={{ backgroundColor: hubPageBg }}
      className="min-h-screen flex flex-col font-sans selection:bg-[#FDB813] selection:text-black"
    >
      {/* Top Header */}
      <header
        style={{
          backgroundColor: hubHeaderOv?.bgColor || hubBg,
          color: hubHeaderOv?.textColor || hubText,
          ...(hubHeaderOv?.borderColor ? { borderColor: hubHeaderOv.borderColor } : {}),
        }}
        onClick={(e) => {
          if (isEditMode && e.target === e.currentTarget) {
            selectElement({
              id: 'hub.header',
              label: 'Barra Superior Hub',
              defaultLabel: st?.hubHeaderTag || 'HUB DE TRABAJO INTERNO',
              defaultSubtitle: st?.hubHeaderSub || 'Pampero Gran Mendoza · Sistema Operativo',
            });
          }
        }}
        className={`border-b border-black/30 px-4 sm:px-8 py-3.5 shadow-md sticky top-0 z-40 transition-colors ${
          isEditMode ? 'ring-1 ring-[#FDB813]/70' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 shrink-0">
            <PamperoLogo 
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={34}
              navBgColor={hubHeaderOv?.bgColor || hubBg}
              onDarkBackground={isHubDark}
            />
            <div className={`border-l pl-3 hidden sm:block ${isHubDark ? 'border-white/20' : 'border-neutral-300'}`}>
              <span className={`text-[10px] tracking-[0.22em] font-extrabold uppercase block leading-tight whitespace-nowrap ${isHubDark ? 'text-amber-400' : 'text-[#B9522F]'}`}>
                {hubHeaderOv?.label || st?.hubHeaderTag || 'HUB DE TRABAJO INTERNO'}
              </span>
              <span
                style={{ color: hubSecondaryText }}
                className="text-[11px] font-medium block whitespace-nowrap opacity-85"
              >
                {hubHeaderOv?.subtitle || st?.hubHeaderSub || 'Pampero Gran Mendoza · Sistema Operativo'}
              </span>
            </div>
          </div>

          <div data-help-anchor="hub-header-actions" className="flex items-center gap-2 flex-wrap lg:flex-nowrap justify-end">
            <CustomActionButtonsBar
              buttons={theme?.hubCustomButtons}
              fallbackWhatsapp={theme?.whatsappNumber}
              onDarkBackground={isHubDark}
              compact={true}
            />

            <ContextualHelpTriggerButton
              module="hub"
              variant={isHubDark ? 'dark' : 'light'}
            />

            <HubNotificationBell
              items={hubNotifications}
              readIds={readNotifIds}
              isAdmin={isAdminSession}
              canSeeClosings={canSeeClosingSummaries}
              adminMode={adminNotifMode}
              filteredOutRoutineCount={filteredOutRoutineCount}
              onChangeAdminMode={handleChangeAdminNotifMode}
              onMarkRead={handleMarkHubNotifRead}
              onMarkAllRead={handleMarkAllHubNotifsRead}
              onAction={handleHubNotifAction}
            />

            {onOpenChat && (
              <button
                type="button"
                onClick={() => onOpenChat()}
                className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs bg-white/10 hover:bg-white/20 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer border border-white/20 whitespace-nowrap shrink-0"
                title={st?.chatTitle || 'Abrir Chat Interno'}
              >
                <MessageSquare className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="hidden sm:inline">{st?.chatNavBtnText || 'Chat'}</span>
                {unreadChatCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-xs bg-red-600 text-white text-[10px] font-black tabular-nums">
                    {unreadChatCount}
                  </span>
                )}
              </button>
            )}

            {canEditVisual && (
              <button
                type="button"
                onClick={toggleEditMode}
                title="Activar Modo Edición Visual en Vivo (colores, orden de tarjetas, textos y visibilidad)"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs text-xs font-black uppercase tracking-wider border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  isEditMode
                    ? 'bg-[#FDB813] text-[#18231C] border-[#FDB813]'
                    : 'bg-white/10 hover:bg-white/20 text-white border-white/25'
                }`}
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{isEditMode ? 'Editando' : 'Editar'}</span>
              </button>
            )}

            {/* Menú agrupado de Cuenta, Novedades, 2FA y Salir (reduce saturación de botones) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setHubUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xs bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                title="Cuenta, Novedades y Seguridad"
              >
                {userSession.role === 'admin' ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span className="hidden md:inline max-w-[130px] truncate">{operatorName}</span>
                {hasUnseenUpdate && (
                  <span className="w-2 h-2 rounded-full bg-[#FDB813] shrink-0" />
                )}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${hubUserMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {hubUserMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setHubUserMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-1.5 w-60 bg-white text-[#18231C] border border-[#18231C] rounded-xs shadow-xl z-50 py-1.5 text-xs">
                    <div className="px-3 py-2 border-b border-[#ECE5DC]">
                      <p className="font-black text-[#18231C] truncate">{operatorName}</p>
                      <p className="text-[10px] text-[#6F6860] truncate">
                        {userSession.role === 'admin'
                          ? (st?.hubRoleAdminText || 'Super Administrador')
                          : userSession.sellerRole === 'encargado'
                            ? (st?.hubRoleEmployeeText || 'Encargado General · Todos los Locales')
                            : `Sucursal: ${operatorBranch}`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setHubUserMenuOpen(false);
                        setShowUpdatesModal(true);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#FAF8F5] font-bold flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <History className="w-3.5 h-3.5 text-[#D97706]" />
                        <span>Novedades ({latestSystemVersion})</span>
                      </span>
                      {pendingSystemDrafts.length > 0 ? (
                        <span className="px-1.5 py-0.5 bg-[#FDB813] text-[#18231C] text-[9px] font-black rounded-xs">
                          POR NUMERAR
                        </span>
                      ) : hasUnseenUpdate ? (
                        <span className="px-1.5 py-0.5 bg-[#FDB813] text-[#18231C] text-[9px] font-black rounded-xs">
                          NUEVO
                        </span>
                      ) : null}
                    </button>

                    {onOpenProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          setHubUserMenuOpen(false);
                          onOpenProfile();
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-[#FAF8F5] font-bold flex items-center gap-2 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Mi Perfil & Seguridad 2FA</span>
                      </button>
                    )}

                    <div className="px-3 py-1.5">
                      <PWAInstallButton onDarkBackground={false} compact={true} />
                    </div>

                    <div className="my-1 border-t border-[#ECE5DC]" />

                    <button
                      type="button"
                      onClick={() => {
                        setHubUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-rose-50 text-rose-700 font-black flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{st?.hubLogoutBtnText || 'Cerrar Sesión'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Hub Content */}
      <main className="flex-1 flex flex-col justify-center max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
        {/* Welcome Banner */}
        <EditableZone
          id="hub.welcome"
          label="Bienvenida Hub"
          defaultLabel={st?.hubTitle || 'Hub de Trabajo Interno'}
          className="text-center mb-8 sm:mb-10 rounded-xs p-2"
        >
          {({ label: welcomeTitle, subtitle: welcomeSubtitle, override: welcomeOv }) => (
            <>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-[#18231C] text-amber-400 text-[11px] font-extrabold uppercase tracking-widest mb-4 shadow-xs">
                <span>Sesión Autorizada · {userSession.role === 'admin' ? 'Modo Administración' : 'Modo Operador'}</span>
              </div>
              <h1
                style={{ color: welcomeOv?.textColor || (isHubPageDark ? '#F5F2EC' : '#18231C') }}
                className="text-2xl sm:text-4xl font-extrabold uppercase tracking-wide"
              >
                {welcomeTitle}
              </h1>
              <p
                style={{ color: welcomeOv?.textColor || (isHubPageDark ? '#DCD4C9' : '#6F6860') }}
                className="text-sm sm:text-base max-w-xl mx-auto mt-2"
              >
                {welcomeSubtitle || st?.hubSubtitle || (
                  <>
                    Bienvenido/a,{' '}
                    <strong style={{ color: isHubPageDark ? '#FDB813' : '#18231C' }}>
                      {operatorName}
                    </strong>
                    . Seleccioná el área a la que deseás ingresar:
                  </>
                )}
              </p>
            </>
          )}
        </EditableZone>

          {/* Selector de Colaborador Individual Activo solo en cuentas de sucursal */}
          {isBranchPC && (
            <div
              className={`mt-5 max-w-2xl mx-auto p-3 rounded-xs border flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs ${
                !activeOperator
                  ? 'bg-amber-50 border-amber-400 text-amber-950 shadow-xs'
                  : 'bg-emerald-50/70 border-emerald-300 text-[#18231C] shadow-2xs'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {activeOperator ? (
                  <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-[#B9522F] shrink-0" />
                )}
                <span>
                  {activeOperator
                    ? `Colaborador validado: ${activeOperator}`
                    : 'Cuenta de sucursal: identificá tu usuario con contraseña para operar'}
                </span>
              </div>

              {activeOperator ? (
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className="px-2 py-1 rounded-xs bg-white border border-emerald-300 text-emerald-800 font-mono text-[11px] font-bold flex items-center gap-1 tabular-nums"
                    title={`Se cierra automáticamente tras ${formatOperatorIdleTimeoutLabel(idleTimeoutSeconds)} sin actividad`}
                  >
                    <Clock className="w-3 h-3" />
                    {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      requestBranchOperatorUnlock({
                        reason: 'Ingresá tu contraseña personal para cambiar el colaborador activo en esta sucursal.',
                      })
                    }
                    className="px-2.5 py-1.5 bg-[#18231C] text-[#FDB813] text-[10px] font-bold uppercase tracking-wider rounded-xs hover:bg-black cursor-pointer"
                  >
                    Cambiar
                  </button>
                  <button
                    type="button"
                    onClick={lockOperatorNow}
                    className="px-2.5 py-1.5 bg-white border border-[#DCD4C9] text-[#6F6860] hover:text-red-700 hover:border-red-300 text-[10px] font-bold uppercase tracking-wider rounded-xs cursor-pointer"
                  >
                    Cerrar
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 w-full sm:w-auto">
                  <select
                    value=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) {
                        requestBranchOperatorUnlock({
                          preferredCollaborator: val,
                          reason: `Ingresá la contraseña personal de ${val} para habilitar su sesión en esta sucursal.`,
                        });
                      }
                    }}
                    className="flex-1 sm:w-52 px-2.5 py-1.5 rounded-xs border border-amber-300 bg-white text-xs font-bold text-[#18231C] outline-none cursor-pointer"
                  >
                    <option value="">Elegir colaborador...</option>
                    {collaborators.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      requestBranchOperatorUnlock({
                        reason: 'Ingresá tu usuario y contraseña personal para habilitar operaciones en esta sucursal.',
                      })
                    }
                    className="px-3 py-1.5 bg-[#18231C] text-[#FDB813] text-[10px] font-bold uppercase tracking-wider rounded-xs hover:bg-black cursor-pointer shrink-0 flex items-center gap-1"
                  >
                    <Lock className="w-3 h-3" />
                    Validar
                  </button>
                </div>
              )}
            </div>
          )}

        {/* Notificación Banner de Retiros de Efectivo Entregados esperando tu confirmación */}
        {myPendingWithdrawals.length > 0 && (
          <div className="mb-6 p-4 bg-emerald-50 border-2 border-emerald-600 rounded-xs shadow-md flex flex-col sm:flex-row items-center justify-between gap-4 animate-fadeIn">
            <div className="flex items-center gap-3 text-center sm:text-left">
              <div className="w-10 h-10 rounded-xs bg-[#18231C] text-[#FDB813] flex items-center justify-center shrink-0 font-black shadow-xs">
                <Banknote className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-sm sm:text-base text-[#18231C] uppercase tracking-wider flex items-center gap-2 justify-center sm:justify-start flex-wrap">
                  <span>Te entregaron retiros de efectivo para confirmar</span>
                  <span className="px-2 py-0.5 bg-emerald-700 text-white text-[10px] rounded-xs font-black shadow-xs tabular-nums">
                    {myPendingWithdrawals.length}{' '}
                    {myPendingWithdrawals.length === 1 ? 'retiro' : 'retiros'} ·{' '}
                    {formatARS(myPendingWithdrawalsTotal)}
                  </span>
                </h3>
                <p className="text-xs text-[#4A453F] mt-0.5">
                  {myPendingWithdrawals
                    .slice(0, 2)
                    .map((w) => `${w.local} (${formatARS(w.amount)} · entregó ${w.deliveredBy || 'Local'})`)
                    .join(' · ')}
                  {myPendingWithdrawals.length > 2 ? ` y ${myPendingWithdrawals.length - 2} más` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowWithdrawalConfirmModal(true)}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-all shadow-xs flex items-center gap-1.5 shrink-0"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Confirmar Recepción</span>
            </button>
          </div>
        )}

        {/* Notificación Banner de Cotizaciones Pendientes de Control (Solo Admin / Encargados) */}
        {canSeePricing && isQuoteApprover && pendingApprovalQuotes.length > 0 && (
          <div className="mb-6 p-4 bg-amber-50 border-2 border-amber-500 rounded-xs shadow-md flex flex-col sm:flex-row items-center justify-between gap-4 animate-fadeIn">
            <div className="flex items-center gap-3 text-center sm:text-left">
              <div className="w-10 h-10 rounded-full bg-[#18231C] text-[#FDB813] flex items-center justify-center shrink-0 font-black shadow-xs">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-sm sm:text-base text-[#18231C] uppercase tracking-wider flex items-center gap-2 justify-center sm:justify-start flex-wrap">
                  <span>Cotizaciones esperando Control y Aprobación</span>
                  <span className="px-2 py-0.5 bg-red-600 text-white text-[10px] rounded-xs font-black shadow-xs tabular-nums">
                    {pendingApprovalQuotes.length}{' '}
                    {pendingApprovalQuotes.length === 1 ? 'pendiente' : 'pendientes'}
                  </span>
                </h3>
                <p className="text-xs text-[#6F6860] mt-0.5">
                  {pendingApprovalQuotes
                    .slice(0, 2)
                    .map((q) => `#${q.quoteNumber} ${q.companyName || 'Sin empresa'} (${q.createdBySeller})`)
                    .join(' · ')}
                  {pendingApprovalQuotes.length > 2 ? ` y ${pendingApprovalQuotes.length - 2} más` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (onOpenPricingApprovals ? onOpenPricingApprovals() : onOpenPricing?.())}
              className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-all shadow-xs flex items-center gap-1.5 shrink-0"
            >
              <span>Controlar y Aprobar</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Notificación Banner de Mensajes Nuevos en Chat Interno */}
        {onOpenChat && unreadChatCount > 0 && (
          <div className="mb-6 p-4 bg-emerald-50 border-2 border-emerald-600 rounded-xs shadow-md flex flex-col sm:flex-row items-center justify-between gap-4 animate-fadeIn">
            <div className="flex items-center gap-3 text-center sm:text-left">
              <div className="w-10 h-10 rounded-full bg-emerald-700 text-white flex items-center justify-center shrink-0 font-black shadow-xs">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-sm sm:text-base text-[#18231C] uppercase tracking-wider flex items-center gap-2 justify-center sm:justify-start">
                  <span>Mensajes nuevos en Chat Interno</span>
                  <span className="px-2 py-0.5 bg-red-600 text-white text-[10px] rounded-full font-black shadow-xs tabular-nums">
                    {unreadChatCount} {unreadChatCount === 1 ? 'sin leer' : 'sin leer'}
                  </span>
                </h3>
                <p className="text-xs text-[#6F6860] mt-0.5">
                  {unreadChatThreads.length > 0
                    ? unreadChatThreads.slice(0, 2).map((t) => `${t.lastSenderName || 'Contacto'}: "${(t.lastMessageText || (t as any).lastMessage || '').slice(0, 45)}"`).join(' · ')
                    : 'Tenés mensajes directos esperando respuesta en el Chat Interno.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChat(unreadChatThreads[0]?.id)}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-all shadow-xs flex items-center gap-1.5 shrink-0"
            >
              <span>Responder Ahora</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Dynamic Action Cards (Live Reorderable & Click-to-Edit in Visual Editor) */}
        <div className={`grid ${gridColsClass}`}>
          {liveOrderedCards.map((card, cardIndex) => {
            const cardOv = getElementOverride(`hub.card.${card.id}`);
            if (cardOv?.hidden && !isEditMode) return null;

            const customColors = card.customCardColors || theme?.hubCardBtnColors?.[card.id];
            const cardDef = HUB_CARD_DEFAULTS_MAP[card.id];
            const btnBg = cardOv?.accentColor || customColors?.bg || theme?.hubButtonBg || card.defaultBtnBg;
            const btnText = customColors?.text || theme?.hubButtonTextColor || card.defaultBtnText;
            const arrowColor = customColors?.text || theme?.hubButtonTextColor || card.defaultArrowColor;
            const cardBg = cardOv?.bgColor || customColors?.cardBg || theme?.hubCardBgColor || '#FFFFFF';
            const cardBorder = cardOv?.borderColor || customColors?.border || theme?.hubBorderColor || '#DCD4C9';
            const isCardDark = isColorDark(cardBg);
            const titleColor = cardOv?.textColor || theme?.hubCardTextColor || (isCardDark ? '#F5F2EC' : '#18231C');
            const descColor = cardOv?.textColor || theme?.hubCardDescColor || theme?.hubSecondaryTextColor || (isCardDark ? '#DCD4C9' : '#6F6860');
            const btnHoverBg = theme?.hubButtonHoverBg || btnBg;
            const iconBg = customColors?.iconBg || cardDef?.defaultIconBg || '#FAF8F5';
            const iconColor = cardOv?.accentColor || customColors?.iconColor || cardDef?.defaultIconColor || (card.id === 'catalog' ? accent : '#18231C');
            const iconBorder = cardDef?.defaultIconBorder || '#DCD4C9';
            const resolvedTitle = cardOv?.label?.trim() || card.title;
            const resolvedDesc = cardOv?.subtitle?.trim() || card.description;

            const cardZoneId = `hub.card.${card.id}`;
            return (
              <div
                key={card.id}
                draggable={isEditMode}
                onDragStart={() => isEditMode && setDraggedCardId(cardZoneId)}
                onDragOver={(e) => {
                  if (isEditMode) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!isEditMode || !draggedCardId) return;
                  e.preventDefault();
                  reorderBlockByDrag('hub.cards', defaultHubCardIds, draggedCardId, cardZoneId);
                  setDraggedCardId(null);
                }}
                onDragEnd={() => setDraggedCardId(null)}
                onClick={(e) => {
                  if (isEditMode) {
                    e.preventDefault();
                    e.stopPropagation();
                    selectElement({
                      id: cardZoneId,
                      label: `Tarjeta ${card.title}`,
                      containerId: 'hub.cards',
                      defaultOrder: defaultHubCardIds,
                      defaultLabel: card.title,
                      defaultSubtitle: card.description,
                    });
                  }
                }}
                style={{
                  backgroundColor: cardBg,
                  borderColor: cardBorder,
                }}
                className={`rounded-xs border-2 ${card.hoverBorderClass} shadow-sm hover:shadow-xl transition-all duration-200 flex flex-col p-6 text-center group relative ${
                  isEditMode ? 'cursor-pointer ring-1 ring-[#FDB813]/70 hover:ring-2 hover:ring-[#FDB813]' : ''
                } ${cardOv?.hidden ? 'opacity-45 grayscale' : ''}`}
              >
                {isEditMode && (
                  <div className="flex items-center justify-between gap-1 mb-3 px-2 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold">
                    <span className="flex items-center gap-1 cursor-grab truncate">
                      <GripVertical className="w-3 h-3 text-[#FDB813] shrink-0" />
                      <span className="truncate">{cardOv?.hidden ? 'Oculta' : 'Arrastrar / Clic'}</span>
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={cardIndex === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveBlock('hub.cards', defaultHubCardIds, cardZoneId, 'up');
                        }}
                        title="Mover antes"
                        className="p-0.5 hover:bg-white/20 rounded-xs disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={cardIndex === liveOrderedCards.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveBlock('hub.cards', defaultHubCardIds, cardZoneId, 'down');
                        }}
                        title="Mover después"
                        className="p-0.5 hover:bg-white/20 rounded-xs disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
                <div
                  style={{
                    backgroundColor: iconBg,
                    color: iconColor,
                    borderColor: customColors?.iconColor ? `${iconColor}44` : iconBorder,
                  }}
                  className="relative w-16 h-16 rounded-xs flex items-center justify-center mx-auto mb-5 group-hover:scale-105 transition-transform border"
                >
                  {card.iconEl}
                  {typeof card.badgeCount === 'number' && card.badgeCount > 0 && (
                    <span className="absolute -top-2 -right-2 px-2 py-0.5 rounded-xs bg-red-600 text-white text-[10px] font-black uppercase tracking-wider shadow-md border-2 border-white tabular-nums">
                      {card.badgeCount}
                    </span>
                  )}
                </div>
                <h2
                  style={{ color: titleColor }}
                  className="text-lg font-black uppercase tracking-wider mb-2"
                >
                  {resolvedTitle}
                </h2>
                <p
                  style={{ color: descColor }}
                  className="text-xs leading-relaxed mb-6 flex-1"
                >
                  {resolvedDesc}
                </p>
                {card.externalHref ? (
                  <a
                    id={card.btnId}
                    href={isEditMode ? undefined : card.externalHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      if (isEditMode) e.preventDefault();
                    }}
                    style={
                      {
                        backgroundColor: btnBg,
                        color: btnText,
                        borderColor: btnBg,
                        '--hub-btn-hover': btnHoverBg,
                      } as React.CSSProperties
                    }
                    className="w-full py-3.5 px-4 rounded-xs hover:bg-[var(--hub-btn-hover)] hover:brightness-110 text-xs font-black uppercase tracking-[0.15em] transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer border"
                  >
                    <span>{card.btnText}</span>
                    <ArrowRight
                      style={{ color: arrowColor }}
                      className="w-4 h-4 shrink-0 group-hover:translate-x-1 transition-transform"
                    />
                  </a>
                ) : (
                  <button
                    type="button"
                    id={card.btnId}
                    onClick={() => {
                      if (!isEditMode) card.onClick();
                    }}
                    style={
                      {
                        backgroundColor: btnBg,
                        color: btnText,
                        borderColor: btnBg,
                        '--hub-btn-hover': btnHoverBg,
                      } as React.CSSProperties
                    }
                    className="w-full py-3.5 px-4 rounded-xs hover:bg-[var(--hub-btn-hover)] hover:brightness-110 text-xs font-black uppercase tracking-[0.15em] transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer border"
                  >
                    <span>{card.btnText}</span>
                    <ArrowRight
                      style={{ color: arrowColor }}
                      className="w-4 h-4 shrink-0 group-hover:translate-x-1 transition-transform"
                    />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {/* System Version & Changelog Bar */}
        <div
          className={`mt-8 sm:mt-10 px-4 py-3 rounded-xs border flex flex-col sm:flex-row items-center justify-between gap-3 text-xs ${
            isHubPageDark
              ? 'bg-white/5 border-white/15 text-[#F5F2EC]'
              : 'bg-white border-[#DCD4C9] text-[#18231C] shadow-2xs'
          }`}
        >
          <div className="flex items-center gap-2.5 text-center sm:text-left flex-wrap justify-center sm:justify-start">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] font-mono text-[11px] font-black uppercase tracking-wider shrink-0">
              <History className="w-3 h-3" />
              <span>Actualización {latestSystemVersion}</span>
            </span>
            {pendingSystemDrafts.length > 0 ? (
              <span className="px-1.5 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[10px] font-black uppercase tracking-wider shrink-0">
                Novedades listas para numerar
              </span>
            ) : hasUnseenUpdate ? (
              <span className="px-1.5 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[10px] font-black uppercase tracking-wider shrink-0">
                NUEVO
              </span>
            ) : null}
            <span className={`font-semibold ${isHubPageDark ? 'text-neutral-200' : 'text-[#18231C]'}`}>
              {pendingSystemDrafts.length > 0
                ? pendingSystemDrafts[0].title
                : latestSystemRelease?.title}
            </span>
            <span className={`text-[11px] font-mono tabular-nums ${isHubPageDark ? 'text-neutral-400' : 'text-[#6F6860]'}`}>
              ({pendingSystemDrafts.length > 0 ? pendingSystemDrafts[0].date : latestSystemDate})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowUpdatesModal(true)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer transition-colors shrink-0 ${
              pendingSystemDrafts.length > 0
                ? 'bg-[#FDB813] hover:bg-[#e5a610] text-[#18231C]'
                : 'bg-[#18231C] hover:bg-black text-[#FDB813]'
            }`}
          >
            <span>
              {pendingSystemDrafts.length > 0
                ? 'Poner número y publicar'
                : 'Ver qué trae esta actualización'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </main>

      <WithdrawalConfirmNotificationModal
        open={showWithdrawalConfirmModal}
        onClose={() => setShowWithdrawalConfirmModal(false)}
        pendingWithdrawals={myPendingWithdrawals}
        userSession={userSession}
        activeOperator={activeOperator}
        employees={employees}
      />

      <SystemUpdatesModal
        open={showUpdatesModal}
        userSession={userSession}
        customReleases={customSystemReleases}
        onClose={() => {
          setShowUpdatesModal(false);
          markSystemUpdateAsSeen(latestSystemVersion);
          setHasUnseenUpdate(false);
        }}
      />
    </div>
  );
};

