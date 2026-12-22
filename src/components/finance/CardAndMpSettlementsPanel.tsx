import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  CRMExpense,
  PaymentGatewayCategory,
  PaymentGatewayFeeRule,
  PaymentSettlementRecord,
  PaymentSettlementStatus,
  SalesBatchRecord,
  UserSession,
} from '../../types';
import {
  buildSuggestedSettlementsFromSalesBatches,
  computeEstimatedSettlementDate,
  computePaymentSettlementMath,
  mergePaymentGatewayRules,
  PAYMENT_GATEWAY_CATEGORY_LABELS,
  SalesClosingPaymentSuggestion,
  summarizePaymentSettlements,
} from '../../utils/paymentSettlementsEngine';
import {
  deletePaymentGatewayRule,
  deletePaymentSettlement,
  saveCRMExpense,
  savePaymentGatewayRule,
  savePaymentSettlement,
} from '../../services/firebase';
import {
  ensureBranchOperatorSession,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';

interface CardAndMpSettlementsPanelProps {
  settlements: PaymentSettlementRecord[];
  rules: PaymentGatewayFeeRule[];
  salesBatches?: SalesBatchRecord[];
  branches: string[];
  operatorName: string;
  userSession?: UserSession;
  initialSubTab?: 'coupons' | 'rules';
}

const formatArs = (n: number) =>
  `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

const STATUS_BADGE: Record<PaymentSettlementStatus, { label: string; cls: string }> = {
  pendiente: { label: 'A Acreditar', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  acreditado: { label: 'Acreditado', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  observado: { label: 'Observado / En reclamo', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  rechazado: { label: 'Rechazado / Contracargo', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export const CardAndMpSettlementsPanel: React.FC<CardAndMpSettlementsPanelProps> = ({
  settlements,
  rules: customRules,
  salesBatches = [],
  branches,
  operatorName,
  userSession,
  initialSubTab = 'coupons',
}) => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const mergedRules = useMemo(() => mergePaymentGatewayRules(customRules), [customRules]);
  const staffEmployees = useIndividualCollaborators();

  const [subTab, setSubTab] = useState<'coupons' | 'rules'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentSettlementStatus>('all');
  const [catFilter, setCatFilter] = useState<'all' | PaymentGatewayCategory>('all');
  const [branchFilter, setBranchFilter] = useState<string>('todas');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);

  // Sync desde Ventas (Dragonfish)
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [selectedSyncKeys, setSelectedSyncKeys] = useState<Record<string, boolean>>({});
  const [syncRuleOverrides, setSyncRuleOverrides] = useState<Record<string, string>>({});
  const [syncBatchFeesToCosts, setSyncBatchFeesToCosts] = useState(true);
  const [isImportingFromSales, setIsImportingFromSales] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const salesSuggestions = useMemo(
    () =>
      buildSuggestedSettlementsFromSalesBatches(salesBatches, settlements, customRules, {
        maxDaysBack: 60,
        todayIso,
      }),
    [salesBatches, settlements, customRules, todayIso]
  );

  // Modal: Cargar / Editar Cupón o Lote
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentSettlementRecord | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string>('');
  const [saleDate, setSaleDate] = useState(todayIso);
  const [expectedDate, setExpectedDate] = useState(todayIso);
  const [branch, setBranch] = useState(branches[0] || 'Pampero Maipú');
  const [category, setCategory] = useState<PaymentGatewayCategory>('tarjeta_credito');
  const [providerName, setProviderName] = useState('Payway / Fiserv');
  const [cardOrBrand, setCardOrBrand] = useState('Visa Crédito');
  const [installments, setInstallments] = useState<number>(1);
  const [batchNumber, setBatchNumber] = useState('');
  const [grossAmount, setGrossAmount] = useState<string>('');
  const [commissionPct, setCommissionPct] = useState<string>('1.8');
  const [ivaOnCommPct, setIvaOnCommPct] = useState<string>('21');
  const [taxRetentionPct, setTaxRetentionPct] = useState<string>('2.5');
  const [destinationAccount, setDestinationAccount] = useState('Cuenta Bancaria Principal');
  const [status, setStatus] = useState<PaymentSettlementStatus>('pendiente');
  const [notes, setNotes] = useState('');
  const [syncFeeToCosts, setSyncFeeToCosts] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Modal: Regla / Arancel por Medio
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<PaymentGatewayFeeRule | null>(null);
  const [rName, setRName] = useState('');
  const [rCategory, setRCategory] = useState<PaymentGatewayCategory>('tarjeta_credito');
  const [rProvider, setRProvider] = useState('Payway / Fiserv');
  const [rInstallments, setRInstallments] = useState<string>('1');
  const [rCommPct, setRCommPct] = useState<string>('1.8');
  const [rIvaPct, setRIvaPct] = useState<string>('21');
  const [rRetPct, setRRetPct] = useState<string>('2.5');
  const [rDays, setRDays] = useState<string>('8');
  const [rBusinessDays, setRBusinessDays] = useState(true);
  const [rAccount, setRAccount] = useState('Cuenta Bancaria Principal');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return settlements.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (catFilter !== 'all' && s.category !== catFilter) return false;
      if (branchFilter !== 'todas' && s.branch !== branchFilter) return false;
      if (!q) return true;
      return (
        (s.cardOrBrand || '').toLowerCase().includes(q) ||
        (s.providerName || '').toLowerCase().includes(q) ||
        (s.batchOrCouponNumber || '').toLowerCase().includes(q) ||
        (s.destinationAccount || '').toLowerCase().includes(q) ||
        (s.notes || '').toLowerCase().includes(q)
      );
    });
  }, [settlements, statusFilter, catFilter, branchFilter, search]);

  const summary = useMemo(
    () => summarizePaymentSettlements(filtered, todayIso),
    [filtered, todayIso]
  );

  const liveMath = useMemo(
    () =>
      computePaymentSettlementMath({
        grossAmount: Number(grossAmount) || 0,
        commissionPct: Number(commissionPct) || 0,
        ivaOnCommissionPct: Number(ivaOnCommPct) || 21,
        taxRetentionPct: Number(taxRetentionPct) || 0,
      }),
    [grossAmount, commissionPct, ivaOnCommPct, taxRetentionPct]
  );

  const applyRuleToForm = (ruleId: string, baseDate = saleDate) => {
    setSelectedRuleId(ruleId);
    const rule = mergedRules.find((r) => r.id === ruleId);
    if (!rule) return;
    setCategory(rule.category);
    setProviderName(rule.providerName);
    setCardOrBrand(rule.name);
    setInstallments(rule.installments || 1);
    setCommissionPct(String(rule.commissionPct));
    setIvaOnCommPct(String(rule.ivaOnCommissionPct ?? 21));
    setTaxRetentionPct(String(rule.taxRetentionPct));
    setDestinationAccount(rule.defaultBankOrAccount || 'Cuenta Bancaria Principal');
    setExpectedDate(
      computeEstimatedSettlementDate(baseDate, rule.settlementDays, rule.businessDaysOnly !== false)
    );
    setStatus(rule.settlementDays === 0 ? 'acreditado' : 'pendiente');
  };

  const openNewModal = (presetCategory?: PaymentGatewayCategory) => {
    setEditing(null);
    setSaleDate(todayIso);
    setBranch(branches[0] || 'Pampero Maipú');
    setBatchNumber('');
    setGrossAmount('');
    setNotes('');
    setSyncFeeToCosts(true);
    const presetRule = presetCategory
      ? mergedRules.find((r) => r.category === presetCategory)
      : mergedRules[0];
    if (presetRule) {
      applyRuleToForm(presetRule.id, todayIso);
    } else {
      setSelectedRuleId('');
      setCategory(presetCategory || 'tarjeta_credito');
      setExpectedDate(todayIso);
    }
    setModalOpen(true);
  };

  const openEditModal = (rec: PaymentSettlementRecord) => {
    setEditing(rec);
    setSelectedRuleId('');
    setSaleDate(rec.saleDate || todayIso);
    setExpectedDate(rec.expectedSettlementDate || todayIso);
    setBranch(rec.branch || branches[0] || 'Pampero Maipú');
    setCategory(rec.category);
    setProviderName(rec.providerName);
    setCardOrBrand(rec.cardOrBrand);
    setInstallments(rec.installments || 1);
    setBatchNumber(rec.batchOrCouponNumber || '');
    setGrossAmount(String(rec.grossAmount || ''));
    setCommissionPct(String(rec.commissionPct ?? 0));
    setIvaOnCommPct('21');
    setTaxRetentionPct(String(rec.taxRetentionPct ?? 0));
    setDestinationAccount(rec.destinationAccount || '');
    setStatus(rec.status);
    setNotes(rec.notes || '');
    setSyncFeeToCosts(Boolean(rec.linkedExpenseId));
    setModalOpen(true);
  };

  const resolveActor = async (reason: string): Promise<string | null> => {
    if (!userSession) return operatorName;
    const auth = await ensureBranchOperatorSession(userSession, staffEmployees.employees, reason);
    if (!auth.ok) return null;
    return auth.operatorName || operatorName;
  };

  const openSyncFromSalesModal = () => {
    const initSelected: Record<string, boolean> = {};
    const initRules: Record<string, string> = {};
    salesSuggestions.forEach((s) => {
      initSelected[s.sourceSalesKey] = true;
      initRules[s.sourceSalesKey] = s.suggestedRuleId;
    });
    setSelectedSyncKeys(initSelected);
    setSyncRuleOverrides(initRules);
    setSyncModalOpen(true);
  };

  const resolveSuggestionWithRule = (s: SalesClosingPaymentSuggestion) => {
    const chosenId = syncRuleOverrides[s.sourceSalesKey] || s.suggestedRuleId;
    const rule = mergedRules.find((r) => r.id === chosenId);
    if (!rule) return s;
    const math = computePaymentSettlementMath({
      grossAmount: s.grossAmount,
      commissionPct: rule.commissionPct,
      ivaOnCommissionPct: rule.ivaOnCommissionPct,
      taxRetentionPct: rule.taxRetentionPct,
    });
    const expectedSettlementDate = computeEstimatedSettlementDate(
      s.saleDate,
      rule.settlementDays,
      rule.businessDaysOnly !== false
    );
    return {
      ...s,
      suggestedRuleId: rule.id,
      suggestedRuleName: rule.name,
      providerName: rule.providerName,
      cardOrBrand: rule.name,
      installments: rule.installments || 1,
      commissionPct: rule.commissionPct,
      ivaOnCommissionPct: rule.ivaOnCommissionPct,
      taxRetentionPct: rule.taxRetentionPct,
      expectedSettlementDate,
      totalFeeCost: math.totalFeeCost,
      netAmount: math.netAmount,
      destinationAccount: rule.defaultBankOrAccount || s.destinationAccount,
      _math: math,
      _settlementDays: rule.settlementDays,
    };
  };

  const handleImportSelectedFromSales = async () => {
    const picked = salesSuggestions.filter((s) => selectedSyncKeys[s.sourceSalesKey]);
    if (picked.length === 0) return;
    const actor = await resolveActor(
      'Validá tu contraseña de colaborador para importar los lotes de Tarjetas y Mercado Pago desde Ventas.'
    );
    if (!actor) return;

    setIsImportingFromSales(true);
    try {
      for (let i = 0; i < picked.length; i += 1) {
        const enriched = resolveSuggestionWithRule(picked[i]) as any;
        const math =
          enriched._math ||
          computePaymentSettlementMath({
            grossAmount: enriched.grossAmount,
            commissionPct: enriched.commissionPct,
            ivaOnCommissionPct: enriched.ivaOnCommissionPct,
            taxRetentionPct: enriched.taxRetentionPct,
          });
        const id = `pst-sales-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`;
        const isImmediate =
          enriched._settlementDays === 0 || enriched.expectedSettlementDate <= todayIso;
        const finalStatus: PaymentSettlementStatus = isImmediate ? 'acreditado' : 'pendiente';
        let linkedExpenseId: string | undefined;

        if (syncBatchFeesToCosts && math.totalFeeCost > 0) {
          linkedExpenseId = `exp-payfee-${id}`;
          const expRecord: CRMExpense = {
            id: linkedExpenseId,
            date: enriched.expectedSettlementDate || enriched.saleDate,
            branch: enriched.branch,
            type: 'Variable',
            category: 'Comisiones bancarias / Tarjetas',
            detail: `Costo cobro ${enriched.cardOrBrand} (Importado Ventas ${enriched.saleDate} · Bruto ${formatArs(enriched.grossAmount)} · ${math.effectiveCostPct}%)`,
            amount: math.totalFeeCost,
            accountCode: '5.2.07',
            costNature: 'indirecto',
            registeredBy: actor,
          };
          await saveCRMExpense(expRecord);
        }

        const payload: PaymentSettlementRecord = {
          id,
          sourceSalesKey: enriched.sourceSalesKey,
          saleDate: enriched.saleDate,
          expectedSettlementDate: enriched.expectedSettlementDate || enriched.saleDate,
          actualSettlementDate: finalStatus === 'acreditado' ? enriched.expectedSettlementDate || todayIso : undefined,
          branch: enriched.branch,
          category: enriched.category,
          providerName: enriched.providerName,
          cardOrBrand: enriched.cardOrBrand,
          installments: enriched.installments || 1,
          batchOrCouponNumber: `VENTAS-${enriched.saleDate.replace(/-/g, '')}`,
          grossAmount: math.grossAmount,
          commissionPct: enriched.commissionPct,
          commissionAmount: math.commissionAmount,
          ivaOnCommissionAmount: math.ivaOnCommissionAmount,
          taxRetentionPct: enriched.taxRetentionPct,
          taxRetentionAmount: math.taxRetentionAmount,
          totalFeeCost: math.totalFeeCost,
          netAmount: math.netAmount,
          status: finalStatus,
          destinationAccount: enriched.destinationAccount,
          linkedExpenseId,
          notes: `Importado automáticamente desde cierre diario de Ventas (${enriched.branch})`,
          createdBy: actor,
        };
        await savePaymentSettlement(payload);
      }
      setSyncModalOpen(false);
      setSyncNotice(`Se importaron ${picked.length} lote(s) de cobros desde Ventas correctamente.`);
      setTimeout(() => setSyncNotice(null), 4500);
    } finally {
      setIsImportingFromSales(false);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const gross = Number(grossAmount) || 0;
    if (!(gross > 0)) return;
    const actor = await resolveActor(
      'Validá tu contraseña de colaborador para guardar este cupón/lote de cobro.'
    );
    if (!actor) return;
    setIsSaving(true);
    try {
      const id = editing?.id || `pst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let linkedExpenseId = editing?.linkedExpenseId;

      if (syncFeeToCosts && liveMath.totalFeeCost > 0 && status !== 'rechazado') {
        linkedExpenseId = linkedExpenseId || `exp-payfee-${id}`;
        const expRecord: CRMExpense = {
          id: linkedExpenseId,
          date: expectedDate || saleDate,
          branch,
          type: 'Variable',
          category: 'Comisiones bancarias / Tarjetas',
          detail: `Costo cobro ${cardOrBrand} (Lote ${batchNumber || 'S/N'} · Bruto ${formatArs(gross)} · ${liveMath.effectiveCostPct}%)`,
          amount: liveMath.totalFeeCost,
          accountCode: '5.2.07',
          costNature: 'indirecto',
          registeredBy: actor,
        };
        await saveCRMExpense(expRecord);
      }

      const payload: PaymentSettlementRecord = {
        id,
        sourceSalesKey: editing?.sourceSalesKey,
        saleDate,
        expectedSettlementDate: expectedDate || saleDate,
        actualSettlementDate:
          status === 'acreditado' ? editing?.actualSettlementDate || todayIso : undefined,
        branch,
        category,
        providerName: providerName.trim() || 'Procesador',
        cardOrBrand: cardOrBrand.trim() || PAYMENT_GATEWAY_CATEGORY_LABELS[category],
        installments: Math.max(1, Number(installments) || 1),
        batchOrCouponNumber: batchNumber.trim() || 'S/N',
        grossAmount: liveMath.grossAmount,
        commissionPct: Number(commissionPct) || 0,
        commissionAmount: liveMath.commissionAmount,
        ivaOnCommissionAmount: liveMath.ivaOnCommissionAmount,
        taxRetentionPct: Number(taxRetentionPct) || 0,
        taxRetentionAmount: liveMath.taxRetentionAmount,
        totalFeeCost: liveMath.totalFeeCost,
        netAmount: liveMath.netAmount,
        status,
        destinationAccount: destinationAccount.trim() || undefined,
        linkedExpenseId,
        notes: notes.trim() || undefined,
        createdBy: editing?.createdBy || actor,
        createdAt: editing?.createdAt,
      };
      await savePaymentSettlement(payload);
      setModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleMarkAccredited = async (rec: PaymentSettlementRecord) => {
    const actor = await resolveActor('Validá tu contraseña para marcar este lote como acreditado.');
    if (!actor) return;
    await savePaymentSettlement({
      ...rec,
      status: 'acreditado',
      actualSettlementDate: todayIso,
    });
  };

  const handleConfirmDeleteCoupon = async (rec: PaymentSettlementRecord) => {
    const actor = await resolveActor('Validá tu contraseña para eliminar este cupón/lote.');
    if (!actor) return;
    await deletePaymentSettlement(rec.id);
    setConfirmDeleteId(null);
  };

  const handleExportExcel = () => {
    const rows = filtered.map((s) => ({
      'Fecha Venta': s.saleDate,
      'Fecha Acreditación Est.': s.expectedSettlementDate,
      'Fecha Acreditación Real': s.actualSettlementDate || '',
      Sucursal: s.branch,
      Tipo: PAYMENT_GATEWAY_CATEGORY_LABELS[s.category],
      Procesador: s.providerName,
      'Medio / Tarjeta': s.cardOrBrand,
      Cuotas: s.installments,
      'Lote / Cupón': s.batchOrCouponNumber,
      'Monto Bruto': s.grossAmount,
      'Arancel %': s.commissionPct,
      'Arancel $': s.commissionAmount,
      'IVA s/ Arancel': s.ivaOnCommissionAmount,
      'Retenciones %': s.taxRetentionPct,
      'Retenciones $': s.taxRetentionAmount,
      'Costo Total Cobro': s.totalFeeCost,
      'Neto a Acreditar': s.netAmount,
      Estado: STATUS_BADGE[s.status].label,
      'Cuenta Destino': s.destinationAccount || '',
      Notas: s.notes || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cupones_Tarjetas_MP');
    XLSX.writeFile(wb, `Pampero_Cupones_Tarjetas_MP_${todayIso}.xlsx`);
  };

  const openRuleEditor = (rule?: PaymentGatewayFeeRule) => {
    setEditingRule(rule || null);
    setRName(rule?.name || '');
    setRCategory(rule?.category || 'tarjeta_credito');
    setRProvider(rule?.providerName || 'Payway / Fiserv');
    setRInstallments(String(rule?.installments || 1));
    setRCommPct(String(rule?.commissionPct ?? 1.8));
    setRIvaPct(String(rule?.ivaOnCommissionPct ?? 21));
    setRRetPct(String(rule?.taxRetentionPct ?? 2.5));
    setRDays(String(rule?.settlementDays ?? 8));
    setRBusinessDays(rule?.businessDaysOnly !== false);
    setRAccount(rule?.defaultBankOrAccount || 'Cuenta Bancaria Principal');
    setRuleModalOpen(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim()) return;
    await savePaymentGatewayRule({
      id: editingRule?.id || `gwr-${Date.now()}`,
      name: rName.trim(),
      category: rCategory,
      providerName: rProvider.trim() || 'Procesador',
      installments: Math.max(1, Number(rInstallments) || 1),
      commissionPct: Math.max(0, Number(rCommPct) || 0),
      ivaOnCommissionPct: Math.max(0, Number(rIvaPct) || 21),
      taxRetentionPct: Math.max(0, Number(rRetPct) || 0),
      settlementDays: Math.max(0, Math.round(Number(rDays) || 0)),
      businessDaysOnly: rBusinessDays,
      defaultBankOrAccount: rAccount.trim() || 'Cuenta Bancaria Principal',
      active: true,
      isSystem: editingRule?.isSystem,
    });
    setRuleModalOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#e6e2d8] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#18231C]">
            <CreditCard className="w-5 h-5 text-[#a85124]" />
            <h3 className="text-base font-black tracking-tight">
              Cupones de Tarjetas Bancarias, Mercado Pago y Costos de Cobro
            </h3>
          </div>
          <p className="text-xs text-[#647067] mt-1 max-w-2xl">
            Registrá tus lotes de tarjetas y cobros de Mercado Pago para controlar cuánto falta acreditarse en banco, cuánto te cuesta cobrar por cada medio (arancel + IVA + retenciones) y enviar ese costo financiero directo a Costos y Contabilidad.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={openSyncFromSalesModal}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer border transition-colors ${
              salesSuggestions.length > 0
                ? 'bg-emerald-700 text-white border-emerald-800 hover:bg-emerald-800'
                : 'bg-[#FAF8F5] text-[#556158] border-[#dcd7cb] hover:bg-[#f0ece3]'
            }`}
            title="Trae automáticamente los totales de Débito, Crédito y Mercado Pago desde los cierres cargados en Módulo Venta"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>
              Traer de Ventas{' '}
              {salesSuggestions.length > 0 ? `(${salesSuggestions.length} pend.)` : '(Al día)'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => openNewModal('tarjeta_credito')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#18231C] text-[#FDB813] rounded-lg text-xs font-bold hover:bg-black cursor-pointer"
          >
            <CreditCard className="w-3.5 h-3.5" />
            + Cupón / Lote Tarjeta
          </button>
          <button
            type="button"
            onClick={() => openNewModal('mercado_pago')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-700 text-white rounded-lg text-xs font-bold hover:bg-sky-800 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" />
            + Cobro Mercado Pago
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{syncNotice}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('coupons')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              subTab === 'coupons'
                ? 'bg-[#18231C] text-white'
                : 'bg-white border border-[#e6e2d8] text-[#556158] hover:bg-[#f5f3ec]'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            Cupones y Acreditaciones ({filtered.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rules')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              subTab === 'rules'
                ? 'bg-[#18231C] text-white'
                : 'bg-white border border-[#e6e2d8] text-[#556158] hover:bg-[#f5f3ec]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Aranceles y Plazos por Medio ({mergedRules.length})
          </button>
        </div>

        {subTab === 'coupons' && (
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#dcd7cb] text-[#18231C] rounded-lg text-xs font-bold hover:bg-[#f5f3ec] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
        )}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
            Neto Pendiente de Acreditar
          </div>
          <div className="text-lg font-black text-amber-900 mt-1 tabular-nums">
            {formatArs(summary.totalPendingNet)}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5 flex items-center gap-1">
            {summary.overduePendingCount > 0 ? (
              <>
                <AlertTriangle className="w-3 h-3 text-rose-600" />
                <span className="text-rose-700 font-bold">
                  {summary.overduePendingCount} atrasado(s)
                </span>
              </>
            ) : (
              <span>{summary.pendingCount} cupón(es) en curso</span>
            )}
          </div>
        </div>

        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
            Neto Ya Acreditado
          </div>
          <div className="text-lg font-black text-emerald-800 mt-1 tabular-nums">
            {formatArs(summary.totalAccreditedNet)}
          </div>
          <div className="text-[11px] text-emerald-700 mt-0.5">
            {summary.accreditedCount} acreditación(es) confirmada(s)
          </div>
        </div>

        <div className="bg-white border border-rose-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-rose-700">
            Costo Total de Cobro (Comis. + Ret.)
          </div>
          <div className="text-lg font-black text-rose-800 mt-1 tabular-nums">
            {formatArs(summary.totalFeeCost)}
          </div>
          <div className="text-[11px] text-rose-700 mt-0.5 font-semibold">
            Promedio real: {summary.avgEffectiveCostPct}% sobre bruto
          </div>
        </div>

        <div className="bg-white border border-[#e6e2d8] rounded-xl p-4">
          <div className="text-[10px] font-black uppercase tracking-wider text-[#556158]">
            Volumen Bruto Registrado
          </div>
          <div className="text-lg font-black text-[#18231C] mt-1 tabular-nums">
            {formatArs(summary.totalGross)}
          </div>
          <div className="text-[11px] text-[#647067] mt-0.5">
            {summary.totalCount} cupón(es) / lotes activos
          </div>
        </div>
      </div>

      {/* Desglose por medio de cobro */}
      {subTab === 'coupons' && summary.byCategory.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {summary.byCategory.map((item) => (
            <div
              key={item.category}
              className="bg-[#FAF8F5] border border-[#e6e2d8] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#18231C] truncate">{item.label}</div>
                <div className="text-[10px] text-[#647067]">
                  {item.count} lote(s) · Bruto {formatArs(item.gross)}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-black text-rose-700 tabular-nums">
                  {item.effectiveCostPct}%
                </div>
                <div className="text-[10px] text-[#647067] tabular-nums">
                  -{formatArs(item.feeCost)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SUB-TAB 1: CUPONES Y ACREDITACIONES */}
      {subTab === 'coupons' && (
        <>
          <div className="bg-white border border-[#e6e2d8] rounded-xl p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-[#7c877f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar tarjeta, procesador, N° lote o cuenta..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#dcd7cb] rounded-lg"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
            >
              <option value="all">Todos los estados</option>
              <option value="pendiente">Pendientes de acreditar</option>
              <option value="acreditado">Acreditados</option>
              <option value="observado">Observados</option>
              <option value="rechazado">Rechazados</option>
            </select>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
            >
              <option value="all">Todos los medios</option>
              {(Object.keys(PAYMENT_GATEWAY_CATEGORY_LABELS) as PaymentGatewayCategory[]).map(
                (k) => (
                  <option key={k} value={k}>
                    {PAYMENT_GATEWAY_CATEGORY_LABELS[k]}
                  </option>
                )
              )}
            </select>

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
          </div>

          <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
            {filtered.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CreditCard className="w-8 h-8 text-[#b0a89e] mx-auto" />
                <div className="text-sm font-bold text-[#18231C]">
                  Todavía no hay cupones ni lotes de tarjetas o Mercado Pago cargados
                </div>
                <p className="text-xs text-[#647067] max-w-md mx-auto">
                  Cargá tu primer cierre de lote o cobro con tarjeta/Mercado Pago para ver automáticamente la fecha estimada de acreditación, comisiones, retenciones y el neto que te entra al banco.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                      <th className="py-3 px-2.5 whitespace-nowrap">Fechas</th>
                      <th className="py-3 px-2.5">Medio / Lote</th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">Bruto</th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">Costo Cobro</th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">Neto Banco</th>
                      <th className="py-3 px-2.5 text-center whitespace-nowrap">Estado</th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efeae0]">
                    {filtered.map((rec) => {
                      const isOverdue =
                        rec.status === 'pendiente' &&
                        rec.expectedSettlementDate &&
                        rec.expectedSettlementDate < todayIso;
                      const effPct =
                        rec.grossAmount > 0
                          ? Math.round((rec.totalFeeCost / rec.grossAmount) * 1000) / 10
                          : 0;
                      const badge = STATUS_BADGE[rec.status] || STATUS_BADGE.pendiente;
                      return (
                        <tr key={rec.id} className="hover:bg-[#faf9f5]">
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <div className="font-bold text-[#18231C] tabular-nums">
                              Op: {rec.saleDate}
                            </div>
                            <div
                              className={`text-[10px] tabular-nums ${
                                isOverdue ? 'text-rose-700 font-bold' : 'text-[#647067]'
                              }`}
                            >
                              Acred: {rec.actualSettlementDate || rec.expectedSettlementDate}
                              {isOverdue ? ' (Atrasado)' : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="font-bold text-[#18231C]">
                              {rec.cardOrBrand}{' '}
                              <span className="font-normal text-[#647067]">
                                · {rec.installments} c. · Lote {rec.batchOrCouponNumber}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#647067]">
                              {rec.providerName} · {rec.branch}
                              {rec.destinationAccount ? ` · ${rec.destinationAccount}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-semibold tabular-nums whitespace-nowrap text-[#18231C]">
                            {formatArs(rec.grossAmount)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                            <div className="font-bold tabular-nums text-rose-700">
                              -{formatArs(rec.totalFeeCost)}
                            </div>
                            <div className="text-[10px] text-[#647067] tabular-nums">
                              {effPct}% (Ar. {rec.commissionPct}% + Ret. {rec.taxRetentionPct}%)
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-black tabular-nums whitespace-nowrap text-emerald-800">
                            {formatArs(rec.netAmount)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}
                            >
                              {rec.status === 'acreditado' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {rec.status === 'pendiente' && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkAccredited(rec)}
                                  className="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-bold hover:bg-emerald-800 cursor-pointer"
                                  title="Marcar acreditado hoy"
                                >
                                  Acreditar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(rec)}
                                className="p-1.5 rounded border border-[#dcd7cb] hover:bg-[#f5f3ec] text-[#556158] cursor-pointer"
                                title="Editar"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeleteId === rec.id ? (
                                <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDeleteCoupon(rec)}
                                    className="text-[10px] font-black text-rose-700 hover:underline px-1 cursor-pointer"
                                  >
                                    Sí
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-[10px] font-bold text-[#647067] px-1 cursor-pointer"
                                  >
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(rec.id)}
                                  className="p-1.5 rounded border border-[#dcd7cb] hover:bg-rose-50 text-rose-600 cursor-pointer"
                                  title="Eliminar"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* SUB-TAB 2: REGLAS Y ARANCELES POR MEDIO */}
      {subTab === 'rules' && (
        <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#e6e2d8] flex items-center justify-between gap-2 bg-[#faf9f5]">
            <div className="text-xs font-bold text-[#18231C]">
              Configurá una sola vez los aranceles, retenciones y días de acreditación de cada tarjeta o plan de Mercado Pago
            </div>
            <button
              type="button"
              onClick={() => openRuleEditor()}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#18231C] text-[#FDB813] rounded-lg text-xs font-bold hover:bg-black cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva Regla
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                  <th className="py-2.5 px-3">Medio / Plan</th>
                  <th className="py-2.5 px-3">Procesador</th>
                  <th className="py-2.5 px-3 text-center">Cuotas</th>
                  <th className="py-2.5 px-3 text-right">Arancel</th>
                  <th className="py-2.5 px-3 text-right">IVA s/ Ar.</th>
                  <th className="py-2.5 px-3 text-right">Retenciones</th>
                  <th className="py-2.5 px-3 text-center">Acreditación</th>
                  <th className="py-2.5 px-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeae0]">
                {mergedRules.map((r) => (
                  <tr key={r.id} className="hover:bg-[#faf9f5]">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-[#18231C]">{r.name}</div>
                      <div className="text-[10px] text-[#647067]">
                        {PAYMENT_GATEWAY_CATEGORY_LABELS[r.category]} · {r.defaultBankOrAccount || 'Banco'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[#556158]">{r.providerName}</td>
                    <td className="py-2.5 px-3 text-center font-bold">{r.installments}</td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums text-rose-700">
                      {r.commissionPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#647067]">
                      {r.ivaOnCommissionPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-amber-800">
                      {r.taxRetentionPct}%
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap text-[#18231C] font-semibold">
                      {r.settlementDays === 0
                        ? 'Inmediato'
                        : `${r.settlementDays} día(s) ${r.businessDaysOnly ? 'háb.' : 'corr.'}`}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openRuleEditor(r)}
                          className="p-1.5 rounded border border-[#dcd7cb] hover:bg-[#f5f3ec] text-[#556158] cursor-pointer"
                          title="Editar regla"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!r.isSystem && (
                          confirmDeleteRuleId === r.id ? (
                            <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  deletePaymentGatewayRule(r.id);
                                  setConfirmDeleteRuleId(null);
                                }}
                                className="text-[10px] font-black text-rose-700 hover:underline px-1 cursor-pointer"
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRuleId(null)}
                                className="text-[10px] font-bold text-[#647067] px-1 cursor-pointer"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRuleId(r.id)}
                              className="p-1.5 rounded border border-[#dcd7cb] hover:bg-rose-50 text-rose-600 cursor-pointer"
                              title="Eliminar regla"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL CARGAR / EDITAR CUPÓN O LOTE */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#e6e2d8] rounded-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-2 font-display font-bold text-sm uppercase tracking-wider">
                <CreditCard className="w-4 h-4 text-[#FDB813]" />
                {editing ? 'Editar Cupón / Lote de Cobro' : 'Cargar Cupón / Lote de Tarjeta o Mercado Pago'}
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCoupon} className="p-5 space-y-4">
              {/* Selector de regla pre-parametrizada */}
              <div className="bg-[#faf8f3] border border-[#e6e2d8] rounded-lg p-3.5">
                <label className="block text-[10px] font-black uppercase tracking-wider text-[#556158] mb-1">
                  Aplicar Regla Pre-Parametrizada (Completa arancel, retenciones y plazo solos)
                </label>
                <select
                  value={selectedRuleId}
                  onChange={(e) => applyRuleToForm(e.target.value, saleDate)}
                  className="w-full px-3 py-2 text-xs font-bold border border-[#dcd7cb] rounded-lg bg-white text-[#18231C]"
                >
                  <option value="">— Elegir medio / plan (o completar manual abajo) —</option>
                  {mergedRules.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} · Arancel {r.commissionPct}% · Ret. {r.taxRetentionPct}% ·{' '}
                      {r.settlementDays === 0 ? 'Inmediato' : `${r.settlementDays}d`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Tipo de Medio *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PaymentGatewayCategory)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    {(Object.keys(PAYMENT_GATEWAY_CATEGORY_LABELS) as PaymentGatewayCategory[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {PAYMENT_GATEWAY_CATEGORY_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Procesador / Entidad *
                  </label>
                  <input
                    type="text"
                    required
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    placeholder="Payway, Mercado Pago, Naranja..."
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Sucursal *
                  </label>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    {branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Tarjeta / Plan *
                  </label>
                  <input
                    type="text"
                    required
                    value={cardOrBrand}
                    onChange={(e) => setCardOrBrand(e.target.value)}
                    placeholder="Ej: Visa Crédito 3 cuotas"
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    N° Lote / Cupón
                  </label>
                  <input
                    type="text"
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    placeholder="Ej: Lote 042 / MP-9812"
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Cuotas
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={36}
                    value={installments}
                    onChange={(e) => setInstallments(Number(e.target.value) || 1)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Monto Bruto ($ ARS) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={grossAmount}
                    onChange={(e) => setGrossAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-2 text-xs font-bold border border-[#18231C] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Arancel / Comis. (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={commissionPct}
                    onChange={(e) => setCommissionPct(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    IVA s/ Arancel (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={ivaOnCommPct}
                    onChange={(e) => setIvaOnCommPct(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Retenciones (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={taxRetentionPct}
                    onChange={(e) => setTaxRetentionPct(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>

              {/* Resumen automático en vivo */}
              <div className="bg-emerald-50/60 border border-emerald-200 rounded-lg p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[10px] font-bold uppercase text-[#647067]">Arancel + IVA</div>
                  <div className="font-bold text-rose-700 tabular-nums">
                    -{formatArs(liveMath.commissionAmount + liveMath.ivaOnCommissionAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-[#647067]">Retenciones</div>
                  <div className="font-bold text-amber-800 tabular-nums">
                    -{formatArs(liveMath.taxRetentionAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-[#647067]">Costo Real Cobro</div>
                  <div className="font-black text-rose-800 tabular-nums">
                    -{formatArs(liveMath.totalFeeCost)} ({liveMath.effectiveCostPct}%)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-emerald-800">Neto a Acreditar</div>
                  <div className="text-sm font-black text-emerald-900 tabular-nums">
                    {formatArs(liveMath.netAmount)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Fecha Operación *
                  </label>
                  <input
                    type="date"
                    required
                    value={saleDate}
                    onChange={(e) => {
                      setSaleDate(e.target.value);
                      if (selectedRuleId) {
                        const r = mergedRules.find((x) => x.id === selectedRuleId);
                        if (r) {
                          setExpectedDate(
                            computeEstimatedSettlementDate(
                              e.target.value,
                              r.settlementDays,
                              r.businessDaysOnly !== false
                            )
                          );
                        }
                      }
                    }}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Fecha Acreditación Est. *
                  </label>
                  <input
                    type="date"
                    required
                    value={expectedDate}
                    onChange={(e) => setExpectedDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Estado
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as PaymentSettlementStatus)}
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    <option value="pendiente">Pendiente de acreditar</option>
                    <option value="acreditado">Ya acreditado</option>
                    <option value="observado">Observado / En reclamo</option>
                    <option value="rechazado">Rechazado / Contracargo</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Cuenta / Banco Destino
                  </label>
                  <input
                    type="text"
                    value={destinationAccount}
                    onChange={(e) => setDestinationAccount(e.target.value)}
                    placeholder="Ej: Banco Galicia, Mercado Pago..."
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Observaciones
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Cierre terminal posnet, liquidación semanal..."
                    className="w-full px-2.5 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#faf8f3] border border-[#e6e2d8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncFeeToCosts}
                  onChange={(e) => setSyncFeeToCosts(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-xs text-[#18231C]">
                  <strong>Imputar automáticamente el costo de cobro ({formatArs(liveMath.totalFeeCost)}) en Costos & Contabilidad</strong>{' '}
                  <span className="text-[#647067]">
                    (cuenta 5.2.07 Comisiones Bancarias y Tarjetas, sin duplicar registros).
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#efeae0]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-[#647067] hover:text-[#18231C] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-[#18231C] text-[#FDB813] rounded-lg text-xs font-bold hover:bg-black disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? 'Guardando...' : editing ? 'Guardar Cambios' : 'Guardar Cupón / Lote'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REGLA DE ARANCELES */}
      {ruleModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#e6e2d8] rounded-xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-display font-bold text-sm uppercase tracking-wider">
                {editingRule ? 'Editar Regla de Cobro' : 'Nueva Regla de Arancel y Plazo'}
              </div>
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRule} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                  Nombre del Medio / Plan *
                </label>
                <input
                  type="text"
                  required
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="Ej: Visa Crédito 3 Cuotas Banco Galicia"
                  className="w-full px-3 py-2 border border-[#dcd7cb] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Categoría
                  </label>
                  <select
                    value={rCategory}
                    onChange={(e) => setRCategory(e.target.value as PaymentGatewayCategory)}
                    className="w-full px-2.5 py-2 border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    {(Object.keys(PAYMENT_GATEWAY_CATEGORY_LABELS) as PaymentGatewayCategory[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {PAYMENT_GATEWAY_CATEGORY_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Procesador
                  </label>
                  <input
                    type="text"
                    value={rProvider}
                    onChange={(e) => setRProvider(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Cuotas
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={rInstallments}
                    onChange={(e) => setRInstallments(e.target.value)}
                    className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Arancel %
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={rCommPct}
                    onChange={(e) => setRCommPct(e.target.value)}
                    className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    IVA s/Ar %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={rIvaPct}
                    onChange={(e) => setRIvaPct(e.target.value)}
                    className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Retenc. %
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={rRetPct}
                    onChange={(e) => setRRetPct(e.target.value)}
                    className="w-full px-2 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Días hasta acreditación (0 = inmediato)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={rDays}
                    onChange={(e) => setRDays(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-[#556158] mb-1">
                    Cuenta destino habitual
                  </label>
                  <input
                    type="text"
                    value={rAccount}
                    onChange={(e) => setRAccount(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#dcd7cb] rounded-lg"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rBusinessDays}
                  onChange={(e) => setRBusinessDays(e.target.checked)}
                />
                <span>Contar solo días hábiles bancarios (saltar sábados y domingos)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#efeae0]">
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="px-4 py-2 font-bold text-[#647067] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#18231C] text-[#FDB813] rounded-lg font-bold hover:bg-black cursor-pointer"
                >
                  Guardar Regla
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL IMPORTAR COBROS DESDE VENTAS (DRAGONFISH) */}
      {syncModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#e6e2d8] rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 font-display font-bold text-sm uppercase tracking-wider">
                <Sparkles className="w-4 h-4 text-[#FDB813]" />
                Sincronizar Cobros de Tarjetas & Mercado Pago desde Ventas (últimos 60 días)
              </div>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
              {salesSuggestions.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
                  <div className="text-sm font-black text-[#18231C]">
                    ¡Todo sincronizado con Módulo Venta!
                  </div>
                  <p className="text-xs text-[#647067] max-w-md mx-auto">
                    Todos los cierres diarios de Débito, Crédito y Mercado Pago de los últimos 60 días ya están registrados en Finanzas (o aún no hay cierres cargados en Ventas con esos medios).
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#faf8f3] border border-[#e6e2d8] rounded-lg p-3">
                    <div>
                      <div className="font-black text-[#18231C]">
                        Detectamos {salesSuggestions.length} cierre(s) pendientes de importar
                      </div>
                      <div className="text-[11px] text-[#647067]">
                        Elegí el plan/arancel correcto en cada fila (ej. Crédito 1 pago vs 3 cuotas) y traé todo en 1 clic sin duplicar nada.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, boolean> = {};
                          salesSuggestions.forEach((s) => (all[s.sourceSalesKey] = true));
                          setSelectedSyncKeys(all);
                        }}
                        className="px-2.5 py-1 bg-white border border-[#dcd7cb] rounded text-[11px] font-bold hover:bg-[#f5f3ec] cursor-pointer"
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedSyncKeys({})}
                        className="px-2.5 py-1 bg-white border border-[#dcd7cb] rounded text-[11px] font-bold hover:bg-[#f5f3ec] cursor-pointer"
                      >
                        Ninguno
                      </button>
                    </div>
                  </div>

                  <div className="border border-[#e6e2d8] rounded-xl overflow-x-auto max-h-80">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase text-[#556158]">
                        <tr>
                          <th className="py-2.5 px-2.5 w-8 text-center"></th>
                          <th className="py-2.5 px-2.5">Fecha / Sucursal</th>
                          <th className="py-2.5 px-2.5">Medio</th>
                          <th className="py-2.5 px-2.5">Plan / Arancel a aplicar</th>
                          <th className="py-2.5 px-2.5 text-right">Bruto Ventas</th>
                          <th className="py-2.5 px-2.5 text-right">Costo Est.</th>
                          <th className="py-2.5 px-2.5 text-right">Neto Banco</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#efeae0]">
                        {salesSuggestions.map((s) => {
                          const checked = Boolean(selectedSyncKeys[s.sourceSalesKey]);
                          const enriched = resolveSuggestionWithRule(s);
                          const sameCatRules = mergedRules.filter((r) => r.category === s.category);
                          const ruleOptions = sameCatRules.length > 0 ? sameCatRules : mergedRules;
                          return (
                            <tr
                              key={s.sourceSalesKey}
                              className={checked ? 'bg-emerald-50/25' : 'opacity-55'}
                            >
                              <td className="py-2 px-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedSyncKeys((prev) => ({
                                      ...prev,
                                      [s.sourceSalesKey]: e.target.checked,
                                    }))
                                  }
                                />
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap">
                                <div className="font-bold text-[#18231C] tabular-nums">
                                  {s.saleDate}
                                </div>
                                <div className="text-[10px] text-[#647067]">{s.branch}</div>
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-semibold">
                                {PAYMENT_GATEWAY_CATEGORY_LABELS[s.category]}
                              </td>
                              <td className="py-2 px-2.5 min-w-[210px]">
                                <select
                                  value={syncRuleOverrides[s.sourceSalesKey] || s.suggestedRuleId}
                                  onChange={(e) =>
                                    setSyncRuleOverrides((prev) => ({
                                      ...prev,
                                      [s.sourceSalesKey]: e.target.value,
                                    }))
                                  }
                                  className="w-full px-2 py-1 text-[11px] font-semibold border border-[#dcd7cb] rounded bg-white"
                                >
                                  {ruleOptions.map((r) => (
                                    <option key={r.id} value={r.id}>
                                      {r.name} ({r.commissionPct}% + Ret.{r.taxRetentionPct}%)
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2 px-2.5 text-right font-bold tabular-nums whitespace-nowrap">
                                {formatArs(enriched.grossAmount)}
                              </td>
                              <td className="py-2 px-2.5 text-right font-bold text-rose-700 tabular-nums whitespace-nowrap">
                                -{formatArs(enriched.totalFeeCost)}
                              </td>
                              <td className="py-2 px-2.5 text-right font-black text-emerald-800 tabular-nums whitespace-nowrap">
                                {formatArs(enriched.netAmount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#18231C]">
                    <input
                      type="checkbox"
                      checked={syncBatchFeesToCosts}
                      onChange={(e) => setSyncBatchFeesToCosts(e.target.checked)}
                    />
                    <span>
                      Imputar automáticamente las comisiones y retenciones en Costos y Contabilidad (cta. 5.2.07)
                    </span>
                  </label>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 bg-[#faf8f3] border-t border-[#e6e2d8] flex items-center justify-between gap-2 shrink-0">
              <div className="text-xs font-bold text-[#556158]">
                Seleccionados:{' '}
                {salesSuggestions.filter((s) => selectedSyncKeys[s.sourceSalesKey]).length} /{' '}
                {salesSuggestions.length}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSyncModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-[#647067] cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={
                    isImportingFromSales ||
                    salesSuggestions.filter((s) => selectedSyncKeys[s.sourceSalesKey]).length === 0
                  }
                  onClick={handleImportSelectedFromSales}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#18231C] text-[#FDB813] rounded-lg text-xs font-bold hover:bg-black disabled:opacity-40 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isImportingFromSales
                    ? 'Importando lotes...'
                    : `Importar ${salesSuggestions.filter((s) => selectedSyncKeys[s.sourceSalesKey]).length} Lote(s)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
