import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Layers,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Scale,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  AccountingAccount,
  AccountingManualEntry,
  AccountingReconciliationRecord,
  BranchLocation,
  CRMExpense,
  CRMSale,
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  PaymentSettlementRecord,
  PettyCashMovement,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  SalesHistorialCobroRecord,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  subscribeToAccountingAccounts,
  subscribeToAccountingManualEntries,
  subscribeToAccountingReconciliations,
  subscribeToCRMExpenses,
  subscribeToCRMSales,
  subscribeToExpenseInvoices,
  subscribeToFinancialChecks,
  subscribeToPaymentSettlements,
  subscribeToPettyCashMovements,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToSalesHistorialCobros,
} from '../../services/firebase';
import { mergeSalesWithVentaBatches } from '../../utils/salesCostsSync';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { resolveConfiguredBranchName } from '../../utils/rrhhBranches';
import { PamperoLogo } from '../PamperoLogo';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';
import {
  AccountingModulePanel,
  AccountingSubTab,
} from '../costs/AccountingModulePanel';

interface AccountingHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  initialTab?: AccountingSubTab;
  onOpenFinance?: () => void;
  onOpenCosts?: () => void;
  onOpenSales?: () => void;
  onClose: () => void;
}

export const AccountingHubView: React.FC<AccountingHubViewProps> = ({
  userSession,
  theme,
  branches: propBranches,
  initialTab,
  onOpenFinance,
  onOpenCosts,
  onOpenSales,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AccountingSubTab>(initialTab || 'ledger');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  const { branches: hookBranches, branchNames } = useConfiguredBranches();
  const remoteBranches = useMemo(
    () => (propBranches && propBranches.length > 0 ? propBranches : hookBranches),
    [propBranches, hookBranches]
  );

  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [reconciliations, setReconciliations] = useState<AccountingReconciliationRecord[]>([]);
  const [manualEntries, setManualEntries] = useState<AccountingManualEntry[]>([]);
  const [sales, setSales] = useState<CRMSale[]>([]);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);
  const [invoices, setInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [expenses, setExpenses] = useState<CRMExpense[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashMovement[]>([]);
  const [checks, setChecks] = useState<FinancialCheckRecord[]>([]);
  const [paymentSettlements, setPaymentSettlements] = useState<PaymentSettlementRecord[]>([]);
  const [clientCollections, setClientCollections] = useState<SalesHistorialCobroRecord[]>([]);
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);

  useEffect(() => {
    const unsubs = [
      subscribeToAccountingAccounts(setAccounts),
      subscribeToAccountingReconciliations(setReconciliations),
      subscribeToAccountingManualEntries(setManualEntries),
      subscribeToCRMSales(setSales),
      subscribeToSalesBatches(setSalesBatches),
      subscribeToExpenseInvoices(setInvoices),
      subscribeToCRMExpenses(setExpenses),
      subscribeToPettyCashMovements(setPettyCash),
      subscribeToFinancialChecks(setChecks),
      subscribeToPaymentSettlements(setPaymentSettlements),
      subscribeToSalesHistorialCobros(setClientCollections),
      subscribeToSalesCashWithdrawals(setCashWithdrawals),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, []);

  const mergedSales = useMemo(
    () =>
      mergeSalesWithVentaBatches(sales, salesBatches, (raw) =>
        resolveConfiguredBranchName(raw, remoteBranches, false)
      ).mergedSales,
    [sales, salesBatches, remoteBranches]
  );

  const navItems: Array<{
    key: AccountingSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'ledger', label: '1. Libro y Conciliación', icon: Scale },
    { key: 'summary', label: '2. Balance por Cuenta', icon: Layers },
    { key: 'pnl', label: '3. Estado de Resultados', icon: TrendingUp },
    { key: 'chart', label: '4. Plan de Cuentas', icon: BookOpen },
  ];

  const activeMeta = navItems.find((n) => n.key === activeTab) || navItems[0];
  const ActiveIcon = activeMeta.icon;
  const operatorName =
    userSession.clientData?.fullName || userSession.name || userSession.email || 'Administrador';

  return (
    <div className="fixed inset-0 z-50 flex flex-col md:flex-row bg-[#F5F2EC] text-[#18231C] w-screen h-screen overflow-hidden animate-fadeIn font-sans">
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/60 z-30 backdrop-blur-2xs"
        />
      )}

      {/* SIDEBAR CONTABILIDAD */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col h-full bg-[#1C2820] text-[#F5F2EC] transition-all duration-200 ease-in-out shrink-0 ${
          isMobileSidebarOpen ? 'translate-x-0 w-72 max-w-[85vw]' : '-translate-x-full md:translate-x-0'
        } ${
          isDesktopSidebarCollapsed
            ? 'md:w-0 md:overflow-hidden md:border-r-0'
            : 'md:w-64 border-r border-black/30'
        }`}
      >
        <div className="p-3.5 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={26}
              size="sm"
              onDarkBackground={true}
              variant="light"
              navBgColor="#1C2820"
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-display font-bold text-[12px] uppercase tracking-wide text-[#FDB813] leading-tight">
                CONTABILIDAD
              </h2>
              <span className="text-[10px] opacity-80 block leading-tight mt-0.5">
                Gran Mendoza · Libro & Conciliación
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            className="hidden md:inline-flex p-1 hover:bg-white/10 rounded-xs cursor-pointer text-white/70 hover:text-white"
            title="Ocultar menú lateral"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-5">
          <div>
            <div className="px-2 pb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-white/50">
              ESTRUCTURA CONTABLE
            </div>
            <div className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setIsMobileSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold transition-colors cursor-pointer text-left ${
                      active
                        ? 'bg-[#101913] text-[#FDB813] border border-[#FDB813]/40'
                        : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="px-2 pb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-white/50">
              ACCESOS DIRECTOS
            </div>
            <div className="space-y-1">
              {onOpenFinance && (
                <button
                  type="button"
                  onClick={onOpenFinance}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <Wallet className="w-4 h-4 text-[#FDB813] shrink-0" />
                  <span>Ir a Finanzas</span>
                </button>
              )}
              {onOpenCosts && (
                <button
                  type="button"
                  onClick={onOpenCosts}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-[#FDB813] shrink-0" />
                  <span>Ir a Costos</span>
                </button>
              )}
              {onOpenSales && (
                <button
                  type="button"
                  onClick={onOpenSales}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <TrendingUp className="w-4 h-4 text-[#FDB813] shrink-0" />
                  <span>Ir a Módulo Venta</span>
                </button>
              )}
            </div>
          </div>
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2">
          <div className="px-2.5 py-2 rounded-xs bg-black/20 border border-white/10">
            <div className="text-[9px] uppercase tracking-wider text-white/55 font-bold">
              ACCESO AUTORIZADO
            </div>
            <div className="text-xs font-bold text-white truncate">{operatorName}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 px-3 bg-[#101913] hover:bg-black text-[#F5F2EC] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver al Hub</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        <header className="bg-white border-b border-[#DCD4C9] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 shadow-2xs z-10">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-1.5 hover:bg-black/5 rounded-xs cursor-pointer"
              title="Abrir menú lateral"
            >
              <Menu className="w-5 h-5" />
            </button>
            {isDesktopSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setIsDesktopSidebarCollapsed(false)}
                className="hidden md:inline-flex items-center gap-1.5 px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
                <span>Menú</span>
              </button>
            )}
            <h1 className="font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-normal py-0.5 truncate">
              <ActiveIcon className="w-4 h-4 shrink-0 text-[#a85124]" />
              <span className="truncate">{activeMeta.label}</span>
            </h1>
            <span className="hidden lg:inline-flex items-center gap-1 text-[10px] opacity-65 uppercase font-bold tracking-wider shrink-0">
              <ChevronRight className="w-3 h-3" />
              <span>Módulo Contabilidad</span>
            </span>
          </div>

          <InternalHeaderActions
            moduleLabel="Contabilidad"
            helpModule="accounting"
            helpSubTab={activeTab}
            onBackToHub={onClose}
            extraMenuItems={[
              ...(onOpenFinance
                ? [{ label: 'Ir a Finanzas', onClick: onOpenFinance, icon: <Wallet className="w-3.5 h-3.5 text-[#a85124]" /> }]
                : []),
              ...(onOpenCosts
                ? [{ label: 'Ir a Costos', onClick: onOpenCosts, icon: <Receipt className="w-3.5 h-3.5 text-[#5C534A]" /> }]
                : []),
              ...(onOpenSales
                ? [{ label: 'Ir a Módulo Venta', onClick: onOpenSales, icon: <TrendingUp className="w-3.5 h-3.5 text-emerald-700" /> }]
                : []),
            ]}
            rightSlot={
              theme?.accountingCustomButtons && theme.accountingCustomButtons.length > 0 ? (
                <CustomActionButtonsBar buttons={theme.accountingCustomButtons} size="sm" />
              ) : undefined
            }
          />
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-[1400px] mx-auto">
            <AccountingModulePanel
              accounts={accounts}
              reconciliations={reconciliations}
              manualEntries={manualEntries}
              sales={mergedSales}
              invoices={invoices}
              expenses={expenses}
              pettyCash={pettyCash}
              checks={checks}
              paymentSettlements={paymentSettlements}
              clientCollections={clientCollections}
              cashWithdrawals={cashWithdrawals}
              branches={branchNames}
              operatorName={operatorName}
              userSession={userSession}
              externalSubTab={activeTab}
              onExternalSubTabChange={setActiveTab}
              hideSubTabsBar={true}
            />
          </div>
        </main>
      </div>
    </div>
  );
};
