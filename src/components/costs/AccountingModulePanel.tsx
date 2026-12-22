import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCheck,
  CheckCircle2,
  Circle,
  Download,
  Plus,
  Search,
  Scale,
  Layers,
  TrendingUp,
  X,
  Edit3,
  Trash2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  AccountingAccount,
  AccountingAccountType,
  AccountingLedgerSource,
  AccountingManualEntry,
  AccountingReconciliationRecord,
  CRMExpense,
  CRMSale,
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  PaymentSettlementRecord,
  PettyCashMovement,
  SalesCashWithdrawalRecord,
  SalesHistorialCobroRecord,
  UserSession,
} from '../../types';
import {
  buildAccountingLedger,
  buildProfitAndLossStatement,
  mergeChartOfAccounts,
  summarizeLedgerByAccount,
} from '../../utils/accountingEngine';
import {
  deleteAccountingAccount,
  deleteAccountingManualEntry,
  saveAccountingAccount,
  saveAccountingManualEntry,
  saveAccountingReconciliation,
} from '../../services/firebase';
import {
  ensureBranchOperatorSession,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';

export type AccountingSubTab = 'ledger' | 'summary' | 'pnl' | 'chart';

interface AccountingModulePanelProps {
  accounts: AccountingAccount[];
  reconciliations: AccountingReconciliationRecord[];
  manualEntries?: AccountingManualEntry[];
  sales: CRMSale[];
  invoices: ExpenseInvoiceRecord[];
  expenses: CRMExpense[];
  pettyCash: PettyCashMovement[];
  checks: FinancialCheckRecord[];
  paymentSettlements?: PaymentSettlementRecord[];
  clientCollections?: SalesHistorialCobroRecord[];
  cashWithdrawals?: SalesCashWithdrawalRecord[];
  branches: string[];
  operatorName: string;
  userSession?: UserSession;
  externalSubTab?: AccountingSubTab;
  onExternalSubTabChange?: (tab: AccountingSubTab) => void;
  hideSubTabsBar?: boolean;
}

const formatArs = (n: number) =>
  `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

const ACCOUNT_TYPE_LABELS: Record<AccountingAccountType, { label: string; color: string }> = {
  activo: { label: 'Activo', color: 'bg-sky-50 text-sky-800 border-sky-200' },
  pasivo: { label: 'Pasivo', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  patrimonio: { label: 'Patrimonio', color: 'bg-purple-50 text-purple-800 border-purple-200' },
  ingreso: { label: 'Ingreso', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  egreso: { label: 'Egreso / Costo', color: 'bg-rose-50 text-rose-800 border-rose-200' },
};

const SOURCE_LABELS: Record<'all' | AccountingLedgerSource, string> = {
  all: 'Todos los orígenes',
  venta: 'Ventas',
  factura: 'Facturas Proveedores',
  pasivo_proveedor: 'Pasivo Proveedores (2.1.01)',
  pago_factura: 'Pagos a Proveedores',
  gasto: 'Gastos sin Factura',
  caja_chica: 'Caja Chica',
  cheque: 'Cheques',
  cobro_tarjeta_mp: 'Comisiones Tarjetas / MP',
  cobro_cliente: 'Cobros Cta. Cte. Clientes',
  retiro_efectivo: 'Retiros Efectivo Firmados',
  asiento_manual: 'Asientos Manuales',
};

export const AccountingModulePanel: React.FC<AccountingModulePanelProps> = ({
  accounts,
  reconciliations,
  manualEntries = [],
  sales,
  invoices,
  expenses,
  pettyCash,
  checks,
  paymentSettlements = [],
  clientCollections = [],
  cashWithdrawals = [],
  branches,
  operatorName,
  userSession,
  externalSubTab,
  onExternalSubTabChange,
  hideSubTabsBar = false,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<AccountingSubTab>('ledger');
  const subTab = externalSubTab ?? internalSubTab;
  const setSubTab = (tab: AccountingSubTab) => {
    setInternalSubTab(tab);
    onExternalSubTabChange?.(tab);
  };
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>(
    new Date().toISOString().slice(0, 7)
  );
  const [branchFilter, setBranchFilter] = useState<string>('todas');
  const [sourceFilter, setSourceFilter] = useState<'all' | AccountingLedgerSource>('all');
  const [reconciledFilter, setReconciledFilter] = useState<'all' | 'pending' | 'reconciled'>('all');

  // Account editor modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<AccountingAccount | null>(null);
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountingAccountType>('egreso');
  const [accGroup, setAccGroup] = useState('Gastos Operativos');
  const [accLinkedCats, setAccLinkedCats] = useState('');

  const [confirmDeleteAccId, setConfirmDeleteAccId] = useState<string | null>(null);
  const [confirmBatchReconcile, setConfirmBatchReconcile] = useState(false);
  const [isBatchReconciling, setIsBatchReconciling] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Modal Asiento Contable Manual
  const staffEmployees = useIndividualCollaborators();
  const todayIso = new Date().toISOString().slice(0, 10);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manDate, setManDate] = useState(todayIso);
  const [manBranch, setManBranch] = useState(branches[0] || 'Administración Central');
  const [manCounterparty, setManCounterparty] = useState('');
  const [manReference, setManReference] = useState('');
  const [manConcept, setManConcept] = useState('');
  const [manDebitCode, setManDebitCode] = useState('5.2.06');
  const [manCreditCode, setManCreditCode] = useState('1.1.02');
  const [manAmount, setManAmount] = useState('');
  const [manNotes, setManNotes] = useState('');
  const [manError, setManError] = useState<string | null>(null);
  const [confirmDeleteManualId, setConfirmDeleteManualId] = useState<string | null>(null);

  const flashMsg = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const chart = useMemo(() => mergeChartOfAccounts(accounts), [accounts]);

  const fullLedger = useMemo(
    () =>
      buildAccountingLedger({
        accounts: chart,
        reconciliations,
        sales,
        invoices,
        expenses,
        pettyCash,
        checks,
        paymentSettlements,
        clientCollections,
        cashWithdrawals,
        manualEntries,
      }),
    [
      chart,
      reconciliations,
      sales,
      invoices,
      expenses,
      pettyCash,
      checks,
      paymentSettlements,
      clientCollections,
      cashWithdrawals,
      manualEntries,
    ]
  );

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fullLedger.filter((m) => {
      if (monthFilter && monthFilter !== 'all' && !m.date.startsWith(monthFilter)) return false;
      if (
        branchFilter !== 'todas' &&
        !m.branch.toLowerCase().includes(branchFilter.toLowerCase())
      ) {
        return false;
      }
      if (sourceFilter !== 'all' && m.source !== sourceFilter) return false;
      if (reconciledFilter === 'pending' && m.reconciled) return false;
      if (reconciledFilter === 'reconciled' && !m.reconciled) return false;
      if (!q) return true;
      return (
        m.counterparty.toLowerCase().includes(q) ||
        m.concept.toLowerCase().includes(q) ||
        m.reference.toLowerCase().includes(q) ||
        m.accountCode.toLowerCase().includes(q) ||
        m.accountName.toLowerCase().includes(q)
      );
    });
  }, [fullLedger, monthFilter, branchFilter, sourceFilter, reconciledFilter, search]);

  const accountSummary = useMemo(
    () => summarizeLedgerByAccount(filteredLedger, chart),
    [filteredLedger, chart]
  );

  const pnl = useMemo(
    () => buildProfitAndLossStatement(filteredLedger, chart),
    [filteredLedger, chart]
  );

  const pendingInFiltered = useMemo(
    () => filteredLedger.filter((m) => !m.reconciled),
    [filteredLedger]
  );

  const kpis = useMemo(() => {
    const total = filteredLedger.length;
    const reconciled = filteredLedger.filter((m) => m.reconciled).length;
    const ingresos = filteredLedger
      .filter((m) => m.accountType === 'ingreso')
      .reduce((acc, m) => acc + m.credit, 0);
    const egresos = filteredLedger
      .filter((m) => m.accountType === 'egreso')
      .reduce((acc, m) => acc + m.debit, 0);
    return {
      total,
      reconciled,
      pending: total - reconciled,
      pctReconciled: total > 0 ? Math.round((reconciled / total) * 100) : 0,
      ingresos,
      egresos,
      resultado: ingresos - egresos,
    };
  }, [filteredLedger]);

  const handleToggleReconciled = async (moveId: string, currentReconciled: boolean, accountCode: string) => {
    const now = new Date().toISOString();
    await saveAccountingReconciliation({
      id: moveId,
      reconciled: !currentReconciled,
      accountCodeOverride: accountCode,
      reconciledBy: operatorName,
      reconciledAt: !currentReconciled ? now : undefined,
      updatedAt: now,
    });
  };

  const handleBatchReconcileFiltered = async () => {
    if (pendingInFiltered.length === 0) return;
    setIsBatchReconciling(true);
    try {
      const now = new Date().toISOString();
      const slice = pendingInFiltered.slice(0, 250);
      await Promise.all(
        slice.map((m) =>
          saveAccountingReconciliation({
            id: m.id,
            reconciled: true,
            accountCodeOverride: m.accountCode,
            reconciledBy: operatorName,
            reconciledAt: now,
            updatedAt: now,
          })
        )
      );
      setConfirmBatchReconcile(false);
      flashMsg(`Se conciliaron ${slice.length} movimiento(s) en lote.`);
    } finally {
      setIsBatchReconciling(false);
    }
  };

  const handleSaveManualEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setManError(null);
    const amt = Number(manAmount) || 0;
    if (!(amt > 0)) {
      setManError('Ingresá un monto mayor a cero.');
      return;
    }
    if (!manConcept.trim()) {
      setManError('Ingresá el concepto del asiento.');
      return;
    }
    if (manDebitCode === manCreditCode) {
      setManError('La cuenta del Debe y del Haber deben ser distintas.');
      return;
    }
    let actor = operatorName;
    if (userSession) {
      const auth = await ensureBranchOperatorSession(
        userSession,
        staffEmployees.employees,
        'Validá tu contraseña de colaborador para registrar este asiento contable manual.'
      );
      if (!auth.ok) return;
      actor = auth.operatorName || operatorName;
    }
    const now = new Date().toISOString();
    await saveAccountingManualEntry({
      id: `man-${Date.now()}`,
      date: manDate || todayIso,
      branch: manBranch || 'Administración Central',
      counterparty: manCounterparty.trim() || 'Ajuste Contable',
      reference: manReference.trim() || `AJ-${todayIso.replace(/-/g, '')}`,
      concept: manConcept.trim(),
      debitAccountCode: manDebitCode,
      creditAccountCode: manCreditCode,
      amount: amt,
      notes: manNotes.trim() || undefined,
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
    });
    setManAmount('');
    setManConcept('');
    setManReference('');
    setManCounterparty('');
    setManNotes('');
    flashMsg('Asiento contable manual registrado (Debe y Haber balanceados).');
  };

  const handleChangeAccountForMovement = async (
    moveId: string,
    nextCode: string,
    currentReconciled: boolean
  ) => {
    const now = new Date().toISOString();
    await saveAccountingReconciliation({
      id: moveId,
      reconciled: currentReconciled,
      accountCodeOverride: nextCode,
      reconciledBy: operatorName,
      updatedAt: now,
    });
  };

  const handleExportAccountantExcel = () => {
    const ledgerRows = filteredLedger.map((m) => ({
      Fecha: m.date,
      Origen: m.sourceLabel,
      Sucursal: m.branch,
      CuentaCodigo: m.accountCode,
      CuentaNombre: m.accountName,
      TipoCuenta: ACCOUNT_TYPE_LABELS[m.accountType]?.label || m.accountType,
      Contraparte: m.counterparty,
      Comprobante: m.reference,
      Concepto: m.concept,
      Debe: m.debit,
      Haber: m.credit,
      Conciliado: m.reconciled ? 'SI' : 'PENDIENTE',
    }));
    const summaryRows = accountSummary
      .filter((s) => s.movementsCount > 0)
      .map((s) => ({
        Codigo: s.code,
        Cuenta: s.name,
        Tipo: ACCOUNT_TYPE_LABELS[s.type]?.label || s.type,
        Grupo: s.parentGroup,
        Movimientos: s.movementsCount,
        Conciliados: s.reconciledCount,
        TotalDebe: s.totalDebit,
        TotalHaber: s.totalCredit,
        SaldoNeto: s.netBalance,
      }));
    const pnlRows = [
      ...pnl.revenueLines.map((l) => ({
        Seccion: '1. INGRESOS',
        Codigo: l.code,
        Concepto: l.name,
        Importe: l.amount,
        Pct_Sobre_Ventas: `${l.pctOfRevenue}%`,
      })),
      {
        Seccion: 'TOTAL INGRESOS',
        Codigo: '',
        Concepto: 'Ingresos Totales del Período',
        Importe: pnl.totalRevenue,
        Pct_Sobre_Ventas: '100%',
      },
      ...pnl.directCostLines.map((l) => ({
        Seccion: '2. (-) COSTOS DIRECTOS',
        Codigo: l.code,
        Concepto: l.name,
        Importe: -l.amount,
        Pct_Sobre_Ventas: `${l.pctOfRevenue}%`,
      })),
      {
        Seccion: '(=) MARGEN BRUTO',
        Codigo: '',
        Concepto: 'Resultado Bruto sobre Ventas',
        Importe: pnl.grossMargin,
        Pct_Sobre_Ventas: `${pnl.grossMarginPct}%`,
      },
      ...pnl.operatingExpenseLines.map((l) => ({
        Seccion: '3. (-) GASTOS OPERATIVOS',
        Codigo: l.code,
        Concepto: l.name,
        Importe: -l.amount,
        Pct_Sobre_Ventas: `${l.pctOfRevenue}%`,
      })),
      {
        Seccion: '(=) RESULTADO OPERATIVO',
        Codigo: '',
        Concepto: 'EBITDA / Resultado Operativo',
        Importe: pnl.operatingResult,
        Pct_Sobre_Ventas: `${pnl.operatingMarginPct}%`,
      },
      ...pnl.financialExpenseLines.map((l) => ({
        Seccion: '4. (-) GASTOS FINANCIEROS',
        Codigo: l.code,
        Concepto: l.name,
        Importe: -l.amount,
        Pct_Sobre_Ventas: `${l.pctOfRevenue}%`,
      })),
      {
        Seccion: '(=) RESULTADO NETO CONTABLE',
        Codigo: '',
        Concepto: 'Ganancia / Pérdida Neta del Período',
        Importe: pnl.netResult,
        Pct_Sobre_Ventas: `${pnl.netMarginPct}%`,
      },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerRows), 'Libro Movimientos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumen por Cuenta');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pnlRows), 'Estado de Resultados');
    XLSX.writeFile(
      wb,
      `Contabilidad_Pampero_${monthFilter === 'all' ? 'Historico' : monthFilter}.xlsx`
    );
  };

  const openAccountModal = (acc?: AccountingAccount) => {
    setEditingAcc(acc || null);
    setAccCode(acc?.code || '');
    setAccName(acc?.name || '');
    setAccType(acc?.type || 'egreso');
    setAccGroup(acc?.parentGroup || 'Gastos Operativos');
    setAccLinkedCats((acc?.linkedCategories || []).join(', '));
    setAccModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accCode.trim() || !accName.trim()) return;
    await saveAccountingAccount({
      id: editingAcc?.id || `acc-${accCode.trim().replace(/[^a-zA-Z0-9]/g, '-')}`,
      code: accCode.trim(),
      name: accName.trim(),
      type: accType,
      parentGroup: accGroup.trim() || 'General',
      linkedCategories: accLinkedCats
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      active: true,
      isSystem: editingAcc?.isSystem,
      createdAt: editingAcc?.createdAt,
    });
    setAccModalOpen(false);
    setEditingAcc(null);
  };

  return (
    <div className="space-y-5">
      {/* Header claro de adopción gradual */}
      <div className="bg-white border border-[#e6e2d8] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#19281e]">
            <BookOpen className="w-5 h-5 text-[#a85124]" />
            <h3 className="text-base font-black tracking-tight">
              Contabilidad & Conciliación
            </h3>
            <span className="px-2 py-0.5 rounded bg-[#e6f0e9] text-[#19281e] text-[10px] font-bold uppercase">
              Alimentación Automática
            </span>
          </div>
          <p className="text-xs text-[#647067] mt-1 max-w-2xl">
            Todos los movimientos del negocio (Ventas, Facturas con Partida Doble en 2.1.01, Pagos, Cobros de Clientes, Comisiones de Tarjetas/MP, Caja Chica, Retiros y Cheques) caen acá solos sin duplicaciones. Podés ir conciliando a tu ritmo y exportar todo listo para el contador.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setManError(null);
              setManualModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#a85124] text-white rounded-lg text-xs font-bold hover:bg-[#8c421c] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Asiento Manual ({manualEntries.length})
          </button>
          <button
            type="button"
            onClick={handleExportAccountantExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#19281e] text-white rounded-lg text-xs font-bold hover:bg-[#24382b] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar para Contador (.xlsx)
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Sub-navegación limpia */}
      {!hideSubTabsBar && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#e6e2d8] pb-3">
          {(
            [
              { id: 'ledger', label: `Movimientos y Conciliación (${filteredLedger.length})`, icon: Scale },
              { id: 'summary', label: 'Balance por Cuenta', icon: Layers },
              { id: 'pnl', label: 'Estado de Resultados', icon: TrendingUp },
              { id: 'chart', label: `Plan de Cuentas (${chart.length})`, icon: BookOpen },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#19281e] text-white'
                    : 'bg-white border border-[#e6e2d8] text-[#556158] hover:bg-[#f5f3ec]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* KPIs del período */}
      {subTab !== 'chart' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
              Ingresos Imputados
            </div>
            <div className="text-lg font-black text-emerald-800 mt-1 tabular-nums">
              {formatArs(kpis.ingresos)}
            </div>
          </div>
          <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
            <div className="text-[10px] font-black uppercase tracking-wider text-[#a85124]">
              Costos y Egresos
            </div>
            <div className="text-lg font-black text-[#a85124] mt-1 tabular-nums">
              {formatArs(kpis.egresos)}
            </div>
          </div>
          <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
            <div className="text-[10px] font-black uppercase tracking-wider text-[#556158]">
              Resultado Contable
            </div>
            <div
              className={`text-lg font-black mt-1 tabular-nums ${
                kpis.resultado >= 0 ? 'text-[#19281e]' : 'text-red-700'
              }`}
            >
              {formatArs(kpis.resultado)}
            </div>
          </div>
          <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
            <div className="text-[10px] font-black uppercase tracking-wider text-[#556158]">
              Avance de Conciliación
            </div>
            <div className="text-lg font-black text-[#19281e] mt-1 tabular-nums">
              {kpis.pctReconciled}%{' '}
              <span className="text-xs font-semibold text-[#647067]">
                ({kpis.reconciled}/{kpis.total})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Filtros comunes para Ledger y Resumen */}
      {subTab !== 'chart' && (
        <div className="bg-white border border-[#e6e2d8] rounded-xl p-3 flex flex-wrap xl:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[190px]">
            <Search className="w-3.5 h-3.5 text-[#7c877f] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar comprobante, proveedor o cuenta..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#dcd7cb] rounded-lg"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="month"
              value={monthFilter === 'all' ? '' : monthFilter}
              onChange={(e) => setMonthFilter(e.target.value || 'all')}
              className="px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
            />
            {monthFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setMonthFilter('all')}
                className="px-2 py-1.5 text-[11px] font-bold text-[#647067] hover:text-[#19281e] border border-[#dcd7cb] rounded-lg"
              >
                Todo
              </button>
            )}
          </div>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
          >
            <option value="todas">Todas las sucursales</option>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
          >
            {(Object.keys(SOURCE_LABELS) as Array<keyof typeof SOURCE_LABELS>).map((k) => (
              <option key={k} value={k}>
                {SOURCE_LABELS[k]}
              </option>
            ))}
          </select>

          <select
            value={reconciledFilter}
            onChange={(e) => setReconciledFilter(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
          >
            <option value="all">Conciliados y Pendientes</option>
            <option value="pending">Solo Pendientes de Conciliar</option>
            <option value="reconciled">Solo Conciliados</option>
          </select>

          {subTab === 'ledger' && pendingInFiltered.length > 0 && (
            confirmBatchReconcile ? (
              <div className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-300 rounded-lg px-2 py-1">
                <button
                  type="button"
                  disabled={isBatchReconciling}
                  onClick={handleBatchReconcileFiltered}
                  className="text-[11px] font-black text-emerald-800 hover:underline cursor-pointer disabled:opacity-50"
                >
                  {isBatchReconciling
                    ? 'Conciliando...'
                    : `Confirmar (${Math.min(pendingInFiltered.length, 250)})`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBatchReconcile(false)}
                  className="text-[11px] font-bold text-[#647067] hover:text-[#19281e] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBatchReconcile(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer"
                title="Marcar como conciliados todos los movimientos pendientes de esta vista"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Conciliar filtrados ({pendingInFiltered.length})</span>
              </button>
            )
          )}
        </div>
      )}

      {/* SUB-TAB 1: LIBRO DE MOVIMIENTOS & CONCILIACIÓN */}
      {subTab === 'ledger' && (
        <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
          {filteredLedger.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#647067]">
              No hay movimientos contables para los filtros seleccionados. Probá tocando "Todo" en el filtro de mes.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                    <th className="py-3 px-2.5 text-center whitespace-nowrap">Conciliado</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Fecha / Origen</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Cuenta Contable</th>
                    <th className="py-3 px-2.5">Contraparte & Concepto</th>
                    <th className="py-3 px-2.5 text-right whitespace-nowrap">Debe</th>
                    <th className="py-3 px-2.5 text-right whitespace-nowrap">Haber</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efeae0]">
                  {filteredLedger.slice(0, 250).map((m) => (
                    <tr
                      key={m.id}
                      className={m.reconciled ? 'bg-emerald-50/25 hover:bg-emerald-50/45' : 'hover:bg-[#faf9f5]'}
                    >
                      <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleReconciled(m.id, m.reconciled, m.accountCode)}
                          title={m.reconciled ? 'Marcar como pendiente' : 'Marcar como conciliado'}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                            m.reconciled
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-[#f3f0e8] text-[#647067] hover:bg-[#e6e2d8]'
                          }`}
                        >
                          {m.reconciled ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" /> OK
                            </>
                          ) : (
                            <>
                              <Circle className="w-3.5 h-3.5" /> Pend.
                            </>
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <div className="font-bold text-[#19281e] tabular-nums">{m.date}</div>
                        <div className="text-[10px] text-[#647067] max-w-[155px] truncate" title={`${m.sourceLabel} · ${m.branch}`}>
                          {m.sourceLabel} · {m.branch}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 w-[180px] max-w-[180px]">
                        <select
                          value={m.accountCode}
                          onChange={(e) =>
                            handleChangeAccountForMovement(m.id, e.target.value, m.reconciled)
                          }
                          className="w-full max-w-[175px] px-2 py-1 text-[11px] font-semibold border border-[#e6e2d8] rounded-md bg-white text-[#19281e] truncate"
                        >
                          {chart.map((acc) => (
                            <option key={acc.code} value={acc.code}>
                              {acc.code} · {acc.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-2.5 max-w-[270px]">
                        <div className="font-bold text-[#19281e] truncate" title={`${m.counterparty} · ${m.reference}`}>
                          {m.counterparty}{' '}
                          <span className="font-normal text-[#647067]">· {m.reference}</span>
                        </div>
                        <div className="text-[11px] text-[#647067] truncate" title={m.concept}>
                          {m.concept}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-bold tabular-nums whitespace-nowrap text-[#a85124]">
                        {m.debit > 0 ? formatArs(m.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-bold tabular-nums whitespace-nowrap text-emerald-700">
                        {m.credit > 0 ? formatArs(m.credit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredLedger.length > 250 && (
                <div className="px-4 py-2.5 bg-[#faf9f5] border-t border-[#efeae0] text-[11px] text-[#647067]">
                  Mostrando los primeros 250 movimientos de {filteredLedger.length}. Usá los filtros o exportá el Excel completo para el contador.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: RESUMEN / BALANCE POR CUENTA */}
      {subTab === 'summary' && (
        <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-3">Cuenta Contable</th>
                  <th className="py-3 px-3">Tipo</th>
                  <th className="py-3 px-3 text-center">Movs. / Concil.</th>
                  <th className="py-3 px-3 text-right">Total Debe</th>
                  <th className="py-3 px-3 text-right">Total Haber</th>
                  <th className="py-3 px-4 text-right">Impacto Neto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeae0]">
                {accountSummary
                  .filter((r) => r.movementsCount > 0)
                  .map((row) => {
                    const meta = ACCOUNT_TYPE_LABELS[row.type];
                    return (
                      <tr key={row.code} className="hover:bg-[#faf9f5]">
                        <td className="py-2.5 px-4 font-mono font-bold text-[#19281e]">
                          {row.code}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-[#19281e]">{row.name}</div>
                          <div className="text-[10px] text-[#647067]">{row.parentGroup}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.color}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {row.reconciledCount}/{row.movementsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-[#a85124]">
                          {row.totalDebit > 0 ? formatArs(row.totalDebit) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-emerald-700">
                          {row.totalCredit > 0 ? formatArs(row.totalCredit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-black tabular-nums text-[#19281e]">
                          {formatArs(row.netBalance)}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: ESTADO DE RESULTADOS (CUADRO DE RESULTADOS / P&L) */}
      {subTab === 'pnl' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-emerald-200 rounded-xl p-4">
              <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                Ventas e Ingresos
              </div>
              <div className="text-xl font-black text-emerald-800 mt-1 tabular-nums">
                {formatArs(pnl.totalRevenue)}
              </div>
              <div className="text-[11px] text-[#647067] mt-0.5">Base 100% del cuadro</div>
            </div>
            <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
              <div className="text-[10px] font-black uppercase tracking-wider text-[#556158]">
                Margen Bruto
              </div>
              <div className="text-xl font-black text-[#19281e] mt-1 tabular-nums">
                {formatArs(pnl.grossMargin)}
              </div>
              <div className="text-[11px] font-bold text-emerald-700 mt-0.5 tabular-nums">
                {pnl.grossMarginPct}% sobre ventas
              </div>
            </div>
            <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
              <div className="text-[10px] font-black uppercase tracking-wider text-[#556158]">
                Resultado Operativo
              </div>
              <div
                className={`text-xl font-black mt-1 tabular-nums ${
                  pnl.operatingResult >= 0 ? 'text-[#19281e]' : 'text-rose-700'
                }`}
              >
                {formatArs(pnl.operatingResult)}
              </div>
              <div className="text-[11px] font-bold text-[#647067] mt-0.5 tabular-nums">
                {pnl.operatingMarginPct}% margen operativo
              </div>
            </div>
            <div className="bg-[#19281e] text-white rounded-xl p-4">
              <div className="text-[10px] font-black uppercase tracking-wider text-[#FDB813]">
                Resultado Neto Contable
              </div>
              <div
                className={`text-xl font-black mt-1 tabular-nums ${
                  pnl.netResult >= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {formatArs(pnl.netResult)}
              </div>
              <div className="text-[11px] text-white/75 mt-0.5 tabular-nums">
                Rentabilidad neta: {pnl.netMarginPct}%
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-[#f8f6f0] border-b border-[#e6e2d8] flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-[#19281e]">
                Cuadro de Resultados Estructurado ({monthFilter === 'all' ? 'Histórico Completo' : monthFilter})
              </span>
              <span className="text-[11px] text-[#647067]">
                Se incluye automáticamente en el Excel para el contador
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158] bg-[#faf9f5]">
                    <th className="py-2.5 px-4 text-left">Rubro / Cuenta Contable</th>
                    <th className="py-2.5 px-3 text-center">Movs.</th>
                    <th className="py-2.5 px-4 text-right">Importe ($)</th>
                    <th className="py-2.5 px-4 text-right">% s/ Ventas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efeae0]">
                  {/* 1. INGRESOS */}
                  <tr className="bg-emerald-50/60 font-black text-emerald-900">
                    <td className="py-2.5 px-4" colSpan={2}>1. INGRESOS POR VENTAS Y SERVICIOS</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{formatArs(pnl.totalRevenue)}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">100%</td>
                  </tr>
                  {pnl.revenueLines.map((l) => (
                    <tr key={l.code} className="hover:bg-[#faf9f5]">
                      <td className="py-2 px-4 pl-8">
                        <span className="font-mono text-[11px] text-[#647067] mr-2">{l.code}</span>
                        <span className="font-semibold text-[#19281e]">{l.name}</span>
                      </td>
                      <td className="py-2 px-3 text-center tabular-nums text-[#647067]">{l.movementsCount}</td>
                      <td className="py-2 px-4 text-right tabular-nums font-bold text-emerald-700">
                        {formatArs(l.amount)}
                      </td>
                      <td className="py-2 px-4 text-right tabular-nums text-[#647067]">{l.pctOfRevenue}%</td>
                    </tr>
                  ))}

                  {/* 2. COSTOS DIRECTOS */}
                  <tr className="bg-amber-50/50 font-black text-[#19281e]">
                    <td className="py-2.5 px-4" colSpan={2}>2. (-) COSTOS DIRECTOS (Mercadería y Fletes)</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#a85124]">
                      -{formatArs(pnl.totalDirectCosts)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#647067]">
                      {pnl.totalRevenue > 0
                        ? `${Math.round((pnl.totalDirectCosts / pnl.totalRevenue) * 10000) / 100}%`
                        : '0%'}
                    </td>
                  </tr>
                  {pnl.directCostLines.map((l) => (
                    <tr key={l.code} className="hover:bg-[#faf9f5]">
                      <td className="py-2 px-4 pl-8">
                        <span className="font-mono text-[11px] text-[#647067] mr-2">{l.code}</span>
                        <span className="font-semibold text-[#19281e]">{l.name}</span>
                      </td>
                      <td className="py-2 px-3 text-center tabular-nums text-[#647067]">{l.movementsCount}</td>
                      <td className="py-2 px-4 text-right tabular-nums font-semibold text-[#a85124]">
                        -{formatArs(l.amount)}
                      </td>
                      <td className="py-2 px-4 text-right tabular-nums text-[#647067]">{l.pctOfRevenue}%</td>
                    </tr>
                  ))}

                  {/* MARGEN BRUTO */}
                  <tr className="bg-[#f3f0e8] font-black text-[#19281e]">
                    <td className="py-3 px-4" colSpan={2}>(=) MARGEN BRUTO</td>
                    <td className="py-3 px-4 text-right tabular-nums">{formatArs(pnl.grossMargin)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{pnl.grossMarginPct}%</td>
                  </tr>

                  {/* 3. GASTOS OPERATIVOS */}
                  <tr className="bg-rose-50/40 font-black text-[#19281e]">
                    <td className="py-2.5 px-4" colSpan={2}>3. (-) GASTOS DE ESTRUCTURA Y OPERATIVOS</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-rose-700">
                      -{formatArs(pnl.totalOperatingExpenses)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#647067]">
                      {pnl.totalRevenue > 0
                        ? `${Math.round((pnl.totalOperatingExpenses / pnl.totalRevenue) * 10000) / 100}%`
                        : '0%'}
                    </td>
                  </tr>
                  {pnl.operatingExpenseLines.map((l) => (
                    <tr key={l.code} className="hover:bg-[#faf9f5]">
                      <td className="py-2 px-4 pl-8">
                        <span className="font-mono text-[11px] text-[#647067] mr-2">{l.code}</span>
                        <span className="font-semibold text-[#19281e]">{l.name}</span>
                      </td>
                      <td className="py-2 px-3 text-center tabular-nums text-[#647067]">{l.movementsCount}</td>
                      <td className="py-2 px-4 text-right tabular-nums font-semibold text-rose-700">
                        -{formatArs(l.amount)}
                      </td>
                      <td className="py-2 px-4 text-right tabular-nums text-[#647067]">{l.pctOfRevenue}%</td>
                    </tr>
                  ))}

                  {/* RESULTADO OPERATIVO */}
                  <tr className="bg-[#f3f0e8] font-black text-[#19281e]">
                    <td className="py-3 px-4" colSpan={2}>(=) RESULTADO OPERATIVO</td>
                    <td className="py-3 px-4 text-right tabular-nums">{formatArs(pnl.operatingResult)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{pnl.operatingMarginPct}%</td>
                  </tr>

                  {/* 4. GASTOS FINANCIEROS */}
                  <tr className="bg-sky-50/40 font-black text-[#19281e]">
                    <td className="py-2.5 px-4" colSpan={2}>4. (-) GASTOS FINANCIEROS Y COMISIONES (Tarjetas / MP / Bancos)</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-rose-700">
                      -{formatArs(pnl.totalFinancialExpenses)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#647067]">
                      {pnl.totalRevenue > 0
                        ? `${Math.round((pnl.totalFinancialExpenses / pnl.totalRevenue) * 10000) / 100}%`
                        : '0%'}
                    </td>
                  </tr>
                  {pnl.financialExpenseLines.map((l) => (
                    <tr key={l.code} className="hover:bg-[#faf9f5]">
                      <td className="py-2 px-4 pl-8">
                        <span className="font-mono text-[11px] text-[#647067] mr-2">{l.code}</span>
                        <span className="font-semibold text-[#19281e]">{l.name}</span>
                      </td>
                      <td className="py-2 px-3 text-center tabular-nums text-[#647067]">{l.movementsCount}</td>
                      <td className="py-2 px-4 text-right tabular-nums font-semibold text-rose-700">
                        -{formatArs(l.amount)}
                      </td>
                      <td className="py-2 px-4 text-right tabular-nums text-[#647067]">{l.pctOfRevenue}%</td>
                    </tr>
                  ))}

                  {/* RESULTADO NETO */}
                  <tr className="bg-[#19281e] text-white font-black text-sm">
                    <td className="py-3.5 px-4" colSpan={2}>(=) RESULTADO NETO CONTABLE DEL PERÍODO</td>
                    <td
                      className={`py-3.5 px-4 text-right tabular-nums ${
                        pnl.netResult >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {formatArs(pnl.netResult)}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-[#FDB813]">
                      {pnl.netMarginPct}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: PLAN DE CUENTAS */}
      {subTab === 'chart' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#647067]">
              Plan de cuentas base para PyME comercial argentina. Podés editar o agregar nuevas cuentas cuando el estudio contable te lo pida.
            </p>
            <button
              type="button"
              onClick={() => openAccountModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#19281e] text-white rounded-lg text-xs font-bold hover:bg-[#24382b]"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva Cuenta
            </button>
          </div>

          <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-3">Cuenta Contable</th>
                  <th className="py-3 px-3">Rubro / Grupo</th>
                  <th className="py-3 px-3">Tipo</th>
                  <th className="py-3 px-3">Categorías vinculadas</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeae0]">
                {chart.map((acc) => {
                  const meta = ACCOUNT_TYPE_LABELS[acc.type];
                  return (
                    <tr key={acc.code} className="hover:bg-[#faf9f5]">
                      <td className="py-2.5 px-4 font-mono font-black text-[#19281e]">
                        {acc.code}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-[#19281e]">{acc.name}</td>
                      <td className="py-2.5 px-3 text-[#647067]">{acc.parentGroup}</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.color}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-[#647067]">
                        {(acc.linkedCategories || []).join(', ') || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openAccountModal(acc)}
                            className="p-1.5 text-[#19281e] hover:bg-[#e6f0e9] rounded-lg"
                            title="Editar cuenta"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {!acc.isSystem && (
                            confirmDeleteAccId === acc.id ? (
                              <span className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-1.5 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteAccountingAccount(acc.id);
                                    setConfirmDeleteAccId(null);
                                  }}
                                  className="text-[10px] font-black text-red-700 hover:underline px-1 cursor-pointer"
                                >
                                  Sí, borrar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAccId(null)}
                                  className="text-[10px] font-bold text-[#647067] px-1 cursor-pointer"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAccId(acc.id)}
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                                title="Eliminar cuenta personalizada"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Cuenta Contable */}
      {accModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#e6e2d8] w-full max-w-md shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-[#faf9f5] border-b border-[#e6e2d8]">
              <h4 className="text-xs font-black uppercase tracking-wider text-[#19281e]">
                {editingAcc ? 'Editar Cuenta Contable' : 'Nueva Cuenta Contable'}
              </h4>
              <button
                type="button"
                onClick={() => setAccModalOpen(false)}
                className="p-1 text-[#647067] hover:text-[#19281e]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAccount} className="p-5 space-y-3.5">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Código *
                  </label>
                  <input
                    type="text"
                    required
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder="5.2.08"
                    className="w-full px-3 py-2 text-xs font-mono border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Nombre de la Cuenta *
                  </label>
                  <input
                    type="text"
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder="Ej: Seguros de Locales"
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Tipo
                  </label>
                  <select
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountingAccountType)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    <option value="activo">Activo</option>
                    <option value="pasivo">Pasivo</option>
                    <option value="patrimonio">Patrimonio</option>
                    <option value="ingreso">Ingreso</option>
                    <option value="egreso">Egreso / Costo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Agrupación
                  </label>
                  <input
                    type="text"
                    value={accGroup}
                    onChange={(e) => setAccGroup(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                  Categorías de costo asociadas (separadas por coma)
                </label>
                <input
                  type="text"
                  value={accLinkedCats}
                  onChange={(e) => setAccLinkedCats(e.target.value)}
                  placeholder="Ej: Seguros, Pólizas"
                  className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#efeae0]">
                <button
                  type="button"
                  onClick={() => setAccModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-[#556158] rounded-lg hover:bg-[#f5f3ec]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#19281e] text-white text-xs font-bold rounded-lg hover:bg-[#24382b]"
                >
                  Guardar Cuenta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Asientos Contables Manuales / Ajustes */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#e6e2d8] w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-[#faf9f5] border-b border-[#e6e2d8] shrink-0">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-[#19281e]">
                  Asientos Contables Manuales (Partida Doble)
                </h4>
                <p className="text-[11px] text-[#647067] mt-0.5">
                  Registrá ajustes bancarios, retenciones, aportes o devengamientos con Debe y Haber balanceados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-1 text-[#647067] hover:text-[#19281e] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-5">
              <form onSubmit={handleSaveManualEntry} className="space-y-3 bg-[#faf9f5] border border-[#e6e2d8] rounded-xl p-4">
                {manError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                    {manError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                      Fecha *
                    </label>
                    <input
                      type="date"
                      required
                      value={manDate}
                      onChange={(e) => setManDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                      Sucursal
                    </label>
                    <select
                      value={manBranch}
                      onChange={(e) => setManBranch(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    >
                      <option value="Administración Central">Administración Central</option>
                      {branches.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                      Importe ($) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={manAmount}
                      onChange={(e) => setManAmount(e.target.value)}
                      placeholder="45000"
                      className="w-full px-2.5 py-1.5 text-xs font-bold border border-[#dcd7cb] rounded-lg bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#a85124] mb-1">
                      Cuenta DEBE *
                    </label>
                    <select
                      value={manDebitCode}
                      onChange={(e) => setManDebitCode(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    >
                      {chart.map((acc) => (
                        <option key={acc.code} value={acc.code}>
                          {acc.code} · {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-emerald-800 mb-1">
                      Cuenta HABER *
                    </label>
                    <select
                      value={manCreditCode}
                      onChange={(e) => setManCreditCode(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    >
                      {chart.map((acc) => (
                        <option key={acc.code} value={acc.code}>
                          {acc.code} · {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                      Contraparte / Banco / Entidad
                    </label>
                    <input
                      type="text"
                      value={manCounterparty}
                      onChange={(e) => setManCounterparty(e.target.value)}
                      placeholder="Ej: Banco Macro / AFIP / Socio"
                      className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                      Comprobante / Referencia
                    </label>
                    <input
                      type="text"
                      value={manReference}
                      onChange={(e) => setManReference(e.target.value)}
                      placeholder="Ej: RESUMEN-12 / VEP-001"
                      className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Concepto / Detalle *
                  </label>
                  <input
                    type="text"
                    required
                    value={manConcept}
                    onChange={(e) => setManConcept(e.target.value)}
                    placeholder="Ej: Comisiones bancarias y sellados del mes"
                    className="w-full px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#19281e] text-white text-xs font-bold rounded-lg hover:bg-[#24382b] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Registrar Asiento
                  </button>
                </div>
              </form>

              {/* Lista de asientos manuales existentes */}
              <div className="space-y-2">
                <div className="text-[11px] font-black uppercase tracking-wider text-[#556158]">
                  Asientos Manuales Cargados ({manualEntries.length})
                </div>
                {manualEntries.length === 0 ? (
                  <div className="text-xs text-[#647067] italic py-4 text-center border border-dashed border-[#dcd7cb] rounded-lg">
                    Todavía no cargaste asientos manuales.
                  </div>
                ) : (
                  <div className="divide-y divide-[#efeae0] border border-[#e6e2d8] rounded-xl overflow-hidden">
                    {manualEntries.map((entry) => (
                      <div key={entry.id} className="p-3 bg-white flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-[#19281e] truncate">
                            {entry.date} · {entry.counterparty}{' '}
                            <span className="font-normal text-[#647067]">({entry.reference})</span>
                          </div>
                          <div className="text-[11px] text-[#647067] truncate">{entry.concept}</div>
                          <div className="text-[10px] mt-0.5 flex flex-wrap gap-2">
                            <span className="text-[#a85124] font-bold">Debe: {entry.debitAccountCode}</span>
                            <span className="text-emerald-700 font-bold">Haber: {entry.creditAccountCode}</span>
                            <span className="text-[#647067]">Por: {entry.createdBy}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-black tabular-nums text-[#19281e]">
                            {formatArs(entry.amount)}
                          </span>
                          {confirmDeleteManualId === entry.id ? (
                            <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteAccountingManualEntry(entry.id);
                                  setConfirmDeleteManualId(null);
                                  flashMsg('Asiento manual eliminado.');
                                }}
                                className="text-[10px] font-black text-rose-700 hover:underline cursor-pointer"
                              >
                                Borrar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteManualId(null)}
                                className="text-[10px] font-bold text-[#647067] cursor-pointer"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteManualId(entry.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Eliminar asiento manual"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
