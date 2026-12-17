import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchLocation,
  CRMExpense,
  DragonfishParserConfig,
  PriceListItem,
  PricingModuleConfig,
  Product,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  SalesCuentaCorrienteRecord,
  SalesHistorialCobroRecord,
  SalesLiqColaboradorProfile,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
  SalesTabPermissionKey,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  subscribeToCRMExpenses,
  subscribeToFirestoreBranches,
  subscribeToSalesAppearanceConfig,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToSalesCuentaCorriente,
  subscribeToSalesHistorialCobros,
  subscribeToSalesLiqColaborador,
  subscribeToSalesNoVentas,
  subscribeToSalesParserConfig,
} from '../../services/firebase';
import {
  subscribeToPriceListItems,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import { DEFAULT_PRICING_MODULE_CONFIG } from '../../utils/pricingEngine';
import { resolveSyncPriceColumn } from '../../utils/pricingSyncColumn';
import {
  buildPriceListProductDictionary,
  DEFAULT_DRAGONFISH_PARSER_CONFIG,
  DEFAULT_SALES_APPEARANCE_CONFIG,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import {
  DashboardHubSectionKey,
  getSalesAllowedTabs,
  hasAdminPanelAccess,
  hasCostsAccess,
  hasDashboardsAccess,
} from '../../utils/permissions';
import {
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { getConfiguredBranchNames } from '../../utils/rrhhBranches';
import { isColorDark } from '../../context/ThemeContext';
import { resolveUnifiedSidebarPalette } from '../../utils/sidebarTheme';
import { PamperoLogo } from '../PamperoLogo';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { SalesCargaPublicoTab } from './SalesCargaPublicoTab';
import { SalesCargaEmpresasTab } from './SalesCargaEmpresasTab';
import { SalesCargaNoVentaTab } from './SalesCargaNoVentaTab';
import { SalesControlCierresTab } from './SalesControlCierresTab';
import { SalesCuentaCorrienteTab } from './SalesCuentaCorrienteTab';
import { SalesBasesTab } from './SalesBasesTab';
import { SalesLiqColaboradorTab } from './SalesLiqColaboradorTab';
import { WithdrawalConfirmNotificationModal } from './WithdrawalConfirmNotificationModal';
import { getPendingWithdrawalsForUser } from '../../utils/withdrawalHelpers';
import { formatARS } from '../../utils/salesHelpers';
import {
  ArrowLeft,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  Building2,
  CalendarCheck2,
  ChevronRight,
  ClipboardList,
  Database,
  FileSpreadsheet,
  Landmark,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { QuickTaskSidebarButton, useVisualEditor } from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';

interface SalesHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  products?: Product[];
  onClose: () => void;
  onOpenDashboards?: (section?: DashboardHubSectionKey) => void;
  onOpenCosts?: () => void;
  onOpenSalesAdmin?: () => void;
}

type SalesTabKey =
  | 'carga_publico'
  | 'carga_empresas'
  | 'carga_no_venta'
  | 'control_cierres'
  | 'cuenta_corriente'
  | 'base_general'
  | 'base_no_ventas'
  | 'liq_colaborador';

export const SalesHubView: React.FC<SalesHubViewProps> = ({
  userSession,
  theme,
  branches = [],
  products = [],
  onClose,
  onOpenDashboards,
  onOpenCosts,
  onOpenSalesAdmin,
}) => {
  const allowedSalesTabs = useMemo(() => getSalesAllowedTabs(userSession), [userSession]);
  const allowedSet = useMemo(() => new Set<SalesTabPermissionKey>(allowedSalesTabs), [allowedSalesTabs]);
  const { employees, activeOperator } = useIndividualCollaborators();
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const salesSidebarOv = getElementOverride('sales.sidebar');
  const salesHeaderOv = getElementOverride('sales.header');

  const [activeTab, setActiveTab] = useState<SalesTabKey>(() => {
    const initialAllowed = new Set(getSalesAllowedTabs(userSession));
    if (initialAllowed.has('carga_publico')) return 'carga_publico';
    if (initialAllowed.has('carga_empresas')) return 'carga_empresas';
    if (initialAllowed.has('carga_no_venta')) return 'carga_no_venta';
    if (initialAllowed.has('control_cierres')) return 'control_cierres';
    if (initialAllowed.has('cuenta_corriente')) return 'cuenta_corriente';
    if (initialAllowed.has('bases')) return 'base_general';
    if (initialAllowed.has('liq_colaborador')) return 'liq_colaborador';
    return 'base_general';
  });

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const [showWithdrawalConfirmModal, setShowWithdrawalConfirmModal] = useState(false);

  const [batches, setBatches] = useState<SalesBatchRecord[]>([]);
  const [noVentas, setNoVentas] = useState<SalesNoVentaRecord[]>([]);
  const [cuentaCorriente, setCuentaCorriente] = useState<SalesCuentaCorrienteRecord[]>([]);
  const [historialCobros, setHistorialCobros] = useState<SalesHistorialCobroRecord[]>([]);
  const [priceListItems, setPriceListItems] = useState<PriceListItem[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(
    DEFAULT_PRICING_MODULE_CONFIG
  );
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);
  const [liqProfiles, setLiqProfiles] = useState<SalesLiqColaboradorProfile[]>([]);
  const [crmExpenses, setCrmExpenses] = useState<CRMExpense[]>([]);
  const [liveBranches, setLiveBranches] = useState<BranchLocation[]>(branches);
  const [parserConfig, setParserConfig] = useState<DragonfishParserConfig>(
    DEFAULT_DRAGONFISH_PARSER_CONFIG
  );
  const [appearanceConfig, setAppearanceConfig] = useState<SalesModuleAppearanceConfig>(
    DEFAULT_SALES_APPEARANCE_CONFIG
  );

  useEffect(() => {
    const unsubBatches = subscribeToSalesBatches(setBatches);
    const unsubNoVentas = subscribeToSalesNoVentas(setNoVentas);
    const unsubCC = subscribeToSalesCuentaCorriente(setCuentaCorriente);
    const unsubHist = subscribeToSalesHistorialCobros(setHistorialCobros);
    const unsubPriceItems = subscribeToPriceListItems(setPriceListItems);
    const unsubPricingConfig = subscribeToPricingModuleConfig(setPricingConfig);
    const unsubWithdrawals = subscribeToSalesCashWithdrawals(setCashWithdrawals);
    const unsubLiq = subscribeToSalesLiqColaborador(setLiqProfiles);
    const unsubExpenses = subscribeToCRMExpenses(setCrmExpenses);
    const unsubParser = subscribeToSalesParserConfig((cfg) => {
      if (cfg) {
        setParserConfig({
          ...DEFAULT_DRAGONFISH_PARSER_CONFIG,
          ...cfg,
          paymentRules: {
            ...DEFAULT_DRAGONFISH_PARSER_CONFIG.paymentRules,
            ...(cfg.paymentRules || {}),
          },
        });
      }
    });
    const unsubAppearance = subscribeToSalesAppearanceConfig((cfg) => {
      if (cfg) {
        setAppearanceConfig({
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
    });
    const unsubBranches = subscribeToFirestoreBranches((list) => {
      if (Array.isArray(list) && list.length > 0) setLiveBranches(list);
    });

    return () => {
      unsubBatches();
      unsubNoVentas();
      unsubCC();
      unsubHist();
      unsubPriceItems();
      unsubPricingConfig();
      unsubWithdrawals();
      unsubLiq();
      unsubExpenses();
      unsubParser();
      unsubAppearance();
      unsubBranches();
    };
  }, []);

  const configuredBranchNames = useMemo(() => {
    const src = liveBranches.length > 0 ? liveBranches : branches;
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    src.forEach((b) => {
      if (b?.name) set.add(normalizeSalesLocal(b.name));
    });
    return Array.from(set);
  }, [liveBranches, branches]);

  const configuredBranchDisplayNames = useMemo(() => {
    const src = liveBranches.length > 0 ? liveBranches : branches;
    return getConfiguredBranchNames(src);
  }, [liveBranches, branches]);

  const allRows = useMemo(() => {
    const flattened = batches.flatMap((b) => b.rows || []);
    return flattened.sort((a, b) => {
      const cmp = (b.dateIso || '').localeCompare(a.dateIso || '');
      if (cmp !== 0) return cmp;
      return (b.hora || '').localeCompare(a.hora || '');
    });
  }, [batches]);

  const syncPriceColumn = useMemo(
    () => resolveSyncPriceColumn(pricingConfig),
    [pricingConfig]
  );

  const productDict = useMemo(
    () => buildPriceListProductDictionary(priceListItems, syncPriceColumn),
    [priceListItems, syncPriceColumn]
  );

  interface SalesNavItem {
    key: SalesTabKey;
    perm: SalesTabPermissionKey;
    category: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }

  const navGroups = useMemo(() => {
    const lbls = appearanceConfig.tabLabels || {};
    const allItems: SalesNavItem[] = [
      {
        key: 'carga_publico',
        perm: 'carga_publico',
        category: 'Cargas Diarias',
        label: `1. ${lbls.carga_publico || 'Carga_Público'}`,
        icon: FileSpreadsheet,
      },
      {
        key: 'carga_empresas',
        perm: 'carga_empresas',
        category: 'Cargas Diarias',
        label: `2. ${lbls.carga_empresas || 'Carga_Empresas'}`,
        icon: Building2,
      },
      {
        key: 'carga_no_venta',
        perm: 'carga_no_venta',
        category: 'Cargas Diarias',
        label: `3. ${lbls.carga_no_venta || 'Carga_No_Venta'}`,
        icon: ClipboardList,
      },
      {
        key: 'control_cierres',
        perm: 'control_cierres',
        category: 'Control & Cobranzas',
        label: `4. ${lbls.control_cierres || 'Control_Cierres'}`,
        icon: CalendarCheck2,
      },
      {
        key: 'cuenta_corriente',
        perm: 'cuenta_corriente',
        category: 'Control & Cobranzas',
        label: `5. ${lbls.cuenta_corriente || 'Cuenta_Corriente'}`,
        icon: Landmark,
        badge: cuentaCorriente.length > 0 ? cuentaCorriente.length : undefined,
      },
      {
        key: 'base_general',
        perm: 'bases',
        category: 'Bases de Datos',
        label: `6. ${lbls.base_general || 'Base_General'}`,
        icon: Database,
      },
      {
        key: 'base_no_ventas',
        perm: 'bases',
        category: 'Bases de Datos',
        label: `7. ${lbls.base_no_ventas || 'Base_No_Ventas'}`,
        icon: TrendingUp,
      },
      {
        key: 'liq_colaborador',
        perm: 'liq_colaborador',
        category: 'Liquidaciones (Admin)',
        label: `8. ${lbls.liq_colaborador || 'Liq_Colaborador'}`,
        icon: BadgeDollarSign,
      },
    ];

    const allowedItems = allItems.filter((item) => allowedSet.has(item.perm));
    const visible = applyOrderedFilter(
      allowedItems,
      (item) => item.key,
      theme?.salesTabOrder,
      theme?.salesHiddenTabs
    );
    const grouped: Array<{ title: string; items: SalesNavItem[] }> = [];
    visible.forEach((item) => {
      const last = grouped[grouped.length - 1];
      if (last && last.title === item.category) {
        last.items.push(item);
      } else {
        grouped.push({ title: item.category, items: [item] });
      }
    });
    return { visible, grouped };
  }, [allowedSet, cuentaCorriente.length, appearanceConfig.tabLabels, theme?.salesTabOrder, theme?.salesHiddenTabs]);

  useEffect(() => {
    if (navGroups.visible.length > 0 && !navGroups.visible.some((t) => t.key === activeTab)) {
      setActiveTab(navGroups.visible[0].key);
    }
  }, [navGroups.visible, activeTab]);

  const activeTabMeta = useMemo(() => {
    return (
      navGroups.visible.find((t) => t.key === activeTab) ||
      navGroups.visible[0] || {
        key: 'carga_publico' as SalesTabKey,
        perm: 'carga_publico' as SalesTabPermissionKey,
        category: 'Operación',
        label: 'Módulo Venta',
        icon: TrendingUp,
      }
    );
  }, [navGroups.visible, activeTab]);

  const ActiveTabIcon = activeTabMeta.icon;
  const operatorName = resolveActorDisplayName(userSession, activeOperator, employees);
  const myPendingWithdrawals = useMemo(
    () => getPendingWithdrawalsForUser(cashWithdrawals, userSession, activeOperator, employees),
    [cashWithdrawals, userSession, activeOperator, employees]
  );
  const myPendingWithdrawalsTotal = useMemo(
    () => myPendingWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [myPendingWithdrawals]
  );
  const canOpenDashboard =
    Boolean(onOpenDashboards) && (allowedSet.has('tableros') || hasDashboardsAccess(userSession));
  const canJumpCosts = Boolean(onOpenCosts) && hasCostsAccess(userSession);
  const canJumpSalesAdmin = Boolean(onOpenSalesAdmin) && hasAdminPanelAccess(userSession);

  // Barra lateral sincronizada globalmente con todos los módulos del sistema
  const st = theme?.siteTexts;
  const sb = resolveUnifiedSidebarPalette(theme);
  const sidebarBg = sb.bg;
  const isSidebarDark = sb.isDark;
  const sidebarText = sb.text;
  const sidebarAccent = sb.accent;
  const sidebarActiveBg = sb.activeBg;

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#F5F2EC] font-sans text-[#18231C]">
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
          backgroundColor: salesSidebarOv?.bgColor || sidebarBg,
          color: salesSidebarOv?.textColor || sidebarText,
          ...(salesSidebarOv?.borderColor ? { borderColor: salesSidebarOv.borderColor } : {}),
        }}
        onClick={(e) => {
          if (isEditMode && e.target === e.currentTarget) {
            selectElement({
              id: 'sales.sidebar',
              label: 'Barra Lateral Ventas',
              defaultLabel: appearanceConfig.moduleTitle || 'MÓDULO VENTA',
            });
          }
        }}
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col shrink-0 border-r ${sb.borderClass} shadow-xl md:shadow-none transition-all duration-200 ${
          isMobileSidebarOpen ? 'translate-x-0 w-72' : '-translate-x-full md:translate-x-0'
        } ${isDesktopSidebarCollapsed ? 'md:w-0 md:overflow-hidden md:border-r-0' : 'md:w-72'} ${
          isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
        }`}
      >
        {/* Sidebar Header */}
        <div
          onClick={() => {
            if (isEditMode) {
              selectElement({
                id: 'sales.sidebar',
                label: 'Barra Lateral Ventas',
                defaultLabel: appearanceConfig.moduleTitle || 'MÓDULO VENTA',
              });
            }
          }}
          className={`px-4 py-3.5 border-b ${sb.borderClass} flex items-center justify-between gap-2 shrink-0 ${
            isEditMode ? 'cursor-pointer hover:bg-white/5' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={28}
              navBgColor={salesSidebarOv?.bgColor || sidebarBg}
              onDarkBackground={isSidebarDark}
            />
            <div className="min-w-0">
              <span
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[13px] uppercase tracking-wider block leading-tight truncate"
              >
                {salesSidebarOv?.label || appearanceConfig.moduleTitle || 'MÓDULO VENTA'}
              </span>
              <span className="text-[10px] opacity-75 block truncate">
                {salesSidebarOv?.subtitle || 'Cierres & Cobranzas'}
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

        {/* Botón rápido global para crear tarea sin salir de Ventas */}
        <QuickTaskSidebarButton variant="sidebar" moduleLabel="Ventas" />

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.grouped.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
                {group.title}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setIsMobileSidebarOpen(false);
                    }}
                    style={
                      isActive
                        ? {
                            backgroundColor: sidebarActiveBg,
                            color: sidebarAccent,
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
                        style={isActive ? { color: sidebarAccent } : undefined}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span
                          style={{ backgroundColor: sidebarAccent, color: '#18231C' }}
                          className="px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-black tabular-nums leading-none shrink-0"
                        >
                          {item.badge}
                        </span>
                      )}
                      {isActive && (
                        <span
                          style={{ backgroundColor: sidebarAccent }}
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}

          {/* Direct Bridges Section */}
          {(canOpenDashboard || canJumpCosts || canJumpSalesAdmin) && (
            <div className="space-y-1 pt-3 border-t border-white/10">
              <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
                Accesos Directos
              </p>
              {canOpenDashboard && onOpenDashboards && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenDashboards('ventas');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-90 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
                >
                  <BarChart3 className="w-4 h-4 shrink-0" style={{ color: sidebarAccent }} />
                  <span className="truncate">{st?.salesDashBridgeBtnText || 'Dashboard Ventas'}</span>
                </button>
              )}
              {canJumpCosts && onOpenCosts && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenCosts();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-85 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
                >
                  <Wallet className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span className="truncate">{st?.salesCostsBridgeBtnText || 'Costos & Finanzas'}</span>
                </button>
              )}
              {canJumpSalesAdmin && onOpenSalesAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenSalesAdmin();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-80 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
                >
                  <Settings className="w-4 h-4 shrink-0 opacity-75" />
                  <span className="truncate">Configurar Ventas</span>
                </button>
              )}
            </div>
          )}
        </nav>

        {/* Sidebar Footer */}
        <div className={`p-3 border-t ${sb.borderClass} space-y-2 shrink-0`}>
          <div className={`px-2 py-1.5 rounded-xs ${sb.subtleBgClass} border ${sb.borderClass}`}>
            <span className="text-[9px] uppercase tracking-widest opacity-60 block">
              Colaborador Activo
            </span>
            <span className="text-xs font-bold block truncate">{operatorName}</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: sb.activeButtonText }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{st?.salesBackBtnText || 'Volver al Hub'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN WORKSPACE CONTENT AREA */}
      <div className="flex-1 flex flex-col h-full min-w-0 bg-[#F5F2EC]">
        {/* Crisp White Workspace Bar */}
        <header
          style={{
            backgroundColor: salesHeaderOv?.bgColor || '#FFFFFF',
            color: salesHeaderOv?.textColor || '#18231C',
            borderColor: salesHeaderOv?.borderColor || '#DCD4C9',
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'sales.header',
                label: 'Barra Superior Ventas',
                defaultLabel: activeTabMeta.label,
              });
            }
          }}
          className={`border-b px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 shadow-2xs z-10 ${
            isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-2 hover:bg-black/5 rounded-xs text-[#18231C] cursor-pointer"
              title="Abrir menú lateral"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isDesktopSidebarCollapsed && (
              <div className="hidden md:inline-flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsDesktopSidebarCollapsed(false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer transition-colors"
                  title="Mostrar barra lateral"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                  <span>Menú</span>
                </button>
                <QuickTaskSidebarButton variant="icon" moduleLabel="Ventas" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] opacity-70 uppercase font-bold tracking-wider">
                <span>{salesSidebarOv?.label || appearanceConfig.moduleTitle || 'Módulo Venta'}</span>
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{activeTabMeta.category}</span>
              </div>
              <h1 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider flex items-center gap-2 mt-0.5 leading-none truncate">
                <ActiveTabIcon className="w-5 h-5 shrink-0 text-[#B9522F]" />
                <span className="truncate">{activeTabMeta.label}</span>
              </h1>
            </div>
          </div>

          <InternalHeaderActions
            moduleLabel="Ventas"
            onBackToHub={onClose}
            backLabel={st?.salesBackBtnText || 'Volver al Hub'}
            onOpenDashboards={
              canOpenDashboard && onOpenDashboards ? () => onOpenDashboards('ventas') : undefined
            }
            extraMenuItems={[
              ...(canJumpCosts && onOpenCosts
                ? [
                    {
                      label: st?.salesCostsBridgeBtnText || 'Costos & Finanzas',
                      onClick: onOpenCosts,
                      icon: <Wallet className="w-3.5 h-3.5 text-emerald-700" />,
                    },
                  ]
                : []),
              ...(canJumpSalesAdmin && onOpenSalesAdmin
                ? [
                    {
                      label: 'Configurar Ventas',
                      onClick: onOpenSalesAdmin,
                      icon: <Settings className="w-3.5 h-3.5 text-[#5C534A]" />,
                    },
                  ]
                : []),
            ]}
            rightSlot={
              <>
                {myPendingWithdrawals.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowWithdrawalConfirmModal(true)}
                    className="px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                    title="Tenés retiros de efectivo entregados esperando tu confirmación"
                  >
                    <Banknote className="w-3.5 h-3.5 text-[#FDB813]" />
                    <span>
                      Retiros ({myPendingWithdrawals.length} · {formatARS(myPendingWithdrawalsTotal)})
                    </span>
                  </button>
                )}
                <CustomActionButtonsBar
                  buttons={theme?.salesCustomButtons}
                  fallbackWhatsapp={theme?.whatsappNumber}
                  compact
                />
              </>
            }
          />
        </header>

        {/* Scrollable Content Viewport */}
        <div className="flex-1 overflow-y-scroll min-w-0">
          <div className="w-full max-w-[1600px] mx-auto p-4 sm:p-6 space-y-4">
            {activeTab === 'carga_publico' && allowedSet.has('carga_publico') && (
              <SalesCargaPublicoTab
                branchNames={configuredBranchNames}
                branchDisplayNames={configuredBranchDisplayNames}
                batches={batches}
                productDict={productDict}
                userSession={userSession}
                parserConfig={parserConfig}
                appearanceConfig={appearanceConfig}
                cashWithdrawals={cashWithdrawals}
              />
            )}

            {activeTab === 'carga_empresas' && allowedSet.has('carga_empresas') && (
              <SalesCargaEmpresasTab
                branchNames={configuredBranchNames}
                productDict={productDict}
                syncPriceColumn={syncPriceColumn}
                userSession={userSession}
                appearanceConfig={appearanceConfig}
              />
            )}

            {activeTab === 'carga_no_venta' && allowedSet.has('carga_no_venta') && (
              <SalesCargaNoVentaTab
                branchNames={configuredBranchNames}
                branchDisplayNames={configuredBranchDisplayNames}
                noVentas={noVentas}
                productDict={productDict}
                userSession={userSession}
                appearanceConfig={appearanceConfig}
              />
            )}

            {activeTab === 'control_cierres' && allowedSet.has('control_cierres') && (
              <SalesControlCierresTab
                rows={allRows}
                branchNames={configuredBranchNames}
                branchDisplayNames={configuredBranchDisplayNames}
                cashWithdrawals={cashWithdrawals}
                userSession={userSession}
              />
            )}

            {activeTab === 'cuenta_corriente' && allowedSet.has('cuenta_corriente') && (
              <SalesCuentaCorrienteTab
                cuentaCorriente={cuentaCorriente}
                historialCobros={historialCobros}
                batches={batches}
                allRows={allRows}
                userSession={userSession}
              />
            )}

            {(activeTab === 'base_general' || activeTab === 'base_no_ventas') &&
              allowedSet.has('bases') && (
              <SalesBasesTab
                key={activeTab}
                initialSubTab={activeTab}
                batches={batches}
                allRows={allRows}
                noVentas={noVentas}
                cuentaCorriente={cuentaCorriente}
                historialCobros={historialCobros}
                productDict={productDict}
                userSession={userSession}
                branchDisplayNames={configuredBranchDisplayNames}
                ignoreCreditNotesInDuplicateCheck={parserConfig.ignoreCreditNotesInDuplicateCheck}
              />
            )}

            {activeTab === 'liq_colaborador' && allowedSet.has('liq_colaborador') && (
              <SalesLiqColaboradorTab
                allRows={allRows}
                batches={batches}
                cuentaCorriente={cuentaCorriente}
                crmExpenses={crmExpenses}
                branchNames={configuredBranchNames}
                profiles={liqProfiles}
                userSession={userSession}
              />
            )}

            {navGroups.visible.length === 0 && (
              <div className="bg-white border border-[#DCD4C9] rounded-xs p-8 text-center space-y-3 text-sm text-[#6F6860]">
                <p>No tenés pestañas operativas habilitadas dentro del Módulo Venta.</p>
                {canOpenDashboard && onOpenDashboards && (
                  <button
                    type="button"
                    onClick={() => onOpenDashboards('ventas')}
                    className="px-4 py-2 bg-[#18231C] text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs cursor-pointer"
                  >
                    Abrir Dashboard Ventas en Centro de Tableros
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <WithdrawalConfirmNotificationModal
        open={showWithdrawalConfirmModal}
        onClose={() => setShowWithdrawalConfirmModal(false)}
        pendingWithdrawals={myPendingWithdrawals}
        userSession={userSession}
        activeOperator={activeOperator}
        employees={employees}
      />
    </div>
  );
};
