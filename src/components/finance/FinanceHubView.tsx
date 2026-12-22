import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Download,
  Edit3,
  Landmark,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Search,
  Settings2,
  Store,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  BranchCashFloorConfig,
  BranchLocation,
  CRMExpense,
  ExpenseInvoiceRecord,
  FinancialCheckDirection,
  FinancialCheckMode,
  FinancialCheckRecord,
  FinancialCheckStatus,
  PaymentGatewayFeeRule,
  PaymentSettlementRecord,
  PettyCashMovement,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  SalesCuentaCorrienteRecord,
  SalesHistorialCobroRecord,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  deleteFinancialCheck,
  deletePettyCashMovement,
  saveCRMExpense,
  saveExpenseInvoice,
  saveFinancialCheck,
  savePettyCashMovement,
  subscribeToBranchCashFloorConfig,
  subscribeToExpenseInvoices,
  subscribeToFinancialChecks,
  subscribeToPaymentGatewayRules,
  subscribeToPaymentSettlements,
  subscribeToPettyCashMovements,
  subscribeToSalesBatches,
  subscribeToSalesCashWithdrawals,
  subscribeToSalesCuentaCorriente,
  subscribeToSalesHistorialCobros,
} from '../../services/firebase';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import {
  applyPaymentToInvoice,
  buildSupplierAccountCurrent,
  computeInvoiceBalance,
} from '../../utils/supplierAccountCurrent';
import { summarizePaymentSettlements } from '../../utils/paymentSettlementsEngine';
import { buildCashflowProjection } from '../../utils/cashflowEngine';
import {
  buildRoundingSurplusAdjustmentMovement,
  computeBranchRoundingSurplus,
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  normalizeBranchCashFloorConfig,
  resolveBranchCashFloor,
} from '../../utils/autoWithdrawalHelpers';
import { RoundingSurplusEditModal } from '../shared/RoundingSurplusEditModal';
import { getFinanceAllowedTabs } from '../../utils/permissions';
import {
  ensureBranchOperatorSession,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { branchMatches } from '../../utils/rrhhBranches';
import { PamperoLogo } from '../PamperoLogo';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';
import { BranchCashFloorConfigCard } from '../admin/BranchCashFloorConfigCard';
import { SupplierCuentaCorrientePanel } from '../costs/SupplierCuentaCorrientePanel';
import { SalesCuentaCorrienteTab } from '../sales/SalesCuentaCorrienteTab';
import { CardAndMpSettlementsPanel } from './CardAndMpSettlementsPanel';

export type FinanceTabKey =
  | 'overview'
  | 'cc_suppliers'
  | 'cc_clients'
  | 'cards_mp'
  | 'treasury';

interface FinanceHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  initialTab?: FinanceTabKey;
  onOpenCosts?: (editInvoiceId?: string) => void;
  onOpenAccounting?: () => void;
  onOpenSales?: () => void;
  onClose: () => void;
}

const formatArs = (n: number) =>
  `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

export const FinanceHubView: React.FC<FinanceHubViewProps> = ({
  userSession,
  theme,
  branches: propBranches,
  initialTab,
  onOpenCosts,
  onOpenAccounting,
  onOpenSales,
  onClose,
}) => {
  const allowedFinanceTabs = useMemo(
    () => getFinanceAllowedTabs(userSession),
    [userSession]
  );

  const [activeTab, setActiveTab] = useState<FinanceTabKey>(() => {
    if (initialTab && allowedFinanceTabs.includes(initialTab)) return initialTab;
    return (allowedFinanceTabs[0] as FinanceTabKey) || 'overview';
  });
  const [treasurySubView, setTreasurySubView] = useState<'petty_cash' | 'checks'>('petty_cash');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  const { branches: hookBranches, branchNames } = useConfiguredBranches();
  const effectiveBranches = useMemo(
    () => (propBranches && propBranches.length > 0 ? propBranches : hookBranches),
    [propBranches, hookBranches]
  );
  const staffEmployees = useIndividualCollaborators();
  const todayIso = new Date().toISOString().slice(0, 10);

  // Live Firestore subscriptions
  const [invoices, setInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [clientCC, setClientCC] = useState<SalesCuentaCorrienteRecord[]>([]);
  const [clientHistory, setClientHistory] = useState<SalesHistorialCobroRecord[]>([]);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);
  const [paymentSettlements, setPaymentSettlements] = useState<PaymentSettlementRecord[]>([]);
  const [gatewayRules, setGatewayRules] = useState<PaymentGatewayFeeRule[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashMovement[]>([]);
  const [checks, setChecks] = useState<FinancialCheckRecord[]>([]);
  const [cashWithdrawals, setCashWithdrawals] = useState<SalesCashWithdrawalRecord[]>([]);
  const [cashFloorConfig, setCashFloorConfig] = useState<BranchCashFloorConfig>(
    DEFAULT_BRANCH_CASH_FLOOR_CONFIG
  );
  const [showFloorModal, setShowFloorModal] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [cfHorizon, setCfHorizon] = useState<7 | 15 | 30 | 60>(30);
  const [cfIncludeClientCC, setCfIncludeClientCC] = useState<boolean>(true);
  const [cfExpandedDate, setCfExpandedDate] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  // Modal pago parcial / total a proveedor
  const [payInvoice, setPayInvoice] = useState<ExpenseInvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso);
  const [payMethod, setPayMethod] = useState<
    'Transferencia' | 'Efectivo' | 'Cheque' | 'Echeq' | 'Tarjeta' | 'Caja Chica'
  >('Transferencia');
  const [payNotes, setPayNotes] = useState('');
  const [payDeductPettyCash, setPayDeductPettyCash] = useState(false);
  const [payCreateCheck, setPayCreateCheck] = useState(false);
  const [payCheckBank, setPayCheckBank] = useState('');
  const [payCheckNumber, setPayCheckNumber] = useState('');
  const [payCheckDueDate, setPayCheckDueDate] = useState(todayIso);
  const [isPaying, setIsPaying] = useState(false);

  // Caja Chica: creación / edición + filtros + inline delete confirm
  const [editingPc, setEditingPc] = useState<PettyCashMovement | null>(null);
  const [pcDate, setPcDate] = useState(todayIso);
  const [pcBranch, setPcBranch] = useState(branchNames[0] || 'Pampero Maipú');
  const [pcType, setPcType] = useState<'egreso' | 'ingreso'>('egreso');
  const [pcAmount, setPcAmount] = useState('');
  const [pcConcept, setPcConcept] = useState('');
  const [pcCategory, setPcCategory] = useState('Gastos Menores');
  const [pcSearch, setPcSearch] = useState('');
  const [pcBranchFilter, setPcBranchFilter] = useState('todas');
  const [confirmDeletePcId, setConfirmDeletePcId] = useState<string | null>(null);
  const [showWithdrawals, setShowWithdrawals] = useState(true);
  const [editingSurplusBranch, setEditingSurplusBranch] = useState<{
    branch: string;
    balance: number;
    floor: number;
    surplus: number;
  } | null>(null);

  // Cheques: creación / edición + filtros + inline delete confirm
  const [editingChk, setEditingChk] = useState<FinancialCheckRecord | null>(null);
  const [chkDirection, setChkDirection] = useState<FinancialCheckDirection>('emitido');
  const [chkMode, setChkMode] = useState<FinancialCheckMode>('echeq');
  const [chkBank, setChkBank] = useState('');
  const [chkNumber, setChkNumber] = useState('');
  const [chkParty, setChkParty] = useState('');
  const [chkAmount, setChkAmount] = useState('');
  const [chkDueDate, setChkDueDate] = useState(todayIso);
  const [chkBranch, setChkBranch] = useState(branchNames[0] || 'Pampero Maipú');
  const [chkSearch, setChkSearch] = useState('');
  const [chkDirFilter, setChkDirFilter] = useState<'all' | FinancialCheckDirection>('all');
  const [confirmDeleteCheckId, setConfirmDeleteCheckId] = useState<string | null>(null);

  useEffect(() => {
    const unsubs = [
      subscribeToExpenseInvoices(setInvoices),
      subscribeToSalesCuentaCorriente(setClientCC),
      subscribeToSalesHistorialCobros(setClientHistory),
      subscribeToSalesBatches(setSalesBatches),
      subscribeToPaymentSettlements(setPaymentSettlements),
      subscribeToPaymentGatewayRules(setGatewayRules),
      subscribeToPettyCashMovements(setPettyCash),
      subscribeToFinancialChecks(setChecks),
      subscribeToSalesCashWithdrawals(setCashWithdrawals),
      subscribeToBranchCashFloorConfig((cfg) => {
        if (cfg) setCashFloorConfig(normalizeBranchCashFloorConfig(cfg));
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

  useEffect(() => {
    if (allowedFinanceTabs.length > 0 && !allowedFinanceTabs.includes(activeTab)) {
      setActiveTab(allowedFinanceTabs[0] as FinanceTabKey);
    }
  }, [allowedFinanceTabs, activeTab]);

  const allSalesRows = useMemo(
    () => salesBatches.flatMap((b) => b.rows || []),
    [salesBatches]
  );

  // KPIs consolidados para Resumen Financiero
  const supplierCC = useMemo(
    () => buildSupplierAccountCurrent(invoices, todayIso),
    [invoices, todayIso]
  );

  const clientCCBalance = useMemo(() => {
    const active = clientCC.filter(
      (c) => c.status !== 'anulada' && Number(c.montoDeuda || 0) > 0
    );
    const total = active.reduce((acc, c) => acc + (Number(c.montoDeuda) || 0), 0);
    return { count: active.length, total };
  }, [clientCC]);

  const cardSummary = useMemo(
    () => summarizePaymentSettlements(paymentSettlements, todayIso),
    [paymentSettlements, todayIso]
  );

  const pettyCashTotal = useMemo(
    () =>
      pettyCash.reduce(
        (acc, m) =>
          acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)),
        0
      ),
    [pettyCash]
  );

  const pettyCashByBranch = useMemo(() => {
    return branchNames.map((bName) => {
      const balance = pettyCash
        .filter((m) => branchMatches(m.branch, bName))
        .reduce(
          (acc, m) =>
            acc + (m.movementType === 'ingreso' ? Number(m.amount) || 0 : -(Number(m.amount) || 0)),
          0
        );
      const floor = resolveBranchCashFloor(cashFloorConfig, bName);
      const surplus = computeBranchRoundingSurplus(pettyCash, bName, floor);
      const status: 'ok' | 'low' | 'below' =
        floor <= 0 ? 'ok' : balance < floor ? 'below' : balance < floor * 1.15 ? 'low' : 'ok';
      return { branch: bName, balance, floor, surplus, status };
    });
  }, [branchNames, pettyCash, cashFloorConfig]);

  const filteredPettyCash = useMemo(() => {
    const q = pcSearch.trim().toLowerCase();
    return pettyCash.filter((m) => {
      if (pcBranchFilter !== 'todas' && !branchMatches(m.branch, pcBranchFilter)) return false;
      if (!q) return true;
      return (
        (m.concept || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q) ||
        (m.responsible || '').toLowerCase().includes(q) ||
        (m.branch || '').toLowerCase().includes(q)
      );
    });
  }, [pettyCash, pcBranchFilter, pcSearch]);

  const filteredChecks = useMemo(() => {
    const q = chkSearch.trim().toLowerCase();
    return checks.filter((c) => {
      if (chkDirFilter !== 'all' && c.direction !== chkDirFilter) return false;
      if (!q) return true;
      return (
        (c.bank || '').toLowerCase().includes(q) ||
        (c.checkNumber || '').toLowerCase().includes(q) ||
        (c.partyName || '').toLowerCase().includes(q) ||
        (c.branch || '').toLowerCase().includes(q)
      );
    });
  }, [checks, chkDirFilter, chkSearch]);

  const checksSummary = useMemo(() => {
    const active = checks.filter((c) => c.status !== 'anulado' && c.status !== 'rechazado');
    const toCollect = active
      .filter((c) => c.direction === 'recibido' && c.status !== 'cobrado')
      .reduce((s, c) => s + (Number(c.amount) || 0), 0);
    const toPay = active
      .filter((c) => c.direction === 'emitido' && c.status !== 'debitado')
      .reduce((s, c) => s + (Number(c.amount) || 0), 0);
    return { toCollect, toPay, count: active.length };
  }, [checks]);

  const totalReceivable =
    clientCCBalance.total + cardSummary.totalPendingNet + checksSummary.toCollect;
  const totalPayable = supplierCC.totals.totalBalance + checksSummary.toPay;
  const netPosition = totalReceivable + pettyCashTotal - totalPayable;

  const cashflowReport = useMemo(
    () =>
      buildCashflowProjection({
        todayIso,
        horizonDays: cfHorizon,
        startingCash: pettyCashTotal,
        includeClientCC: cfIncludeClientCC,
        invoices,
        checks,
        paymentSettlements,
        clientCC,
      }),
    [todayIso, cfHorizon, pettyCashTotal, cfIncludeClientCC, invoices, checks, paymentSettlements, clientCC]
  );

  const handleExportCashflowExcel = () => {
    const timelineRows = cashflowReport.timelineDays.map((d) => ({
      Fecha: d.date,
      Ingresos: d.inflows,
      Egresos: d.outflows,
      Neto_Dia: d.netDay,
      Saldo_Acumulado: d.runningBalance,
      Cantidad_Movimientos: d.items.length,
      Detalle: d.items
        .map((it) => `${it.direction === 'inflow' ? '+' : '-'}${it.counterparty} (${it.sourceLabel})`)
        .join(' | '),
    }));
    const itemRows = cashflowReport.items.map((it) => ({
      Fecha: it.date,
      Estado: it.isOverdue ? 'Vencido' : `En ${it.daysFromToday}d`,
      Sentido: it.direction === 'inflow' ? 'Ingreso' : 'Egreso',
      Origen: it.sourceLabel,
      Tercero: it.counterparty,
      Referencia: it.reference,
      Sucursal: it.branch,
      Monto: it.direction === 'inflow' ? it.amount : -it.amount,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        timelineRows.length > 0
          ? timelineRows
          : [{ Info: `Sin movimientos proyectados en los próximos ${cfHorizon} días` }]
      ),
      'Flujo_Diario'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        itemRows.length > 0 ? itemRows : [{ Info: 'Sin comprobantes en la proyección' }]
      ),
      'Detalle_Vencimientos'
    );
    XLSX.writeFile(wb, `Pampero_Cashflow_${cfHorizon}d_${todayIso}.xlsx`);
  };

  const operatorName =
    userSession.clientData?.fullName || userSession.name || userSession.email || 'Administrador';

  const resolveActor = async (reason: string): Promise<string | null> => {
    const auth = await ensureBranchOperatorSession(userSession, staffEmployees.employees, reason);
    if (!auth.ok) return null;
    return auth.operatorName || operatorName;
  };

  const openPaymentModal = (inv: ExpenseInvoiceRecord) => {
    const method = (inv.paymentMethod || 'Transferencia') as any;
    setPayInvoice(inv);
    setPayAmount(String(Math.round(computeInvoiceBalance(inv, todayIso).remainingBalance)));
    setPayDate(todayIso);
    setPayMethod(method);
    setPayNotes('');
    setPayDeductPettyCash(method === 'Caja Chica');
    setPayCreateCheck(method === 'Cheque' || method === 'Echeq');
    setPayCheckBank('');
    setPayCheckNumber('');
    setPayCheckDueDate(inv.dueDate || todayIso);
  };

  const handleConfirmSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice) return;
    const amt = Number(payAmount) || 0;
    if (!(amt > 0)) return;
    const actor = await resolveActor(
      'Validá tu contraseña de colaborador para registrar este pago a proveedor.'
    );
    if (!actor) return;

    setIsPaying(true);
    try {
      const nowIso = new Date().toISOString();
      const updated = applyPaymentToInvoice(payInvoice, {
        date: payDate,
        amount: amt,
        method: payMethod,
        notes: payNotes.trim() || undefined,
        registeredBy: actor,
      });

      // Si la factura aún no tenía gasto vinculado en Costos, lo sincronizamos automáticamente
      if (!updated.linkedExpenseId && updated.status !== 'anulada') {
        const expId = `exp-inv-${updated.id}`;
        const expRecord: CRMExpense = {
          id: expId,
          date: updated.issueDate || payDate,
          branch: updated.branch || branchNames[0] || 'Pampero Maipú',
          type: updated.costType || 'Variable',
          costNature: updated.costNature || 'indirecto',
          directAllocation: updated.directAllocation,
          category: updated.category || 'Mercadería / Proveedores',
          detail: `${updated.invoiceType} #${updated.invoiceNumber} · ${updated.supplierOrEntity}`,
          amount: Math.abs(Number(updated.amount) || amt),
          accountCode: updated.accountCode,
          registeredBy: actor,
        };
        await saveCRMExpense(expRecord);
        updated.linkedExpenseId = expId;
      }

      await saveExpenseInvoice(updated);

      // Opcional: descontar de Caja Chica (prefijo pc-inv- evita doble conteo en Contabilidad)
      if (payDeductPettyCash && (payMethod === 'Efectivo' || payMethod === 'Caja Chica')) {
        await savePettyCashMovement({
          id: `pc-inv-${updated.id}-${Date.now()}`,
          date: payDate,
          branch: updated.branch || branchNames[0] || 'Pampero Maipú',
          movementType: 'egreso',
          category: 'Pago de Factura / Servicio',
          concept: `Pago ${updated.invoiceType} #${updated.invoiceNumber} · ${updated.supplierOrEntity}`,
          amount: amt,
          responsible: actor,
          receiptNumber: updated.invoiceNumber,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      // Opcional: crear Cheque Emitido automáticamente
      if (
        payCreateCheck &&
        (payMethod === 'Cheque' || payMethod === 'Echeq') &&
        payCheckBank.trim() &&
        payCheckNumber.trim()
      ) {
        await saveFinancialCheck({
          id: `chk-inv-${updated.id}-${Date.now()}`,
          direction: 'emitido',
          checkMode: payMethod === 'Echeq' ? 'echeq' : 'diferido',
          bank: payCheckBank.trim(),
          checkNumber: payCheckNumber.trim(),
          issueDate: payDate,
          dueDate: payCheckDueDate || payDate,
          amount: amt,
          partyName: updated.supplierOrEntity,
          branch: updated.branch || branchNames[0] || 'Pampero Maipú',
          status: 'pendiente_debito',
          notes: `Pago ${updated.invoiceType} #${updated.invoiceNumber}${payNotes ? ` · ${payNotes}` : ''}`,
          registeredBy: actor,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      setPayInvoice(null);
      showToast(`Pago de ${formatArs(amt)} registrado a ${updated.supplierOrEntity}.`);
    } finally {
      setIsPaying(false);
    }
  };

  const resetPettyCashForm = () => {
    setEditingPc(null);
    setPcDate(todayIso);
    setPcType('egreso');
    setPcAmount('');
    setPcConcept('');
    setPcCategory('Gastos Menores');
  };

  const startEditPettyCash = (m: PettyCashMovement) => {
    setEditingPc(m);
    setPcDate(m.date || todayIso);
    setPcBranch(m.branch || branchNames[0] || 'Pampero Maipú');
    setPcType(m.movementType);
    setPcCategory(m.category || 'Gastos Menores');
    setPcConcept(m.concept || '');
    setPcAmount(String(m.amount || ''));
  };

  const handleSavePettyCash = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(pcAmount) || 0;
    if (!(amt > 0) || !pcConcept.trim()) return;
    const actor = await resolveActor(
      'Validá tu contraseña de colaborador para guardar este movimiento de Caja Chica.'
    );
    if (!actor) return;
    const nowIso = new Date().toISOString();
    await savePettyCashMovement({
      id: editingPc?.id || `pc-${Date.now()}`,
      date: pcDate || todayIso,
      branch: pcBranch,
      movementType: pcType,
      category: pcCategory.trim() || 'Gastos Menores',
      concept: pcConcept.trim(),
      amount: amt,
      responsible: editingPc?.responsible || actor,
      receiptNumber: editingPc?.receiptNumber,
      createdAt: editingPc?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    showToast(editingPc ? 'Movimiento de caja chica actualizado.' : 'Movimiento de caja chica registrado.');
    resetPettyCashForm();
  };

  const resetCheckForm = () => {
    setEditingChk(null);
    setChkDirection('emitido');
    setChkMode('echeq');
    setChkBank('');
    setChkNumber('');
    setChkParty('');
    setChkAmount('');
    setChkDueDate(todayIso);
  };

  const startEditCheck = (c: FinancialCheckRecord) => {
    setEditingChk(c);
    setChkDirection(c.direction);
    setChkMode(c.checkMode);
    setChkBank(c.bank || '');
    setChkNumber(c.checkNumber || '');
    setChkParty(c.partyName || '');
    setChkAmount(String(c.amount || ''));
    setChkDueDate(c.dueDate || todayIso);
    setChkBranch(c.branch || branchNames[0] || 'Pampero Maipú');
  };

  const handleSaveCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(chkAmount) || 0;
    if (!(amt > 0) || !chkBank.trim() || !chkNumber.trim() || !chkParty.trim()) return;
    const actor = await resolveActor(
      'Validá tu contraseña de colaborador para registrar o editar este cheque.'
    );
    if (!actor) return;
    const nowIso = new Date().toISOString();
    await saveFinancialCheck({
      id: editingChk?.id || `chk-${Date.now()}`,
      direction: chkDirection,
      checkMode: chkMode,
      bank: chkBank.trim(),
      checkNumber: chkNumber.trim(),
      issueDate: editingChk?.issueDate || todayIso,
      dueDate: chkDueDate || todayIso,
      amount: amt,
      partyName: chkParty.trim(),
      branch: chkBranch,
      status:
        editingChk?.status ||
        (chkDirection === 'recibido' ? 'en_cartera' : 'pendiente_debito'),
      registeredBy: editingChk?.registeredBy || actor,
      createdAt: editingChk?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    showToast(editingChk ? 'Cheque actualizado correctamente.' : 'Cheque registrado correctamente.');
    resetCheckForm();
  };

  const handleExportPettyCashExcel = () => {
    const rows = filteredPettyCash.map((m) => ({
      Fecha: m.date,
      Sucursal: m.branch,
      Tipo: m.movementType === 'ingreso' ? 'Ingreso (+)' : 'Egreso (-)',
      Categoria: m.category,
      Concepto: m.concept,
      Responsable: m.responsible,
      Monto: m.movementType === 'ingreso' ? m.amount : -m.amount,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Caja_Chica');
    XLSX.writeFile(wb, `Pampero_Caja_Chica_${todayIso}.xlsx`);
  };

  const handleExportChecksExcel = () => {
    const rows = filteredChecks.map((c) => ({
      Direccion: c.direction,
      Formato: c.checkMode,
      Banco: c.bank,
      Numero: c.checkNumber,
      Tercero: c.partyName,
      Sucursal: c.branch,
      Emision: c.issueDate,
      Vencimiento: c.dueDate,
      Monto: c.amount,
      Estado: c.status,
      Notas: c.notes || '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Cheques');
    XLSX.writeFile(wb, `Pampero_Cheques_${todayIso}.xlsx`);
  };

  const allNavItems: Array<{
    key: FinanceTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'overview', label: '1. Resumen Financiero', icon: Wallet },
    {
      key: 'cc_suppliers',
      label: '2. Cta. Cte. Proveedores',
      icon: Building2,
      badge: supplierCC.totals.overdueInvoicesCount || undefined,
    },
    {
      key: 'cc_clients',
      label: '3. Cta. Cte. Clientes',
      icon: Users,
      badge: clientCCBalance.count || undefined,
    },
    {
      key: 'cards_mp',
      label: '4. Tarjetas & Mercado Pago',
      icon: CreditCard,
      badge: cardSummary.pendingCount || undefined,
    },
    {
      key: 'treasury',
      label: '5. Caja Chica & Cheques',
      icon: Store,
    },
  ];

  const navItems = allNavItems.filter((item) => allowedFinanceTabs.includes(item.key));
  const activeMeta = navItems.find((n) => n.key === activeTab) || navItems[0] || allNavItems[0];
  const ActiveIcon = activeMeta.icon;

  return (
    <div className="fixed inset-0 z-50 flex flex-col md:flex-row bg-[#F5F2EC] text-[#18231C] w-screen h-screen overflow-hidden animate-fadeIn font-sans">
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/60 z-30 backdrop-blur-2xs"
        />
      )}

      {/* SIDEBAR FINANZAS */}
      <aside
        data-help-anchor="module-sidebar"
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col h-full bg-[#18231C] text-[#F5F2EC] transition-all duration-200 ease-in-out shrink-0 ${
          isMobileSidebarOpen
            ? 'translate-x-0 w-72 max-w-[85vw]'
            : '-translate-x-full md:translate-x-0'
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
              navBgColor="#18231C"
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-display font-bold text-[12px] uppercase tracking-wide text-[#FDB813] leading-tight">
                FINANZAS
              </h2>
              <span className="text-[10px] opacity-80 block leading-tight mt-0.5">
                Tesorería · Cobros · Ctas. Ctes.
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
              COBROS, PAGOS Y TESORERÍA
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
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xs text-xs font-bold transition-colors cursor-pointer text-left ${
                      active
                        ? 'bg-[#0F1712] text-[#FDB813] border border-[#FDB813]/40'
                        : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black tabular-nums shrink-0">
                        {item.badge}
                      </span>
                    ) : null}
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
              {onOpenCosts && (
                <button
                  type="button"
                  onClick={() => onOpenCosts()}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-[#FDB813] shrink-0" />
                  <span>Ir a Costos</span>
                </button>
              )}
              {onOpenAccounting && (
                <button
                  type="button"
                  onClick={onOpenAccounting}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-[#FDB813] shrink-0" />
                  <span>Ir a Contabilidad</span>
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
            className="w-full py-2 px-3 bg-[#0F1712] hover:bg-black text-[#F5F2EC] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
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
              <span>Módulo Finanzas</span>
            </span>
          </div>

          <InternalHeaderActions
            moduleLabel="Finanzas"
            helpModule="finance"
            helpSubTab={activeTab}
            onBackToHub={onClose}
            extraMenuItems={[
              ...(onOpenCosts
                ? [{ label: 'Ir a Costos', onClick: () => onOpenCosts(), icon: <Receipt className="w-3.5 h-3.5 text-[#5C534A]" /> }]
                : []),
              ...(onOpenAccounting
                ? [{ label: 'Ir a Contabilidad', onClick: onOpenAccounting, icon: <BookOpen className="w-3.5 h-3.5 text-[#a85124]" /> }]
                : []),
              ...(onOpenSales
                ? [{ label: 'Ir a Módulo Venta', onClick: onOpenSales, icon: <TrendingUp className="w-3.5 h-3.5 text-emerald-700" /> }]
                : []),
            ]}
            rightSlot={
              theme?.financeCustomButtons && theme.financeCustomButtons.length > 0 ? (
                <CustomActionButtonsBar buttons={theme.financeCustomButtons} size="sm" />
              ) : undefined
            }
          />
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-[1400px] mx-auto space-y-4">
            {toastMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{toastMsg}</span>
              </div>
            )}

            {/* TAB 1: RESUMEN FINANCIERO + ACCESOS DIRECTOS */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-emerald-200 rounded-xl p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                      Total Por Cobrar (Clientes + Tarjetas/MP + Cheques)
                    </div>
                    <div className="text-xl font-black text-emerald-800 mt-1 tabular-nums">
                      {formatArs(totalReceivable)}
                    </div>
                    <div className="text-[11px] text-[#647067] mt-1">
                      Cta. Cte. Clientes {formatArs(clientCCBalance.total)} · Tarj/MP{' '}
                      {formatArs(cardSummary.totalPendingNet)}
                    </div>
                  </div>

                  <div className="bg-white border border-rose-200 rounded-xl p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-rose-700">
                      Total Por Pagar (Proveedores + Cheques Emit.)
                    </div>
                    <div className="text-xl font-black text-rose-800 mt-1 tabular-nums">
                      {formatArs(totalPayable)}
                    </div>
                    <div className="text-[11px] text-rose-700 mt-1 font-semibold">
                      {supplierCC.totals.overdueInvoicesCount} factura(s) vencida(s) (
                      {formatArs(supplierCC.totals.overdueBalance)})
                    </div>
                  </div>

                  <div className="bg-white border border-amber-200 rounded-xl p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
                      Disponibilidad Caja Chica Locales
                    </div>
                    <div className="text-xl font-black text-amber-900 mt-1 tabular-nums">
                      {formatArs(pettyCashTotal)}
                    </div>
                    <div className="text-[11px] text-[#647067] mt-1">
                      {pettyCash.length} movimiento(s) ·{' '}
                      {pettyCashByBranch.filter((b) => b.status === 'below').length > 0 ? (
                        <span className="text-rose-700 font-bold">
                          {pettyCashByBranch.filter((b) => b.status === 'below').length} local(es) bajo piso
                        </span>
                      ) : (
                        'Pisos OK'
                      )}
                    </div>
                  </div>

                  <div className="bg-[#18231C] text-white rounded-xl p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-[#FDB813]">
                      Posición Financiera Neta
                    </div>
                    <div
                      className={`text-xl font-black mt-1 tabular-nums ${
                        netPosition >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {formatArs(netPosition)}
                    </div>
                    <div className="text-[11px] text-white/70 mt-1">
                      A cobrar + Caja Chica − A pagar
                    </div>
                  </div>
                </div>

                {/* PROYECCIÓN DE FLUJO DE CAJA (7 / 15 / 30 / 60 DÍAS) + RADAR DE ALERTAS */}
                <section className="bg-white border border-[#e6e2d8] rounded-xl p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#f0ece3] pb-3.5">
                    <div>
                      <h2 className="text-sm font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-[#a85124]" />
                        <span>Proyección de Flujo de Caja &amp; Radar de Alertas</span>
                      </h2>
                      <p className="text-xs text-[#647067] mt-0.5">
                        Combina Caja Chica actual ({formatArs(cashflowReport.startingCash)}), facturas a pagar, cheques emitidos/recibidos y acreditaciones de Tarjetas/MP.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-[#d6cfc2] bg-[#FAF8F5] p-0.5">
                        {([7, 15, 30, 60] as const).map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => setCfHorizon(days)}
                            className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                              cfHorizon === days
                                ? 'bg-[#18231C] text-[#FDB813]'
                                : 'text-[#556158] hover:text-[#18231C]'
                            }`}
                          >
                            {days} días
                          </button>
                        ))}
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18231C] bg-[#FAF8F5] border border-[#e6e2d8] rounded-lg px-2.5 py-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={cfIncludeClientCC}
                          onChange={(e) => setCfIncludeClientCC(e.target.checked)}
                          className="accent-[#18231C]"
                        />
                        <span>Incluir Cta. Cte. Clientes</span>
                      </label>
                      <button
                        type="button"
                        onClick={handleExportCashflowExcel}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#18231C] hover:bg-black text-white rounded-lg text-xs font-bold cursor-pointer transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-[#FDB813]" />
                        <span>Exportar Cashflow (.xlsx)</span>
                      </button>
                    </div>
                  </div>

                  {/* Radar de alertas ejecutivas */}
                  {cashflowReport.alerts.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {cashflowReport.alerts.map((alert) => {
                        const style =
                          alert.severity === 'critical'
                            ? 'bg-rose-50 border-rose-300 text-rose-900'
                            : alert.severity === 'warning'
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-sky-50 border-sky-200 text-sky-900';
                        return (
                          <div
                            key={alert.id}
                            className={`border rounded-lg p-3 flex items-start gap-2.5 ${style}`}
                          >
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-black">{alert.title}</div>
                              <div className="text-[11px] opacity-90 mt-0.5">{alert.detail}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Mini-tarjetas de ventanas 7 / 15 / 30 días + saldo mínimo proyectado */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {cashflowReport.windows.map((win) => (
                      <div
                        key={win.horizonDays}
                        className={`rounded-lg border p-3 ${
                          win.projectedBalance < 0
                            ? 'bg-rose-50/70 border-rose-200'
                            : 'bg-[#FAF8F5] border-[#e6e2d8]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-[#556158]">
                          <span>Próximos {win.horizonDays} días</span>
                          <span className="text-[#647067]">{win.itemsCount} mov.</span>
                        </div>
                        <div
                          className={`text-lg font-black tabular-nums mt-1 ${
                            win.projectedBalance < 0 ? 'text-rose-700' : 'text-[#18231C]'
                          }`}
                        >
                          {formatArs(win.projectedBalance)}
                        </div>
                        <div className="flex items-center justify-between text-[11px] mt-1 tabular-nums">
                          <span className="text-emerald-700 font-bold">
                            +{formatArs(win.inflows)}
                          </span>
                          <span className="text-rose-700 font-bold">
                            -{formatArs(win.outflows)}
                          </span>
                        </div>
                      </div>
                    ))}
                    <div className="rounded-lg border border-[#e6e2d8] bg-[#FAF8F5] p-3">
                      <div className="text-[10px] font-black uppercase tracking-wider text-[#556158]">
                        Saldo al día {cfHorizon} · Mínimo
                      </div>
                      <div
                        className={`text-lg font-black tabular-nums mt-1 ${
                          cashflowReport.endingCash < 0 ? 'text-rose-700' : 'text-emerald-800'
                        }`}
                      >
                        {formatArs(cashflowReport.endingCash)}
                      </div>
                      <div className="text-[11px] text-[#647067] mt-1 tabular-nums">
                        Piso: {formatArs(cashflowReport.lowestProjectedBalance)}
                        {cashflowReport.lowestBalanceDate
                          ? ` (${cashflowReport.lowestBalanceDate})`
                          : ''}
                      </div>
                    </div>
                  </div>

                  {/* Resumen de vencidos previos a hoy */}
                  {(cashflowReport.overdueOutflows > 0 || cashflowReport.overdueInflows > 0) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200 text-xs">
                      <span className="font-bold text-amber-900">
                        Arrastre vencido previo a hoy ({cashflowReport.overdueCount} comprobante(s)):
                      </span>
                      <div className="flex items-center gap-4 tabular-nums">
                        <span className="text-emerald-800 font-bold">
                          Por cobrar vencido: +{formatArs(cashflowReport.overdueInflows)}
                        </span>
                        <span className="text-rose-800 font-bold">
                          Por pagar vencido: -{formatArs(cashflowReport.overdueOutflows)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Calendario diario proyectado */}
                  <div className="border border-[#e6e2d8] rounded-lg overflow-hidden">
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-[#FAF8F5] border-b border-[#e6e2d8] text-[10px] uppercase tracking-wider text-[#556158] sticky top-0 z-10">
                          <tr>
                            <th className="text-left py-2 px-3">Fecha</th>
                            <th className="text-right py-2 px-3">Ingresos (+)</th>
                            <th className="text-right py-2 px-3">Egresos (-)</th>
                            <th className="text-right py-2 px-3">Neto Día</th>
                            <th className="text-right py-2 px-3">Saldo Acumulado</th>
                            <th className="text-left py-2 px-3">Vencimientos del Día</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#f0ece3]">
                          {cashflowReport.timelineDays.length === 0 ? (
                            <tr>
                              <td
                                colSpan={6}
                                className="py-6 text-center text-[#647067] italic"
                              >
                                No hay vencimientos programados en los próximos {cfHorizon} días.
                              </td>
                            </tr>
                          ) : (
                            cashflowReport.timelineDays.map((day) => {
                              const isNeg = day.runningBalance < 0;
                              const isExpanded = cfExpandedDate === day.date;
                              return (
                                <React.Fragment key={day.date}>
                                  <tr
                                    className={
                                      isNeg
                                        ? 'bg-rose-50/70 hover:bg-rose-50'
                                        : 'hover:bg-[#FAF8F5]'
                                    }
                                  >
                                    <td className="py-2 px-3 font-bold tabular-nums whitespace-nowrap">
                                      {day.date}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums text-emerald-700 font-semibold">
                                      {day.inflows > 0 ? `+${formatArs(day.inflows)}` : '—'}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums text-rose-700 font-semibold">
                                      {day.outflows > 0 ? `-${formatArs(day.outflows)}` : '—'}
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right tabular-nums font-bold ${
                                        day.netDay >= 0 ? 'text-emerald-800' : 'text-rose-800'
                                      }`}
                                    >
                                      {day.netDay >= 0 ? '+' : ''}
                                      {formatArs(day.netDay)}
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right tabular-nums font-black ${
                                        isNeg ? 'text-rose-700' : 'text-[#18231C]'
                                      }`}
                                    >
                                      {formatArs(day.runningBalance)}
                                    </td>
                                    <td className="py-2 px-3">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCfExpandedDate(isExpanded ? null : day.date)
                                        }
                                        className="text-left text-[11px] text-[#556158] hover:text-[#18231C] underline decoration-dotted cursor-pointer"
                                      >
                                        {day.items.length} mov. ·{' '}
                                        {day.items
                                          .slice(0, 2)
                                          .map((it) => it.counterparty)
                                          .join(', ')}
                                        {day.items.length > 2 ? ` +${day.items.length - 2}` : ''}
                                      </button>
                                    </td>
                                  </tr>
                                  {isExpanded && (
                                    <tr className="bg-[#FAF8F5]">
                                      <td colSpan={6} className="px-4 py-2.5">
                                        <div className="space-y-1">
                                          {day.items.map((it) => (
                                            <div
                                              key={it.id}
                                              className="flex items-center justify-between gap-2 text-[11px] bg-white border border-[#e6e2d8] rounded px-2.5 py-1.5"
                                            >
                                              <div className="min-w-0 flex items-center gap-2">
                                                <span
                                                  className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                                                    it.direction === 'inflow'
                                                      ? 'bg-emerald-100 text-emerald-800'
                                                      : 'bg-rose-100 text-rose-800'
                                                  }`}
                                                >
                                                  {it.sourceLabel}
                                                </span>
                                                <span className="font-bold text-[#18231C] truncate">
                                                  {it.counterparty}
                                                </span>
                                                <span className="text-[#647067] truncate">
                                                  {it.reference}
                                                </span>
                                              </div>
                                              <span
                                                className={`font-black tabular-nums shrink-0 ${
                                                  it.direction === 'inflow'
                                                    ? 'text-emerald-700'
                                                    : 'text-rose-700'
                                                }`}
                                              >
                                                {it.direction === 'inflow' ? '+' : '-'}
                                                {formatArs(it.amount)}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </React.Fragment>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>

                {/* Accesos Directos Grandes */}
                <div>
                  <h2 className="text-xs font-black uppercase tracking-wider text-[#556158] mb-3">
                    Accesos Directos de Finanzas
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {allowedFinanceTabs.includes('cc_suppliers') && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('cc_suppliers')}
                        className="text-left bg-white border border-[#e6e2d8] hover:border-[#18231C] rounded-xl p-5 transition-all cursor-pointer group"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-center shrink-0">
                              <Building2 className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="text-sm font-black text-[#18231C]">
                                Cuenta Corriente Proveedores
                              </div>
                              <div className="text-xs text-[#647067] mt-0.5">
                                Deudas agrupadas por proveedor, vencimientos y pagos con Caja Chica o Cheque automático.
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[#647067] group-hover:translate-x-1 transition-transform shrink-0 mt-1" />
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#f0ece3] flex items-center justify-between text-xs">
                          <span className="text-[#647067]">
                            {supplierCC.suppliers.length} proveedor(es) ·{' '}
                            {supplierCC.totals.overdueInvoicesCount} vencida(s)
                          </span>
                          <span className="font-black text-rose-700 tabular-nums">
                            Saldo: {formatArs(supplierCC.totals.totalBalance)}
                          </span>
                        </div>
                      </button>
                    )}

                    {allowedFinanceTabs.includes('cc_clients') && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('cc_clients')}
                        className="text-left bg-white border border-[#e6e2d8] hover:border-[#18231C] rounded-xl p-5 transition-all cursor-pointer group"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0">
                              <Users className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="text-sm font-black text-[#18231C]">
                                Cuenta Corriente Clientes
                              </div>
                              <div className="text-xs text-[#647067] mt-0.5">
                                Saldos pendientes de clientes y empresas, cobros e historial sincronizado con Ventas.
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[#647067] group-hover:translate-x-1 transition-transform shrink-0 mt-1" />
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#f0ece3] flex items-center justify-between text-xs">
                          <span className="text-[#647067]">
                            {clientCCBalance.count} comprobante(s) pendiente(s) de cobro
                          </span>
                          <span className="font-black text-emerald-800 tabular-nums">
                            Por cobrar: {formatArs(clientCCBalance.total)}
                          </span>
                        </div>
                      </button>
                    )}

                    {allowedFinanceTabs.includes('cards_mp') && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('cards_mp')}
                        className="text-left bg-white border border-[#e6e2d8] hover:border-[#18231C] rounded-xl p-5 transition-all cursor-pointer group"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 flex items-center justify-center shrink-0">
                              <CreditCard className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="text-sm font-black text-[#18231C]">
                                Cupones de Tarjetas Bancarias & Mercado Pago
                              </div>
                              <div className="text-xs text-[#647067] mt-0.5">
                                Importación desde cierres de Ventas, aranceles, cuotas, retenciones y acreditaciones.
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[#647067] group-hover:translate-x-1 transition-transform shrink-0 mt-1" />
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#f0ece3] flex items-center justify-between text-xs">
                          <span className="text-[#647067]">
                            {cardSummary.pendingCount} cupón(es) a acreditar · Costo prom.{' '}
                            {cardSummary.avgEffectiveCostPct}%
                          </span>
                          <span className="font-black text-sky-800 tabular-nums">
                            Neto pendiente: {formatArs(cardSummary.totalPendingNet)}
                          </span>
                        </div>
                      </button>
                    )}

                    {allowedFinanceTabs.includes('treasury') && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('treasury')}
                        className="text-left bg-white border border-[#e6e2d8] hover:border-[#18231C] rounded-xl p-5 transition-all cursor-pointer group"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
                              <Landmark className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="text-sm font-black text-[#18231C]">
                                Caja Chica por Local, Retiros & Cheques
                              </div>
                              <div className="text-xs text-[#647067] mt-0.5">
                                Pisos mínimos por sucursal, retiros firmados de efectivo, cheques recibidos y emitidos.
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[#647067] group-hover:translate-x-1 transition-transform shrink-0 mt-1" />
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#f0ece3] flex items-center justify-between text-xs">
                          <span className="text-[#647067]">
                            Cheques a cobrar {formatArs(checksSummary.toCollect)} · Emitidos{' '}
                            {formatArs(checksSummary.toPay)}
                          </span>
                          <span className="font-black text-amber-900 tabular-nums">
                            Caja: {formatArs(pettyCashTotal)}
                          </span>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: CUENTA CORRIENTE PROVEEDORES */}
            {activeTab === 'cc_suppliers' && (
              <SupplierCuentaCorrientePanel
                invoices={invoices}
                onRegisterPayment={(inv) => openPaymentModal(inv)}
                onEditInvoice={(inv) => {
                  if (onOpenCosts) onOpenCosts(inv.id);
                }}
              />
            )}

            {/* TAB 3: CUENTA CORRIENTE CLIENTES */}
            {activeTab === 'cc_clients' && (
              <SalesCuentaCorrienteTab
                cuentaCorriente={clientCC}
                historialCobros={clientHistory}
                batches={salesBatches}
                allRows={allSalesRows}
                userSession={userSession}
              />
            )}

            {/* TAB 4: TARJETAS BANCARIAS & MERCADO PAGO */}
            {activeTab === 'cards_mp' && (
              <CardAndMpSettlementsPanel
                settlements={paymentSettlements}
                rules={gatewayRules}
                salesBatches={salesBatches}
                branches={branchNames}
                operatorName={operatorName}
                userSession={userSession}
              />
            )}

            {/* TAB 5: CAJA CHICA, RETIROS FIRMADOS & CHEQUES */}
            {activeTab === 'treasury' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTreasurySubView('petty_cash')}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                        treasurySubView === 'petty_cash'
                          ? 'bg-[#18231C] text-white'
                          : 'bg-white border border-[#e6e2d8] text-[#556158] hover:bg-[#f5f3ec]'
                      }`}
                    >
                      <Store className="w-3.5 h-3.5" />
                      Caja Chica & Retiros ({pettyCash.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTreasurySubView('checks')}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                        treasurySubView === 'checks'
                          ? 'bg-[#18231C] text-white'
                          : 'bg-white border border-[#e6e2d8] text-[#556158] hover:bg-[#f5f3ec]'
                      }`}
                    >
                      <Landmark className="w-3.5 h-3.5" />
                      Cheques Emitidos y Recibidos ({checks.length})
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {treasurySubView === 'petty_cash' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowFloorModal(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#dcd7cb] text-[#18231C] rounded-lg text-xs font-bold hover:bg-[#f5f3ec] cursor-pointer"
                        >
                          <Settings2 className="w-3.5 h-3.5 text-[#a85124]" />
                          Configurar Pisos Mínimos
                        </button>
                        <button
                          type="button"
                          onClick={handleExportPettyCashExcel}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#dcd7cb] text-[#18231C] rounded-lg text-xs font-bold hover:bg-[#f5f3ec] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Exportar Excel
                        </button>
                      </>
                    )}
                    {treasurySubView === 'checks' && (
                      <button
                        type="button"
                        onClick={handleExportChecksExcel}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#dcd7cb] text-[#18231C] rounded-lg text-xs font-bold hover:bg-[#f5f3ec] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Exportar Excel
                      </button>
                    )}
                  </div>
                </div>

                {treasurySubView === 'petty_cash' && (
                  <div className="space-y-4">
                    {/* Tarjetas de saldo vs piso mínimo y sobrante de redondeo por sucursal */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {pettyCashByBranch.map((b) => (
                        <div
                          key={b.branch}
                          className={`bg-white border rounded-xl p-3.5 flex flex-col justify-between gap-2.5 ${
                            b.status === 'below'
                              ? 'border-rose-300 bg-rose-50/30'
                              : b.status === 'low'
                              ? 'border-amber-300 bg-amber-50/30'
                              : 'border-[#e6e2d8]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10px] font-black uppercase text-[#556158] truncate">
                                {b.branch}
                              </div>
                              <div className="text-lg font-black text-[#18231C] tabular-nums mt-0.5">
                                {formatArs(b.balance)}
                              </div>
                              <div className="text-[10px] text-[#647067]">
                                Piso mínimo: {b.floor > 0 ? formatArs(b.floor) : 'Sin configurar'}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-1 rounded text-[10px] font-black uppercase shrink-0 ${
                                b.status === 'below'
                                  ? 'bg-rose-100 text-rose-800'
                                  : b.status === 'low'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {b.status === 'below'
                                ? 'Bajo Piso'
                                : b.status === 'low'
                                ? 'Cerca Piso'
                                : 'OK'}
                            </span>
                          </div>
                          <div className="pt-2 border-t border-[#ece7dc] flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-[#556158]">
                              Sobrante redondeo:{' '}
                              <strong
                                className={`font-mono ${
                                  b.surplus > 0
                                    ? 'text-emerald-800'
                                    : b.surplus < 0
                                    ? 'text-rose-700'
                                    : 'text-[#18231C]'
                                }`}
                              >
                                {formatArs(b.surplus)}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingSurplusBranch(b)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#dcd7cb] bg-[#FAF8F5] hover:bg-[#ece7dc] text-[#18231C] font-bold rounded cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3 text-[#B9522F]" />
                              <span>Editar sobrante</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Formulario Alta / Edición Caja Chica */}
                    <form
                      onSubmit={handleSavePettyCash}
                      className="bg-white border border-[#e6e2d8] rounded-xl p-4 space-y-2.5 text-xs"
                    >
                      {editingPc && (
                        <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-[11px] font-bold text-amber-900">
                          <span>Editando movimiento de Caja Chica ({editingPc.date})</span>
                          <button
                            type="button"
                            onClick={resetPettyCashForm}
                            className="underline cursor-pointer"
                          >
                            Cancelar edición
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-7 gap-2.5 items-end">
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Fecha
                          </label>
                          <input
                            type="date"
                            value={pcDate}
                            onChange={(e) => setPcDate(e.target.value)}
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Sucursal
                          </label>
                          <select
                            value={pcBranch}
                            onChange={(e) => setPcBranch(e.target.value)}
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg bg-white"
                          >
                            {branchNames.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Tipo
                          </label>
                          <select
                            value={pcType}
                            onChange={(e) => setPcType(e.target.value as 'egreso' | 'ingreso')}
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg bg-white"
                          >
                            <option value="egreso">Egreso (-)</option>
                            <option value="ingreso">Reposición (+)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Categoría
                          </label>
                          <input
                            type="text"
                            value={pcCategory}
                            onChange={(e) => setPcCategory(e.target.value)}
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Concepto *
                          </label>
                          <input
                            type="text"
                            required
                            value={pcConcept}
                            onChange={(e) => setPcConcept(e.target.value)}
                            placeholder="Ej: Compra insumos limpieza / Reposición fondo fijo..."
                            className="w-full px-2.5 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div className="flex gap-1.5">
                          <div className="flex-1">
                            <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                              Monto *
                            </label>
                            <input
                              type="number"
                              required
                              min={1}
                              value={pcAmount}
                              onChange={(e) => setPcAmount(e.target.value)}
                              placeholder="0"
                              className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg font-bold"
                            />
                          </div>
                          <button
                            type="submit"
                            className="px-3 py-2 bg-[#18231C] text-[#FDB813] rounded-lg font-bold hover:bg-black cursor-pointer shrink-0 self-end"
                            title={editingPc ? 'Guardar cambios' : 'Registrar movimiento'}
                          >
                            {editingPc ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </form>

                    {/* Filtros de Caja Chica */}
                    <div className="flex flex-wrap items-center gap-2 bg-white border border-[#e6e2d8] rounded-xl p-3 text-xs">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-[#7c877f] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={pcSearch}
                          onChange={(e) => setPcSearch(e.target.value)}
                          placeholder="Buscar concepto, rubro o responsable..."
                          className="w-full pl-8 pr-3 py-1.5 border border-[#dcd7cb] rounded-lg"
                        />
                      </div>
                      <select
                        value={pcBranchFilter}
                        onChange={(e) => setPcBranchFilter(e.target.value)}
                        className="px-2.5 py-1.5 border border-[#dcd7cb] rounded-lg bg-white"
                      >
                        <option value="todas">Todas las sucursales</option>
                        {branchNames.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Tabla Caja Chica */}
                    <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase text-[#556158]">
                              <th className="py-2.5 px-3">Fecha</th>
                              <th className="py-2.5 px-3">Sucursal</th>
                              <th className="py-2.5 px-3">Concepto / Responsable</th>
                              <th className="py-2.5 px-3 text-right">Monto</th>
                              <th className="py-2.5 px-3 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#efeae0]">
                            {filteredPettyCash.slice(0, 150).map((m) => (
                              <tr key={m.id} className="hover:bg-[#faf9f5]">
                                <td className="py-2.5 px-3 font-bold tabular-nums whitespace-nowrap">
                                  {m.date}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">{m.branch}</td>
                                <td className="py-2.5 px-3">
                                  <div className="font-bold text-[#18231C]">{m.concept}</div>
                                  <div className="text-[10px] text-[#647067]">
                                    {m.category} · {m.responsible}
                                  </div>
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-black tabular-nums whitespace-nowrap ${
                                    m.movementType === 'ingreso'
                                      ? 'text-emerald-700'
                                      : 'text-rose-700'
                                  }`}
                                >
                                  {m.movementType === 'ingreso' ? '+' : '-'}
                                  {formatArs(m.amount)}
                                </td>
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => startEditPettyCash(m)}
                                      className="p-1.5 rounded border border-[#dcd7cb] hover:bg-[#f5f3ec] text-[#556158] cursor-pointer"
                                      title="Editar movimiento"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    {confirmDeletePcId === m.id ? (
                                      <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            await deletePettyCashMovement(m.id);
                                            setConfirmDeletePcId(null);
                                          }}
                                          className="text-[10px] font-black text-rose-700 px-1 cursor-pointer"
                                        >
                                          Sí
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeletePcId(null)}
                                          className="text-[10px] font-bold text-[#647067] px-1 cursor-pointer"
                                        >
                                          No
                                        </button>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeletePcId(m.id)}
                                        className="p-1.5 rounded border border-[#dcd7cb] hover:bg-rose-50 text-rose-600 cursor-pointer"
                                        title="Eliminar"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                            {filteredPettyCash.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-8 text-center text-[#647067]">
                                  No hay movimientos de caja chica para los filtros seleccionados.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Retiros de Efectivo Firmados desde Ventas */}
                    <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowWithdrawals((v) => !v)}
                        className="w-full px-4 py-3 bg-[#faf8f3] border-b border-[#e6e2d8] flex items-center justify-between text-xs font-black text-[#18231C] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Banknote className="w-4 h-4 text-emerald-700" />
                          Retiros de Efectivo Firmados por Sucursal ({cashWithdrawals.length})
                        </span>
                        <span className="text-[11px] font-semibold text-[#647067]">
                          {showWithdrawals ? 'Ocultar' : 'Mostrar'}
                        </span>
                      </button>
                      {showWithdrawals && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase text-[#556158]">
                                <th className="py-2 px-3">Fecha</th>
                                <th className="py-2 px-3">Local</th>
                                <th className="py-2 px-3">Motivo / Entrega</th>
                                <th className="py-2 px-3 text-right">Monto</th>
                                <th className="py-2 px-3 text-center">Estado</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#efeae0]">
                              {cashWithdrawals.slice(0, 60).map((w) => (
                                <tr key={w.id} className="hover:bg-[#faf9f5]">
                                  <td className="py-2 px-3 font-bold tabular-nums whitespace-nowrap">
                                    {w.dateIso}
                                  </td>
                                  <td className="py-2 px-3 whitespace-nowrap">{w.local}</td>
                                  <td className="py-2 px-3">
                                    <div className="font-semibold text-[#18231C]">{w.reason}</div>
                                    <div className="text-[10px] text-[#647067]">
                                      Cargó: {w.createdBy}
                                      {w.deliveredTo ? ` · Entregado a: ${w.deliveredTo}` : ''}
                                      {w.confirmedBy ? ` · Firmado: ${w.confirmedBy}` : ''}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right font-black tabular-nums whitespace-nowrap text-emerald-800">
                                    {formatArs(w.amount)}
                                  </td>
                                  <td className="py-2 px-3 text-center whitespace-nowrap">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                        w.status === 'confirmado'
                                          ? 'bg-emerald-50 text-emerald-800'
                                          : w.status === 'entregado'
                                          ? 'bg-sky-50 text-sky-800'
                                          : w.status === 'anulado'
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-amber-50 text-amber-800'
                                      }`}
                                    >
                                      {w.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                              {cashWithdrawals.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="py-6 text-center text-[#647067]">
                                    No hay retiros de efectivo registrados aún.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {treasurySubView === 'checks' && (
                  <div className="space-y-4">
                    <form
                      onSubmit={handleSaveCheck}
                      className="bg-white border border-[#e6e2d8] rounded-xl p-4 space-y-2.5 text-xs"
                    >
                      {editingChk && (
                        <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-[11px] font-bold text-amber-900">
                          <span>
                            Editando cheque {editingChk.bank} #{editingChk.checkNumber}
                          </span>
                          <button
                            type="button"
                            onClick={resetCheckForm}
                            className="underline cursor-pointer"
                          >
                            Cancelar edición
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 items-end">
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Tipo
                          </label>
                          <select
                            value={chkDirection}
                            onChange={(e) =>
                              setChkDirection(e.target.value as FinancialCheckDirection)
                            }
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg bg-white"
                          >
                            <option value="emitido">Emitido (A pagar)</option>
                            <option value="recibido">Recibido (A cobrar)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Formato
                          </label>
                          <select
                            value={chkMode}
                            onChange={(e) => setChkMode(e.target.value as FinancialCheckMode)}
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg bg-white"
                          >
                            <option value="echeq">E-Cheq</option>
                            <option value="diferido">Diferido</option>
                            <option value="comun">Común</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Banco *
                          </label>
                          <input
                            type="text"
                            required
                            value={chkBank}
                            onChange={(e) => setChkBank(e.target.value)}
                            placeholder="Galicia, Nación..."
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            N° Cheque *
                          </label>
                          <input
                            type="text"
                            required
                            value={chkNumber}
                            onChange={(e) => setChkNumber(e.target.value)}
                            placeholder="00012345"
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Beneficiario / Librador *
                          </label>
                          <input
                            type="text"
                            required
                            value={chkParty}
                            onChange={(e) => setChkParty(e.target.value)}
                            placeholder="Proveedor o Cliente"
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Vencimiento *
                          </label>
                          <input
                            type="date"
                            required
                            value={chkDueDate}
                            onChange={(e) => setChkDueDate(e.target.value)}
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                            Monto *
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            value={chkAmount}
                            onChange={(e) => setChkAmount(e.target.value)}
                            placeholder="0"
                            className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg font-bold"
                          />
                        </div>
                        <button
                          type="submit"
                          className="px-3 py-2 bg-[#18231C] text-[#FDB813] rounded-lg font-bold hover:bg-black cursor-pointer"
                        >
                          {editingChk ? 'Guardar' : '+ Cargar'}
                        </button>
                      </div>
                    </form>

                    {/* Filtros de Cheques */}
                    <div className="flex flex-wrap items-center gap-2 bg-white border border-[#e6e2d8] rounded-xl p-3 text-xs">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-[#7c877f] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={chkSearch}
                          onChange={(e) => setChkSearch(e.target.value)}
                          placeholder="Buscar banco, número o beneficiario..."
                          className="w-full pl-8 pr-3 py-1.5 border border-[#dcd7cb] rounded-lg"
                        />
                      </div>
                      <select
                        value={chkDirFilter}
                        onChange={(e) => setChkDirFilter(e.target.value as any)}
                        className="px-2.5 py-1.5 border border-[#dcd7cb] rounded-lg bg-white"
                      >
                        <option value="all">Emitidos y Recibidos</option>
                        <option value="emitido">Solo Emitidos (A pagar)</option>
                        <option value="recibido">Solo Recibidos (A cobrar)</option>
                      </select>
                    </div>

                    <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase text-[#556158]">
                              <th className="py-2.5 px-3">Dirección</th>
                              <th className="py-2.5 px-3">Banco / N°</th>
                              <th className="py-2.5 px-3">Tercero</th>
                              <th className="py-2.5 px-3">Vencimiento</th>
                              <th className="py-2.5 px-3 text-right">Monto</th>
                              <th className="py-2.5 px-3 text-center">Estado</th>
                              <th className="py-2.5 px-3 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#efeae0]">
                            {filteredChecks.map((c) => (
                              <tr key={c.id} className="hover:bg-[#faf9f5]">
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      c.direction === 'recibido'
                                        ? 'bg-emerald-50 text-emerald-800'
                                        : 'bg-rose-50 text-rose-800'
                                    }`}
                                  >
                                    {c.direction} · {c.checkMode}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 font-bold">
                                  {c.bank} #{c.checkNumber}
                                </td>
                                <td className="py-2.5 px-3">{c.partyName}</td>
                                <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                  {c.dueDate}
                                </td>
                                <td className="py-2.5 px-3 text-right font-black tabular-nums whitespace-nowrap">
                                  {formatArs(c.amount)}
                                </td>
                                <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                  <select
                                    value={c.status}
                                    onChange={(e) =>
                                      saveFinancialCheck({
                                        ...c,
                                        status: e.target.value as FinancialCheckStatus,
                                      })
                                    }
                                    className="px-2 py-1 text-[11px] font-bold border border-[#dcd7cb] rounded bg-white"
                                  >
                                    <option value="en_cartera">En cartera</option>
                                    <option value="depositado">Depositado</option>
                                    <option value="cobrado">Cobrado</option>
                                    <option value="pendiente_debito">Pendiente débito</option>
                                    <option value="debitado">Debitado</option>
                                    <option value="rechazado">Rechazado</option>
                                    <option value="anulado">Anulado</option>
                                  </select>
                                </td>
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => startEditCheck(c)}
                                      className="p-1.5 rounded border border-[#dcd7cb] hover:bg-[#f5f3ec] text-[#556158] cursor-pointer"
                                      title="Editar cheque"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    {confirmDeleteCheckId === c.id ? (
                                      <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            await deleteFinancialCheck(c.id);
                                            setConfirmDeleteCheckId(null);
                                          }}
                                          className="text-[10px] font-black text-rose-700 px-1 cursor-pointer"
                                        >
                                          Sí
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteCheckId(null)}
                                          className="text-[10px] font-bold text-[#647067] px-1 cursor-pointer"
                                        >
                                          No
                                        </button>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteCheckId(c.id)}
                                        className="p-1.5 rounded border border-[#dcd7cb] hover:bg-rose-50 text-rose-600 cursor-pointer"
                                        title="Eliminar"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                            {filteredChecks.length === 0 && (
                              <tr>
                                <td colSpan={7} className="py-8 text-center text-[#647067]">
                                  No hay cheques registrados para estos filtros.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* MODAL PAGO A PROVEEDOR (CON CAJA CHICA Y CHEQUE AUTOMÁTICO) */}
      {payInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#e6e2d8] rounded-xl w-full max-w-md shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-display font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#FDB813]" />
                Registrar Pago a Proveedor
              </div>
              <button
                type="button"
                onClick={() => setPayInvoice(null)}
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSupplierPayment} className="p-5 space-y-3.5 text-xs">
              <div className="bg-[#faf8f3] border border-[#e6e2d8] rounded-lg p-3">
                <div className="font-black text-[#18231C]">{payInvoice.supplierOrEntity}</div>
                <div className="text-[#647067]">
                  {payInvoice.invoiceType} #{payInvoice.invoiceNumber} · Saldo pendiente:{' '}
                  <strong className="text-rose-700">
                    {formatArs(computeInvoiceBalance(payInvoice, todayIso).remainingBalance)}
                  </strong>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Monto a Pagar ($ ARS) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-[#18231C] rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Fecha de Pago *
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                  Medio de Pago
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => {
                    const next = e.target.value as any;
                    setPayMethod(next);
                    setPayDeductPettyCash(next === 'Caja Chica');
                    setPayCreateCheck(next === 'Cheque' || next === 'Echeq');
                  }}
                  className="w-full px-3 py-2 border border-[#dcd7cb] rounded-lg bg-white"
                >
                  <option value="Transferencia">Transferencia</option>
                  <option value="Efectivo">Efectivo</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Echeq">Echeq</option>
                  <option value="Tarjeta">Tarjeta</option>
                  <option value="Caja Chica">Caja Chica</option>
                </select>
              </div>

              {(payMethod === 'Efectivo' || payMethod === 'Caja Chica') && (
                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={payDeductPettyCash}
                    onChange={(e) => setPayDeductPettyCash(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-[11px] text-amber-950 font-semibold">
                    Descontar automáticamente de Caja Chica ({payInvoice.branch}) sin duplicar gasto en Contabilidad
                  </span>
                </label>
              )}

              {(payMethod === 'Cheque' || payMethod === 'Echeq') && (
                <div className="p-3 rounded-lg bg-sky-50/70 border border-sky-200 space-y-2.5">
                  <label className="flex items-center gap-2 font-bold text-sky-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={payCreateCheck}
                      onChange={(e) => setPayCreateCheck(e.target.checked)}
                    />
                    <span>Registrar automáticamente en Cheques Emitidos</span>
                  </label>
                  {payCreateCheck && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={payCheckBank}
                        onChange={(e) => setPayCheckBank(e.target.value)}
                        placeholder="Banco (ej. Galicia)"
                        className="px-2.5 py-1.5 border border-sky-300 rounded bg-white"
                      />
                      <input
                        type="text"
                        required
                        value={payCheckNumber}
                        onChange={(e) => setPayCheckNumber(e.target.value)}
                        placeholder="N° Cheque / E-Cheq"
                        className="px-2.5 py-1.5 border border-sky-300 rounded bg-white"
                      />
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold text-sky-900 mb-0.5">
                          Fecha de Débito / Vencimiento del Cheque
                        </label>
                        <input
                          type="date"
                          value={payCheckDueDate}
                          onChange={(e) => setPayCheckDueDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-sky-300 rounded bg-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                  Referencia / Comprobante
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Ej: Transferencia Galicia CBU..."
                  className="w-full px-3 py-2 border border-[#dcd7cb] rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#efeae0]">
                <button
                  type="button"
                  onClick={() => setPayInvoice(null)}
                  className="px-4 py-2 font-bold text-[#647067] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPaying}
                  className="px-5 py-2 bg-[#18231C] text-[#FDB813] rounded-lg font-bold hover:bg-black cursor-pointer"
                >
                  {isPaying ? 'Registrando...' : 'Confirmar Pago'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CONFIGURAR PISOS MÍNIMOS DE CAJA CHICA */}
      {showFloorModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#e6e2d8] rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between sticky top-0">
              <div className="font-display font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#FDB813]" />
                Pisos Mínimos de Caja Chica por Sucursal
              </div>
              <button
                type="button"
                onClick={() => setShowFloorModal(false)}
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">
              <BranchCashFloorConfigCard
                branches={effectiveBranches}
                updatedBy={operatorName}
                triggerSaveNotice={() => showToast('Pisos mínimos de caja chica actualizados.')}
              />
            </div>
          </div>
        </div>
      )}
      {/* MODAL EDITAR SOBRANTE DE REDONDEO */}
      {editingSurplusBranch && (
        <RoundingSurplusEditModal
          isOpen={true}
          branchDisplayName={editingSurplusBranch.branch}
          floorAmount={editingSurplusBranch.floor}
          currentPettyCashBalance={editingSurplusBranch.balance}
          currentSurplus={editingSurplusBranch.surplus}
          onClose={() => setEditingSurplusBranch(null)}
          onSave={async (targetSurplus, reason) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              staffEmployees.employees,
              'Validá tu contraseña de colaborador para ajustar el sobrante de caja.'
            );
            if (!auth.ok) return { success: false, error: 'Validación cancelada.' };
            const actor = auth.operatorName || operatorName;
            const mov = buildRoundingSurplusAdjustmentMovement({
              branchDisplayName: editingSurplusBranch.branch,
              dateIso: todayIso,
              currentSurplus: editingSurplusBranch.surplus,
              targetSurplus,
              reason,
              actorName: actor,
              floorAmount: editingSurplusBranch.floor,
            });
            if (!mov) return { success: false, error: 'No hubo diferencia para registrar.' };
            const res = await savePettyCashMovement(mov);
            if (res.success) {
              showToast(`Sobrante de ${editingSurplusBranch.branch} actualizado a ${formatArs(targetSurplus)}.`);
            }
            return res;
          }}
        />
      )}
    </div>
  );
};
