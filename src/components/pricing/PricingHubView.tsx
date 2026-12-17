import React, { useEffect, useMemo, useState } from 'react';
import {
  CRMContactRecord,
  PriceListItem,
  PriceQuoteRecord,
  PricingModuleConfig,
  PricingSupplier,
  PricingTabPermissionKey,
  Product,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  subscribeToPriceListItems,
  subscribeToPriceQuotes,
  subscribeToPriceSuppliers,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import { subscribeToCRMContacts } from '../../services/firebase';
import { DEFAULT_PRICING_MODULE_CONFIG } from '../../utils/pricingEngine';
import { getPricingAllowedTabs, hasAdminPanelAccess, canApprovePriceQuotes } from '../../utils/permissions';
import {
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { isColorDark } from '../../context/ThemeContext';
import { resolveUnifiedSidebarPalette } from '../../utils/sidebarTheme';
import { PamperoLogo } from '../PamperoLogo';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { PricingQuotesTab, QuoteSubViewKey } from './PricingQuotesTab';
import { PricingListsTab } from './PricingListsTab';
import {
  ArrowLeft,
  Calculator,
  ChevronRight,
  FileSpreadsheet,
  Lock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import { QuickTaskSidebarButton, useVisualEditor } from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';

export type PricingMainTabKey = 'cotizador' | 'listas';

interface PricingHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  products: Product[];
  onUpdateProducts: (updatedProducts: Product[]) => void;
  initialTab?: PricingMainTabKey;
  initialQuoteSubView?: QuoteSubViewKey;
  onOpenAdminPricing?: () => void;
  onClose: () => void;
}

export const PricingHubView: React.FC<PricingHubViewProps> = ({
  userSession,
  theme,
  products,
  onUpdateProducts,
  initialTab,
  initialQuoteSubView,
  onOpenAdminPricing,
  onClose,
}) => {
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const pricingSidebarOv = getElementOverride('pricing.sidebar');
  const pricingHeaderOv = getElementOverride('pricing.header');
  const allowedTabs = useMemo(() => getPricingAllowedTabs(userSession), [userSession]);
  const allowedSet = useMemo(
    () => new Set<PricingTabPermissionKey>(allowedTabs),
    [allowedTabs]
  );

  const [activeTab, setActiveTab] = useState<PricingMainTabKey>(() => {
    if (initialTab && allowedSet.has(initialTab)) return initialTab;
    if (allowedSet.has('listas')) return 'listas';
    if (allowedSet.has('cotizador')) return 'cotizador';
    return 'listas';
  });

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const [quoteSubViewTarget, setQuoteSubViewTarget] = useState<QuoteSubViewKey | undefined>(
    initialQuoteSubView
  );
  const [quoteSubViewTrigger, setQuoteSubViewTrigger] = useState(0);

  useEffect(() => {
    if (initialQuoteSubView) {
      setQuoteSubViewTarget(initialQuoteSubView);
      setQuoteSubViewTrigger((n) => n + 1);
      if (allowedSet.has('cotizador')) {
        setActiveTab('cotizador');
      }
    }
  }, [initialQuoteSubView, allowedSet]);

  const [priceItems, setPriceItems] = useState<PriceListItem[]>([]);
  const [suppliers, setSuppliers] = useState<PricingSupplier[]>([]);
  const [quotes, setQuotes] = useState<PriceQuoteRecord[]>([]);
  const [contacts, setContacts] = useState<CRMContactRecord[]>([]);
  const [config, setConfig] = useState<PricingModuleConfig>(DEFAULT_PRICING_MODULE_CONFIG);

  useEffect(() => {
    const unsubItems = subscribeToPriceListItems(setPriceItems);
    const unsubSup = subscribeToPriceSuppliers(setSuppliers);
    const unsubQuotes = subscribeToPriceQuotes(setQuotes);
    const unsubCfg = subscribeToPricingModuleConfig(setConfig);
    const unsubContacts = subscribeToCRMContacts(setContacts);

    return () => {
      unsubItems();
      unsubSup();
      unsubQuotes();
      unsubCfg();
      unsubContacts();
    };
  }, []);

  const appearance = config.appearance || DEFAULT_PRICING_MODULE_CONFIG.appearance;
  const activePriceItemsCount = useMemo(
    () => priceItems.filter((it) => !it.hidden).length,
    [priceItems]
  );

  const { employees, activeOperator } = useIndividualCollaborators();
  const operatorName = resolveActorDisplayName(userSession, activeOperator, employees);
  const canJumpToAdminPanel = hasAdminPanelAccess(userSession) && Boolean(onOpenAdminPricing);
  const isQuoteApprover = useMemo(
    () => canApprovePriceQuotes(userSession, activeOperator, employees),
    [userSession, activeOperator, employees]
  );

  const pendingApprovalQuotes = useMemo(
    () => quotes.filter((q) => q.status === 'pendiente_aprobacion'),
    [quotes]
  );
  const observedQuotes = useMemo(
    () => quotes.filter((q) => q.status === 'observada'),
    [quotes]
  );

  const openApprovalsInbox = () => {
    setActiveTab('cotizador');
    setQuoteSubViewTarget('approvals');
    setQuoteSubViewTrigger((n) => n + 1);
    setIsMobileSidebarOpen(false);
  };

  const tabs = useMemo(() => {
    const lbls = appearance.tabLabels || {};
    const all: Array<{
      key: PricingMainTabKey;
      label: string;
      category: string;
      icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
      count?: number;
      alertCount?: number;
    }> = [
      {
        key: 'listas',
        label: lbls.listas || '1. Listas de Precios',
        category: 'Consulta Protegida',
        icon: FileSpreadsheet,
        count: activePriceItemsCount,
      },
      {
        key: 'cotizador',
        label: lbls.cotizador || '2. Cotizador & Presupuestos',
        category: 'Presupuestos Empresas',
        icon: Calculator,
        count: quotes.length,
        alertCount: pendingApprovalQuotes.length,
      },
    ];
    return applyOrderedFilter(
      all.filter((t) => allowedSet.has(t.key)),
      (t) => t.key,
      theme?.pricingTabOrder
    );
  }, [
    allowedSet,
    appearance.tabLabels,
    quotes.length,
    pendingApprovalQuotes.length,
    activePriceItemsCount,
    theme?.pricingTabOrder,
  ]);

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((t) => t.key === activeTab)) {
      setActiveTab(tabs[0].key);
    }
  }, [tabs, activeTab]);

  const activeTabMeta =
    tabs.find((t) => t.key === activeTab) ||
    tabs[0] || {
      key: 'listas' as PricingMainTabKey,
      label: '1. Listas de Precios',
      category: 'Consulta Protegida',
      icon: FileSpreadsheet,
    };
  const ActiveTabIcon = activeTabMeta.icon;

  // Barra lateral sincronizada globalmente con todos los módulos del sistema
  const sb = resolveUnifiedSidebarPalette(theme);
  const sidebarBg = sb.bg;
  const isSidebarDark = sb.isDark;
  const sidebarText = sb.text;
  const sidebarAccent = sb.accent;
  const sidebarActiveBg = sb.activeBg;
  const pageBg = appearance.pageBgColor || '#F5F2EC';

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
          backgroundColor: pricingSidebarOv?.bgColor || sidebarBg,
          color: pricingSidebarOv?.textColor || sidebarText,
          ...(pricingSidebarOv?.borderColor ? { borderColor: pricingSidebarOv.borderColor } : {}),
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
                id: 'pricing.sidebar',
                label: 'Barra Lateral Precios',
                defaultLabel: appearance.moduleTitle || 'PRECIOS & COTIZADOR',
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
              navBgColor={pricingSidebarOv?.bgColor || sidebarBg}
              onDarkBackground={isSidebarDark}
            />
            <div className="min-w-0">
              <span
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[13px] uppercase tracking-wider block leading-tight truncate"
              >
                {pricingSidebarOv?.label || appearance.moduleTitle || 'PRECIOS & COTIZADOR'}
              </span>
              <span className="text-[10px] opacity-75 block truncate">
                {pricingSidebarOv?.subtitle || 'Presupuestos & Listas'}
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

        {/* Botón rápido global para crear tarea sin salir de Precios */}
        <QuickTaskSidebarButton variant="sidebar" moduleLabel="Precios" />

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <div className="space-y-1">
            <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
              Vistas de Operación
            </p>
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.key);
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
                    <span className="truncate">{tab.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {typeof tab.alertCount === 'number' && tab.alertCount > 0 && (
                      <span
                        title="Cotizaciones pendientes de control y aprobación"
                        className="px-1.5 py-0.5 rounded-xs bg-red-600 text-white text-[10px] font-black tabular-nums leading-none"
                      >
                        {tab.alertCount}
                      </span>
                    )}
                    {typeof tab.count === 'number' && tab.count > 0 && (
                      <span className="px-1.5 py-0.5 rounded-xs bg-white/10 text-[10px] font-mono font-bold tabular-nums leading-none">
                        {tab.count}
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

          <div className={`pt-3 border-t ${sb.borderClass} px-2.5`}>
            <div className={`p-2.5 rounded-xs ${sb.subtleBgClass} border ${sb.borderClass} text-[11px] opacity-85 space-y-1.5`}>
              <div className="flex items-center gap-1.5 font-bold" style={{ color: sidebarAccent }}>
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Listas Protegidas</span>
              </div>
              <p className="text-[10px] opacity-75 leading-relaxed">
                La edición de costos, márgenes y publicación en catálogo se gestiona desde el Panel de Control.
              </p>
              {canJumpToAdminPanel && onOpenAdminPricing && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenAdminPricing();
                  }}
                  className={`mt-1 w-full py-1.5 px-2.5 rounded-xs ${sb.subtleBgClass} ${sb.hoverBgClass} text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors`}
                >
                  <Settings className="w-3 h-3" style={{ color: sidebarAccent }} />
                  <span>Editar en Panel</span>
                </button>
              )}
            </div>
          </div>
        </nav>

        {/* Sidebar Footer */}
        <div className={`p-3 border-t ${sb.borderClass} space-y-2 shrink-0`}>
          <div className={`px-2.5 py-1.5 rounded-xs ${sb.subtleBgClass} border ${sb.borderClass}`}>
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
            <ArrowLeft className="w-3.5 h-3.5" style={{ color: sidebarAccent }} />
            <span>Volver al Hub</span>
          </button>
        </div>
      </aside>

      {/* MAIN WORKSPACE AREA */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {/* Crisp White Workspace Bar */}
        <header
          style={{
            backgroundColor: pricingHeaderOv?.bgColor || '#FFFFFF',
            color: pricingHeaderOv?.textColor || '#18231C',
            borderColor: pricingHeaderOv?.borderColor || '#DCD4C9',
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'pricing.header',
                label: 'Barra Superior Precios',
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
                <QuickTaskSidebarButton variant="icon" moduleLabel="Precios" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] opacity-70 uppercase font-bold tracking-wider">
                <span>{pricingSidebarOv?.label || appearance.moduleTitle || 'Precios & Cotizador'}</span>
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
            moduleLabel="Precios"
            onBackToHub={onClose}
            extraMenuItems={
              canJumpToAdminPanel && onOpenAdminPricing
                ? [
                    {
                      label: 'Editar en Panel de Control',
                      onClick: onOpenAdminPricing,
                      icon: <Settings className="w-3.5 h-3.5 text-[#5C534A]" />,
                    },
                  ]
                : []
            }
            rightSlot={
              <CustomActionButtonsBar
                buttons={theme?.pricingCustomButtons}
                fallbackWhatsapp={theme?.whatsappNumber}
                compact
              />
            }
          />
        </header>

        {/* Scrollable Content Viewport */}
        <div className="flex-1 overflow-y-scroll min-w-0">
          <div className="w-full max-w-[1600px] mx-auto p-4 sm:p-6 space-y-4">
            {isQuoteApprover && pendingApprovalQuotes.length > 0 && (
              <div className="px-4 py-3 bg-amber-50 border-2 border-amber-500 rounded-xs flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-2.5 text-xs text-amber-950">
                  <ShieldAlert className="w-5 h-5 text-[#B9522F] shrink-0" />
                  <div>
                    <span className="font-black uppercase tracking-wider block">
                      {pendingApprovalQuotes.length}{' '}
                      {pendingApprovalQuotes.length === 1
                        ? 'cotización esperando control y aprobación'
                        : 'cotizaciones esperando control y aprobación'}
                    </span>
                    <span className="text-[11px] text-amber-900">
                      {pendingApprovalQuotes
                        .slice(0, 3)
                        .map((q) => `#${q.quoteNumber} ${q.companyName || 'Sin empresa'} (${q.createdBySeller})`)
                        .join(' · ')}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openApprovalsInbox}
                  className="px-3.5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Controlar Ahora
                </button>
              </div>
            )}

            {!isQuoteApprover && observedQuotes.length > 0 && (
              <div className="px-4 py-2.5 bg-red-50 border border-red-300 rounded-xs flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
                <span className="font-bold flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                  Hay {observedQuotes.length} cotización(es) devuelta(s) por Control para corregir antes de enviar al cliente.
                </span>
                <button
                  type="button"
                  onClick={openApprovalsInbox}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Ver Observadas
                </button>
              </div>
            )}

            {activeTab === 'cotizador' && (
              <PricingQuotesTab
                priceItems={priceItems}
                products={products}
                quotes={quotes}
                contacts={contacts}
                config={config}
                userSession={userSession}
                initialSubView={quoteSubViewTarget}
                subViewTrigger={quoteSubViewTrigger}
              />
            )}

            {activeTab === 'listas' && (
              <div className="space-y-3">
                {canJumpToAdminPanel && onOpenAdminPricing && (
                  <div className="px-4 py-2.5 bg-white border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#4A453F] font-medium flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-[#B9522F] shrink-0" />
                      Vista protegida de solo consulta para vendedores. Para editar precios, ocultar filas/columnas/pestañas o activar productos en el catálogo, usá el Panel de Control.
                    </span>
                    <button
                      type="button"
                      onClick={onOpenAdminPricing}
                      className="px-3 py-1.5 bg-[#18231C] text-[#FDB813] rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110 whitespace-nowrap"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      Ir a Edición en Panel de Control
                    </button>
                  </div>
                )}
                <PricingListsTab
                  priceItems={priceItems}
                  suppliers={suppliers}
                  products={products}
                  config={config}
                  userSession={userSession}
                  canSeeCosts={false}
                  canEditPrices={false}
                  onSyncCatalogProducts={onUpdateProducts}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
