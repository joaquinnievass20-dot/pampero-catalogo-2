import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CRMOrder,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
  UserSession,
} from '../../types';
import {
  deleteSalesBatchesBulk,
  deleteSalesCuentaCorriente,
  saveCRMOrder,
  saveSalesBatchesBulk,
  saveSalesCuentaCorriente,
  saveSalesCuentaCorrienteBulk,
  saveSalesHistorialCobrosBulk,
  subscribeToCRMOrders,
} from '../../services/firebase';
import {
  classifySalesPaymentBucket,
  formatARS,
  getTodayIsoLocal,
  SALES_CC_PAYMENT_METHODS,
  SALES_PAYMENT_BUCKET_LABELS,
  toSalesDisplayDate,
} from '../../utils/salesHelpers';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import {
  doComprobantesStructurallyMatch,
  isVoidedHistoryRecord,
  normalizeCuentaCorrientePaymentMethodInput,
  planReconcileBaseGeneralFromHistorialCobros,
  planSettleCuentaCorrientePayments,
  planSyncReceivablesFromBaseGeneral,
  planVoidCuentaCorrienteInvoice,
} from '../../utils/cuentaCorrienteHelpers';
import {
  DEFAULT_HISTORIAL_PAGOS_MASTER_TSV,
  planApplyHistorialPagosMaster,
} from '../../utils/historialPagosMasterReconcile';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Landmark,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Upload,
  Wrench,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ActionDropdownMenu } from '../shared/ActionDropdownMenu';
import { EditableZone } from '../shared/VisualEditorContext';
import { isSalesBaseAdmin } from '../../utils/salesBaseMaintenance';
import { ExcelColumnHeader } from './ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { ExcelColumnDef, useExcelTableFilters } from '../../utils/useExcelTableFilters';

interface SalesCuentaCorrienteTabProps {
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  batches: SalesBatchRecord[];
  allRows: SalesGeneralRow[];
  userSession: UserSession;
  externalSubView?: 'activas' | 'historial';
  onExternalSubViewChange?: (next: 'activas' | 'historial') => void;
}

const HIGHLIGHT_CLASSES: Record<string, string> = {
  none: 'bg-white',
  yellow: 'bg-yellow-100',
  orange: 'bg-orange-200/80',
  red: 'bg-rose-200/75',
  cyan: 'bg-cyan-100',
  green: 'bg-emerald-200/75',
};

export const SalesCuentaCorrienteTab: React.FC<SalesCuentaCorrienteTabProps> = ({
  cuentaCorriente,
  historialCobros,
  batches,
  allRows,
  userSession,
  externalSubView,
  onExternalSubViewChange,
}) => {
  const isJoaquinMaster = useMemo(() => isSalesBaseAdmin(userSession), [userSession]);
  const { employees, activeOperator } = useIndividualCollaborators();
  const [subView, setSubViewState] = useState<'activas' | 'historial'>(externalSubView || 'activas');
  useEffect(() => {
    if (externalSubView && externalSubView !== subView) {
      setSubViewState(externalSubView);
    }
  }, [externalSubView, subView]);
  const setSubView = (next: 'activas' | 'historial') => {
    setSubViewState(next);
    onExternalSubViewChange?.(next);
  };
  const [historyFilter, setHistoryFilter] = useState<'todas' | 'cobradas' | 'anuladas'>('todas');
  const [search, setSearch] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [voidTarget, setVoidTarget] = useState<SalesCuentaCorrienteRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [localDrafts, setLocalDrafts] = useState<Record<string, Partial<SalesCuentaCorrienteRecord>>>({});
  const localDraftsRef = useRef<Record<string, Partial<SalesCuentaCorrienteRecord>>>({});
  const batchesRef = useRef<SalesBatchRecord[]>(batches);
  const historialCobrosRef = useRef<SalesHistorialCobroRecord[]>(historialCobros);
  const crmOrdersRef = useRef<CRMOrder[]>(crmOrders);
  batchesRef.current = batches;
  historialCobrosRef.current = historialCobros;
  crmOrdersRef.current = crmOrders;

  const [showReconcilePreview, setShowReconcilePreview] = useState(false);
  const [reconcileProgress, setReconcileProgress] = useState<{ done: number; total: number } | null>(null);
  const [showMasterSyncModal, setShowMasterSyncModal] = useState(false);
  const [masterRawText, setMasterRawText] = useState<string>(DEFAULT_HISTORIAL_PAGOS_MASTER_TSV);
  const [showMasterPasteEditor, setShowMasterPasteEditor] = useState(false);
  const [masterFilter, setMasterFilter] = useState<'cambios' | 'todas' | 'anuladas' | 'sin_match'>('cambios');

  useEffect(() => {
    const unsub = subscribeToCRMOrders((list) => setCrmOrders(list));
    return () => unsub();
  }, []);

  // Combinar los registros en vivo de Firestore con cambios locales inmediatos (evita leer estado viejo al liquidar rápido)
  const effectiveCuentaCorriente = useMemo<SalesCuentaCorrienteRecord[]>(() => {
    return cuentaCorriente.map((item) => {
      const draft = localDrafts[item.id];
      const merged = draft ? { ...item, ...draft } : item;
      const normalizedPm = normalizeCuentaCorrientePaymentMethodInput(merged.medioPago);
      return normalizedPm !== (merged.medioPago || '')
        ? { ...merged, medioPago: normalizedPm }
        : merged;
    });
  }, [cuentaCorriente, localDrafts]);

  const effectiveCuentaCorrienteRef = useRef<SalesCuentaCorrienteRecord[]>(effectiveCuentaCorriente);
  effectiveCuentaCorrienteRef.current = effectiveCuentaCorriente;

  const filteredActive = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return effectiveCuentaCorriente;
    return effectiveCuentaCorriente.filter(
      (c) =>
        (c.cliente || '').toLowerCase().includes(q) ||
        (c.comprobante || '').toLowerCase().includes(q) ||
        (c.cuit || '').toLowerCase().includes(q) ||
        (c.observaciones || '').toLowerCase().includes(q)
    );
  }, [effectiveCuentaCorriente, search]);

  const historyStats = useMemo(() => {
    let cobradasCount = 0;
    let anuladasCount = 0;
    let totalCobrado = 0;
    historialCobros.forEach((h) => {
      if (isVoidedHistoryRecord(h)) {
        anuladasCount += 1;
      } else {
        cobradasCount += 1;
        totalCobrado += Number(h.monto) || 0;
      }
    });
    return { cobradasCount, anuladasCount, totalCobrado };
  }, [historialCobros]);

  const filteredHistory = useMemo(() => {
    const q = search.toLowerCase().trim();
    return historialCobros.filter((h) => {
      const voided = isVoidedHistoryRecord(h);
      if (historyFilter === 'cobradas' && voided) return false;
      if (historyFilter === 'anuladas' && !voided) return false;
      if (!q) return true;
      return (
        (h.cliente || '').toLowerCase().includes(q) ||
        (h.comprobante || '').toLowerCase().includes(q) ||
        (h.cuit || '').toLowerCase().includes(q) ||
        (h.observaciones || '').toLowerCase().includes(q)
      );
    });
  }, [historialCobros, search, historyFilter]);

  const activeColumns = useMemo<ExcelColumnDef<SalesCuentaCorrienteRecord>[]>(
    () => [
      { key: 'cuit', label: 'CUIT', getValue: (r) => r.cuit || '' },
      { key: 'cliente', label: 'Cliente', getValue: (r) => r.cliente || '' },
      { key: 'fechaFactura', label: 'Fecha de Fact', getValue: (r) => r.fechaFactura || '', isDate: true },
      { key: 'comprobante', label: 'Comprobante', getValue: (r) => r.comprobante || '' },
      { key: 'origen', label: 'Origen', getValue: (r) => r.origen || '' },
      {
        key: 'montoDeuda',
        label: 'Monto Deuda',
        getValue: (r) => String(Number(r.montoDeuda) || 0),
        isNumeric: true,
        align: 'right',
      },
      {
        key: 'fechaPago',
        label: 'Fecha de Pago',
        getValue: (r) => (r.fechaPagoIso ? toSalesDisplayDate(r.fechaPagoIso) : ''),
        isDate: true,
      },
      { key: 'medioPago', label: 'Medio de Pago', getValue: (r) => r.medioPago || '' },
      { key: 'observaciones', label: 'Observaciones', getValue: (r) => r.observaciones || '' },
      {
        key: 'estado',
        label: 'Estado',
        getValue: (r) => {
          const map: Record<string, string> = {
            none: 'Normal',
            yellow: 'Seña 50% / OP',
            orange: 'Revisar',
            red: 'Reclamar',
            green: 'Listo',
            cyan: 'Nota',
          };
          return map[r.highlightColor || 'none'] || 'Normal';
        },
        align: 'center',
      },
    ],
    []
  );

  const historyColumns = useMemo<ExcelColumnDef<SalesHistorialCobroRecord>[]>(
    () => [
      {
        key: 'estado',
        label: 'Estado',
        getValue: (h) => (isVoidedHistoryRecord(h) ? 'Anulada' : 'Cobrada'),
      },
      { key: 'cuit', label: 'CUIT', getValue: (h) => h.cuit || '' },
      { key: 'cliente', label: 'Cliente', getValue: (h) => h.cliente || '' },
      { key: 'fechaFactura', label: 'Fecha Factura', getValue: (h) => h.fechaFactura || '', isDate: true },
      { key: 'comprobante', label: 'Comprobante', getValue: (h) => h.comprobante || '' },
      { key: 'origen', label: 'Origen', getValue: (h) => h.origen || '' },
      {
        key: 'monto',
        label: 'Monto',
        getValue: (h) => String(Number(h.monto) || 0),
        isNumeric: true,
        align: 'right',
      },
      { key: 'fechaPago', label: 'Fecha Mov.', getValue: (h) => h.fechaPago || '', isDate: true },
      {
        key: 'medioPago',
        label: 'Medio / Motivo',
        getValue: (h) => (isVoidedHistoryRecord(h) ? 'ANULADA' : h.medioPago || ''),
      },
      { key: 'observaciones', label: 'Observaciones', getValue: (h) => h.observaciones || '' },
    ],
    []
  );

  const activeTable = useExcelTableFilters(filteredActive, activeColumns, {
    defaultThClassName: 'py-2.5 px-2.5',
  });
  const historyTable = useExcelTableFilters(filteredHistory, historyColumns, {
    defaultThClassName: 'py-2.5 px-3',
  });

  const totalDebt = useMemo(
    () => effectiveCuentaCorriente.reduce((s, c) => s + (Number(c.montoDeuda) || 0), 0),
    [effectiveCuentaCorriente]
  );

  const readyToSettleCount = useMemo(
    () =>
      effectiveCuentaCorriente.filter((c) => {
        const b = classifySalesPaymentBucket(c.medioPago);
        return Boolean(b && b !== 'cuentaCorriente');
      }).length,
    [effectiveCuentaCorriente]
  );

  // Diagnóstico en vivo entre Base_General y Cuenta_Corriente
  const syncDiagnostics = useMemo(
    () =>
      planSyncReceivablesFromBaseGeneral({
        allRows,
        cuentaCorriente: effectiveCuentaCorriente,
        historialCobros,
      }),
    [allRows, effectiveCuentaCorriente, historialCobros]
  );

  // Detecta en vivo facturas ya cobradas en Historial_Cobros que volvieron mal asignadas a Base_General
  const reconcilePlan = useMemo(
    () =>
      planReconcileBaseGeneralFromHistorialCobros({
        batches,
        historialCobros,
      }),
    [batches, historialCobros]
  );

  // Plan de sincronización exacta contra la planilla oficial de Historial de Pagos (93 facturas pre-cargadas o editable)
  const masterPlan = useMemo(
    () =>
      planApplyHistorialPagosMaster({
        rawMasterText: masterRawText,
        batches,
        historialCobros,
        cuentaCorriente: effectiveCuentaCorriente,
        actorName: resolveActorDisplayName(userSession, activeOperator, employees),
      }),
    [masterRawText, batches, historialCobros, effectiveCuentaCorriente, userSession, activeOperator, employees]
  );

  const masterPendingChangesCount =
    masterPlan.stats.baseInvoicesToUpdate +
    masterPlan.stats.voidedInvoicesRemovedFromBase +
    masterPlan.stats.historialToUpsertCount +
    masterPlan.stats.activeCCToClearCount;

  const filteredMasterReports = useMemo(() => {
    if (masterFilter === 'todas') return masterPlan.reports;
    if (masterFilter === 'anuladas') {
      return masterPlan.reports.filter((r) => r.paymentKind === 'anulada');
    }
    if (masterFilter === 'sin_match') {
      return masterPlan.reports.filter((r) => r.status === 'not_found_in_base');
    }
    return masterPlan.reports.filter(
      (r) => r.status === 'update_base' || r.status === 'void_base'
    );
  }, [masterPlan.reports, masterFilter]);

  const handleMasterFileUpload = async (file: File) => {
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const text = await file.text();
        setMasterRawText(text);
        return;
      }
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', raw: false });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) return;
      const ws = wb.Sheets[firstSheet];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
      const tsv = rows
        .map((row) =>
          (Array.isArray(row) ? row : [])
            .map((cell) => String(cell ?? '').replace(/[\t\r\n]+/g, ' ').trim())
            .join('\t')
        )
        .filter((line) => line.replace(/\t/g, '').trim().length > 0)
        .join('\n');
      setMasterRawText(tsv);
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: `❌ No se pudo leer el archivo: ${err?.message || String(err)}`,
      });
    }
  };

  const handleApplyMasterPlanilla = async () => {
    if (masterPendingChangesCount === 0) {
      setNotice({
        type: 'success',
        text: '✅ Todas las facturas de la planilla oficial ya están exactamente iguales en Base_General, Historial_Cobros y Cuenta Corriente.',
      });
      setShowMasterSyncModal(false);
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para aplicar la planilla oficial de Historial de Pagos en Base_General, Historial_Cobros y Cuenta Corriente.'
    );
    if (!auth.ok) return;
    const verifiedActor =
      auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsWorking(true);
    setReconcileProgress(null);
    setNotice(null);
    try {
      const freshPlan = planApplyHistorialPagosMaster({
        rawMasterText: masterRawText,
        batches: batchesRef.current,
        historialCobros: historialCobrosRef.current,
        cuentaCorriente: effectiveCuentaCorrienteRef.current,
        actorName: verifiedActor,
      });

      if (freshPlan.batchesToUpdate.length > 0) {
        const res = await saveSalesBatchesBulk(freshPlan.batchesToUpdate, (done, total) => {
          setReconcileProgress({ done, total });
        });
        if (!res.success) {
          setNotice({
            type: 'error',
            text: `❌ Error actualizando Base_General (${res.error || 'fallo de conexión'}). No se perdió ningún cierre.`,
          });
          return;
        }
      }

      if (freshPlan.batchIdsToDelete.length > 0) {
        const delRes = await deleteSalesBatchesBulk(freshPlan.batchIdsToDelete);
        if (!delRes.success) {
          setNotice({
            type: 'error',
            text: `❌ Error eliminando lotes vaciados por anulaciones (${delRes.error || 'fallo de conexión'}).`,
          });
          return;
        }
      }

      if (freshPlan.historialToSave.length > 0) {
        const histRes = await saveSalesHistorialCobrosBulk(freshPlan.historialToSave);
        if (!histRes.success) {
          setNotice({
            type: 'error',
            text: `❌ Error alineando Historial_Cobros (${histRes.error || 'fallo de conexión'}).`,
          });
          return;
        }
      }

      if (freshPlan.ccIdsToDelete.length > 0) {
        for (const ccId of freshPlan.ccIdsToDelete) {
          await deleteSalesCuentaCorriente(ccId);
        }
      }

      setShowMasterSyncModal(false);
      setNotice({
        type: 'success',
        text:
          `✅ ¡Planilla oficial aplicada! ` +
          `Base_General: ${freshPlan.stats.baseInvoicesToUpdate} factura(s) corregida(s) (${freshPlan.stats.baseRowsToUpdate} filas)` +
          (freshPlan.stats.voidedInvoicesRemovedFromBase > 0
            ? `, ${freshPlan.stats.voidedInvoicesRemovedFromBase} anulada(s) eliminada(s)`
            : '') +
          ` · Historial_Cobros: ${freshPlan.stats.historialToUpsertCount} registro(s) sincronizado(s)` +
          (freshPlan.stats.activeCCToClearCount > 0
            ? ` · Cuenta Corriente Activas: ${freshPlan.stats.activeCCToClearCount} deuda(s) cerrada(s).`
            : '.'),
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: `❌ Error inesperado aplicando la planilla: ${err?.message || String(err)}`,
      });
    } finally {
      setIsWorking(false);
      setReconcileProgress(null);
    }
  };

  const handleReconcileHistorialToBase = async () => {
    if (reconcilePlan.mismatchedInvoicesCount === 0 || reconcilePlan.batchesToUpdate.length === 0) {
      setNotice({
        type: 'success',
        text: '✅ Todos los cobros de Historial_Cobros ya están correctamente asignados en Base_General.',
      });
      setShowReconcilePreview(false);
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para corregir en Base_General los medios de pago de las facturas liquidadas en Historial_Cobros.'
    );
    if (!auth.ok) return;

    setIsWorking(true);
    setReconcileProgress({ done: 0, total: reconcilePlan.batchesToUpdate.length });
    setNotice(null);
    try {
      const plan = planReconcileBaseGeneralFromHistorialCobros({
        batches: batchesRef.current,
        historialCobros: historialCobrosRef.current,
      });
      if (plan.batchesToUpdate.length === 0) {
        setShowReconcilePreview(false);
        setNotice({
          type: 'success',
          text: '✅ No quedaron diferencias pendientes entre Historial_Cobros y Base_General.',
        });
        return;
      }

      const res = await saveSalesBatchesBulk(plan.batchesToUpdate, (done, total) => {
        setReconcileProgress({ done, total });
      });
      if (res && res.success === false) {
        setNotice({
          type: 'error',
          text: `❌ Error guardando correcciones en Base_General: ${res.error || 'Error desconocido'}`,
        });
        return;
      }

      setShowReconcilePreview(false);
      setNotice({
        type: 'success',
        text: `✅ ¡Corregido! Se actualizaron ${plan.mismatchedInvoicesCount} factura(s) (${plan.mismatchedRowsCount} filas · ${formatARS(plan.totalAmountAffected)}) en Base_General usando el medio de pago real de Historial_Cobros, sin tocar ni borrar ningún cierre nuevo.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: `❌ Error corrigiendo Base_General desde Historial_Cobros: ${err?.message || String(err)}`,
      });
    } finally {
      setIsWorking(false);
      setReconcileProgress(null);
    }
  };

  const voidTargetMatchingBaseRowsCount = useMemo(() => {
    if (!voidTarget) return 0;
    return allRows.filter((r) =>
      doComprobantesStructurallyMatch(r.factura, voidTarget.comprobante, r.tipoCliente, voidTarget.origen)
    ).length;
  }, [voidTarget, allRows]);

  const handleFieldChange = async (
    item: SalesCuentaCorrienteRecord,
    patch: Partial<SalesCuentaCorrienteRecord>
  ) => {
    const mergedDraft: Partial<SalesCuentaCorrienteRecord> = {
      ...(localDraftsRef.current[item.id] || {}),
      ...patch,
    };
    localDraftsRef.current = {
      ...localDraftsRef.current,
      [item.id]: mergedDraft,
    };
    setLocalDrafts((prev) => ({
      ...prev,
      [item.id]: mergedDraft,
    }));
    const res = await saveSalesCuentaCorriente({
      ...item,
      ...mergedDraft,
      updatedAt: new Date().toISOString(),
    });
    if (res && res.success === false) {
      setNotice({
        type: 'error',
        text: `❌ No se pudo guardar el cambio en ${item.comprobante}: ${res.error || 'Error de conexión'}.`,
      });
    }
  };

  // Sincronización segura desde Base_General (evita duplicados, anuladas y facturas ya cobradas)
  const handleImportarHistorialCC = async () => {
    setIsWorking(true);
    setNotice(null);
    try {
      const plan = planSyncReceivablesFromBaseGeneral({
        allRows,
        cuentaCorriente: effectiveCuentaCorriente,
        historialCobros,
      });

      if (plan.toAdd.length > 0) {
        const saveRes = await saveSalesCuentaCorrienteBulk(plan.toAdd);
        if (saveRes && saveRes.success === false) {
          setNotice({
            type: 'error',
            text: `❌ Error agregando facturas a Cuenta Corriente: ${saveRes.error || 'Error desconocido'}.`,
          });
          return;
        }
        const extra =
          plan.alreadySettledStillInBase.length > 0
            ? ` (Se omitieron ${plan.alreadySettledStillInBase.length} factura(s) que ya figuran como COBRADAS en Historial_Cobros.)`
            : '';
        setNotice({
          type: 'success',
          text: `✅ Búsqueda finalizada. Se agregaron ${plan.toAdd.length} factura(s) con deuda desde Base_General.${extra}`,
        });
      } else if (plan.alreadySettledStillInBase.length > 0) {
        setNotice({
          type: 'warning',
          text: `⚠️ No hay deudas nuevas por importar, pero hay ${plan.alreadySettledStillInBase.length} factura(s) ya cobradas en Historial_Cobros que aún tenían saldo en Base_General.`,
        });
      } else {
        setNotice({
          type: 'success',
          text: '🔍 Todo sincronizado. No se encontraron deudas faltantes en Base_General.',
        });
      }
    } finally {
      setIsWorking(false);
    }
  };

  // Ejecución/liquidación de cobros (individual o masiva) con verificación estricta antes de borrar deuda
  const executeSettlePayments = async (rowsToSettle: SalesCuentaCorrienteRecord[]) => {
    const validCandidates = rowsToSettle.filter((c) => Boolean(c.medioPago && c.medioPago.trim()));
    if (validCandidates.length === 0) {
      setNotice({
        type: 'warning',
        text: '⚠️ Seleccioná al menos un MEDIO DE PAGO en las filas que querés ejecutar.',
      });
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para ejecutar los pagos de Cuenta Corriente.'
    );
    if (!auth.ok) return;
    const verifiedSettler = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    const targetIds = new Set(validCandidates.map((c) => c.id));

    setIsWorking(true);
    setNotice(null);
    try {
      // Re-leer la versión más reciente después del modal de contraseña para evitar datos desactualizados
      const freshById = new Map<string, SalesCuentaCorrienteRecord>(
        effectiveCuentaCorrienteRef.current.map((c) => [c.id, c])
      );
      const freshToSettle: SalesCuentaCorrienteRecord[] = validCandidates.map((c) => {
        const latest = freshById.get(c.id) || c;
        const draft = localDraftsRef.current[c.id];
        return draft ? { ...latest, ...draft } : latest;
      });

      const plan = planSettleCuentaCorrientePayments({
        toSettle: freshToSettle,
        batches: batchesRef.current,
        crmOrders: crmOrdersRef.current,
        actorName: verifiedSettler,
      });

      if (plan.invalidPaymentRows.length > 0) {
        setNotice({
          type: 'error',
          text: `❌ Medio de pago inválido en ${plan.invalidPaymentRows.map((x) => `${x.comprobante} ("${x.medioPago}")`).join(', ')}. Elegí un medio válido antes de ejecutar.`,
        });
        return;
      }

      if (plan.settledHistory.length === 0) {
        setNotice({
          type: 'warning',
          text: '⚠️ No se encontró ningún cobro válido para ejecutar.',
        });
        return;
      }

      if (plan.batchesToUpdate.length > 0) {
        const batchRes = await saveSalesBatchesBulk(plan.batchesToUpdate);
        if (batchRes && batchRes.success === false) {
          setNotice({
            type: 'error',
            text: `❌ Error actualizando Base_General (${batchRes.error || 'error de guardado'}). No se borró ninguna deuda de Cuenta Corriente.`,
          });
          return;
        }
      }

      const histRes = await saveSalesHistorialCobrosBulk(plan.settledHistory);
      if (histRes && histRes.success === false) {
        setNotice({
          type: 'error',
          text: `❌ Error guardando Historial_Cobros (${histRes.error || 'error de guardado'}). Revisá la conexión antes de reintentar.`,
        });
        return;
      }

      if (plan.updatedCrmOrders.length > 0) {
        await Promise.all(plan.updatedCrmOrders.map((ord) => saveCRMOrder(ord)));
      }

      for (const id of plan.settledCCIds) {
        await deleteSalesCuentaCorriente(id);
      }

      const nextDrafts = { ...localDraftsRef.current };
      plan.settledCCIds.forEach((id) => delete nextDrafts[id]);
      targetIds.forEach((id) => {
        if (plan.settledCCIds.includes(id)) delete nextDrafts[id];
      });
      localDraftsRef.current = nextDrafts;
      setLocalDrafts(nextDrafts);

      const bucketSummary = (
        Object.entries(plan.settledBucketTotals) as Array<
          [keyof typeof plan.settledBucketTotals, number]
        >
      )
        .filter(([, amt]) => amt > 0)
        .map(([bk, amt]) => `${SALES_PAYMENT_BUCKET_LABELS[bk]}: ${formatARS(amt)}`)
        .join(' · ');

      const baseMsg =
        plan.matchedBaseRowsCount > 0
          ? `Se actualizaron ${plan.matchedBaseRowsCount} fila(s) en Base_General (${plan.matchedInvoicesCount} factura(s)${bucketSummary ? ` → ${bucketSummary}` : ''})`
          : 'Atención: no se encontraron filas en Base_General para esos comprobantes';

      const unmatchedNote =
        plan.unmatchedComprobantes.length > 0
          ? ` · Comprobantes sin coincidencia en Base_General: ${plan.unmatchedComprobantes.slice(0, 4).join(', ')}${plan.unmatchedComprobantes.length > 4 ? '...' : ''}`
          : '';

      const crmNote =
        plan.updatedCrmOrders.length > 0
          ? ` · Actualizadas ${plan.updatedCrmOrders.length} ficha(s) en Gestión.`
          : '';

      setNotice({
        type: plan.unmatchedComprobantes.length > 0 ? 'warning' : 'success',
        text: `✅ ¡PAGO EJECUTADO! Se liquidaron ${plan.settledHistory.length} comprobante(s) y pasaron a Historial_Cobros. ${baseMsg}${unmatchedNote}${crmNote}`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: `❌ Error inesperado al ejecutar pagos: ${err?.message || String(err)}`,
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleLiquidarCobros = async () => {
    const toSettle = effectiveCuentaCorrienteRef.current.filter((c) =>
      Boolean(c.medioPago && c.medioPago.trim())
    );
    await executeSettlePayments(toSettle);
  };

  // Anular factura rechazada: quita de Cuenta Corriente, borra sus filas de Base_General y deja registro ANULADA en Historial
  const handleConfirmVoidInvoice = async () => {
    if (!voidTarget) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para anular esta factura de Cuenta Corriente y Base_General.'
    );
    if (!auth.ok) return;
    const verifiedActor =
      auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsWorking(true);
    setNotice(null);
    try {
      const plan = planVoidCuentaCorrienteInvoice({
        ccRow: voidTarget,
        batches: batchesRef.current,
        crmOrders: crmOrdersRef.current,
        actorName: verifiedActor,
        reason: voidReason,
      });

      if (plan.batchesToUpdate.length > 0) {
        await saveSalesBatchesBulk(plan.batchesToUpdate);
      }
      if (plan.batchIdsToDelete.length > 0) {
        await deleteSalesBatchesBulk(plan.batchIdsToDelete);
      }
      await saveSalesHistorialCobrosBulk([plan.historyRecord]);
      if (plan.updatedCrmOrders.length > 0) {
        await Promise.all(plan.updatedCrmOrders.map((ord) => saveCRMOrder(ord)));
      }
      await deleteSalesCuentaCorriente(voidTarget.id);

      setNotice({
        type: 'success',
        text:
          `Factura ${voidTarget.comprobante} marcada como ANULADA. Se quitó de Cuenta Corriente` +
          (plan.removedBaseGeneralRows > 0
            ? ` y se eliminaron ${plan.removedBaseGeneralRows} fila(s) de Base_General.`
            : '.'),
      });
      setVoidTarget(null);
      setVoidReason('');
    } finally {
      setIsWorking(false);
    }
  };

  const handleExportExcel = () => {
    const data =
      subView === 'activas'
        ? filteredActive.map((c) => ({
            CUIT: c.cuit,
            CLIENTE: c.cliente,
            'FECHA DE FACT': c.fechaFactura,
            COMPROBANTE: c.comprobante,
            ORIGEN: c.origen,
            'MONTO DEUDA': c.montoDeuda,
            'FECHA DE PAGO': c.fechaPagoIso ? toSalesDisplayDate(c.fechaPagoIso) : '',
            'MEDIO DE PAGO': c.medioPago || '',
            OBSERVACIONES: c.observaciones || '',
          }))
        : filteredHistory.map((h) => ({
            ESTADO: isVoidedHistoryRecord(h) ? 'ANULADA' : 'COBRADA',
            CUIT: h.cuit,
            Cliente: h.cliente,
            'Fecha Factura': h.fechaFactura,
            Comprobante: h.comprobante,
            Origen: h.origen,
            Monto: isVoidedHistoryRecord(h) ? 0 : h.monto,
            'Monto Original': h.monto,
            'Fecha Movimiento': h.fechaPago,
            'Medio de Pago': h.medioPago,
            Observaciones: h.observaciones || '',
          }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, subView === 'activas' ? 'Cuenta_Corriente' : 'Historial_Cobros');
    XLSX.writeFile(wb, `${subView === 'activas' ? 'Cuenta_Corriente' : 'Historial_Cobros'}_${getTodayIsoLocal()}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* Compact Executive Command Bar */}
      <EditableZone id="sales.cc.commandBar" label="Barra Cuenta Corriente">
        <div className="bg-white p-3 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center p-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
              <button
                type="button"
                onClick={() => setSubView('activas')}
                className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5 transition-colors ${
                  subView === 'activas'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#6F6860] hover:text-[#18231C]'
                }`}
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>Deudas ({cuentaCorriente.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubView('historial')}
                className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5 transition-colors ${
                  subView === 'historial'
                    ? 'bg-[#18231C] text-[#FDB813]'
                    : 'text-[#6F6860] hover:text-[#18231C]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Historial ({historialCobros.length})</span>
              </button>
            </div>

            {subView === 'activas' ? (
              <span className="px-2.5 py-1 bg-amber-50 border border-amber-300 rounded-xs text-xs font-black text-[#18231C] tabular-nums">
                Deuda Total: {formatARS(totalDebt)}
              </span>
            ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2.5 py-1 bg-emerald-50 border border-emerald-300 rounded-xs text-xs font-black text-emerald-950 tabular-nums">
                  Cobrado: {formatARS(historyStats.totalCobrado)}
                </span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { key: 'todas', label: `Todas (${historialCobros.length})` },
                      { key: 'cobradas', label: `Cobradas (${historyStats.cobradasCount})` },
                      { key: 'anuladas', label: `Anuladas (${historyStats.anuladasCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setHistoryFilter(tab.key)}
                      className={`px-2 py-1 rounded-xs text-[10px] font-bold uppercase border cursor-pointer ${
                        historyFilter === tab.key
                          ? tab.key === 'anuladas'
                            ? 'bg-rose-700 text-white border-rose-700'
                            : 'bg-[#18231C] text-white border-[#18231C]'
                          : 'bg-white text-[#5C534A] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, CUIT, factura..."
                className="pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C] w-52"
              />
            </div>

            {subView === 'activas' && (
              <button
                type="button"
                disabled={isWorking || readyToSettleCount === 0}
                onClick={handleLiquidarCobros}
                className="px-3.5 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border border-[#18231C] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>LIQUIDAR COBROS {readyToSettleCount > 0 ? `(${readyToSettleCount})` : ''}</span>
              </button>
            )}

            {isJoaquinMaster && (
              <button
                type="button"
                disabled={isWorking}
                onClick={() => setShowMasterSyncModal(true)}
                className="px-3 py-1.5 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] border border-[#18231C] text-[11px] font-black uppercase tracking-wide rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Sincronizar Base_General e Historial_Cobros exactamente con la Planilla Oficial de Pagos"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>
                  Planilla Pagos
                  {masterPendingChangesCount > 0 ? ` (${masterPendingChangesCount})` : ''}
                </span>
              </button>
            )}

            {isJoaquinMaster ? (
              <ActionDropdownMenu
                label="Herramientas"
                icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                items={[
                  ...(subView === 'activas'
                    ? [
                        {
                          id: 'import-cc-history',
                          label: 'Importar Historial CC desde Base',
                          icon: <RefreshCw className={`w-3.5 h-3.5 ${isWorking ? 'animate-spin' : ''}`} />,
                          disabled: isWorking,
                          onClick: handleImportarHistorialCC,
                          title: 'Escanear Base_General por comprobantes con saldo en Cta Cte que falten acá',
                        },
                      ]
                    : []),
                  {
                    id: 'export-cc-excel',
                    label: subView === 'activas' ? 'Exportar Deudas a Excel' : 'Exportar Historial a Excel',
                    icon: <Download className="w-3.5 h-3.5" />,
                    dividerBefore: subView === 'activas',
                    onClick: handleExportExcel,
                  },
                ]}
              />
            ) : (
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Excel</span>
              </button>
            )}
          </div>
        </div>
      </EditableZone>

      {notice && (
        <div
          className={`p-3 rounded-xs text-xs font-bold border flex items-center justify-between gap-2 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-950'
              : notice.type === 'warning'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-emerald-50 border-emerald-300 text-emerald-950'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Cerrar aviso"
            className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Reconciliación quirúrgica: Historial_Cobros -> Base_General (solo Joaquín Nievas) */}
      {isJoaquinMaster && reconcilePlan.mismatchedInvoicesCount > 0 && (
        <div className="p-3.5 bg-amber-50 border-2 border-amber-400 rounded-xs text-xs text-amber-950 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <Wrench className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-black uppercase tracking-wide text-[11px] text-[#18231C]">
                  Detectamos {reconcilePlan.mismatchedInvoicesCount} factura(s) de Historial_Cobros mal asignadas en Base_General
                </p>
                <p className="text-[11px]">
                  Son cobros ya liquidados por <strong className="tabular-nums">{formatARS(reconcilePlan.totalAmountAffected)}</strong>{' '}
                  ({reconcilePlan.mismatchedRowsCount} filas) que al volver a Base_General quedaron en el medio de pago equivocado (ej. Mercado Pago en Crédito o todavía en Cuenta Corriente). Se corrigen directo desde Historial_Cobros sin tocar cierres nuevos.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isWorking}
              onClick={() => setShowReconcilePreview((v) => !v)}
              aria-expanded={showReconcilePreview}
              className="px-3 py-1.5 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>
                {showReconcilePreview
                  ? 'Ocultar detalle'
                  : `Revisar y Corregir en Base_General (${reconcilePlan.mismatchedInvoicesCount})`}
              </span>
            </button>
          </div>

          {showReconcilePreview && (
            <div className="bg-white border border-amber-300 rounded-xs overflow-hidden space-y-2.5 p-3">
              <div className="overflow-x-auto max-h-60 border border-[#E5E0D5] rounded-xs">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#18231C] sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2.5">Comprobante</th>
                      <th className="py-1.5 px-2.5">Cliente</th>
                      <th className="py-1.5 px-2.5">Fecha Pago</th>
                      <th className="py-1.5 px-2.5">En Base_General (Mal)</th>
                      <th className="py-1.5 px-2.5">En Historial_Cobros (Correcto)</th>
                      <th className="py-1.5 px-2.5 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {reconcilePlan.mismatchedInvoices.map((inv) => (
                      <tr key={inv.comprobante} className="hover:bg-amber-50/40">
                        <td className="py-1.5 px-2.5 font-mono font-bold whitespace-nowrap">{inv.comprobante}</td>
                        <td className="py-1.5 px-2.5 max-w-[180px] truncate" title={inv.cliente}>
                          {inv.cliente}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{inv.fechaPago}</td>
                        <td className="py-1.5 px-2.5 font-bold text-rose-700 whitespace-nowrap">
                          {inv.baseGeneralCurrentLabel}
                        </td>
                        <td className="py-1.5 px-2.5 font-bold text-emerald-800 whitespace-nowrap">
                          {inv.historialMedioPago} → {inv.expectedBucketLabel}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-black tabular-nums whitespace-nowrap">
                          {formatARS(inv.monto)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-bold text-[#5C534A]">
                  Solo se modifican los medios de pago y fechas de pago de estas {reconcilePlan.mismatchedInvoicesCount} factura(s) en Base_General.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={handleReconcileHistorialToBase}
                    className="px-3.5 py-2 bg-[#18231C] hover:bg-[#24362B] text-[#FDB813] text-[11px] font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isWorking ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>
                          {reconcileProgress
                            ? `Corrigiendo lote ${reconcileProgress.done} de ${reconcileProgress.total}...`
                            : 'Corrigiendo...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Sí, corregir ahora en Base_General</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => setShowReconcilePreview(false)}
                    className="px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold uppercase rounded-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Diagnóstico de Sincronización Cuenta_Corriente vs Base_General (solo Joaquín Nievas) */}
      {isJoaquinMaster &&
        subView === 'activas' &&
        (syncDiagnostics.toAdd.length > 0 ||
          syncDiagnostics.alreadySettledStillInBase.length > 0 ||
          Math.abs(syncDiagnostics.baseGeneralCcTotal - syncDiagnostics.activeCcTotal) > 10) && (
          <div className="p-3 bg-amber-50/90 border border-amber-300 rounded-xs text-[11px] text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-black uppercase tracking-wide text-[10px]">
                  Control de sincronización con Base_General
                </p>
                <p>
                  Deuda acá: <strong className="tabular-nums">{formatARS(syncDiagnostics.activeCcTotal)}</strong> · Saldo Cta. Cte. en Base_General:{' '}
                  <strong className="tabular-nums">{formatARS(syncDiagnostics.baseGeneralCcTotal)}</strong>
                  {syncDiagnostics.toAdd.length > 0 && (
                    <span>
                      {' '}
                      · Faltan traer <strong>{syncDiagnostics.toAdd.length}</strong> factura(s) desde Base_General.
                    </span>
                  )}
                  {syncDiagnostics.alreadySettledStillInBase.length > 0 && (
                    <span>
                      {' '}
                      · Hay <strong>{syncDiagnostics.alreadySettledStillInBase.length}</strong> factura(s) ya cobradas en Historial que siguen con saldo en Base_General.
                    </span>
                  )}
                </p>
              </div>
            </div>
            {syncDiagnostics.toAdd.length > 0 && (
              <button
                type="button"
                disabled={isWorking}
                onClick={handleImportarHistorialCC}
                className="px-2.5 py-1 bg-[#18231C] text-[#FDB813] text-[10px] font-black uppercase rounded-xs cursor-pointer shrink-0"
              >
                Traer {syncDiagnostics.toAdd.length} faltante(s)
              </button>
            )}
          </div>
        )}

      {/* Tabla */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        {subView === 'activas' ? (
          <>
            <ExcelTableFilterBar table={activeTable} totalCount={filteredActive.length} />
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[#FAF8F5] border-b-2 border-[#18231C] text-[10px] font-black uppercase text-[#18231C] sticky top-0 z-10">
                  <tr>
                    <ExcelColumnHeader {...activeTable.getHeaderProps('cuit')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('cliente')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('fechaFactura')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('comprobante')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('origen')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('montoDeuda')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('fechaPago')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('medioPago')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('observaciones')} />
                    <ExcelColumnHeader {...activeTable.getHeaderProps('estado', { thClassName: 'py-2.5 px-2' })} />
                    <th className="py-2.5 px-2 text-center">ACCIONES</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD4C9]">
                  {activeTable.rows.map((item) => {
                  const rowBg = HIGHLIGHT_CLASSES[item.highlightColor || 'none'] || 'bg-white';
                  const hasValidPaymentMethod = Boolean(
                    classifySalesPaymentBucket(item.medioPago) &&
                      classifySalesPaymentBucket(item.medioPago) !== 'cuentaCorriente'
                  );
                  return (
                    <tr key={item.id} className={`${rowBg} hover:brightness-95 transition-colors`}>
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{item.cuit || '-'}</td>
                      <td className="py-1.5 px-2.5 font-bold text-[#18231C] max-w-[200px] truncate">{item.cliente}</td>
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{item.fechaFactura}</td>
                      <td className="py-1.5 px-2.5 font-mono font-semibold whitespace-nowrap">{item.comprobante}</td>
                      <td className="py-1.5 px-2.5">{item.origen}</td>
                      <td className="py-1.5 px-2.5 text-right font-black text-[#18231C] tabular-nums whitespace-nowrap">
                        {formatARS(item.montoDeuda)}
                      </td>
                      <td className="py-1 px-2">
                        <input
                          type="date"
                          value={item.fechaPagoIso || ''}
                          onChange={(e) => handleFieldChange(item, { fechaPagoIso: e.target.value })}
                          className="px-2 py-1 text-[11px] border border-[#DCD4C9] rounded-xs bg-white outline-none"
                        />
                      </td>
                      <td className="py-1 px-2">
                        <select
                          value={item.medioPago || ''}
                          onChange={(e) => handleFieldChange(item, { medioPago: e.target.value })}
                          className={`px-2 py-1 text-[11px] font-bold border rounded-xs outline-none cursor-pointer ${
                            hasValidPaymentMethod
                              ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                              : 'bg-white border-[#DCD4C9] text-[#6F6860]'
                          }`}
                        >
                          <option value="">Elegir medio...</option>
                          {SALES_CC_PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1 px-2 min-w-[180px]">
                        <input
                          type="text"
                          defaultValue={item.observaciones || ''}
                          onBlur={(e) => {
                            if (e.target.value !== (item.observaciones || '')) {
                              handleFieldChange(item, { observaciones: e.target.value });
                            }
                          }}
                          placeholder="Ej: pagó 50%, reclamar..."
                          className="w-full px-2 py-1 text-[11px] border border-[#DCD4C9] rounded-xs bg-white/90 outline-none"
                        />
                      </td>
                      <td className="py-1 px-2">
                        <select
                          value={item.highlightColor || 'none'}
                          onChange={(e) =>
                            handleFieldChange(item, {
                              highlightColor: e.target.value as SalesCuentaCorrienteRecord['highlightColor'],
                            })
                          }
                          className="px-1.5 py-1 text-[10px] border border-[#DCD4C9] rounded-xs bg-white outline-none cursor-pointer"
                        >
                          <option value="none">Normal</option>
                          <option value="yellow">Seña 50% / OP</option>
                          <option value="orange">Revisar</option>
                          <option value="red">Reclamar</option>
                          <option value="green">Listo</option>
                          <option value="cyan">Nota</option>
                        </select>
                      </td>
                      <td className="py-1 px-2 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isWorking || !hasValidPaymentMethod}
                            onClick={() => executeSettlePayments([item])}
                            aria-label={`Ejecutar pago factura ${item.comprobante}`}
                            title={
                              hasValidPaymentMethod
                                ? `Ejecutar pago por ${item.medioPago} (actualiza Base_General e Historial)`
                                : 'Elegí primero un Medio de Pago para ejecutar este cobro'
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 bg-[#FDB813] hover:bg-amber-400 border border-[#18231C] text-[#18231C] rounded-xs text-[10px] font-black uppercase cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>Pagar</span>
                          </button>
                          {isJoaquinMaster && (
                            <button
                              type="button"
                              disabled={isWorking}
                              onClick={() => {
                                setVoidTarget(item);
                                setVoidReason('');
                              }}
                              aria-label={`Anular factura ${item.comprobante}`}
                              title="Anular factura rechazada (la quita de Cuenta Corriente y Base_General)"
                              className="inline-flex items-center gap-1 px-2 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 rounded-xs text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Anular</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {activeTable.rows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-xs text-[#6F6860]">
                      No hay cuentas corrientes pendientes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <>
            <ExcelTableFilterBar table={historyTable} totalCount={filteredHistory.length} />
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-emerald-50 border-b-2 border-emerald-700 text-[10px] font-black uppercase text-emerald-950 sticky top-0 z-10">
                  <tr>
                    <ExcelColumnHeader {...historyTable.getHeaderProps('estado')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('cuit')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('cliente')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('fechaFactura')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('comprobante')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('origen')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('monto')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('fechaPago')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('medioPago')} />
                    <ExcelColumnHeader {...historyTable.getHeaderProps('observaciones')} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {historyTable.rows.map((h) => {
                  const voided = isVoidedHistoryRecord(h);
                  return (
                    <tr
                      key={h.id}
                      className={voided ? 'bg-rose-50/50 hover:bg-rose-50/80' : 'hover:bg-emerald-50/30'}
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        {voided ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-rose-100 border border-rose-300 text-rose-900 rounded-xs text-[9px] font-black uppercase">
                            <Ban className="w-2.5 h-2.5" />
                            Anulada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xs text-[9px] font-black uppercase">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Cobrada
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono">{h.cuit || '-'}</td>
                      <td className="py-2 px-3 font-bold text-[#18231C]">{h.cliente}</td>
                      <td className="py-2 px-3 font-mono">{h.fechaFactura}</td>
                      <td className="py-2 px-3 font-mono font-semibold">{h.comprobante}</td>
                      <td className="py-2 px-3">{h.origen}</td>
                      <td
                        className={`py-2 px-3 text-right font-black tabular-nums ${
                          voided ? 'text-rose-700 line-through opacity-75' : 'text-emerald-800'
                        }`}
                      >
                        {formatARS(h.monto)}
                      </td>
                      <td className="py-2 px-3 font-mono">{h.fechaPago}</td>
                      <td className={`py-2 px-3 font-bold ${voided ? 'text-rose-800' : ''}`}>
                        {voided ? 'ANULADA' : h.medioPago}
                      </td>
                      <td className="py-2 px-3 text-[#6F6860]">{h.observaciones || '-'}</td>
                    </tr>
                  );
                })}
                {historyTable.rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-xs text-[#6F6860]">
                      Todavía no hay registros en esta vista del historial.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Modal de Confirmación: Anular Factura de Cuenta Corriente (solo Joaquín Nievas) */}
      {isJoaquinMaster && voidTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => !isWorking && setVoidTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Anular factura de Cuenta Corriente"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="bg-rose-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-200" />
                <h4 className="text-xs font-black uppercase tracking-wider">
                  Anular Factura de Cuenta Corriente
                </h4>
              </div>
              <button
                type="button"
                disabled={isWorking}
                onClick={() => setVoidTarget(null)}
                aria-label="Cerrar modal de anulación"
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-[#18231C]">{voidTarget.cliente}</span>
                  <span className="font-mono font-black text-rose-800">
                    {formatARS(voidTarget.montoDeuda)}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[#5C534A]">
                  Comprobante: <strong>{voidTarget.comprobante}</strong> · Fecha: {voidTarget.fechaFactura}
                </div>
              </div>

              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-950 rounded-xs text-[11px] leading-relaxed">
                Al confirmar, esta factura <strong>se quitará de Cuenta Corriente</strong> y{' '}
                <strong>
                  se eliminarán{' '}
                  {voidTargetMatchingBaseRowsCount > 0
                    ? `${voidTargetMatchingBaseRowsCount} fila(s)`
                    : 'sus filas coincidentes'}{' '}
                  de Base_General
                </strong>
                . Quedará registrada únicamente como <strong>ANULADA</strong> en Historial_Cobros (sin sumar deuda ni ventas).
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#18231C] mb-1">
                  Motivo de anulación (opcional)
                </label>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Ej: Factura rechazada por el cliente / Error de carga"
                  className="w-full px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-rose-700"
                />
              </div>

              <div className="pt-2 border-t border-[#ECE5DC] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setVoidTarget(null)}
                  className="px-3 py-1.5 bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] text-xs font-bold rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={handleConfirmVoidInvoice}
                  className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-black uppercase rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{isWorking ? 'Anulando...' : 'Confirmar Anulación'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Sincronización Exacta contra Planilla Oficial de Historial de Pagos (solo Joaquín Nievas) */}
      {isJoaquinMaster && showMasterSyncModal && (
        <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border-2 border-[#18231C] rounded-xs shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-[#18231C] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#FDB813]" />
                <span className="text-xs font-black uppercase tracking-wider">
                  Sincronizar Exacto con Planilla de Historial de Pagos ({masterPlan.stats.totalMasterInvoices} comprobantes)
                </span>
              </div>
              <button
                type="button"
                disabled={isWorking}
                onClick={() => setShowMasterSyncModal(false)}
                aria-label="Cerrar sincronizador de planilla"
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-[#18231C] leading-snug max-w-2xl">
                  Ya cargamos tu planilla oficial completa (<strong>{masterPlan.stats.totalMasterInvoices} comprobantes únicos</strong>
                  {masterPlan.duplicateRowsSkipped > 0
                    ? `, ${masterPlan.duplicateRowsSkipped} duplicado depurado`
                    : ''}
                  ). Al confirmar, cada factura coincidente quedará en <strong>Base_General</strong> y{' '}
                  <strong>Historial_Cobros</strong> con el <strong>mismo medio de pago y misma fecha de pago</strong> exactos (y las <strong>ANULADAS</strong> se limpiarán), sin tocar ningún otro cierre.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="px-2.5 py-1.5 bg-white hover:bg-neutral-50 border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Subir otro Excel/CSV</span>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleMasterFileUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowMasterPasteEditor((v) => !v)}
                    className="px-2.5 py-1.5 bg-white hover:bg-neutral-50 border border-[#DCD4C9] text-[#18231C] text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                  >
                    {showMasterPasteEditor ? 'Ocultar planilla cruda' : 'Editar / Pegar otra'}
                  </button>
                </div>
              </div>

              {showMasterPasteEditor && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-[#5C534A]">
                      Pegá aquí columnas (CUIT · Cliente · Fecha Factura · Comprobante · Origen · Monto · Fecha Pago · Medio de Pago)
                    </span>
                    <button
                      type="button"
                      onClick={() => setMasterRawText(DEFAULT_HISTORIAL_PAGOS_MASTER_TSV)}
                      className="text-[10px] font-bold underline text-[#18231C] cursor-pointer"
                    >
                      Restaurar planilla oficial cargada
                    </button>
                  </div>
                  <textarea
                    value={masterRawText}
                    onChange={(e) => setMasterRawText(e.target.value)}
                    rows={6}
                    className="w-full p-2.5 font-mono text-[10px] border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                  />
                </div>
              )}

              {/* Resumen numérico */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xs">
                  <div className="text-[10px] font-bold uppercase text-amber-900">Corregir Base_General</div>
                  <div className="text-base font-black text-[#18231C] tabular-nums">
                    {masterPlan.stats.baseInvoicesToUpdate}
                  </div>
                  <div className="text-[10px] text-amber-800 tabular-nums">
                    {masterPlan.stats.baseRowsToUpdate} fila(s)
                  </div>
                </div>
                <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-xs">
                  <div className="text-[10px] font-bold uppercase text-rose-900">Anuladas a limpiar</div>
                  <div className="text-base font-black text-rose-900 tabular-nums">
                    {masterPlan.stats.voidedInvoicesRemovedFromBase}
                  </div>
                  <div className="text-[10px] text-rose-800 tabular-nums">
                    {masterPlan.stats.voidedRowsRemovedFromBase} fila(s)
                  </div>
                </div>
                <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xs">
                  <div className="text-[10px] font-bold uppercase text-emerald-900">Ya exactas</div>
                  <div className="text-base font-black text-emerald-900 tabular-nums">
                    {masterPlan.stats.alreadyExactInvoices}
                  </div>
                  <div className="text-[10px] text-emerald-800">Sin cambios</div>
                </div>
                <div className="p-2.5 bg-sky-50 border border-sky-300 rounded-xs">
                  <div className="text-[10px] font-bold uppercase text-sky-900">Historial_Cobros</div>
                  <div className="text-base font-black text-sky-950 tabular-nums">
                    {masterPlan.stats.historialToUpsertCount}
                  </div>
                  <div className="text-[10px] text-sky-800">A alinear/sumar</div>
                </div>
                <div className="p-2.5 bg-purple-50 border border-purple-300 rounded-xs">
                  <div className="text-[10px] font-bold uppercase text-purple-900">Cta. Cte. Activas</div>
                  <div className="text-base font-black text-purple-950 tabular-nums">
                    {masterPlan.stats.activeCCToClearCount}
                  </div>
                  <div className="text-[10px] text-purple-800">A cerrar</div>
                </div>
                <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                  <div className="text-[10px] font-bold uppercase text-[#5C534A]">No en Base_General</div>
                  <div className="text-base font-black text-[#18231C] tabular-nums">
                    {masterPlan.stats.notFoundInBaseCount}
                  </div>
                  <div className="text-[10px] text-[#5C534A]">Solo en Historial</div>
                </div>
              </div>

              {/* Filtros de tabla de vista previa */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      {
                        key: 'cambios',
                        label: `Con cambios en Base (${masterPlan.stats.baseInvoicesToUpdate + masterPlan.stats.voidedInvoicesRemovedFromBase})`,
                      },
                      { key: 'todas', label: `Todas (${masterPlan.reports.length})` },
                      {
                        key: 'anuladas',
                        label: `Anuladas (${masterPlan.reports.filter((r) => r.paymentKind === 'anulada').length})`,
                      },
                      { key: 'sin_match', label: `Sin coincidencia (${masterPlan.stats.notFoundInBaseCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setMasterFilter(f.key)}
                      className={`px-2.5 py-1 rounded-xs text-[10px] font-bold uppercase border cursor-pointer ${
                        masterFilter === f.key
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-white text-[#5C534A] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tabla de vista previa */}
              <div className="overflow-x-auto max-h-72 border border-[#DCD4C9] rounded-xs">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#18231C] sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2.5">Comprobante</th>
                      <th className="py-1.5 px-2.5">Cliente</th>
                      <th className="py-1.5 px-2.5">Base_General Hoy</th>
                      <th className="py-1.5 px-2.5">Planilla Oficial (Exacto)</th>
                      <th className="py-1.5 px-2.5 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE5DC]">
                    {filteredMasterReports.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[#5C534A] font-medium">
                          No hay comprobantes en esta vista.
                        </td>
                      </tr>
                    ) : (
                      filteredMasterReports.map((rep, idx) => (
                        <tr key={`${rep.comprobante}-${idx}`} className="hover:bg-[#FAF8F5]">
                          <td className="py-1.5 px-2.5 font-mono font-bold whitespace-nowrap">
                            {rep.comprobante}
                          </td>
                          <td className="py-1.5 px-2.5 max-w-[180px] truncate" title={rep.cliente}>
                            {rep.cliente}
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span
                              className={
                                rep.status === 'update_base' || rep.status === 'void_base'
                                  ? 'font-bold text-rose-700'
                                  : rep.status === 'already_exact'
                                  ? 'font-bold text-emerald-700'
                                  : 'text-[#78716C]'
                              }
                            >
                              {rep.previousBaseSummary}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap font-bold text-[#18231C]">
                            <span className={rep.paymentKind === 'anulada' ? 'text-rose-800' : 'text-emerald-800'}>
                              {rep.newBaseSummary}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-black tabular-nums whitespace-nowrap">
                            {formatARS(rep.monto)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-4 py-3 bg-[#FAF8F5] border-t border-[#DCD4C9] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] font-bold text-[#5C534A]">
                {masterPendingChangesCount > 0
                  ? `Listo para aplicar: solo se actualizan las facturas de la planilla y el resto de Base_General queda intacto.`
                  : 'Todo coincide exactamente con la planilla oficial.'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setShowMasterSyncModal(false)}
                  className="px-3 py-1.5 bg-white hover:bg-neutral-50 border border-[#DCD4C9] text-[#18231C] text-xs font-bold rounded-xs cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={isWorking || masterPendingChangesCount === 0}
                  onClick={handleApplyMasterPlanilla}
                  className="px-4 py-1.5 bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border-2 border-[#18231C] text-xs font-black uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isWorking ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {reconcileProgress
                          ? `Aplicando lote ${reconcileProgress.done} de ${reconcileProgress.total}...`
                          : 'Aplicando...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Sí, aplicar Planilla Exacta ahora</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
