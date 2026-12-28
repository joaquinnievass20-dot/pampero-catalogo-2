import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CRMExpense,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesLiqColaboradorAdvance,
  SalesLiqColaboradorPayment,
  SalesLiqColaboradorProfile,
  UserSession,
} from '../../types';
import {
  saveSalesLiqColaborador,
  deleteSalesLiqColaborador,
  deleteSalesCuentaCorriente,
  saveSalesHistorialCobrosBulk,
  saveSalesBatchesBulk,
  saveCRMExpense,
} from '../../services/firebase';
import {
  DEFAULT_LIQ_COLABORADOR_PROFILE,
  normalizeSalesLocal,
  toSalesDisplayDate,
} from '../../utils/salesHelpers';
import { planSettleCuentaCorrientePayments } from '../../utils/cuentaCorrienteHelpers';
import {
  buildLiqColaboradorPaymentRecord,
  computeMonthlyCarryOverChain,
  extractPaymentCarryOverAmount,
  getNextMonthIso,
} from '../../utils/liqColaboradorCarryOver';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import {
  AlertTriangle,
  ArrowRight,
  BadgeDollarSign,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Coins,
  Download,
  History,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Settings2,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';

interface SalesLiqColaboradorTabProps {
  allRows: SalesGeneralRow[];
  batches?: SalesBatchRecord[];
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  crmExpenses?: CRMExpense[];
  branchNames: string[];
  profiles: SalesLiqColaboradorProfile[];
  userSession: UserSession;
}

const MONTH_ABBR_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function formatMonthLabel(ym: string): string {
  const parts = String(ym || '').split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const mIdx = parseInt(parts[1], 10) - 1;
  if (mIdx < 0 || mIdx > 11) return ym;
  return `${MONTH_ABBR_ES[mIdx]}-${year}`;
}

function extractYearMonth(raw?: string): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  // YYYY-MM or YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or D/M/YYYY
  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}`;
  }
  // MM/YYYY
  const myMatch = str.match(/^(\d{1,2})\/(\d{4})$/);
  if (myMatch) {
    return `${myMatch[2]}-${myMatch[1].padStart(2, '0')}`;
  }
  // ene-2026 / oct-2026 / octubre 2026
  const lower = str.toLowerCase();
  const yrMatch = lower.match(/(\d{4})/);
  if (yrMatch) {
    const mIdx = MONTH_ABBR_ES.findIndex((abbr) => lower.includes(abbr));
    if (mIdx >= 0) {
      return `${yrMatch[1]}-${String(mIdx + 1).padStart(2, '0')}`;
    }
  }
  return '';
}

function mapSalesBranchToCostsBranch(salesLocal: string): string {
  const norm = normalizeSalesLocal(salesLocal);
  if (norm === 'MAIPU') return 'Maipú';
  if (norm === 'CIUDAD') return 'Ciudad';
  if (norm === 'LUJAN DE CUYO') return 'Luján';
  return salesLocal || 'Maipú';
}

function buildMonthList(startMonthIso: string, count: number): string[] {
  const parts = String(startMonthIso || '2026-09').split('-');
  let y = parseInt(parts[0], 10) || 2026;
  let m = parseInt(parts[1], 10) || 9;
  const total = Math.max(1, Math.min(60, Number(count) || 26));
  const out: string[] = [];
  for (let i = 0; i < total; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function fmtArs(val: number, decimals = 0): string {
  const num = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

function fmtUsd(val: number, decimals = 0): string {
  const num = Number.isFinite(val) ? val : 0;
  return (
    'USD ' +
    new Intl.NumberFormat('es-AR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(num)
  );
}

function normalizeMatchText(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function matchesAnyToken(value: string, patternSpec: string): boolean {
  const normVal = normalizeMatchText(value);
  if (!normVal) return false;
  const tokens = String(patternSpec || '')
    .split(/[|,;]/)
    .map((t) => normalizeMatchText(t))
    .filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.some((tok) => normVal === tok || normVal.includes(tok));
}

export const SalesLiqColaboradorTab: React.FC<SalesLiqColaboradorTabProps> = ({
  allRows,
  batches = [],
  cuentaCorriente,
  crmExpenses = [],
  branchNames,
  profiles,
  userSession,
}) => {
  const { employees, activeOperator } = useIndividualCollaborators();

  const availableProfiles = useMemo<SalesLiqColaboradorProfile[]>(() => {
    if (profiles.length > 0) return profiles;
    return [DEFAULT_LIQ_COLABORADOR_PROFILE];
  }, [profiles]);

  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    () => availableProfiles[0]?.id || DEFAULT_LIQ_COLABORADOR_PROFILE.id
  );

  const activeProfile = useMemo<SalesLiqColaboradorProfile>(() => {
    return (
      availableProfiles.find((p) => p.id === selectedProfileId) ||
      availableProfiles[0] ||
      DEFAULT_LIQ_COLABORADOR_PROFILE
    );
  }, [availableProfiles, selectedProfileId]);

  const monthsList = useMemo(
    () => buildMonthList(activeProfile.startMonthIso, activeProfile.monthsCount),
    [activeProfile.startMonthIso, activeProfile.monthsCount]
  );

  const currentYm = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    if (monthsList.includes(currentYm)) return currentYm;
    return monthsList[1] || monthsList[0] || currentYm;
  });

  useEffect(() => {
    if (monthsList.length > 0 && !monthsList.includes(selectedMonth)) {
      if (monthsList.includes(currentYm)) setSelectedMonth(currentYm);
      else setSelectedMonth(monthsList[0]);
    }
  }, [monthsList, selectedMonth, currentYm]);

  // Live Official USD sell rate (DolarApi) + manual override fallback
  const [liveUsdRate, setLiveUsdRate] = useState<number>(activeProfile.usdRateFallback || 1624.52);
  const [usdFetchedAt, setUsdFetchedAt] = useState<string | null>(null);
  const [fetchingUsd, setFetchingUsd] = useState(false);

  const fetchOfficialUsd = async () => {
    setFetchingUsd(true);
    try {
      const res = await fetch('https://dolarapi.com/v1/dolares/oficial');
      if (res.ok) {
        const data = await res.json();
        const venta = Number(data?.venta);
        if (Number.isFinite(venta) && venta > 100) {
          setLiveUsdRate(venta);
          setUsdFetchedAt(
            new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
          );
        }
      }
    } catch {
      // Silencioso: mantiene usdRateFallback
    } finally {
      setFetchingUsd(false);
    }
  };

  useEffect(() => {
    fetchOfficialUsd();
  }, []);

  const batchesRef = useRef<SalesBatchRecord[]>(batches);
  batchesRef.current = batches;

  // UI controls
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [showAllMonthsTable, setShowAllMonthsTable] = useState(false);
  const [includeOtherMonthsCtaCte, setIncludeOtherMonthsCtaCte] = useState(false);
  const [showAllAdvances, setShowAllAdvances] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showNewProfileModal, setShowNewProfileModal] = useState(false);
  const [editingUsdMonth, setEditingUsdMonth] = useState<string | null>(null);
  const [editingUsdDraft, setEditingUsdDraft] = useState<string>('');
  const [editingPrevBal, setEditingPrevBal] = useState(false);
  const [prevBalDraft, setPrevBalDraft] = useState<string>('');
  const [confirmDeleteAdvanceId, setConfirmDeleteAdvanceId] = useState<string | null>(null);
  const [confirmDeletePaymentId, setConfirmDeletePaymentId] = useState<string | null>(null);
  const [confirmDeleteProfile, setConfirmDeleteProfile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Advance form state
  const [advDateIso, setAdvDateIso] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [advMonthIso, setAdvMonthIso] = useState<string>(selectedMonth);
  const [advDetail, setAdvDetail] = useState<string>('');
  const [advAmount, setAdvAmount] = useState<string>('');
  const [syncAdvToCosts, setSyncAdvToCosts] = useState<boolean>(false);

  useEffect(() => {
    setAdvMonthIso(selectedMonth);
  }, [selectedMonth]);

  // Payment registration modal state (replaces registrarPagoGustavo Apps Script)
  const [payDateIso, setPayDateIso] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [payMedio, setPayMedio] = useState<string>('');
  const [settleCtaCteOnPay, setSettleCtaCteOnPay] = useState<boolean>(true);
  const [syncPayToCosts, setSyncPayToCosts] = useState<boolean>(true);

  // Editable config draft
  const [cfgDraft, setCfgDraft] = useState<SalesLiqColaboradorProfile>(activeProfile);
  useEffect(() => {
    setCfgDraft(activeProfile);
  }, [activeProfile]);

  // New profile modal draft
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileBranch, setNewProfileBranch] = useState(branchNames[0] || 'MAIPU');
  const [newProfileSellerMatch, setNewProfileSellerMatch] = useState('');
  const [newProfileCtaCteMatch, setNewProfileCtaCteMatch] = useState('');

  // Monthly labor cost local draft (row 77)
  const currentLaborCost = Number(activeProfile.monthlyLaborCosts?.[selectedMonth] || 0);
  const [laborCostDraft, setLaborCostDraft] = useState<string>(String(currentLaborCost || ''));

  useEffect(() => {
    const val = Number(activeProfile.monthlyLaborCosts?.[selectedMonth] || 0);
    setLaborCostDraft(val > 0 ? String(val) : '');
  }, [activeProfile.monthlyLaborCosts, selectedMonth]);

  useEffect(() => {
    setEditingPrevBal(false);
  }, [activeProfile.id, selectedMonth]);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const persistProfile = async (
    nextProfile: SalesLiqColaboradorProfile,
    successMessage?: string
  ) => {
    setSaving(true);
    try {
      const res = await saveSalesLiqColaborador(nextProfile);
      if (res.success) {
        if (successMessage) notify(successMessage);
      } else {
        notify(`Error al guardar: ${res.error || 'Desconocido'}`);
      }
    } finally {
      setSaving(false);
    }
  };

  // ========================================================
  // SECCIÓN 1: RENTABILIDAD Y AMORTIZACIÓN DE CAPITAL (B6:J18)
  // ========================================================
  const normalizedTargetBranch = useMemo(
    () => normalizeSalesLocal(activeProfile.branch || 'MAIPU'),
    [activeProfile.branch]
  );
  const ivaDivisor = activeProfile.ivaDivisor > 0 ? activeProfile.ivaDivisor : 1.21;

  const salonSalesByMonth = useMemo(() => {
    const map = new Map<string, number>();
    allRows.forEach((r) => {
      if (normalizeSalesLocal(r.local) !== normalizedTargetBranch) return;
      if (r.tipoCliente !== 'Salón') return;
      const ym = extractYearMonth(r.dateIso) || extractYearMonth(r.fecha) || extractYearMonth(r.mesAnio);
      if (!ym) return;
      map.set(ym, (map.get(ym) || 0) + (Number(r.total) || 0));
    });
    return map;
  }, [allRows, normalizedTargetBranch]);

  const scheduleRows = useMemo(() => {
    let runningAmortizacionUsd = 0;
    let prevSaldoUsd = Math.max(0, Number(activeProfile.capitalInicialUsd || 0));

    return monthsList.map((ym) => {
      const ventasBrutas = salonSalesByMonth.get(ym) || 0;
      const ventasNetas = ventasBrutas / ivaDivisor;
      const superoPiso = ventasNetas >= Number(activeProfile.pisoVentasArs || 0);
      const pctAplicable = superoPiso
        ? Number(activeProfile.pctSobrePiso ?? 0.02)
        : Number(activeProfile.pctBajoPiso ?? 0.005);
      const liquidacionArs = ventasNetas * pctAplicable;

      const savedUsd = Number(activeProfile.monthlyUsdRates?.[ym] || 0);
      const usdRate =
        savedUsd > 0 ? savedUsd : liveUsdRate || activeProfile.usdRateFallback || 1624.52;
      const isUsdLocked = savedUsd > 0;

      const capitalInicialPendienteUsd = prevSaldoUsd;
      const amortizacionMesUsd =
        usdRate > 0 ? Math.min(liquidacionArs / usdRate, capitalInicialPendienteUsd) : 0;

      runningAmortizacionUsd += amortizacionMesUsd;
      const saldoRestanteUsd = Math.max(
        0,
        Number(activeProfile.capitalInicialUsd || 0) - runningAmortizacionUsd
      );
      prevSaldoUsd = saldoRestanteUsd;

      return {
        ym,
        label: formatMonthLabel(ym),
        ventasBrutas,
        ventasNetas,
        superoPiso,
        pctAplicable,
        liquidacionArs,
        usdRate,
        isUsdLocked,
        capitalInicialPendienteUsd,
        amortizacionMesUsd,
        saldoRestanteUsd,
      };
    });
  }, [
    monthsList,
    salonSalesByMonth,
    ivaDivisor,
    activeProfile.pisoVentasArs,
    activeProfile.pctSobrePiso,
    activeProfile.pctBajoPiso,
    activeProfile.capitalInicialUsd,
    activeProfile.monthlyUsdRates,
    activeProfile.usdRateFallback,
    liveUsdRate,
  ]);

  const visibleScheduleRows = useMemo(() => {
    if (showAllMonthsTable) return scheduleRows;
    // Muestra hasta el último mes con ventas o mes seleccionado + 4 meses (mínimo 11 meses como la planilla original)
    let lastInterestingIdx = Math.min(10, scheduleRows.length - 1);
    scheduleRows.forEach((row, idx) => {
      if (row.ventasNetas > 0 || row.ym === selectedMonth || row.ym === currentYm) {
        lastInterestingIdx = Math.max(lastInterestingIdx, idx);
      }
    });
    const endIdx = Math.min(scheduleRows.length, lastInterestingIdx + 4);
    return scheduleRows.slice(0, endIdx);
  }, [scheduleRows, showAllMonthsTable, selectedMonth, currentYm]);

  const scheduleTotals = useMemo(() => {
    const totalVentasNetas = scheduleRows.reduce((s, r) => s + r.ventasNetas, 0);
    const totalLiquidacionArs = scheduleRows.reduce((s, r) => s + r.liquidacionArs, 0);
    const totalAmortizadoUsd = scheduleRows.reduce((s, r) => s + r.amortizacionMesUsd, 0);
    const lastRow = scheduleRows[scheduleRows.length - 1];
    const saldoRestanteUsd = lastRow
      ? lastRow.saldoRestanteUsd
      : Number(activeProfile.capitalInicialUsd || 0);
    const pctAmortizado =
      activeProfile.capitalInicialUsd > 0
        ? Math.min(100, (totalAmortizadoUsd / activeProfile.capitalInicialUsd) * 100)
        : 0;
    return {
      totalVentasNetas,
      totalLiquidacionArs,
      totalAmortizadoUsd,
      saldoRestanteUsd,
      pctAmortizado,
    };
  }, [scheduleRows, activeProfile.capitalInicialUsd]);

  const selectedMonthScheduleRow = useMemo(() => {
    return (
      scheduleRows.find((r) => r.ym === selectedMonth) || {
        ym: selectedMonth,
        label: formatMonthLabel(selectedMonth),
        ventasBrutas: 0,
        ventasNetas: 0,
        superoPiso: false,
        pctAplicable: activeProfile.pctBajoPiso,
        liquidacionArs: 0,
        usdRate: liveUsdRate,
        isUsdLocked: false,
        capitalInicialPendienteUsd: scheduleTotals.saldoRestanteUsd,
        amortizacionMesUsd: 0,
        saldoRestanteUsd: scheduleTotals.saldoRestanteUsd,
      }
    );
  }, [scheduleRows, selectedMonth, activeProfile.pctBajoPiso, liveUsdRate, scheduleTotals.saldoRestanteUsd]);

  // ========================================================
  // SECCIÓN 2: COMISIONES POR VENTAS CORPORATIVAS (B21:H37)
  // ========================================================
  const clientPortfolioFromBase = useMemo(() => {
    const map = new Map<string, 'Nueva' | 'Vieja'>();
    allRows.forEach((r) => {
      if (r.tipoCliente !== 'Empresa') return;
      const key = normalizeMatchText(r.cliente);
      if (!key) return;
      if (normalizeMatchText(r.tipoEmpresa) === 'NUEVA') {
        map.set(key, 'Nueva');
      } else if (!map.has(key)) {
        map.set(key, 'Vieja');
      }
    });
    return map;
  }, [allRows]);

  const corporateCommissions = useMemo(() => {
    const grouped = new Map<
      string,
      {
        clientKey: string;
        clientName: string;
        maxPayDateIso: string;
        maxPayDateDisplay: string;
        totalBruto: number;
        invoicesCount: number;
      }
    >();

    allRows.forEach((r) => {
      if (normalizeSalesLocal(r.local) !== normalizedTargetBranch) return;
      if (r.tipoCliente !== 'Empresa') return;
      if (!matchesAnyToken(r.vendedor, activeProfile.sellerMatch)) return;

      const payYm =
        extractYearMonth(r.mesAnioPago) ||
        extractYearMonth(r.paymentDateIso) ||
        extractYearMonth(r.fechaPago);
      if (payYm !== selectedMonth) return;

      const clientName = String(r.cliente || 'Empresa sin nombre').trim();
      const clientKey = normalizeMatchText(clientName);
      const payIso = r.paymentDateIso || r.dateIso || '';
      const existing = grouped.get(clientKey);
      if (!existing) {
        grouped.set(clientKey, {
          clientKey,
          clientName,
          maxPayDateIso: payIso,
          maxPayDateDisplay: r.fechaPago || payIso,
          totalBruto: Number(r.total) || 0,
          invoicesCount: 1,
        });
      } else {
        existing.totalBruto += Number(r.total) || 0;
        existing.invoicesCount += 1;
        if (payIso > existing.maxPayDateIso) {
          existing.maxPayDateIso = payIso;
          existing.maxPayDateDisplay = r.fechaPago || payIso;
        }
      }
    });

    const rows = Array.from(grouped.values()).map((g) => {
      const ventaNetaSinIva = g.totalBruto / ivaDivisor;
      const override = activeProfile.clientPortfolioOverrides?.[g.clientKey];
      const detected = clientPortfolioFromBase.get(g.clientKey) || 'Vieja';
      const tipoCartera: 'Nueva' | 'Vieja' = override || detected;
      const pctComision =
        tipoCartera === 'Nueva'
          ? Number(activeProfile.comisionNuevaPct ?? 0.04)
          : Number(activeProfile.comisionViejaPct ?? 0.01);
      const comisionArs = ventaNetaSinIva * pctComision;
      return {
        ...g,
        ventaNetaSinIva,
        tipoCartera,
        hasOverride: Boolean(override),
        pctComision,
        comisionArs,
      };
    });

    rows.sort((a, b) => b.comisionArs - a.comisionArs);

    const totalVentaNeta = rows.reduce((s, r) => s + r.ventaNetaSinIva, 0);
    const totalComisiones = rows.reduce((s, r) => s + r.comisionArs, 0);

    return { rows, totalVentaNeta, totalComisiones };
  }, [
    allRows,
    normalizedTargetBranch,
    activeProfile.sellerMatch,
    activeProfile.clientPortfolioOverrides,
    activeProfile.comisionNuevaPct,
    activeProfile.comisionViejaPct,
    selectedMonth,
    ivaDivisor,
    clientPortfolioFromBase,
  ]);

  // ========================================================
  // SECCIÓN 3: DESCUENTOS CUENTA CORRIENTE (B40:E52)
  // ========================================================
  const ctaCteAllUnpaidForCollab = useMemo(() => {
    return cuentaCorriente.filter((c) => {
      if (c.fechaPagoIso) return false;
      return matchesAnyToken(c.cliente, activeProfile.ctaCteClientMatch);
    });
  }, [cuentaCorriente, activeProfile.ctaCteClientMatch]);

  const ctaCteRows = useMemo(() => {
    const filtered = includeOtherMonthsCtaCte
      ? ctaCteAllUnpaidForCollab
      : ctaCteAllUnpaidForCollab.filter(
          (c) => (extractYearMonth(c.fechaFacturaIso) || extractYearMonth(c.fechaFactura)) === selectedMonth
        );
    return filtered.sort((a, b) => (a.fechaFacturaIso || '').localeCompare(b.fechaFacturaIso || ''));
  }, [ctaCteAllUnpaidForCollab, includeOtherMonthsCtaCte, selectedMonth]);

  const otherMonthsCtaCteCount = useMemo(() => {
    return ctaCteAllUnpaidForCollab.filter(
      (c) => (extractYearMonth(c.fechaFacturaIso) || extractYearMonth(c.fechaFactura)) !== selectedMonth
    ).length;
  }, [ctaCteAllUnpaidForCollab, selectedMonth]);

  const totalCtaCteDescontar = useMemo(
    () => ctaCteRows.reduce((s, c) => s + (Number(c.montoDeuda) || 0), 0),
    [ctaCteRows]
  );

  // ========================================================
  // SECCIÓN 4: DESCUENTOS ADELANTOS DE LIQUIDACIÓN (B55:E67)
  // ========================================================
  const allAdvances = useMemo(
    () =>
      [...(activeProfile.advances || [])].sort((a, b) =>
        (b.dateIso || '').localeCompare(a.dateIso || '')
      ),
    [activeProfile.advances]
  );

  const monthAdvances = useMemo(
    () => allAdvances.filter((a) => a.monthIso === selectedMonth),
    [allAdvances, selectedMonth]
  );

  const visibleAdvances = showAllAdvances ? allAdvances : monthAdvances;

  const totalAdelantosMes = useMemo(
    () => monthAdvances.reduce((s, a) => s + (Number(a.amount) || 0), 0),
    [monthAdvances]
  );

  // ========================================================
  // SECCIÓN 5: RESUMEN MENSUAL A LIQUIDAR (B70:C79) + SALDO MES ANTERIOR
  // ========================================================
  const paymentsHistory = useMemo(
    () =>
      [...(activeProfile.paymentsHistory || [])].sort((a, b) =>
        (b.paidAtIso || b.registeredAt || '').localeCompare(a.paidAtIso || a.registeredAt || '')
      ),
    [activeProfile.paymentsHistory]
  );

  const existingPaymentForSelectedMonth = useMemo(
    () => paymentsHistory.find((p) => p.periodIso === selectedMonth),
    [paymentsHistory, selectedMonth]
  );

  const scheduleByMonth = useMemo(() => {
    const map = new Map<string, number>();
    scheduleRows.forEach((r) => map.set(r.ym, r.liquidacionArs));
    return map;
  }, [scheduleRows]);

  const corporateCommissionsByMonth = useMemo(() => {
    const byMonthClient = new Map<string, Map<string, number>>();
    allRows.forEach((r) => {
      if (normalizeSalesLocal(r.local) !== normalizedTargetBranch) return;
      if (r.tipoCliente !== 'Empresa') return;
      if (!matchesAnyToken(r.vendedor, activeProfile.sellerMatch)) return;

      const payYm =
        extractYearMonth(r.mesAnioPago) ||
        extractYearMonth(r.paymentDateIso) ||
        extractYearMonth(r.fechaPago);
      if (!payYm) return;

      const clientKey = normalizeMatchText(String(r.cliente || 'Empresa sin nombre').trim());
      let monthMap = byMonthClient.get(payYm);
      if (!monthMap) {
        monthMap = new Map<string, number>();
        byMonthClient.set(payYm, monthMap);
      }
      monthMap.set(clientKey, (monthMap.get(clientKey) || 0) + (Number(r.total) || 0));
    });

    const totals = new Map<string, number>();
    byMonthClient.forEach((clientMap, ym) => {
      let sum = 0;
      clientMap.forEach((totalBruto, clientKey) => {
        const ventaNetaSinIva = totalBruto / ivaDivisor;
        const override = activeProfile.clientPortfolioOverrides?.[clientKey];
        const detected = clientPortfolioFromBase.get(clientKey) || 'Vieja';
        const tipoCartera: 'Nueva' | 'Vieja' = override || detected;
        const pctComision =
          tipoCartera === 'Nueva'
            ? Number(activeProfile.comisionNuevaPct ?? 0.04)
            : Number(activeProfile.comisionViejaPct ?? 0.01);
        sum += ventaNetaSinIva * pctComision;
      });
      totals.set(ym, sum);
    });
    return totals;
  }, [
    allRows,
    normalizedTargetBranch,
    activeProfile.sellerMatch,
    activeProfile.clientPortfolioOverrides,
    activeProfile.comisionNuevaPct,
    activeProfile.comisionViejaPct,
    ivaDivisor,
    clientPortfolioFromBase,
  ]);

  const ctaCteUnpaidByMonth = useMemo(() => {
    const map = new Map<string, number>();
    ctaCteAllUnpaidForCollab.forEach((c) => {
      const ym = extractYearMonth(c.fechaFacturaIso) || extractYearMonth(c.fechaFactura);
      if (!ym) return;
      map.set(ym, (map.get(ym) || 0) + (Number(c.montoDeuda) || 0));
    });
    return map;
  }, [ctaCteAllUnpaidForCollab]);

  const advancesByMonth = useMemo(() => {
    const map = new Map<string, number>();
    allAdvances.forEach((a) => {
      if (!a.monthIso) return;
      map.set(a.monthIso, (map.get(a.monthIso) || 0) + (Number(a.amount) || 0));
    });
    return map;
  }, [allAdvances]);

  const costosLaboralesFromCosts = useMemo(() => {
    const matching = crmExpenses.filter((exp) => {
      if (extractYearMonth(exp.date) !== selectedMonth) return false;
      const expBranchNorm = normalizeSalesLocal(exp.branch || '');
      const branchOk = !expBranchNorm || expBranchNorm === normalizedTargetBranch;
      const catNorm = normalizeMatchText(exp.category || '');
      const detNorm = normalizeMatchText(exp.detail || '');
      const isLaborCat =
        catNorm.includes('SUELDO') ||
        catNorm.includes('CARGA') ||
        catNorm.includes('LABORAL') ||
        catNorm.includes('RRHH') ||
        catNorm.includes('PERSONAL');
      const mentionsCollab =
        matchesAnyToken(detNorm, activeProfile.sellerMatch) ||
        matchesAnyToken(detNorm, activeProfile.collaboratorName);
      // Avoid double counting expenses already created by Liq_Colaborador itself
      if (String(exp.id || '').startsWith('exp-liq-')) return false;
      return branchOk && (mentionsCollab || (isLaborCat && mentionsCollab));
    });
    return {
      items: matching,
      total: matching.reduce((s, e) => s + (Number(e.amount) || 0), 0),
    };
  }, [crmExpenses, selectedMonth, normalizedTargetBranch, activeProfile.sellerMatch, activeProfile.collaboratorName]);

  const rentabilidadMesArs = selectedMonthScheduleRow.liquidacionArs;
  const comisionesMesArs = corporateCommissions.totalComisiones;
  const subtotalALiquidar = rentabilidadMesArs + comisionesMesArs;
  const costosLaboralesMes = Number(activeProfile.monthlyLaborCosts?.[selectedMonth] || 0);

  const carryOverResolution = useMemo(() => {
    return computeMonthlyCarryOverChain({
      monthsList,
      selectedMonth,
      paymentsHistory,
      monthlyPreviousBalanceOverrides: activeProfile.monthlyPreviousBalanceOverrides,
      excludeUnregisteredCtaCteInLiveChain: includeOtherMonthsCtaCte,
      getRawFiguresForMonth: (ym) => {
        const rent = scheduleByMonth.get(ym) || 0;
        const com =
          ym === selectedMonth ? comisionesMesArs : (corporateCommissionsByMonth.get(ym) || 0);
        const ctaCte =
          ym === selectedMonth ? totalCtaCteDescontar : (ctaCteUnpaidByMonth.get(ym) || 0);
        const adelantos =
          ym === selectedMonth ? totalAdelantosMes : (advancesByMonth.get(ym) || 0);
        const costosLab = Number(activeProfile.monthlyLaborCosts?.[ym] || 0);
        return {
          subtotalALiquidar: rent + com,
          ctaCte,
          adelantos,
          costosLaborales: costosLab,
        };
      },
    });
  }, [
    monthsList,
    selectedMonth,
    paymentsHistory,
    activeProfile.monthlyPreviousBalanceOverrides,
    activeProfile.monthlyLaborCosts,
    includeOtherMonthsCtaCte,
    scheduleByMonth,
    comisionesMesArs,
    corporateCommissionsByMonth,
    totalCtaCteDescontar,
    ctaCteUnpaidByMonth,
    totalAdelantosMes,
    advancesByMonth,
  ]);

  const saldoMesAnterior = carryOverResolution.saldoMesAnterior;
  const subtotalADescontar =
    totalCtaCteDescontar + totalAdelantosMes + costosLaboralesMes + saldoMesAnterior;
  const totalNetoATransferir = subtotalALiquidar - subtotalADescontar;
  const carryOverToNextMonth =
    totalNetoATransferir < 0 ? Math.round(Math.abs(totalNetoATransferir)) : 0;
  const nextMonthIso = carryOverResolution.nextPeriodIso || getNextMonthIso(selectedMonth);

  // ========================================================
  // HANDLERS
  // ========================================================
  const handleSaveUsdForMonth = async (ym: string) => {
    const parsed = Number(String(editingUsdDraft).replace(',', '.'));
    const nextRates = { ...(activeProfile.monthlyUsdRates || {}) };
    if (!Number.isFinite(parsed) || parsed <= 0) {
      delete nextRates[ym];
    } else {
      nextRates[ym] = Math.round(parsed * 100) / 100;
    }
    setEditingUsdMonth(null);
    await persistProfile(
      { ...activeProfile, monthlyUsdRates: nextRates },
      parsed > 0
        ? `Cotización USD de ${formatMonthLabel(ym)} fijada en $${parsed.toLocaleString('es-AR')}.`
        : `Cotización USD de ${formatMonthLabel(ym)} restaurada a dólar oficial actual.`
    );
  };

  const handleToggleClientPortfolio = async (clientKey: string, current: 'Nueva' | 'Vieja') => {
    const nextVal: 'Nueva' | 'Vieja' = current === 'Nueva' ? 'Vieja' : 'Nueva';
    const nextOverrides = {
      ...(activeProfile.clientPortfolioOverrides || {}),
      [clientKey]: nextVal,
    };
    await persistProfile(
      { ...activeProfile, clientPortfolioOverrides: nextOverrides },
      `Cartera actualizada a "${nextVal}" (${nextVal === 'Nueva' ? `${Math.round(activeProfile.comisionNuevaPct * 100)}%` : `${Math.round(activeProfile.comisionViejaPct * 100)}%`}).`
    );
  };

  const handleAddAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(String(advAmount).replace(',', '.'));
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      notify('Ingresá un monto válido mayor a $0 para el adelanto.');
      return;
    }
    if (!advDetail.trim()) {
      notify('Ingresá el detalle o medio de pago del adelanto.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu usuario para registrar un adelanto de liquidación.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    const newAdv: SalesLiqColaboradorAdvance = {
      id: `ADV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dateIso: advDateIso || new Date().toISOString().slice(0, 10),
      monthIso: advMonthIso || selectedMonth,
      detail: advDetail.trim(),
      amount: Math.round(amountNum),
      createdBy: actorName,
      createdAt: new Date().toISOString(),
    };

    const nextProfile: SalesLiqColaboradorProfile = {
      ...activeProfile,
      advances: [...(activeProfile.advances || []), newAdv],
    };

    if (syncAdvToCosts) {
      await saveCRMExpense({
        id: `exp-liq-${newAdv.id}`,
        date: newAdv.dateIso,
        branch: mapSalesBranchToCostsBranch(activeProfile.branch),
        type: 'Variable',
        category: 'Sueldos y Cargas',
        amount: newAdv.amount,
        detail: `Adelanto Liq_Colaborador ${activeProfile.collaboratorName} (${formatMonthLabel(newAdv.monthIso)}) · ${newAdv.detail}`,
        registeredBy: actorName,
      });
    }

    setAdvDetail('');
    setAdvAmount('');
    await persistProfile(
      nextProfile,
      `Adelanto de ${fmtArs(newAdv.amount)} imputado a ${formatMonthLabel(newAdv.monthIso)}${syncAdvToCosts ? ' y registrado en Costos' : ''}.`
    );
  };

  const handleDeleteAdvance = async (advId: string) => {
    const nextProfile: SalesLiqColaboradorProfile = {
      ...activeProfile,
      advances: (activeProfile.advances || []).filter((a) => a.id !== advId),
    };
    setConfirmDeleteAdvanceId(null);
    await persistProfile(nextProfile, 'Adelanto eliminado.');
  };

  const handleSaveLaborCost = async () => {
    const parsed = Math.max(0, Number(String(laborCostDraft).replace(',', '.')) || 0);
    const nextLabor = {
      ...(activeProfile.monthlyLaborCosts || {}),
      [selectedMonth]: Math.round(parsed),
    };
    await persistProfile(
      { ...activeProfile, monthlyLaborCosts: nextLabor },
      `Costos Laborales de ${formatMonthLabel(selectedMonth)} guardados (${fmtArs(parsed)}).`
    );
  };

  const handleSavePrevBalanceOverride = async (overrideValue: number | null) => {
    const nextOverrides = { ...(activeProfile.monthlyPreviousBalanceOverrides || {}) };
    if (overrideValue === null) {
      delete nextOverrides[selectedMonth];
    } else {
      nextOverrides[selectedMonth] = Math.max(0, Math.round(overrideValue));
    }
    setEditingPrevBal(false);
    await persistProfile(
      { ...activeProfile, monthlyPreviousBalanceOverrides: nextOverrides },
      overrideValue === null
        ? `Saldo mes anterior de ${formatMonthLabel(selectedMonth)} restaurado a cálculo automático.`
        : `Saldo mes anterior de ${formatMonthLabel(selectedMonth)} ajustado a ${fmtArs(Math.max(0, Math.round(overrideValue)))}.`
    );
  };

  const handleConfirmRegisterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payMedio.trim()) {
      notify('Ingresá el medio de pago o N° de comprobante / referencia de cierre.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu usuario para registrar esta liquidación en el Historial.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    const newPayment: SalesLiqColaboradorPayment = buildLiqColaboradorPaymentRecord({
      id: `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      paidAtIso: payDateIso || new Date().toISOString().slice(0, 10),
      periodIso: selectedMonth,
      periodLabel: formatMonthLabel(selectedMonth),
      subtotalALiquidar,
      descCtaCte: totalCtaCteDescontar,
      descAdelantos: totalAdelantosMes,
      descCostosLaborales: costosLaboralesMes,
      descSaldoAnterior: saldoMesAnterior,
      medioComprobante: payMedio.trim(),
      registeredBy: actorName,
      registeredAt: new Date().toISOString(),
    });

    const nextProfile: SalesLiqColaboradorProfile = {
      ...activeProfile,
      paymentsHistory: [...(activeProfile.paymentsHistory || []), newPayment],
    };

    const syncNotes: string[] = [];

    // 1. Sincronización automática con Cuenta Corriente -> Historial de Cobros + Base_General
    if (settleCtaCteOnPay && ctaCteRows.length > 0) {
      const payIso = newPayment.paidAtIso;
      const liqObs = `Descontado en Liq_Colaborador (${newPayment.periodLabel}) · ${payMedio.trim()}`;
      const toSettleRows: SalesCuentaCorrienteRecord[] = ctaCteRows.map((cc) => ({
        ...cc,
        fechaPagoIso: payIso,
        medioPago: 'EFECTIVO',
        observaciones: [cc.observaciones?.trim(), liqObs].filter(Boolean).join(' · '),
      }));

      const settlePlan = planSettleCuentaCorrientePayments({
        toSettle: toSettleRows,
        batches: batchesRef.current,
        actorName,
      });

      if (settlePlan.batchesToUpdate.length > 0) {
        await saveSalesBatchesBulk(settlePlan.batchesToUpdate);
      }
      if (settlePlan.settledHistory.length > 0) {
        await saveSalesHistorialCobrosBulk(settlePlan.settledHistory);
      }
      for (const ccId of settlePlan.settledCCIds) {
        await deleteSalesCuentaCorriente(ccId);
      }
      syncNotes.push(
        `${settlePlan.settledCCIds.length} fact. de Cta. Cte. liquidadas` +
          (settlePlan.matchedBaseRowsCount > 0
            ? ` (${settlePlan.matchedBaseRowsCount} filas en Base_General)`
            : '')
      );
    }

    // 2. Sincronización automática con Costos y Finanzas (solo si hubo transferencia positiva)
    if (syncPayToCosts && newPayment.netoPagado > 0) {
      await saveCRMExpense({
        id: `exp-liq-${newPayment.id}`,
        date: newPayment.paidAtIso,
        branch: mapSalesBranchToCostsBranch(activeProfile.branch),
        type: 'Variable',
        category: 'Sueldos y Cargas',
        amount: newPayment.netoPagado,
        detail: `Liq_Colaborador ${activeProfile.collaboratorName} (${newPayment.periodLabel}) · ${payMedio.trim()}`,
        registeredBy: actorName,
      });
      syncNotes.push('egreso cargado en Costos');
    }

    setShowPaymentModal(false);
    setPayMedio('');
    const successMsg =
      newPayment.carryOverNextMonth && newPayment.carryOverNextMonth > 0
        ? `Cierre de ${newPayment.periodLabel} registrado: saldo negativo de ${fmtArs(newPayment.carryOverNextMonth)} trasladado a ${formatMonthLabel(newPayment.carryOverTargetPeriodIso || nextMonthIso)} como "Saldo mes anterior"${syncNotes.length > 0 ? ` (${syncNotes.join(' + ')})` : ''}.`
        : `Pago de ${newPayment.periodLabel} por ${fmtArs(newPayment.netoPagado)} registrado${syncNotes.length > 0 ? ` (${syncNotes.join(' + ')})` : ''}.`;
    await persistProfile(nextProfile, successMsg);
  };

  const handleDeletePayment = async (payId: string) => {
    const nextProfile: SalesLiqColaboradorProfile = {
      ...activeProfile,
      paymentsHistory: (activeProfile.paymentsHistory || []).filter((p) => p.id !== payId),
    };
    setConfirmDeletePaymentId(null);
    await persistProfile(nextProfile, 'Registro de pago eliminado del Historial.');
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistProfile(
      {
        ...cfgDraft,
        branch: normalizeSalesLocal(cfgDraft.branch || 'MAIPU'),
        pisoVentasArs: Math.max(0, Number(cfgDraft.pisoVentasArs) || 0),
        pctSobrePiso: Math.max(0, Number(cfgDraft.pctSobrePiso) || 0),
        pctBajoPiso: Math.max(0, Number(cfgDraft.pctBajoPiso) || 0),
        capitalInicialUsd: Math.max(0, Number(cfgDraft.capitalInicialUsd) || 0),
        comisionNuevaPct: Math.max(0, Number(cfgDraft.comisionNuevaPct) || 0),
        comisionViejaPct: Math.max(0, Number(cfgDraft.comisionViejaPct) || 0),
        ivaDivisor: Math.max(1, Number(cfgDraft.ivaDivisor) || 1.21),
        monthsCount: Math.max(1, Math.min(60, Number(cfgDraft.monthsCount) || 26)),
        usdRateFallback: Math.max(1, Number(cfgDraft.usdRateFallback) || 1624.52),
      },
      'Parámetros de liquidación guardados.'
    );
    setShowConfigPanel(false);
  };

  const handleCreateNewProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) {
      notify('Ingresá el nombre del colaborador.');
      return;
    }
    const id = `LIQ-${Date.now()}`;
    const created: SalesLiqColaboradorProfile = {
      ...DEFAULT_LIQ_COLABORADOR_PROFILE,
      id,
      collaboratorName: newProfileName.trim(),
      branch: normalizeSalesLocal(newProfileBranch || 'MAIPU'),
      sellerMatch: (newProfileSellerMatch || newProfileName.split(' ')[0] || '').trim().toUpperCase(),
      ctaCteClientMatch: (newProfileCtaCteMatch || newProfileName).trim().toUpperCase(),
      periodTitle: `${formatMonthLabel(currentYm)} en adelante`,
      startMonthIso: currentYm,
      monthsCount: 24,
      monthlyUsdRates: {},
      monthlyLaborCosts: {},
      clientPortfolioOverrides: {},
      advances: [],
      paymentsHistory: [],
    };
    await persistProfile(created, `Planilla creada para ${created.collaboratorName}.`);
    setSelectedProfileId(id);
    setShowNewProfileModal(false);
    setNewProfileName('');
    setNewProfileSellerMatch('');
    setNewProfileCtaCteMatch('');
  };

  const handleDeleteCurrentProfile = async () => {
    if (availableProfiles.length <= 1) {
      notify('Debe quedar al menos una planilla de liquidación activa.');
      setConfirmDeleteProfile(false);
      return;
    }
    const res = await deleteSalesLiqColaborador(activeProfile.id);
    setConfirmDeleteProfile(false);
    if (res.success) {
      const remaining = availableProfiles.filter((p) => p.id !== activeProfile.id);
      if (remaining[0]) setSelectedProfileId(remaining[0].id);
      notify(`Planilla de ${activeProfile.collaboratorName} eliminada.`);
    }
  };

  const handleExportCsv = () => {
    const lines: string[] = [
      `LIQUIDACION DE COMISIONES Y RENTABILIDAD - ${activeProfile.collaboratorName} (${activeProfile.branch})`,
      `Periodo liquidado;${formatMonthLabel(selectedMonth)}`,
      '',
      '1. RENTABILIDAD Y AMORTIZACION DE CAPITAL',
      'Mes;Ventas Netas s/IVA;Supero Piso;% Aplicable;Liquidacion ARS;Cotizacion USD;Capital Pendiente USD;Amortizacion USD;Saldo Restante USD',
      ...scheduleRows.map((r) =>
        [
          r.label,
          Math.round(r.ventasNetas),
          r.superoPiso ? 'SI' : 'NO',
          `${(r.pctAplicable * 100).toFixed(1)}%`,
          Math.round(r.liquidacionArs),
          r.usdRate.toFixed(2),
          r.capitalInicialPendienteUsd.toFixed(2),
          r.amortizacionMesUsd.toFixed(2),
          r.saldoRestanteUsd.toFixed(2),
        ].join(';')
      ),
      '',
      `2. COMISIONES CORPORATIVAS (${formatMonthLabel(selectedMonth)})`,
      'Fecha Cobro;Empresa;Venta Neta s/IVA;Cartera;% Comision;Comision ARS',
      ...corporateCommissions.rows.map((c) =>
        [
          c.maxPayDateDisplay,
          `"${c.clientName.replace(/"/g, '""')}"`,
          Math.round(c.ventaNetaSinIva),
          c.tipoCartera,
          `${(c.pctComision * 100).toFixed(1)}%`,
          Math.round(c.comisionArs),
        ].join(';')
      ),
      '',
      `5. RESUMEN MENSUAL (${formatMonthLabel(selectedMonth)})`,
      `Rentabilidad Comercial;${Math.round(rentabilidadMesArs)}`,
      `Comisiones Externas;${Math.round(comisionesMesArs)}`,
      `Subtotal a Liquidar;${Math.round(subtotalALiquidar)}`,
      `Facturas Cuenta Corriente;${Math.round(totalCtaCteDescontar)}`,
      `Adelantos del Mes;${Math.round(totalAdelantosMes)}`,
      `Costos Laborales;${Math.round(costosLaboralesMes)}`,
      `Saldo Mes Anterior (${formatMonthLabel(carryOverResolution.fromPeriodIso)});${Math.round(saldoMesAnterior)}`,
      `Subtotal a Descontar;${Math.round(subtotalADescontar)}`,
      `TOTAL NETO A TRANSFERIR;${Math.round(totalNetoATransferir)}`,
      ...(carryOverToNextMonth > 0
        ? [`Saldo Negativo a Mes Siguiente (${formatMonthLabel(nextMonthIso)});${carryOverToNextMonth}`]
        : []),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Liq_${activeProfile.collaboratorName.replace(/\s+/g, '_')}_${selectedMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const totalPaymentsHistoryNeto = useMemo(
    () => paymentsHistory.reduce((s, p) => s + Math.max(0, Number(p.netoPagado) || 0), 0),
    [paymentsHistory]
  );

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body * { visibility: hidden !important; }
          #pampero-liq-print-sheet, #pampero-liq-print-sheet * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #pampero-liq-print-sheet {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            background: #FFFFFF !important;
            padding: 0 !important;
          }
        }
      `}</style>

      {toastMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-400 text-emerald-900 rounded-xs text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            {toastMsg}
          </span>
          <button type="button" onClick={() => setToastMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TOP CONTROL BAR */}
      <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 bg-[#18231C] text-[#FDB813] text-[10px] font-black uppercase tracking-wider rounded-xs">
                Planilla Privada · Administración
              </span>
              <span className="text-[11px] font-bold text-[#6F6860] uppercase tracking-wider">
                Sucursal: {activeProfile.branch} · {activeProfile.periodTitle || `${formatMonthLabel(monthsList[0])} – ${formatMonthLabel(monthsList[monthsList.length - 1])}`}
              </span>
            </div>
            <h2 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider text-[#18231C] mt-1">
              Liquidación de Comisiones y Rentabilidad — {activeProfile.collaboratorName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableProfiles.length > 1 && (
              <select
                value={activeProfile.id}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
              >
                {availableProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.collaboratorName} ({p.branch})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowNewProfileModal(true)}
              className="px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-neutral-200 border border-[#DCD4C9] text-[#18231C] rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
              title="Agregar otro colaborador con esquema de liquidación"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nuevo Perfil</span>
            </button>

            <button
              type="button"
              onClick={() => setShowConfigPanel((v) => !v)}
              className={`px-2.5 py-1.5 border rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer ${
                showConfigPanel
                  ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                  : 'bg-[#FAF8F5] hover:bg-neutral-200 border-[#DCD4C9] text-[#18231C]'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              Parámetros
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-neutral-200 border border-[#DCD4C9] text-[#18231C] rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Recibo
            </button>
          </div>
        </div>

        {/* Period Selector + Live Official Dollar + Key Rules Strip */}
        <div className="pt-3 border-t border-[#DCD4C9] grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-4 flex items-center gap-2.5 bg-amber-50/80 border border-amber-300 rounded-xs p-2.5">
            <Calendar className="w-4 h-4 text-[#B9522F] shrink-0" />
            <div className="flex-1 min-w-0">
              <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                Mes a Liquidar (Celda M8)
              </label>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full mt-0.5 px-2 py-1 bg-white border border-amber-400 rounded-xs text-xs font-black uppercase text-[#18231C] cursor-pointer"
              >
                {monthsList.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLabel(ym).toUpperCase()} ({ym})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="md:col-span-4 flex items-center justify-between gap-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-2.5">
            <div>
              <span className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                Dólar Oficial Venta (L3)
              </span>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="font-mono font-black text-base text-[#18231C] tabular-nums">
                  {fmtArs(liveUsdRate, 2)}
                </span>
                <span className="text-[10px] text-[#6F6860]">
                  {usdFetchedAt ? `Act. ${usdFetchedAt}` : 'Base guardada'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchOfficialUsd}
              disabled={fetchingUsd}
              className="p-2 bg-white hover:bg-neutral-100 border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer disabled:opacity-50"
              title="Actualizar Dólar Oficial (DolarApi)"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${fetchingUsd ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="md:col-span-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs p-2.5 text-[11px] space-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-[#6F6860] font-semibold">Piso Ventas (s/IVA):</span>
              <span className="font-mono font-black text-[#18231C] tabular-nums">
                {fmtArs(activeProfile.pisoVentasArs)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6F6860] font-semibold">Escala Rentabilidad:</span>
              <span className="font-mono font-bold text-[#18231C]">
                &ge;Piso {(activeProfile.pctSobrePiso * 100).toFixed(1)}% · &lt;Piso{' '}
                {(activeProfile.pctBajoPiso * 100).toFixed(1)}%
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6F6860] font-semibold">Comisiones Empresas:</span>
              <span className="font-mono font-bold text-[#18231C]">
                Nueva {(activeProfile.comisionNuevaPct * 100).toFixed(1)}% · Vieja{' '}
                {(activeProfile.comisionViejaPct * 100).toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        {/* Collapsible Parameters Editor */}
        {showConfigPanel && (
          <form
            onSubmit={handleSaveConfig}
            className="pt-3 border-t border-[#DCD4C9] bg-[#FAF8F5] p-3.5 rounded-xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                Configuración de Parámetros y Filtros ({cfgDraft.collaboratorName})
              </span>
              {availableProfiles.length > 1 && (
                confirmDeleteProfile ? (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleDeleteCurrentProfile}
                      className="px-2 py-1 bg-red-600 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                    >
                      Confirmar Eliminar Perfil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteProfile(false)}
                      className="px-2 py-1 bg-neutral-200 text-[#18231C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteProfile(true)}
                    className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    Eliminar este perfil
                  </button>
                )
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Nombre Colaborador
                </label>
                <input
                  type="text"
                  value={cfgDraft.collaboratorName}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, collaboratorName: e.target.value }))}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Sucursal (Base_General)
                </label>
                <select
                  value={normalizeSalesLocal(cfgDraft.branch)}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, branch: e.target.value }))}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-bold"
                >
                  {branchNames.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Match Vendedor Empresas (separar con |)
                </label>
                <input
                  type="text"
                  value={cfgDraft.sellerMatch}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, sellerMatch: e.target.value }))}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Match Cliente Cta. Cte. (separar con |)
                </label>
                <input
                  type="text"
                  value={cfgDraft.ctaCteClientMatch}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, ctaCteClientMatch: e.target.value }))}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Piso Ventas Vigente (ARS s/IVA)
                </label>
                <input
                  type="number"
                  value={cfgDraft.pisoVentasArs}
                  onChange={(e) =>
                    setCfgDraft((p) => ({ ...p, pisoVentasArs: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Capital Inicial (USD)
                </label>
                <input
                  type="number"
                  value={cfgDraft.capitalInicialUsd}
                  onChange={(e) =>
                    setCfgDraft((p) => ({ ...p, capitalInicialUsd: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  % Rentab. (&ge;Piso / &lt;Piso)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    value={Number((cfgDraft.pctSobrePiso * 100).toFixed(2))}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, pctSobrePiso: Number(e.target.value) / 100 }))
                    }
                    className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-right"
                    title="% cuando supera el piso"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={Number((cfgDraft.pctBajoPiso * 100).toFixed(2))}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, pctBajoPiso: Number(e.target.value) / 100 }))
                    }
                    className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-right"
                    title="% debajo del piso"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  % Comis. Empresas (Nueva / Vieja)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    value={Number((cfgDraft.comisionNuevaPct * 100).toFixed(2))}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, comisionNuevaPct: Number(e.target.value) / 100 }))
                    }
                    className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-right"
                    title="% Cartera Nueva"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={Number((cfgDraft.comisionViejaPct * 100).toFixed(2))}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, comisionViejaPct: Number(e.target.value) / 100 }))
                    }
                    className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-right"
                    title="% Cartera Vieja"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Mes Inicio (YYYY-MM)
                </label>
                <input
                  type="month"
                  value={cfgDraft.startMonthIso}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, startMonthIso: e.target.value }))}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Cantidad de Meses
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={cfgDraft.monthsCount}
                  onChange={(e) =>
                    setCfgDraft((p) => ({ ...p, monthsCount: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Dólar Respaldo (si offline)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={cfgDraft.usdRateFallback}
                  onChange={(e) =>
                    setCfgDraft((p) => ({ ...p, usdRateFallback: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>
              <div className="flex items-end justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowConfigPanel(false)}
                  className="px-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold uppercase cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  Guardar
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
            Ventas Netas Salón ({formatMonthLabel(selectedMonth)})
          </span>
          <div className="font-mono font-black text-xl text-[#18231C] tabular-nums">
            {fmtArs(selectedMonthScheduleRow.ventasNetas)}
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span
              className={`px-1.5 py-0.5 rounded-xs font-black uppercase text-[10px] border ${
                selectedMonthScheduleRow.superoPiso
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-red-50 text-red-700 border-red-200'
              }`}
            >
              {selectedMonthScheduleRow.superoPiso ? 'Superó Piso · SÍ' : 'Bajo Piso · NO'}
            </span>
            <span className="font-mono font-bold text-[#6F6860]">
              {(selectedMonthScheduleRow.pctAplicable * 100).toFixed(1)}% aplic.
            </span>
          </div>
        </div>

        <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
              Saldo Capital Restante
            </span>
            <span className="text-[10px] font-mono font-bold text-emerald-700">
              {scheduleTotals.pctAmortizado.toFixed(1)}% amort.
            </span>
          </div>
          <div className="font-mono font-black text-xl text-[#18231C] tabular-nums">
            {fmtUsd(scheduleTotals.saldoRestanteUsd, 0)}
          </div>
          <div className="w-full h-1.5 bg-[#ECE5DC] rounded-xs overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all"
              style={{ width: `${scheduleTotals.pctAmortizado}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-[#6F6860] block">
            Amortizado: {fmtUsd(scheduleTotals.totalAmortizadoUsd, 0)} /{' '}
            {fmtUsd(activeProfile.capitalInicialUsd, 0)}
          </span>
        </div>

        <div className="bg-white border border-[#DCD4C9] rounded-xs p-4 space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
            Subtotal Bruto ({formatMonthLabel(selectedMonth)})
          </span>
          <div className="font-mono font-black text-xl text-[#18231C] tabular-nums">
            {fmtArs(subtotalALiquidar)}
          </div>
          <div className="text-[11px] text-[#6F6860] flex items-center justify-between font-mono">
            <span>Rent: {fmtArs(rentabilidadMesArs)}</span>
            <span>Com: {fmtArs(comisionesMesArs)}</span>
          </div>
        </div>

        <div className="bg-[#18231C] text-[#F5F2EC] border border-[#18231C] rounded-xs p-4 space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813] block">
            Total Neto a Transferir ({formatMonthLabel(selectedMonth)})
          </span>
          <div
            className={`font-mono font-black text-2xl tabular-nums ${
              totalNetoATransferir < 0 ? 'text-red-400' : 'text-white'
            }`}
          >
            {fmtArs(totalNetoATransferir)}
          </div>
          <div className="text-[11px] text-[#DCD4C9] flex flex-wrap items-center justify-between gap-1">
            <span>
              {totalNetoATransferir < 0
                ? `Pasa a ${formatMonthLabel(nextMonthIso)}: -${fmtArs(carryOverToNextMonth)}`
                : `Descuentos: -${fmtArs(subtotalADescontar)}`}
            </span>
            {existingPaymentForSelectedMonth && (
              <span
                className={`px-1.5 py-0.5 rounded-xs text-[9px] font-black uppercase ${
                  extractPaymentCarryOverAmount(existingPaymentForSelectedMonth) > 0
                    ? 'bg-amber-500 text-[#18231C]'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {extractPaymentCarryOverAmount(existingPaymentForSelectedMonth) > 0
                  ? `Saldo → ${formatMonthLabel(
                      existingPaymentForSelectedMonth.carryOverTargetPeriodIso || nextMonthIso
                    )}`
                  : 'Pagado'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* SECCIÓN 1: LIQUIDACIÓN DE RENTABILIDAD Y AMORTIZACIÓN DE CAPITAL */}
      <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
        <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-[#FDB813]" />
            <h3 className="text-xs font-black uppercase tracking-wider">
              1. Liquidación de Rentabilidad y Amortización de Capital ({activeProfile.branch} · Salón s/IVA)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-[#DCD4C9] hidden sm:inline">
              Hacé clic en un mes para liquidarlo · Clic en USD para fijar cierre
            </span>
            <button
              type="button"
              onClick={() => setShowAllMonthsTable((v) => !v)}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer"
            >
              {showAllMonthsTable
                ? `Ver resumido`
                : `Ver todos los meses (${scheduleRows.length})`}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
              <tr>
                <th className="py-2.5 px-3">Mes / Año</th>
                <th className="py-2.5 px-2.5 text-right">Ventas Netas (s/IVA)</th>
                <th className="py-2.5 px-2.5 text-center">
                  ¿Superó Piso? ({fmtArs(activeProfile.pisoVentasArs)})
                </th>
                <th className="py-2.5 px-2.5 text-right">% Aplic.</th>
                <th className="py-2.5 px-2.5 text-right">Liquidación Rentab.</th>
                <th className="py-2.5 px-2.5 text-right">Cotización USD</th>
                <th className="py-2.5 px-2.5 text-right">Cap. Pend. (USD)</th>
                <th className="py-2.5 px-2.5 text-right">Amort. Mes (USD)</th>
                <th className="py-2.5 px-3 text-right">Saldo Restante (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE5DC]">
              {visibleScheduleRows.map((row) => {
                const isSelected = row.ym === selectedMonth;
                const isEditingUsd = editingUsdMonth === row.ym;
                return (
                  <tr
                    key={row.ym}
                    onClick={() => setSelectedMonth(row.ym)}
                    className={`transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-amber-50/90 font-semibold'
                        : 'hover:bg-[#FAF8F5]'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono font-bold text-[#18231C] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {isSelected && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#B9522F]" />
                        )}
                        {row.label}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums text-[#18231C]">
                      {fmtArs(row.ventasNetas)}
                    </td>
                    <td className="py-2 px-2.5 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-xs text-[10px] font-black uppercase border ${
                          row.superoPiso
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {row.superoPiso ? 'SÍ' : 'NO'}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums text-[#4A453F]">
                      {(row.pctAplicable * 100).toFixed(1)}%
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-black tabular-nums text-[#18231C]">
                      {fmtArs(row.liquidacionArs)}
                    </td>
                    <td
                      className="py-2 px-2.5 text-right font-mono tabular-nums"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isEditingUsd ? (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            value={editingUsdDraft}
                            onChange={(e) => setEditingUsdDraft(e.target.value)}
                            autoFocus
                            className="w-20 px-1.5 py-0.5 bg-white border border-[#18231C] rounded-xs text-right font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveUsdForMonth(row.ym)}
                            className="p-1 bg-emerald-700 text-white rounded-xs cursor-pointer"
                            title="Guardar cotización del mes"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingUsdMonth(null)}
                            className="p-1 bg-neutral-200 text-[#18231C] rounded-xs cursor-pointer"
                            title="Cancelar"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUsdMonth(row.ym);
                            setEditingUsdDraft(String(row.usdRate));
                          }}
                          className={`px-1.5 py-0.5 rounded-xs border text-xs font-mono cursor-pointer ${
                            row.isUsdLocked
                              ? 'bg-white border-[#DCD4C9] text-[#18231C] font-bold'
                              : 'bg-transparent border-transparent hover:border-[#DCD4C9] text-[#6F6860]'
                          }`}
                          title={
                            row.isUsdLocked
                              ? 'Cotización histórica fijada · Clic para editar o borrar'
                              : 'Usando Dólar Oficial actual · Clic para fijar cierre histórico'
                          }
                        >
                          {fmtArs(row.usdRate, 0)}
                        </button>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums text-[#6F6860]">
                      {fmtUsd(row.capitalInicialPendienteUsd, 0)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums text-emerald-700">
                      {fmtUsd(row.amortizacionMesUsd, 0)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-black tabular-nums text-[#18231C]">
                      {fmtUsd(row.saldoRestanteUsd, 0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-[#FAF8F5] border-t-2 border-[#18231C] font-black text-xs">
              <tr>
                <td className="py-2.5 px-3 uppercase text-[#18231C]">Total Acumulado</td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                  {fmtArs(scheduleTotals.totalVentasNetas)}
                </td>
                <td className="py-2.5 px-2.5 text-center text-[#6F6860]">—</td>
                <td className="py-2.5 px-2.5 text-right text-[#6F6860]">—</td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-[#18231C]">
                  {fmtArs(scheduleTotals.totalLiquidacionArs)}
                </td>
                <td className="py-2.5 px-2.5 text-right text-[#6F6860]">—</td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-[#6F6860]">
                  {fmtUsd(activeProfile.capitalInicialUsd, 0)}
                </td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-700">
                  {fmtUsd(scheduleTotals.totalAmortizadoUsd, 0)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#18231C]">
                  {fmtUsd(scheduleTotals.saldoRestanteUsd, 0)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* SECCIÓN 2: COMISIONES POR VENTAS CORPORATIVAS (GESTIÓN EXTERNA) */}
      <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
        <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#FDB813]" />
            <h3 className="text-xs font-black uppercase tracking-wider">
              2. Comisiones por Ventas Corporativas — Cobranzas de {formatMonthLabel(selectedMonth).toUpperCase()}
            </h3>
          </div>
          <span className="text-[10px] text-[#DCD4C9]">
            Filtro: {activeProfile.branch} · Empresa · Vendedor "{activeProfile.sellerMatch}" · Mes Pago {selectedMonth}
          </span>
        </div>

        {corporateCommissions.rows.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#6F6860]">
            Sin cobranzas de empresas de <strong>{activeProfile.collaboratorName}</strong> registradas con fecha de pago en{' '}
            <strong>{formatMonthLabel(selectedMonth)}</strong>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                <tr>
                  <th className="py-2.5 px-3">Fecha Cobro</th>
                  <th className="py-2.5 px-3">Cliente (Empresa)</th>
                  <th className="py-2.5 px-3 text-right">Venta Neta (s/IVA)</th>
                  <th className="py-2.5 px-3 text-center">Tipo de Cartera</th>
                  <th className="py-2.5 px-3 text-right">% Comisión</th>
                  <th className="py-2.5 px-3 text-right">Comisión a Liquidar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {corporateCommissions.rows.map((c) => (
                  <tr key={c.clientKey} className="hover:bg-[#FAF8F5]">
                    <td className="py-2 px-3 font-mono text-[#6F6860] tabular-nums">
                      {c.maxPayDateDisplay}
                    </td>
                    <td className="py-2 px-3 font-bold text-[#18231C]">
                      {c.clientName}
                      <span className="ml-1.5 text-[10px] font-normal text-[#6F6860]">
                        ({c.invoicesCount} mov.)
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold tabular-nums">
                      {fmtArs(c.ventaNetaSinIva)}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleClientPortfolio(c.clientKey, c.tipoCartera)}
                        title="Clic para alternar entre Cartera Nueva (4%) y Vieja (1%)"
                        className={`px-2 py-0.5 rounded-xs border text-[10px] font-black uppercase cursor-pointer ${
                          c.tipoCartera === 'Nueva'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-neutral-100 text-neutral-700 border-neutral-300'
                        }`}
                      >
                        {c.tipoCartera}
                      </button>
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold tabular-nums">
                      {(c.pctComision * 100).toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-black text-emerald-800 tabular-nums">
                      {fmtArs(c.comisionArs)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#FAF8F5] border-t-2 border-[#18231C] font-black text-xs">
                <tr>
                  <td colSpan={2} className="py-2.5 px-3 uppercase">
                    Total Comisiones
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {fmtArs(corporateCommissions.totalVentaNeta)}
                  </td>
                  <td colSpan={2} />
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800">
                    {fmtArs(corporateCommissions.totalComisiones)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* SECCIONES 3 & 4 EN PARALELO: CTA CTE + ADELANTOS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* SECCIÓN 3: CUENTA CORRIENTE */}
        <div className="lg:col-span-6 bg-white border border-[#DCD4C9] rounded-xs overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider">
              3. Descuentos: Facturas en Cuenta Corriente
            </h3>
            <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#FDB813] cursor-pointer">
              <input
                type="checkbox"
                checked={includeOtherMonthsCtaCte}
                onChange={(e) => setIncludeOtherMonthsCtaCte(e.target.checked)}
                className="accent-[#FDB813]"
              />
              Incluir otros meses ({otherMonthsCtaCteCount})
            </label>
          </div>

          <div className="flex-1">
            {ctaCteRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6F6860] space-y-1">
                <p>
                  Sin facturas pendientes en Cuenta Corriente para{' '}
                  <strong>{activeProfile.collaboratorName}</strong> en{' '}
                  <strong>{formatMonthLabel(selectedMonth)}</strong>.
                </p>
                {otherMonthsCtaCteCount > 0 && !includeOtherMonthsCtaCte && (
                  <p className="text-amber-800 font-bold">
                    Hay {otherMonthsCtaCteCount} factura(s) impaga(s) en otros meses (tildá "Incluir otros meses" si querés descontarlas ahora).
                  </p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                    <tr>
                      <th className="py-2 px-3">Fecha Fact.</th>
                      <th className="py-2 px-2.5">Comprobante</th>
                      <th className="py-2 px-2.5">Observaciones</th>
                      <th className="py-2 px-3 text-right">Monto Deuda</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {ctaCteRows.map((c) => (
                      <tr key={c.id} className="hover:bg-[#FAF8F5]">
                        <td className="py-2 px-3 font-mono text-[#6F6860] tabular-nums">
                          {c.fechaFactura || c.fechaFacturaIso}
                        </td>
                        <td className="py-2 px-2.5 font-mono font-bold text-[#18231C]">
                          {c.comprobante}
                        </td>
                        <td className="py-2 px-2.5 text-[#6F6860] truncate max-w-[180px]">
                          {c.observaciones || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-black text-red-700 tabular-nums">
                          {fmtArs(c.montoDeuda)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 bg-[#FAF8F5] border-t-2 border-[#18231C] flex items-center justify-between text-xs font-black">
            <span className="uppercase text-[#18231C]">Total Cuenta Corriente a Descontar</span>
            <span className="font-mono text-red-700 tabular-nums">
              {fmtArs(totalCtaCteDescontar)}
            </span>
          </div>
        </div>

        {/* SECCIÓN 4: ADELANTOS DE LIQUIDACIÓN */}
        <div className="lg:col-span-6 bg-white border border-[#DCD4C9] rounded-xs overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider">
              4. Descuentos: Adelantos de Liquidación
            </h3>
            <button
              type="button"
              onClick={() => setShowAllAdvances((v) => !v)}
              className="px-2 py-0.5 bg-white/10 hover:bg-white/20 text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer"
            >
              {showAllAdvances
                ? `Solo ${formatMonthLabel(selectedMonth)}`
                : `Ver todos (${allAdvances.length})`}
            </button>
          </div>

          {/* Inline Add Advance Form */}
          <form
            onSubmit={handleAddAdvance}
            className="p-3 bg-[#FAF8F5] border-b border-[#DCD4C9] grid grid-cols-12 gap-2 items-end"
          >
            <div className="col-span-6 sm:col-span-3">
              <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-0.5">
                Fecha
              </label>
              <input
                type="date"
                value={advDateIso}
                onChange={(e) => setAdvDateIso(e.target.value)}
                className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px] font-mono"
              />
            </div>
            <div className="col-span-6 sm:col-span-3">
              <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-0.5">
                Mes Imputación
              </label>
              <select
                value={advMonthIso}
                onChange={(e) => setAdvMonthIso(e.target.value)}
                className="w-full px-1.5 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
              >
                {monthsList.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLabel(ym)}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-7 sm:col-span-3">
              <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-0.5">
                Detalle / Medio
              </label>
              <input
                type="text"
                value={advDetail}
                onChange={(e) => setAdvDetail(e.target.value)}
                placeholder="Efectivo / Transf."
                className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px]"
              />
            </div>
            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
              <div className="flex-1 min-w-0">
                <label className="block text-[9px] font-black uppercase text-[#6F6860] mb-0.5">
                  Monto ARS
                </label>
                <input
                  type="number"
                  min={1}
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  placeholder="0"
                  className="w-full px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-[11px] font-mono font-bold text-right"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="mt-3.5 p-1.5 bg-[#18231C] text-[#FDB813] hover:bg-black rounded-xs cursor-pointer disabled:opacity-50"
                title="Agregar adelanto"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <label className="col-span-12 flex items-center gap-1.5 text-[10px] font-semibold text-[#6F6860] cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={syncAdvToCosts}
                onChange={(e) => setSyncAdvToCosts(e.target.checked)}
                className="accent-[#18231C] cursor-pointer"
              />
              <span>Impactar también como gasto en Costos y Finanzas ({mapSalesBranchToCostsBranch(activeProfile.branch)})</span>
            </label>
          </form>

          <div className="flex-1">
            {visibleAdvances.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6F6860]">
                Sin adelantos cargados para <strong>{formatMonthLabel(selectedMonth)}</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                    <tr>
                      <th className="py-2 px-3">Fecha</th>
                      <th className="py-2 px-2">Mes Imp.</th>
                      <th className="py-2 px-2">Detalle / Medio</th>
                      <th className="py-2 px-2 text-right">Monto</th>
                      <th className="py-2 px-2 text-center">Acc.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {visibleAdvances.map((adv) => (
                      <tr key={adv.id} className="hover:bg-[#FAF8F5]">
                        <td className="py-2 px-3 font-mono text-[#6F6860] tabular-nums">
                          {adv.dateIso}
                        </td>
                        <td className="py-2 px-2 font-mono font-bold text-[#18231C]">
                          {formatMonthLabel(adv.monthIso)}
                        </td>
                        <td className="py-2 px-2 text-[#18231C]">{adv.detail}</td>
                        <td className="py-2 px-2 text-right font-mono font-black text-red-700 tabular-nums">
                          {fmtArs(adv.amount)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          {confirmDeleteAdvanceId === adv.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteAdvance(adv.id)}
                                className="px-1.5 py-0.5 bg-red-600 text-white rounded-xs text-[9px] font-black uppercase cursor-pointer"
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAdvanceId(null)}
                                className="px-1.5 py-0.5 bg-neutral-200 text-[#18231C] rounded-xs text-[9px] font-bold uppercase cursor-pointer"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAdvanceId(adv.id)}
                              className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              title="Eliminar adelanto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 bg-[#FAF8F5] border-t-2 border-[#18231C] flex items-center justify-between text-xs font-black">
            <span className="uppercase text-[#18231C]">
              Total Adelantos ({formatMonthLabel(selectedMonth)})
            </span>
            <span className="font-mono text-red-700 tabular-nums">
              {fmtArs(totalAdelantosMes)}
            </span>
          </div>
        </div>
      </div>

      {/* SECCIÓN 5 (RESUMEN MENSUAL) + HISTORIAL DE PAGOS (P6:U6) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* SECCIÓN 5: RESUMEN MENSUAL A LIQUIDAR */}
        <div
          id="pampero-liq-print-sheet"
          className="lg:col-span-5 bg-white border-2 border-[#18231C] rounded-xs overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BadgeDollarSign className="w-4 h-4 text-[#FDB813]" />
              <h3 className="text-xs font-black uppercase tracking-wider">
                5. Resumen Mensual a Liquidar ({formatMonthLabel(selectedMonth).toUpperCase()})
              </h3>
            </div>
          </div>

          <div className="p-4 space-y-2.5 text-xs">
            <div className="pb-2 border-b border-[#DCD4C9] text-[11px] text-[#6F6860] flex items-center justify-between">
              <span>
                Colaborador: <strong className="text-[#18231C]">{activeProfile.collaboratorName}</strong>
              </span>
              <span>
                Sucursal: <strong className="text-[#18231C]">{activeProfile.branch}</strong>
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-[#4A453F] font-semibold">
                Rentabilidad Comercial ({formatMonthLabel(selectedMonth)})
              </span>
              <span className="font-mono font-bold text-[#18231C] tabular-nums">
                {fmtArs(rentabilidadMesArs)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-[#4A453F] font-semibold">
                Comisiones Externas ({formatMonthLabel(selectedMonth)})
              </span>
              <span className="font-mono font-bold text-[#18231C] tabular-nums">
                {fmtArs(comisionesMesArs)}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 border-y border-[#DCD4C9] bg-[#FAF8F5] px-2.5 rounded-xs">
              <span className="font-black uppercase text-[#18231C]">Subtotal a Liquidar</span>
              <span className="font-mono font-black text-sm text-[#18231C] tabular-nums">
                {fmtArs(subtotalALiquidar)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-[#4A453F] font-semibold">(-) Facturas Cta. Cte.</span>
              <span className="font-mono font-bold text-red-700 tabular-nums">
                {fmtArs(totalCtaCteDescontar)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-[#4A453F] font-semibold">(-) Adelantos del Mes</span>
              <span className="font-mono font-bold text-red-700 tabular-nums">
                {fmtArs(totalAdelantosMes)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 py-1">
              <div>
                <span className="text-[#4A453F] font-semibold block">(-) Costos Laborales</span>
                {costosLaboralesFromCosts.total > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLaborCostDraft(String(Math.round(costosLaboralesFromCosts.total)));
                    }}
                    className="text-[10px] font-bold text-[#B9522F] hover:underline cursor-pointer print:hidden"
                    title="Cargar el total detectado en Costos y Finanzas para este colaborador y mes"
                  >
                    Traer de Costos ({fmtArs(costosLaboralesFromCosts.total)})
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 print:hidden">
                <input
                  type="number"
                  min={0}
                  value={laborCostDraft}
                  onChange={(e) => setLaborCostDraft(e.target.value)}
                  placeholder="0"
                  className="w-28 px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-right font-mono font-bold text-red-700"
                />
                <button
                  type="button"
                  onClick={handleSaveLaborCost}
                  disabled={saving}
                  className="px-2 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer"
                  title="Guardar Costos Laborales del mes"
                >
                  OK
                </button>
              </div>
              <span className="hidden print:inline font-mono font-bold text-red-700 tabular-nums">
                {fmtArs(costosLaboralesMes)}
              </span>
            </div>

            {/* SALDO MES ANTERIOR (arrastre automático de meses negativos) */}
            <div
              data-testid="liq-saldo-mes-anterior-row"
              className={`flex items-center justify-between gap-2 py-1.5 rounded-xs border ${
                saldoMesAnterior > 0
                  ? 'px-2 bg-amber-50/80 border-amber-300'
                  : 'px-0 bg-transparent border-transparent'
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[#4A453F] font-semibold">(-) Saldo mes anterior</span>
                  {carryOverResolution.source === 'registered' && (
                    <span className="px-1.5 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[9px] font-black uppercase">
                      de {formatMonthLabel(carryOverResolution.fromPeriodIso)}
                    </span>
                  )}
                  {carryOverResolution.source === 'live_unregistered' && (
                    <span className="px-1.5 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[9px] font-black uppercase">
                      en vivo {formatMonthLabel(carryOverResolution.fromPeriodIso)}
                    </span>
                  )}
                  {carryOverResolution.source === 'manual' && (
                    <span className="px-1.5 py-0.5 bg-neutral-200 border border-neutral-300 text-[#18231C] rounded-xs text-[9px] font-black uppercase">
                      manual
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5 print:hidden">
                  <span className="text-[10px] text-[#6F6860]">
                    {carryOverResolution.source === 'registered'
                      ? `Saldo negativo cerrado en ${formatMonthLabel(carryOverResolution.fromPeriodIso)}`
                      : carryOverResolution.source === 'live_unregistered'
                      ? `Arrastre automático desde ${formatMonthLabel(carryOverResolution.fromPeriodIso)} (aún sin cerrar)`
                      : carryOverResolution.source === 'manual'
                      ? 'Monto editado manualmente'
                      : `Sin saldo negativo pendiente de ${formatMonthLabel(carryOverResolution.fromPeriodIso)}`}
                  </span>
                  {!editingPrevBal && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrevBalDraft(saldoMesAnterior > 0 ? String(Math.round(saldoMesAnterior)) : '');
                        setEditingPrevBal(true);
                      }}
                      className="text-[10px] font-bold text-[#B9522F] hover:underline cursor-pointer shrink-0"
                    >
                      Ajustar
                    </button>
                  )}
                  {carryOverResolution.source === 'manual' && !editingPrevBal && (
                    <button
                      type="button"
                      onClick={() => handleSavePrevBalanceOverride(null)}
                      disabled={saving}
                      className="text-[10px] font-bold text-[#6F6860] hover:text-[#18231C] underline cursor-pointer shrink-0"
                    >
                      Auto
                    </button>
                  )}
                </div>
              </div>

              {editingPrevBal ? (
                <div className="flex items-center gap-1 print:hidden shrink-0">
                  <input
                    type="number"
                    min={0}
                    value={prevBalDraft}
                    onChange={(e) => setPrevBalDraft(e.target.value)}
                    placeholder="0"
                    autoFocus
                    className="w-24 px-2 py-1 bg-white border border-[#18231C] rounded-xs text-right font-mono font-bold text-red-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(String(prevBalDraft).replace(',', '.'));
                      handleSavePrevBalanceOverride(Number.isFinite(val) ? val : 0);
                    }}
                    disabled={saving}
                    className="px-2 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer"
                    title="Guardar ajuste manual de saldo mes anterior"
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPrevBal(false)}
                    className="p-1 bg-neutral-200 text-[#18231C] rounded-xs cursor-pointer"
                    title="Cancelar"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <span
                  className={`font-mono font-bold tabular-nums shrink-0 ${
                    saldoMesAnterior > 0 ? 'text-red-700' : 'text-[#6F6860]'
                  }`}
                >
                  {fmtArs(saldoMesAnterior)}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between py-2 border-y border-[#DCD4C9] bg-red-50/60 px-2.5 rounded-xs">
              <span className="font-black uppercase text-red-900">Subtotal a Descontar</span>
              <span className="font-mono font-black text-sm text-red-700 tabular-nums">
                {fmtArs(subtotalADescontar)}
              </span>
            </div>

            <div className="flex items-center justify-between py-3 px-3 bg-[#18231C] text-white rounded-xs">
              <span className="font-black uppercase tracking-wider text-[#FDB813]">
                TOTAL A TRANSFERIR
              </span>
              <span
                className={`font-mono font-black text-xl tabular-nums ${
                  totalNetoATransferir < 0 ? 'text-red-400' : 'text-white'
                }`}
              >
                {fmtArs(totalNetoATransferir)}
              </span>
            </div>

            {totalNetoATransferir < 0 && (
              <div
                data-testid="liq-negative-carryover-banner"
                className="p-2.5 bg-amber-50 border border-amber-400 rounded-xs text-[11px] text-amber-950 space-y-1"
              >
                <div className="flex items-center gap-1.5 font-black uppercase text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>Saldo negativo — se descuenta el mes siguiente</span>
                </div>
                <p className="leading-snug">
                  Este mes corresponde transferir <strong>{fmtArs(0)}</strong>. Al cerrar el período,
                  el saldo negativo de <strong className="font-mono text-red-700">-{fmtArs(carryOverToNextMonth)}</strong>{' '}
                  se restará automáticamente en <strong>{formatMonthLabel(nextMonthIso)}</strong> como{' '}
                  <strong>"Saldo mes anterior"</strong>.
                </p>
              </div>
            )}

            <div className="pt-2 print:hidden space-y-2">
              {existingPaymentForSelectedMonth && (
                <div className="p-2 bg-emerald-50 border border-emerald-300 rounded-xs text-[11px] text-emerald-900 flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {extractPaymentCarryOverAmount(existingPaymentForSelectedMonth) > 0 ? (
                      <>
                        Ya cerraste {formatMonthLabel(selectedMonth)} el{' '}
                        {existingPaymentForSelectedMonth.paidAtIso}: {fmtArs(0)} transferido · saldo
                        negativo de{' '}
                        <strong>
                          {fmtArs(extractPaymentCarryOverAmount(existingPaymentForSelectedMonth))}
                        </strong>{' '}
                        trasladado a{' '}
                        <strong>
                          {formatMonthLabel(
                            existingPaymentForSelectedMonth.carryOverTargetPeriodIso || nextMonthIso
                          )}
                        </strong>
                        .
                      </>
                    ) : (
                      <>
                        Ya registraste un pago para {formatMonthLabel(selectedMonth)} el{' '}
                        {existingPaymentForSelectedMonth.paidAtIso} por{' '}
                        {fmtArs(existingPaymentForSelectedMonth.netoPagado)}.
                      </>
                    )}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setPayDateIso(new Date().toISOString().slice(0, 10));
                  setPayMedio(
                    totalNetoATransferir < 0
                      ? `Saldo negativo trasladado a ${formatMonthLabel(nextMonthIso)}`
                      : ''
                  );
                  setShowPaymentModal(true);
                }}
                className={`w-full py-2.5 px-4 rounded-xs text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-2xs ${
                  totalNetoATransferir < 0
                    ? 'bg-amber-500 hover:bg-amber-600 text-[#18231C]'
                    : 'bg-[#FDB813] hover:brightness-105 text-[#18231C]'
                }`}
              >
                {totalNetoATransferir < 0 ? (
                  <>
                    <ArrowRight className="w-4 h-4" />
                    Cerrar Mes y Pasar Saldo a {formatMonthLabel(nextMonthIso)}
                  </>
                ) : (
                  <>
                    <Wallet className="w-4 h-4" />
                    Registrar Pago en Historial ({formatMonthLabel(selectedMonth)})
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* HISTORIAL DE PAGOS (Columnas P6:U6 + Apps Script registrarPagoGustavo) */}
        <div className="lg:col-span-7 bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
          <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#FDB813]" />
              <h3 className="text-xs font-black uppercase tracking-wider">
                Historial de Pagos Registrados ({paymentsHistory.length})
              </h3>
            </div>
            <span className="text-[11px] font-mono font-bold text-[#FDB813] tabular-nums">
              Total Pagado: {fmtArs(totalPaymentsHistoryNeto)}
            </span>
          </div>

          {paymentsHistory.length === 0 ? (
            <div className="p-8 text-center space-y-1.5 text-xs text-[#6F6860]">
              <p className="font-bold text-[#18231C]">Todavía no hay pagos registrados en el historial.</p>
              <p>
                Cuando liquides un mes, usá el botón <strong>"Registrar Pago en Historial"</strong> para guardar el monto bruto, descuentos, neto pagado y comprobante de transferencia.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                  <tr>
                    <th className="py-2.5 px-2.5">Fecha Pago</th>
                    <th className="py-2.5 px-2.5">Período</th>
                    <th className="py-2.5 px-2.5 text-right">Rentab. + Comis.</th>
                    <th className="py-2.5 px-2.5 text-right">Descuentos</th>
                    <th className="py-2.5 px-2.5 text-right">Neto Pagado</th>
                    <th className="py-2.5 px-2.5">Medio / Comprobante</th>
                    <th className="py-2.5 px-2 text-center">Acc.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {paymentsHistory.map((p) => {
                    const carryAmt = extractPaymentCarryOverAmount(p);
                    const carryTarget = p.carryOverTargetPeriodIso || getNextMonthIso(p.periodIso);
                    return (
                      <tr key={p.id} className="hover:bg-[#FAF8F5]">
                        <td className="py-2 px-2.5 font-mono text-[#6F6860] tabular-nums whitespace-nowrap">
                          {p.paidAtIso}
                        </td>
                        <td className="py-2 px-2.5 font-mono font-black uppercase text-[#18231C] whitespace-nowrap">
                          {p.periodLabel}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                          {fmtArs(p.bruto)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-red-700 tabular-nums">
                          <div>-{fmtArs(p.totalDescuentos)}</div>
                          {p.descSaldoAnterior && p.descSaldoAnterior > 0 && (
                            <div className="text-[9px] font-semibold text-amber-800 whitespace-nowrap">
                              Incl. saldo ant. {fmtArs(p.descSaldoAnterior)}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono font-black tabular-nums">
                          {carryAmt > 0 ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="text-[#6F6860]">{fmtArs(0)}</span>
                              <span className="inline-block px-1.5 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 rounded-xs text-[9px] font-black whitespace-nowrap">
                                → Saldo {formatMonthLabel(carryTarget)}: -{fmtArs(carryAmt)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-emerald-800">{fmtArs(p.netoPagado)}</span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-[#18231C]">
                          <div className="font-semibold">{p.medioComprobante}</div>
                          {p.registeredBy && (
                            <div className="text-[10px] text-[#6F6860]">Por: {p.registeredBy}</div>
                          )}
                        </td>
                      <td className="py-2 px-2 text-center">
                        {confirmDeletePaymentId === p.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeletePayment(p.id)}
                              className="px-1.5 py-0.5 bg-red-600 text-white rounded-xs text-[9px] font-black uppercase cursor-pointer"
                            >
                              Sí
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePaymentId(null)}
                              className="px-1.5 py-0.5 bg-neutral-200 text-[#18231C] rounded-xs text-[9px] font-bold uppercase cursor-pointer"
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePaymentId(p.id)}
                            className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                            title="Eliminar pago"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* MODAL: REGISTRAR PAGO EN HISTORIAL (equiv. registrarPagoGustavo) */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRegisterPayment}
            className="bg-white max-w-md w-full rounded-xs border-2 border-[#18231C] shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#18231C] text-white flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-[#FDB813]">
                {totalNetoATransferir < 0
                  ? `Confirmar Cierre con Saldo Negativo — ${activeProfile.collaboratorName}`
                  : `Confirmar Registro de Pago — ${activeProfile.collaboratorName}`}
              </span>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#6F6860] font-semibold">Período Liquidado:</span>
                  <span className="font-mono font-black uppercase text-[#18231C]">
                    {formatMonthLabel(selectedMonth)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6F6860] font-semibold">Rentabilidad + Comisiones (Bruto):</span>
                  <span className="font-mono font-bold text-[#18231C]">
                    {fmtArs(subtotalALiquidar)}
                  </span>
                </div>
                {saldoMesAnterior > 0 && (
                  <div className="flex justify-between">
                    <span className="text-amber-900 font-semibold">
                      (-) Saldo mes anterior ({formatMonthLabel(carryOverResolution.fromPeriodIso)}):
                    </span>
                    <span className="font-mono font-bold text-red-700">
                      -{fmtArs(saldoMesAnterior)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#6F6860] font-semibold">
                    Total Descuentos {saldoMesAnterior > 0 ? '(incl. saldo ant.)' : '(Cta. Cte. + Adel. + Lab.)'}:
                  </span>
                  <span className="font-mono font-bold text-red-700">
                    -{fmtArs(subtotalADescontar)}
                  </span>
                </div>
                {totalNetoATransferir < 0 ? (
                  <>
                    <div className="pt-1.5 mt-1 border-t border-[#DCD4C9] flex justify-between text-sm font-black">
                      <span className="text-[#18231C] uppercase">Neto a Transferir ahora:</span>
                      <span className="font-mono text-[#18231C]">{fmtArs(0)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-black text-red-700">
                      <span className="uppercase">
                        Saldo a {formatMonthLabel(nextMonthIso)} (Saldo mes anterior):
                      </span>
                      <span className="font-mono">-{fmtArs(carryOverToNextMonth)}</span>
                    </div>
                  </>
                ) : (
                  <div className="pt-1.5 mt-1 border-t border-[#DCD4C9] flex justify-between text-sm font-black">
                    <span className="text-[#18231C] uppercase">Neto a Transferir:</span>
                    <span className="font-mono text-emerald-800">{fmtArs(totalNetoATransferir)}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  {totalNetoATransferir < 0 ? 'Fecha de Cierre' : 'Fecha de Pago'}
                </label>
                <input
                  type="date"
                  value={payDateIso}
                  onChange={(e) => setPayDateIso(e.target.value)}
                  required
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  {totalNetoATransferir < 0
                    ? 'Referencia / Motivo del Cierre *'
                    : 'Medio de Pago / N° de Transferencia o Comprobante *'}
                </label>
                <input
                  type="text"
                  value={payMedio}
                  onChange={(e) => setPayMedio(e.target.value)}
                  placeholder={
                    totalNetoATransferir < 0
                      ? `Ej: Saldo negativo trasladado a ${formatMonthLabel(nextMonthIso)}`
                      : 'Ej: Transferencia Banco Galicia #94821 / Efectivo'
                  }
                  required
                  autoFocus
                  className="w-full px-3 py-2 bg-white border border-[#18231C] rounded-xs font-semibold"
                />
              </div>

              <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
                <span className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                  Sincronización Automática al Confirmar
                </span>
                {totalNetoATransferir < 0 && (
                  <div className="p-2 bg-amber-50 border border-amber-300 rounded-xs text-[11px] text-amber-950 leading-snug">
                    Se cerrará <strong>{formatMonthLabel(selectedMonth)}</strong> con{' '}
                    <strong>{fmtArs(0)}</strong> transferido y el saldo de{' '}
                    <strong className="font-mono text-red-700">-{fmtArs(carryOverToNextMonth)}</strong>{' '}
                    aparecerá automáticamente en <strong>{formatMonthLabel(nextMonthIso)}</strong> bajo{' '}
                    <strong>"(-) Saldo mes anterior"</strong> (no genera egreso negativo en Costos).
                  </div>
                )}
                {ctaCteRows.length > 0 && (
                  <label className="flex items-start gap-2 text-[11px] text-[#18231C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settleCtaCteOnPay}
                      onChange={(e) => setSettleCtaCteOnPay(e.target.checked)}
                      className="mt-0.5 accent-[#18231C] cursor-pointer"
                    />
                    <span>
                      <strong>Liquidar {ctaCteRows.length} factura(s) de Cuenta Corriente</strong> descontadas ({fmtArs(totalCtaCteDescontar)}) y pasarlas a Historial de Cobros.
                    </span>
                  </label>
                )}
                {totalNetoATransferir > 0 && (
                  <label className="flex items-start gap-2 text-[11px] text-[#18231C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncPayToCosts}
                      onChange={(e) => setSyncPayToCosts(e.target.checked)}
                      className="mt-0.5 accent-[#18231C] cursor-pointer"
                    />
                    <span>
                      <strong>Registrar egreso en Costos y Finanzas</strong> ({mapSalesBranchToCostsBranch(activeProfile.branch)} · {fmtArs(totalNetoATransferir)}).
                    </span>
                  </label>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold uppercase cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Confirmar y Registrar
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CREAR NUEVO PERFIL DE LIQUIDACIÓN */}
      {showNewProfileModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateNewProfile}
            className="bg-white max-w-md w-full rounded-xs border-2 border-[#18231C] shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#18231C] text-white flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-[#FDB813]">
                Nueva Planilla de Liquidación de Colaborador
              </span>
              <button
                type="button"
                onClick={() => setShowNewProfileModal(false)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Nombre completo del Colaborador *
                </label>
                <input
                  type="text"
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                  placeholder="Ej: Lucas Pérez"
                  required
                  autoFocus
                  className="w-full px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Sucursal
                </label>
                <select
                  value={newProfileBranch}
                  onChange={(e) => setNewProfileBranch(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold"
                >
                  {branchNames.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Nombre Vendedor en Base_General (para comisiones empresas)
                </label>
                <input
                  type="text"
                  value={newProfileSellerMatch}
                  onChange={(e) => setNewProfileSellerMatch(e.target.value)}
                  placeholder="Ej: LUCAS"
                  className="w-full px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-[#6F6860] mb-1">
                  Nombre en Cuenta_Corriente (para descuentos)
                </label>
                <input
                  type="text"
                  value={newProfileCtaCteMatch}
                  onChange={(e) => setNewProfileCtaCteMatch(e.target.value)}
                  placeholder="Ej: PEREZ, LUCAS | LUCAS PEREZ"
                  className="w-full px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs font-mono"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewProfileModal(false)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold uppercase cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-[#18231C] text-[#FDB813] rounded-xs font-black uppercase cursor-pointer"
                >
                  Crear Planilla
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
