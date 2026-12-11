import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardPaste,
  DollarSign,
  History,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Sliders,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  BranchLocation,
  CostCategoryConfig,
  EmployeeAccount,
  RRHHEmployeeRecord,
  RRHHPayrollBranchSplit,
  RRHHPayrollRecord,
  RRHHPayrollRow,
  UserSession,
} from '../../types';
import {
  saveCRMExpense,
  saveRRHHPayroll,
  subscribeToCostCategories,
  subscribeToFirestoreEmployees,
  subscribeToRRHHLegajos,
  subscribeToRRHHPayrolls,
} from '../../services/firebase';
import { getConfiguredBranchList, resolveConfiguredBranchName } from '../../utils/rrhhBranches';
import { isBranchAccountName, resolveActorDisplayName } from '../../utils/staffHelpers';
import {
  applyExcelPasteToPayrollRows,
  buildConsolidatedBranchSalaryExpenses,
  computeMonthlyBranchDistributionFromSchedule,
  computePayrollRowTotals,
  createEmptyPayrollRow,
  formatPeriodKeyToLabel,
  getCurrentPeriodKey,
  getLastDayIsoOfPeriod,
  parseExcelNumericValue,
} from '../../utils/rrhhPayrollEngine';
import { RRHHPayrollReceipt, printPayrollReceipts } from './RRHHPayrollReceipt';

export interface RRHHPayrollTabProps {
  userSession: UserSession;
  branches?: BranchLocation[];
  legajos?: RRHHEmployeeRecord[];
  employees?: EmployeeAccount[];
  onSaveNotice?: (msg: string) => void;
}

const normalizeNameKey = (raw?: string): string =>
  String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const formatCurrencyCompact = (val: number): string =>
  `$ ${Math.round(Number(val) || 0).toLocaleString('es-AR')}`;

const formatCurrencyExact = (val: number): string =>
  `$ ${(Number(val) || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const RRHHPayrollTab: React.FC<RRHHPayrollTabProps> = ({
  userSession,
  branches = [],
  legajos: propLegajos,
  employees: propEmployees,
  onSaveNotice,
}) => {
  // Bloqueo estricto de seguridad: visible y operable únicamente para Administradores
  if (userSession?.role !== 'admin') {
    return null;
  }

  const [savedPayrolls, setSavedPayrolls] = useState<RRHHPayrollRecord[]>([]);
  const [internalLegajos, setInternalLegajos] = useState<RRHHEmployeeRecord[]>([]);
  const [internalEmployees, setInternalEmployees] = useState<EmployeeAccount[]>([]);
  const [costCategories, setCostCategories] = useState<CostCategoryConfig[]>([]);

  const effectiveLegajos =
    propLegajos && propLegajos.length > 0 ? propLegajos : internalLegajos;
  const effectiveEmployees =
    propEmployees && propEmployees.length > 0 ? propEmployees : internalEmployees;

  const configuredBranches = useMemo(() => getConfiguredBranchList(branches), [branches]);
  const defaultBranchName = configuredBranches[0]?.name || 'Pampero Maipú';

  const [periodKey, setPeriodKey] = useState<string>(() => getCurrentPeriodKey());
  const [periodLabel, setPeriodLabel] = useState<string>(() =>
    formatPeriodKeyToLabel(getCurrentPeriodKey())
  );
  const [companyName, setCompanyName] = useState<string>('Pampero Gran Mendoza');
  const [rows, setRows] = useState<RRHHPayrollRow[]>(() => [
    createEmptyPayrollRow('Pampero Maipú'),
  ]);
  const [loadedPeriodKey, setLoadedPeriodKey] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  const [editingSplitRowId, setEditingSplitRowId] = useState<string | null>(null);
  const [showCostSyncModal, setShowCostSyncModal] = useState<boolean>(false);
  const [expenseDateOverride, setExpenseDateOverride] = useState<string>(() =>
    getLastDayIsoOfPeriod(getCurrentPeriodKey())
  );
  const [showReceiptsPreview, setShowReceiptsPreview] = useState<boolean>(true);
  const [savingPayroll, setSavingPayroll] = useState<boolean>(false);
  const [syncingCosts, setSyncingCosts] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(
    null
  );

  const notify = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setFeedback({ type, text });
    if (type === 'success' && onSaveNotice) onSaveNotice(text);
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  useEffect(() => {
    const unsubPayrolls = subscribeToRRHHPayrolls(setSavedPayrolls);
    const unsubCats = subscribeToCostCategories(setCostCategories);
    const unsubLeg =
      propLegajos && propLegajos.length > 0
        ? () => {}
        : subscribeToRRHHLegajos(setInternalLegajos);
    const unsubEmp =
      propEmployees && propEmployees.length > 0
        ? () => {}
        : subscribeToFirestoreEmployees(setInternalEmployees);
    return () => {
      unsubPayrolls();
      unsubCats();
      unsubLeg();
      unsubEmp();
    };
  }, [propLegajos, propEmployees]);

  // Cargar automáticamente liquidación guardada cuando coincide con el período activo
  const activeSavedRecord = useMemo(
    () => savedPayrolls.find((p) => p.periodKey === periodKey) || null,
    [savedPayrolls, periodKey]
  );

  useEffect(() => {
    if (loadedPeriodKey === periodKey) return;
    if (activeSavedRecord) {
      setCompanyName(activeSavedRecord.companyName || 'Pampero Gran Mendoza');
      setPeriodLabel(activeSavedRecord.periodLabel || formatPeriodKeyToLabel(periodKey));
      setRows(
        activeSavedRecord.rows.length > 0
          ? activeSavedRecord.rows.map((r) => ({
              ...r,
              branchSplits: Array.isArray(r.branchSplits) ? r.branchSplits : [],
            }))
          : [createEmptyPayrollRow(defaultBranchName)]
      );
      setExpenseDateOverride(getLastDayIsoOfPeriod(periodKey));
      setHasUnsavedChanges(false);
      setLoadedPeriodKey(periodKey);
    } else if (savedPayrolls.length > 0 && loadedPeriodKey === null) {
      // Primera carga en período nuevo: heredar razón social de la última liquidación guardada
      setCompanyName(savedPayrolls[0].companyName || 'Pampero Gran Mendoza');
      setLoadedPeriodKey(periodKey);
    }
  }, [activeSavedRecord, periodKey, loadedPeriodKey, savedPayrolls, defaultBranchName]);

  const handleSelectPeriod = (nextPeriodKey: string) => {
    if (!nextPeriodKey) return;
    setPeriodKey(nextPeriodKey);
    setExpenseDateOverride(getLastDayIsoOfPeriod(nextPeriodKey));
    setEditingSplitRowId(null);

    const existing = savedPayrolls.find((p) => p.periodKey === nextPeriodKey);
    if (existing) {
      setCompanyName(existing.companyName || 'Pampero Gran Mendoza');
      setPeriodLabel(existing.periodLabel || formatPeriodKeyToLabel(nextPeriodKey));
      setRows(
        existing.rows.length > 0
          ? existing.rows.map((r) => ({
              ...r,
              branchSplits: Array.isArray(r.branchSplits) ? r.branchSplits : [],
            }))
          : [createEmptyPayrollRow(defaultBranchName)]
      );
      setHasUnsavedChanges(false);
    } else {
      setPeriodLabel(formatPeriodKeyToLabel(nextPeriodKey));
      setRows([createEmptyPayrollRow(defaultBranchName)]);
      setHasUnsavedChanges(false);
    }
    setLoadedPeriodKey(nextPeriodKey);
  };

  // Resolver categoría activa de Sueldos en Costos & Finanzas
  const salaryCategoryName = useMemo(() => {
    const activeMatch = costCategories.find(
      (c) => c.active !== false && /sueldo/i.test(c.name || '')
    );
    return activeMatch?.name || 'Sueldos y cargas sociales';
  }, [costCategories]);

  // Helper para buscar legajo por ID o nombre
  const findMatchingLegajo = (row: Partial<RRHHPayrollRow>): RRHHEmployeeRecord | undefined => {
    if (row.legajoId) {
      const byId = effectiveLegajos.find((l) => l.id === row.legajoId);
      if (byId) return byId;
    }
    if (row.employeeId) {
      const byEmp = effectiveLegajos.find((l) => l.employeeId === row.employeeId);
      if (byEmp) return byEmp;
    }
    const norm = normalizeNameKey(row.fullName);
    if (!norm) return undefined;
    return effectiveLegajos.find(
      (l) => normalizeNameKey(l.fullName || l.name) === norm
    );
  };

  // Botón "Traer empleados desde Legajos" (excluye cuentas de PC de sucursal e inactivos)
  const handleLoadFromLegajos = () => {
    const empById = new Map<string, EmployeeAccount>();
    const empByEmail = new Map<string, EmployeeAccount>();
    effectiveEmployees.forEach((emp) => {
      if (emp.id) empById.set(emp.id, emp);
      if (emp.email) empByEmail.set(emp.email.toLowerCase().trim(), emp);
    });

    interface StaffCandidate {
      legajo?: RRHHEmployeeRecord;
      employee?: EmployeeAccount;
      fullName: string;
    }

    const candidatesMap = new Map<string, StaffCandidate>();

    const isGenericBranchOrOperator = (rawName?: string): boolean => {
      const norm = normalizeNameKey(rawName);
      if (!norm) return true;
      return (
        norm.startsWith('operador ') ||
        norm.startsWith('suc.') ||
        norm.startsWith('suc ') ||
        norm.startsWith('sucursal ') ||
        norm.startsWith('local ') ||
        norm.startsWith('ventas ') ||
        norm === 'pampero maipu' ||
        norm === 'pampero ciudad de mendoza' ||
        norm === 'pampero lujan de cuyo'
      );
    };

    // 1. Legajos activos individuales
    effectiveLegajos.forEach((leg) => {
      const name = (leg.fullName || leg.name || '').trim();
      if (!name) return;
      const linkedEmp =
        (leg.employeeId ? empById.get(leg.employeeId) : undefined) ||
        (leg.email ? empByEmail.get(leg.email.toLowerCase().trim()) : undefined);
      if (linkedEmp?.isBranchAccount) return;
      if (linkedEmp && linkedEmp.active === false) return;
      if (isGenericBranchOrOperator(name) || isBranchAccountName(name, effectiveEmployees)) return;

      const key = normalizeNameKey(name);
      if (!key) return;
      candidatesMap.set(key, { legajo: leg, employee: linkedEmp, fullName: name });
    });

    // 2. Empleados activos individuales sin legajo creado aún
    effectiveEmployees.forEach((emp) => {
      if (emp.active === false) return;
      if (emp.isBranchAccount) return;
      const name = (emp.name || emp.sellerName || '').trim();
      if (!name || isGenericBranchOrOperator(name) || isBranchAccountName(name, effectiveEmployees)) return;
      const key = normalizeNameKey(name);
      if (!key || candidatesMap.has(key)) return;
      candidatesMap.set(key, { employee: emp, fullName: name });
    });

    const sortedCandidates = Array.from(candidatesMap.values()).sort((a, b) =>
      a.fullName.localeCompare(b.fullName, 'es', { sensitivity: 'base' })
    );

    if (sortedCandidates.length === 0) {
      notify('No se encontraron colaboradores individuales activos en Legajos.', 'info');
      return;
    }

    // Conservar filas ya cargadas con datos reales y mergear / agregar faltantes
    const nonEmptyExisting = rows.filter(
      (r) =>
        r.fullName.trim() !== '' ||
        r.basico !== 0 ||
        r.bono !== 0 ||
        r.horasExtras !== 0 ||
        r.compras !== 0 ||
        r.adelantos !== 0 ||
        r.transferencias !== 0
    );

    const existingByKey = new Map<string, RRHHPayrollRow>();
    nonEmptyExisting.forEach((r) => {
      const k = normalizeNameKey(r.fullName);
      if (k) existingByKey.set(k, r);
    });

    const nextRows: RRHHPayrollRow[] = [];
    const usedKeys = new Set<string>();

    sortedCandidates.forEach((cand) => {
      const key = normalizeNameKey(cand.fullName);
      usedKeys.add(key);
      const prev = existingByKey.get(key);
      const autoSplits = computeMonthlyBranchDistributionFromSchedule(
        cand.legajo,
        periodKey,
        branches
      );

      if (prev) {
        nextRows.push({
          ...prev,
          legajoId: prev.legajoId || cand.legajo?.id,
          employeeId: prev.employeeId || cand.employee?.id || cand.legajo?.employeeId,
          branchSplits: prev.isManualSplit && prev.branchSplits.length > 0 ? prev.branchSplits : autoSplits,
        });
      } else {
        const fallbackSplit: RRHHPayrollBranchSplit[] =
          autoSplits.length > 0
            ? autoSplits
            : [
                {
                  branch: resolveConfiguredBranchName(
                    cand.employee?.branch || defaultBranchName,
                    configuredBranches,
                    false
                  ),
                  percent: 100,
                },
              ];

        nextRows.push({
          id: `prow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          legajoId: cand.legajo?.id,
          employeeId: cand.employee?.id || cand.legajo?.employeeId,
          fullName: cand.fullName,
          basico: 0,
          bono: 0,
          horasExtras: 0,
          compras: 0,
          adelantos: 0,
          transferencias: 0,
          branchSplits: fallbackSplit,
          isManualSplit: false,
        });
      }
    });

    // Preservar también filas agregadas manualmente que no estén en Legajos
    nonEmptyExisting.forEach((r) => {
      const key = normalizeNameKey(r.fullName);
      if (!key || !usedKeys.has(key)) {
        nextRows.push(r);
      }
    });

    setRows(nextRows);
    setHasUnsavedChanges(true);
    notify(
      `Se sincronizaron ${sortedCandidates.length} colaboradores activos desde Legajos y sus turnos de ${periodLabel}.`,
      'info'
    );
  };

  // Recalcular porcentajes por sucursal desde Calendario Turnos del mes
  const handleRecalculateSchedules = () => {
    let updatedCount = 0;
    const nextRows = rows.map((row) => {
      if (row.isManualSplit) return row;
      const leg = findMatchingLegajo(row);
      if (!leg) return row;
      updatedCount += 1;
      return {
        ...row,
        legajoId: leg.id,
        branchSplits: computeMonthlyBranchDistributionFromSchedule(leg, periodKey, branches),
        isManualSplit: false,
      };
    });
    setRows(nextRows);
    setHasUnsavedChanges(true);
    notify(
      `Distribución por sucursal recalculada desde Calendario Turnos (${updatedCount} empleados vinculados).`,
      'info'
    );
  };

  const handleAddRow = () => {
    setRows((prev) => [...prev, createEmptyPayrollRow(defaultBranchName)]);
    setHasUnsavedChanges(true);
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyPayrollRow(defaultBranchName)];
      }
      return prev.filter((r) => r.id !== rowId);
    });
    if (editingSplitRowId === rowId) setEditingSplitRowId(null);
    setHasUnsavedChanges(true);
  };

  const handleUpdateRowField = (
    rowId: string,
    field: 'fullName' | 'basico' | 'bono' | 'horasExtras' | 'compras' | 'adelantos' | 'transferencias',
    rawValue: string
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (field === 'fullName') {
          const nextRow = { ...row, fullName: rawValue };
          // Si coincide con un legajo y aún no fue editado manualmente, enlazar su distribución
          if (!row.isManualSplit) {
            const matched = findMatchingLegajo({ fullName: rawValue });
            if (matched) {
              nextRow.legajoId = matched.id;
              nextRow.employeeId = matched.employeeId;
              nextRow.branchSplits = computeMonthlyBranchDistributionFromSchedule(
                matched,
                periodKey,
                branches
              );
            }
          }
          return nextRow;
        }
        const parsed = rawValue.trim() === '' ? 0 : Number(rawValue);
        return {
          ...row,
          [field]: isNaN(parsed) ? 0 : parsed,
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  // Pegado masivo directo desde Excel (TSV o monto formateado)
  const handleCellPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    rowIndex: number,
    colIndex: number
  ) => {
    const pastedText = e.clipboardData?.getData('text') || '';
    if (!pastedText) return;

    const isMultiCell = pastedText.includes('\t') || pastedText.includes('\n');

    // Si es una sola celda numérica con formato argentino ($ 1.500,50), limpiarla automáticamente
    if (!isMultiCell && colIndex >= 1) {
      e.preventDefault();
      const cleaned = parseExcelNumericValue(pastedText);
      const colFields = [
        'fullName',
        'basico',
        'bono',
        'horasExtras',
        'compras',
        'adelantos',
        'transferencias',
      ] as const;
      const field = colFields[colIndex];
      const row = rows[rowIndex];
      if (row && field !== 'fullName') {
        handleUpdateRowField(row.id, field, String(cleaned));
      }
      return;
    }

    if (!isMultiCell) return;

    e.preventDefault();
    const pastedRows = applyExcelPasteToPayrollRows({
      pastedText,
      existingRows: rows,
      startRowIndex: rowIndex,
      startColIndex: colIndex,
      defaultBranch: defaultBranchName,
    });

    // Vincular automáticamente legajos y turnos de los nombres pegados
    const enriched = pastedRows.map((r) => {
      if (r.isManualSplit) return r;
      const matched = findMatchingLegajo(r);
      if (!matched) return r;
      return {
        ...r,
        legajoId: matched.id,
        employeeId: matched.employeeId,
        branchSplits: computeMonthlyBranchDistributionFromSchedule(matched, periodKey, branches),
      };
    });

    setRows(enriched);
    setHasUnsavedChanges(true);
    notify('Datos pegados desde Excel correctamente y recibos actualizados.', 'info');
  };

  // Edición manual de porcentajes por local de una fila
  const handleUpdateBranchSplitPercent = (rowId: string, branchName: string, nextPercent: number) => {
    const safePct = Math.max(0, Math.min(100, Math.round(Number(nextPercent) || 0)));
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const map = new Map<string, RRHHPayrollBranchSplit>();
        row.branchSplits.forEach((s) => map.set(s.branch, { ...s }));
        if (safePct > 0) {
          const existing = map.get(branchName);
          map.set(branchName, {
            branch: branchName,
            percent: safePct,
            shiftDays: existing?.shiftDays,
          });
        } else {
          map.delete(branchName);
        }
        return {
          ...row,
          branchSplits: Array.from(map.values()),
          isManualSplit: true,
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleSetSingleBranch100 = (rowId: string, branchName: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? { ...row, branchSplits: [{ branch: branchName, percent: 100 }], isManualSplit: true }
          : row
      )
    );
    setHasUnsavedChanges(true);
  };

  const handleResetRowSplitToSchedule = (rowId: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const matched = findMatchingLegajo(row);
        return {
          ...row,
          branchSplits: computeMonthlyBranchDistributionFromSchedule(matched, periodKey, branches),
          isManualSplit: false,
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  // Totales globales de la liquidación
  const summary = useMemo(() => {
    let totalBasico = 0;
    let totalBono = 0;
    let totalHsExtras = 0;
    let totalCompras = 0;
    let totalAdelantos = 0;
    let totalTransf = 0;
    let totalDevengado = 0;
    let totalDescuentos = 0;
    let totalNeto = 0;
    let invalidSplitCount = 0;

    rows.forEach((r) => {
      const t = computePayrollRowTotals(r);
      totalBasico += Number(r.basico) || 0;
      totalBono += Number(r.bono) || 0;
      totalHsExtras += Number(r.horasExtras) || 0;
      totalCompras += Number(r.compras) || 0;
      totalAdelantos += Number(r.adelantos) || 0;
      totalTransf += Number(r.transferencias) || 0;
      totalDevengado += t.costoDevengado;
      totalDescuentos += t.totalDescuentos;
      totalNeto += t.netoACobrar;

      if (t.costoDevengado > 0) {
        const splitSum = (r.branchSplits || []).reduce((acc, s) => acc + (Number(s.percent) || 0), 0);
        if (Math.round(splitSum) !== 100) {
          invalidSplitCount += 1;
        }
      }
    });

    const activeRowCount = rows.filter(
      (r) => r.fullName.trim() !== '' || computePayrollRowTotals(r).costoDevengado > 0
    ).length;

    return {
      totalBasico,
      totalBono,
      totalHsExtras,
      totalCompras,
      totalAdelantos,
      totalTransf,
      totalDevengado,
      totalDescuentos,
      totalNeto,
      activeRowCount,
      invalidSplitCount,
    };
  }, [rows]);

  // Vista previa de gastos consolidados a enviar a Costos & Finanzas
  const costSyncPreview = useMemo(() => {
    const actor = resolveActorDisplayName(userSession, undefined, effectiveEmployees);
    return buildConsolidatedBranchSalaryExpenses({
      periodKey,
      periodLabel: periodLabel.trim() || formatPeriodKeyToLabel(periodKey),
      rows,
      expenseDate: expenseDateOverride || getLastDayIsoOfPeriod(periodKey),
      categoryName: salaryCategoryName,
      registeredBy: actor,
      fallbackBranch: defaultBranchName,
    });
  }, [
    periodKey,
    periodLabel,
    rows,
    expenseDateOverride,
    salaryCategoryName,
    userSession,
    effectiveEmployees,
    defaultBranchName,
  ]);

  // Guardar liquidación en Firestore (rrhh_payrolls)
  const handleSavePayroll = async (extraMeta?: Partial<RRHHPayrollRecord>) => {
    setSavingPayroll(true);
    try {
      const actor = resolveActorDisplayName(userSession, undefined, effectiveEmployees);
      const record: RRHHPayrollRecord = {
        id: `payroll-${periodKey}`,
        periodKey,
        periodLabel: periodLabel.trim() || formatPeriodKeyToLabel(periodKey),
        companyName: companyName.trim() || 'Pampero Gran Mendoza',
        rows,
        createdAt: activeSavedRecord?.createdAt,
        lastSyncedToCostsAt: activeSavedRecord?.lastSyncedToCostsAt,
        lastSyncedBy: activeSavedRecord?.lastSyncedBy,
        syncedExpenseIds: activeSavedRecord?.syncedExpenseIds,
        updatedBy: actor,
        ...extraMeta,
      };
      const res = await saveRRHHPayroll(record);
      if (res.success) {
        setHasUnsavedChanges(false);
        if (!extraMeta) {
          notify(`Liquidación de ${record.periodLabel} guardada en el histórico.`);
        }
        return true;
      }
      notify(`No se pudo guardar la liquidación: ${res.error || 'Error desconocido'}`, 'error');
      return false;
    } finally {
      setSavingPayroll(false);
    }
  };

  // Confirmar y enviar sueldos consolidados a Costos & Finanzas (crm_expenses)
  const handleConfirmSendToCosts = async () => {
    if (costSyncPreview.length === 0) {
      notify('No hay montos devengados mayores a $0 para enviar a Costos.', 'error');
      return;
    }
    setSyncingCosts(true);
    try {
      const actor = resolveActorDisplayName(userSession, undefined, effectiveEmployees);
      const syncedIds: string[] = [];

      for (const item of costSyncPreview) {
        const res = await saveCRMExpense(item.expenseRecord);
        if (!res.success) {
          notify(`Error enviando gasto de ${item.branch}: ${res.error || 'Error'}`, 'error');
          return;
        }
        syncedIds.push(item.expenseId);
      }

      const nowIso = new Date().toISOString();
      await handleSavePayroll({
        lastSyncedToCostsAt: nowIso,
        lastSyncedBy: actor,
        syncedExpenseIds: syncedIds,
      });

      setShowCostSyncModal(false);
      notify(
        `Sueldos de ${periodLabel} enviados/actualizados en Costos & Finanzas (${costSyncPreview.length} ${
          costSyncPreview.length === 1 ? 'local' : 'locales'
        }).`
      );
    } finally {
      setSyncingCosts(false);
    }
  };

  const handlePrintAll = () => {
    const printable = rows.filter(
      (r) =>
        r.fullName.trim() !== '' ||
        computePayrollRowTotals(r).costoDevengado > 0 ||
        computePayrollRowTotals(r).totalDescuentos > 0
    );
    const listToPrint = printable.length > 0 ? printable : rows;
    printPayrollReceipts(
      listToPrint,
      companyName.trim() || 'Pampero Gran Mendoza',
      periodLabel.trim() || formatPeriodKeyToLabel(periodKey)
    );
  };

  const editingSplitRow = useMemo(
    () => rows.find((r) => r.id === editingSplitRowId) || null,
    [rows, editingSplitRowId]
  );

  // Lista completa de sucursales disponibles para distribuir manualmente
  const allSplitBranchOptions = useMemo(() => {
    const set = new Set<string>();
    configuredBranches.forEach((b) => set.add(b.name));
    editingSplitRow?.branchSplits.forEach((s) => {
      if (s.branch) set.add(s.branch);
    });
    return Array.from(set);
  }, [configuredBranches, editingSplitRow]);

  return (
    <div className="space-y-6">
      {/* Encabezado y controles globales del período */}
      <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-700" />
              <h3 className="text-base font-black text-stone-900 uppercase tracking-tight">
                Sueldos y Recibos
              </h3>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-stone-900 text-amber-300">
                Solo Admin
              </span>
              {hasUnsavedChanges && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                  Cambios sin guardar
                </span>
              )}
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              Carga masiva tipo Excel, recibos apaisados (Original + Duplicado) y envío prorrateado por turnos a Costos &amp; Finanzas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSavePayroll()}
              disabled={savingPayroll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-stone-900 hover:bg-black text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingPayroll ? 'Guardando...' : 'Guardar Liquidación'}
            </button>
            <button
              type="button"
              onClick={() => setShowCostSyncModal(true)}
              disabled={costSyncPreview.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar Sueldos a Costos por Local
            </button>
            <button
              type="button"
              onClick={handlePrintAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-400 hover:bg-amber-500 text-stone-950 rounded-xl text-xs font-black transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Todos los Recibos
            </button>
          </div>
        </div>

        {/* Feedback banner */}
        {feedback && (
          <div
            className={`px-5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 border-b ${
              feedback.type === 'error'
                ? 'bg-red-50 text-red-700 border-red-200'
                : feedback.type === 'info'
                ? 'bg-blue-50 text-blue-800 border-blue-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            <span className="flex items-center gap-2">
              {feedback.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              {feedback.text}
            </span>
            <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Campos globales del período + selector histórico */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                Razón Social / Empresa (aplica a todos los recibos)
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  setHasUnsavedChanges(true);
                }}
                placeholder="Ej: Pampero Gran Mendoza"
                className="w-full px-3 py-2 border border-stone-300 rounded-xl text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                Mes / Año (Período)
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="month"
                  value={periodKey}
                  onChange={(e) => handleSelectPeriod(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-xl text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
                />
              </div>
            </div>

            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                Texto del Período en Recibo
              </label>
              <input
                type="text"
                value={periodLabel}
                onChange={(e) => {
                  setPeriodLabel(e.target.value);
                  setHasUnsavedChanges(true);
                }}
                placeholder="Ej: Diciembre 2026"
                className="w-full px-3 py-2 border border-stone-300 rounded-xl text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
              />
            </div>
          </div>

          {/* Selector de liquidaciones históricas guardadas en Firestore */}
          {savedPayrolls.length > 0 && (
            <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-stone-500 mr-1">
                <History className="w-3.5 h-3.5" />
                Histórico guardado:
              </span>
              {savedPayrolls.map((rec) => {
                const isSelected = rec.periodKey === periodKey;
                const recDev = rec.rows.reduce(
                  (acc, r) => acc + computePayrollRowTotals(r).costoDevengado,
                  0
                );
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handleSelectPeriod(rec.periodKey)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                      isSelected
                        ? 'bg-stone-900 text-amber-300 border-stone-900'
                        : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    <span>{rec.periodLabel || rec.periodKey}</span>
                    <span className="text-[10px] opacity-75">
                      ({rec.rows.length} · {formatCurrencyCompact(recDev)})
                    </span>
                    {rec.lastSyncedToCostsAt && (
                      <CheckCircle2
                        className={`w-3 h-3 ${isSelected ? 'text-emerald-400' : 'text-emerald-600'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                Personal en liquidación
              </p>
              <p className="text-xl font-black text-stone-900 mt-0.5">{summary.activeRowCount}</p>
              <p className="text-[11px] text-stone-500">
                {activeSavedRecord?.lastSyncedToCostsAt
                  ? `Costos sync: ${new Date(activeSavedRecord.lastSyncedToCostsAt).toLocaleDateString('es-AR')}`
                  : 'Pendiente de enviar a Costos'}
              </p>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Devengado a Costos (Básico + Adic.)
              </p>
              <p className="text-xl font-black text-emerald-900 mt-0.5">
                {formatCurrencyCompact(summary.totalDevengado)}
              </p>
              <p className="text-[11px] text-emerald-700">
                Básico {formatCurrencyCompact(summary.totalBasico)} + Adic.{' '}
                {formatCurrencyCompact(summary.totalBono + summary.totalHsExtras)}
              </p>
            </div>
            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-800">
                Descuentos en Recibo
              </p>
              <p className="text-xl font-black text-rose-900 mt-0.5">
                {formatCurrencyCompact(summary.totalDescuentos)}
              </p>
              <p className="text-[11px] text-rose-700">
                Compras · Adelantos · Transferencias
              </p>
            </div>
            <div className="bg-stone-900 text-white rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                Total Neto a Cobrar
              </p>
              <p className="text-xl font-black text-amber-300 mt-0.5">
                {formatCurrencyCompact(summary.totalNeto)}
              </p>
              <p className="text-[11px] text-stone-300">
                Suma exacta impresa en los recibos
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabla Editable tipo Excel */}
      <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadFromLegajos}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors"
            >
              <Users className="w-3.5 h-3.5" />
              Traer empleados desde Legajos
            </button>
            <button
              type="button"
              onClick={handleRecalculateSchedules}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 rounded-lg text-xs font-bold transition-colors"
              title="Recalcula los % por local según Calendario Turnos del período seleccionado (respeta filas editadas manualmente)"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recalcular Turnos del Mes
            </button>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar Fila
            </button>
          </div>

          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg">
            <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
            Podés copiar y pegar directo desde Excel en cualquier celda (limpia $, puntos y comas).
          </p>
        </div>

        {summary.invalidSplitCount > 0 && (
          <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 text-xs font-semibold text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            Hay {summary.invalidSplitCount}{' '}
            {summary.invalidSplitCount === 1 ? 'empleado cuya' : 'empleados cuya'} distribución por local no suma 100%. Revisá la columna Distribución por Local antes de enviar a Costos.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[960px]">
            <thead>
              <tr className="bg-stone-100 text-stone-700 text-[10px] font-black uppercase tracking-wider">
                <th className="p-2 border border-stone-200 w-44">Nombre y Apellido</th>
                <th className="p-2 border border-stone-200 w-24 text-right">Básico ($)</th>
                <th className="p-2 border border-stone-200 bg-emerald-50 text-emerald-900 w-20 text-right">
                  Bono (+)
                </th>
                <th className="p-2 border border-stone-200 bg-emerald-50 text-emerald-900 w-20 text-right">
                  Hs Extras (+)
                </th>
                <th className="p-2 border border-stone-200 bg-rose-50 text-rose-900 w-20 text-right">
                  Compras (-)
                </th>
                <th className="p-2 border border-stone-200 bg-rose-50 text-rose-900 w-20 text-right">
                  Adelantos (-)
                </th>
                <th className="p-2 border border-stone-200 bg-rose-50 text-rose-900 w-20 text-right">
                  Transf. (-)
                </th>
                <th className="p-2 border border-stone-200 bg-stone-200/70 text-stone-950 w-28 text-right">
                  Neto a Cobrar
                </th>
                <th className="p-2 border border-stone-200 w-44">Distribución por Local</th>
                <th className="p-2 border border-stone-200 w-16 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIdx) => {
                const totals = computePayrollRowTotals(row);
                const splitSum = (row.branchSplits || []).reduce(
                  (acc, s) => acc + (Number(s.percent) || 0),
                  0
                );
                const splitOk = Math.round(splitSum) === 100;
                const isEditingSplit = editingSplitRowId === row.id;

                return (
                  <React.Fragment key={row.id}>
                    <tr className="hover:bg-stone-50/70 transition-colors">
                      {/* 0: Nombre y Apellido */}
                      <td className="p-0 border border-stone-200">
                        <input
                          type="text"
                          value={row.fullName}
                          onChange={(e) => handleUpdateRowField(row.id, 'fullName', e.target.value)}
                          onPaste={(e) => handleCellPaste(e, rowIdx, 0)}
                          placeholder="Juan Pérez"
                          className="w-full h-full px-2.5 py-2 text-xs font-bold text-stone-900 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-stone-700"
                        />
                      </td>
                      {/* 1: Básico */}
                      <td className="p-0 border border-stone-200">
                        <input
                          type="number"
                          step="0.01"
                          value={row.basico === 0 ? '' : row.basico}
                          onChange={(e) => handleUpdateRowField(row.id, 'basico', e.target.value)}
                          onPaste={(e) => handleCellPaste(e, rowIdx, 1)}
                          placeholder="0"
                          className="w-full h-full px-2 py-2 text-xs text-right font-semibold text-stone-900 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-stone-700 tabular-nums"
                        />
                      </td>
                      {/* 2: Bono (+) */}
                      <td className="p-0 border border-stone-200 bg-emerald-50/35">
                        <input
                          type="number"
                          step="0.01"
                          value={row.bono === 0 ? '' : row.bono}
                          onChange={(e) => handleUpdateRowField(row.id, 'bono', e.target.value)}
                          onPaste={(e) => handleCellPaste(e, rowIdx, 2)}
                          placeholder="0"
                          className="w-full h-full px-2 py-2 text-xs text-right font-semibold text-emerald-950 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-emerald-700 tabular-nums"
                        />
                      </td>
                      {/* 3: Hs Extras (+) */}
                      <td className="p-0 border border-stone-200 bg-emerald-50/35">
                        <input
                          type="number"
                          step="0.01"
                          value={row.horasExtras === 0 ? '' : row.horasExtras}
                          onChange={(e) =>
                            handleUpdateRowField(row.id, 'horasExtras', e.target.value)
                          }
                          onPaste={(e) => handleCellPaste(e, rowIdx, 3)}
                          placeholder="0"
                          className="w-full h-full px-2 py-2 text-xs text-right font-semibold text-emerald-950 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-emerald-700 tabular-nums"
                        />
                      </td>
                      {/* 4: Compras (-) */}
                      <td className="p-0 border border-stone-200 bg-rose-50/35">
                        <input
                          type="number"
                          step="0.01"
                          value={row.compras === 0 ? '' : row.compras}
                          onChange={(e) => handleUpdateRowField(row.id, 'compras', e.target.value)}
                          onPaste={(e) => handleCellPaste(e, rowIdx, 4)}
                          placeholder="0"
                          className="w-full h-full px-2 py-2 text-xs text-right font-semibold text-rose-950 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-rose-700 tabular-nums"
                        />
                      </td>
                      {/* 5: Adelantos (-) */}
                      <td className="p-0 border border-stone-200 bg-rose-50/35">
                        <input
                          type="number"
                          step="0.01"
                          value={row.adelantos === 0 ? '' : row.adelantos}
                          onChange={(e) =>
                            handleUpdateRowField(row.id, 'adelantos', e.target.value)
                          }
                          onPaste={(e) => handleCellPaste(e, rowIdx, 5)}
                          placeholder="0"
                          className="w-full h-full px-2 py-2 text-xs text-right font-semibold text-rose-950 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-rose-700 tabular-nums"
                        />
                      </td>
                      {/* 6: Transf. (-) */}
                      <td className="p-0 border border-stone-200 bg-rose-50/35">
                        <input
                          type="number"
                          step="0.01"
                          value={row.transferencias === 0 ? '' : row.transferencias}
                          onChange={(e) =>
                            handleUpdateRowField(row.id, 'transferencias', e.target.value)
                          }
                          onPaste={(e) => handleCellPaste(e, rowIdx, 6)}
                          placeholder="0"
                          className="w-full h-full px-2 py-2 text-xs text-right font-semibold text-rose-950 bg-transparent outline-none focus:bg-blue-50/70 focus:ring-2 focus:ring-inset focus:ring-rose-700 tabular-nums"
                        />
                      </td>
                      {/* 7: Neto a Cobrar (calculado) */}
                      <td className="px-2.5 py-2 border border-stone-200 bg-stone-50 text-right">
                        <div className="text-xs font-black text-stone-950 tabular-nums">
                          {formatCurrencyExact(totals.netoACobrar)}
                        </div>
                        <div className="text-[10px] text-emerald-700 font-semibold tabular-nums">
                          Costo: {formatCurrencyCompact(totals.costoDevengado)}
                        </div>
                      </td>
                      {/* 8: Distribución por Local */}
                      <td className="px-2.5 py-1.5 border border-stone-200">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1 min-w-0">
                            {(row.branchSplits || []).length === 0 ? (
                              <span className="text-[11px] text-amber-700 font-semibold">
                                Sin local ({defaultBranchName})
                              </span>
                            ) : (
                              row.branchSplits.map((sp) => (
                                <span
                                  key={sp.branch}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    splitOk
                                      ? 'bg-stone-100 text-stone-800 border-stone-200'
                                      : 'bg-amber-50 text-amber-900 border-amber-300'
                                  }`}
                                  title={
                                    sp.shiftDays
                                      ? `${sp.shiftDays} días en Calendario Turnos`
                                      : 'Distribución por sucursal'
                                  }
                                >
                                  <span className="truncate max-w-[110px]">
                                    {sp.branch.replace(/^Pampero\s+/i, '')}
                                  </span>
                                  <span className="text-emerald-700">{sp.percent}%</span>
                                </span>
                              ))
                            )}
                            <span className="text-[9px] uppercase font-bold text-stone-400">
                              {row.isManualSplit ? 'Manual' : 'Turnos'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingSplitRowId(isEditingSplit ? null : row.id)
                            }
                            className={`p-1.5 rounded-lg border transition-colors shrink-0 ${
                              isEditingSplit
                                ? 'bg-stone-900 text-amber-300 border-stone-900'
                                : 'bg-white hover:bg-stone-100 text-stone-600 border-stone-200'
                            }`}
                            title="Editar porcentajes por sucursal"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      {/* 9: Acciones */}
                      <td className="px-2 py-1.5 border border-stone-200 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              printPayrollReceipts(
                                [row],
                                companyName.trim() || 'Pampero Gran Mendoza',
                                periodLabel.trim() || formatPeriodKeyToLabel(periodKey)
                              )
                            }
                            className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-900 hover:text-white text-stone-700 transition-colors"
                            title="Imprimir recibo individual"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 transition-colors"
                            title="Quitar fila"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Editor inline de Distribución por Local */}
                    {isEditingSplit && (
                      <tr className="bg-stone-50">
                        <td colSpan={10} className="p-3.5 border border-stone-200">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <div className="flex items-center gap-2">
                              <Building2 className="w-4 h-4 text-stone-700" />
                              <span className="text-xs font-black text-stone-900 uppercase">
                                Distribución por Local — {row.fullName || 'Empleado sin nombre'}
                              </span>
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                                  splitOk
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                Suma: {Math.round(splitSum)}% {splitOk ? '✓' : '(debe sumar 100%)'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleResetRowSplitToSchedule(row.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-stone-300 hover:bg-stone-100 rounded-lg text-[11px] font-bold text-stone-700"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Restaurar desde Turnos
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSplitRowId(null)}
                                className="px-2.5 py-1 bg-stone-900 text-white rounded-lg text-[11px] font-bold"
                              >
                                Listo
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                            {allSplitBranchOptions.map((branchOpt) => {
                              const currentSplit = row.branchSplits.find(
                                (s) => s.branch === branchOpt
                              );
                              const pct = currentSplit?.percent || 0;
                              const proratedVal =
                                (totals.costoDevengado * pct) / 100;

                              return (
                                <div
                                  key={branchOpt}
                                  className="bg-white border border-stone-200 rounded-xl p-2.5 flex flex-col gap-1.5"
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-stone-800 truncate">
                                      {branchOpt}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleSetSingleBranch100(row.id, branchOpt)}
                                      className="text-[10px] font-bold text-blue-700 hover:underline shrink-0"
                                    >
                                      100%
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      value={pct === 0 ? '' : pct}
                                      onChange={(e) =>
                                        handleUpdateBranchSplitPercent(
                                          row.id,
                                          branchOpt,
                                          Number(e.target.value)
                                        )
                                      }
                                      placeholder="0"
                                      className="w-20 px-2 py-1 border border-stone-300 rounded-lg text-xs font-bold text-right tabular-nums"
                                    />
                                    <span className="text-xs font-bold text-stone-500">%</span>
                                    <span className="text-[11px] font-semibold text-emerald-700 ml-auto tabular-nums">
                                      {formatCurrencyCompact(proratedVal)}
                                    </span>
                                  </div>
                                  {currentSplit?.shiftDays ? (
                                    <span className="text-[10px] text-stone-400">
                                      {currentSplit.shiftDays} días en calendario del mes
                                    </span>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-stone-900 text-white text-xs font-black">
                <td className="p-2.5 border border-stone-800 uppercase">
                  Totales ({rows.length} {rows.length === 1 ? 'fila' : 'filas'})
                </td>
                <td className="p-2.5 border border-stone-800 text-right tabular-nums">
                  {formatCurrencyCompact(summary.totalBasico)}
                </td>
                <td className="p-2.5 border border-stone-800 text-right text-emerald-300 tabular-nums">
                  {formatCurrencyCompact(summary.totalBono)}
                </td>
                <td className="p-2.5 border border-stone-800 text-right text-emerald-300 tabular-nums">
                  {formatCurrencyCompact(summary.totalHsExtras)}
                </td>
                <td className="p-2.5 border border-stone-800 text-right text-rose-300 tabular-nums">
                  {formatCurrencyCompact(summary.totalCompras)}
                </td>
                <td className="p-2.5 border border-stone-800 text-right text-rose-300 tabular-nums">
                  {formatCurrencyCompact(summary.totalAdelantos)}
                </td>
                <td className="p-2.5 border border-stone-800 text-right text-rose-300 tabular-nums">
                  {formatCurrencyCompact(summary.totalTransf)}
                </td>
                <td className="p-2.5 border border-stone-800 text-right text-amber-300 tabular-nums">
                  {formatCurrencyExact(summary.totalNeto)}
                </td>
                <td colSpan={2} className="p-2.5 border border-stone-800 text-right text-[11px] text-emerald-300">
                  Devengado a Costos: {formatCurrencyCompact(summary.totalDevengado)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Modal / Panel de Confirmación de Envío a Costos & Finanzas */}
      {showCostSyncModal && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50">
              <div>
                <h4 className="text-base font-black text-stone-900 uppercase tracking-tight">
                  Enviar Sueldos a Costos &amp; Finanzas
                </h4>
                <p className="text-xs text-stone-500 mt-0.5">
                  Período {periodLabel} · Categoría <strong>{salaryCategoryName}</strong> · Tipo{' '}
                  <strong>Fijo</strong> · Naturaleza <strong>Indirecto</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCostSyncModal(false)}
                className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-900">
                <strong>Criterio contable aplicado:</strong> Se toma el{' '}
                <strong>costo real devengado (Básico + Bono + Hs Extras)</strong> sin restar
                compras, adelantos ni transferencias. Cada local usa un ID determinístico (
                <code className="font-mono text-[11px]">payroll_{periodKey}_local</code>) para
                actualizar el gasto si corregís un sueldo, sin generar duplicados.
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-bold text-stone-700">
                  Fecha de imputación del gasto en Costos:
                </label>
                <input
                  type="date"
                  value={expenseDateOverride}
                  onChange={(e) => setExpenseDateOverride(e.target.value)}
                  className="px-3 py-1.5 border border-stone-300 rounded-lg text-xs font-bold text-stone-900"
                />
              </div>

              <div className="space-y-3">
                {costSyncPreview.map((item) => (
                  <div
                    key={item.expenseId}
                    className="border border-stone-200 rounded-xl overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-black text-stone-900">{item.branch}</span>
                        <span className="ml-2 text-[10px] font-mono text-stone-500 bg-white border border-stone-200 px-1.5 py-0.5 rounded">
                          {item.expenseId}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-base font-black text-emerald-800 tabular-nums">
                          {formatCurrencyExact(item.totalAmount)}
                        </span>
                        <span className="ml-2 text-[11px] font-semibold text-stone-500">
                          ({item.employeeCount}{' '}
                          {item.employeeCount === 1 ? 'empleado' : 'empleados'})
                        </span>
                      </div>
                    </div>
                    <div className="px-4 py-2.5 bg-white divide-y divide-stone-100">
                      {item.breakdown.map((b, i) => (
                        <div
                          key={`${item.expenseId}-${i}`}
                          className="py-1 flex items-center justify-between text-xs"
                        >
                          <span className="font-semibold text-stone-700">
                            {b.fullName}{' '}
                            <span className="text-stone-400 font-normal">
                              ({b.percent}% de {formatCurrencyCompact(b.costoDevengado)})
                            </span>
                          </span>
                          <span className="font-bold text-stone-900 tabular-nums">
                            {formatCurrencyExact(b.proratedAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-stone-200 bg-stone-50 flex items-center justify-between gap-3">
              <div className="text-xs font-bold text-stone-700">
                Total a imputar en Costos:{' '}
                <span className="text-sm font-black text-emerald-800">
                  {formatCurrencyExact(
                    costSyncPreview.reduce((acc, item) => acc + item.totalAmount, 0)
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCostSyncModal(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSendToCosts}
                  disabled={syncingCosts}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {syncingCosts ? 'Enviando...' : 'Confirmar y Enviar a Costos'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Vista previa de Recibos de Sueldo (Original 30% + Duplicado 70%) */}
      <div className="bg-stone-100/80 rounded-2xl border border-stone-200 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-black text-stone-900 uppercase tracking-wider">
              Vista Previa de Recibos ({rows.length})
            </h4>
            <p className="text-xs text-stone-500">
              Formato apaisado idéntico a la plantilla: Original (30%) + línea de corte + Duplicado (70%), 1 recibo por hoja.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowReceiptsPreview((prev) => !prev)}
              className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-700"
            >
              {showReceiptsPreview ? 'Ocultar vista previa' : 'Mostrar vista previa'}
            </button>
            <button
              type="button"
              onClick={handlePrintAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-stone-900 hover:bg-black text-white rounded-lg text-xs font-bold"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Todos ({rows.length})
            </button>
          </div>
        </div>

        {showReceiptsPreview && (
          <div className="space-y-8">
            {rows.map((row, idx) => (
              <RRHHPayrollReceipt
                key={row.id}
                row={row}
                index={idx}
                companyName={companyName}
                periodLabel={periodLabel}
                onPrintSingle={() =>
                  printPayrollReceipts(
                    [row],
                    companyName.trim() || 'Pampero Gran Mendoza',
                    periodLabel.trim() || formatPeriodKeyToLabel(periodKey)
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
