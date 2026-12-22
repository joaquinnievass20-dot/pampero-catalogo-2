import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BranchCashFloorConfig,
  CashWithdrawalStatus,
  DragonfishParserConfig,
  PettyCashMovement,
  RegisteredUser,
  SalesBatchRecord,
  SalesCashWithdrawalRecord,
  SalesCuentaCorrienteRecord,
  SalesModuleAppearanceConfig,
  UserSession,
} from '../../types';
import {
  deletePettyCashMovement,
  deleteSalesCashWithdrawal,
  savePettyCashMovement,
  saveSalesBatch,
  saveSalesBatchesBulk,
  saveSalesCashWithdrawal,
  saveSalesCashWithdrawalsBulk,
  saveSalesCuentaCorrienteBulk,
  subscribeToFirestoreUsers,
} from '../../services/firebase';
import {
  buildAutoFloorPettyCashMovement,
  buildAutoWithdrawalRecord,
  buildRoundingSurplusAdjustmentMovement,
  calculateAutoWithdrawalForClosing,
  computeBranchPettyCashBalance,
  computeBranchRoundingSurplus,
  DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  normalizeBranchCashFloorConfig,
  resolveBranchCashFloor,
} from '../../utils/autoWithdrawalHelpers';
import { RoundingSurplusEditModal } from '../shared/RoundingSurplusEditModal';
import {
  DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE,
  DEFAULT_CLOSING_SUMMARY_TEMPLATE,
  DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE,
  DEFAULT_DRAGONFISH_PARSER_CONFIG,
  DEFAULT_SALES_APPEARANCE_CONFIG,
  extractHoraGraf,
  formatARS,
  formatSalesLocalDisplay,
  getTodayIsoLocal,
  normalizeSalesLocal,
  parseDragonfishReport,
  rawInputToMatrix,
  renderClosingSummaryTemplate,
  toSalesDisplayDate,
  UnifiedProductDictionary,
} from '../../utils/salesHelpers';
import {
  applyWithdrawalReassignRecipient,
  applyWithdrawalRevertToPending,
  buildDeliveredWithdrawals,
  canUserConfirmWithdrawal,
  canUserDeleteWithdrawal,
  canUserEditWithdrawal,
  canUserManageDeliveredWithdrawal,
  getActorWithdrawalRoleLabel,
  getWithdrawalApprovers,
  getWithdrawalStatus,
  hasWithdrawalBeenEdited,
  resolveDefaultWithdrawalRecipient,
} from '../../utils/withdrawalHelpers';
import {
  WithdrawalEditedBadge,
  WithdrawalEditModal,
  WithdrawalHistoryTimeline,
} from './WithdrawalEditModal';
import {
  ensureBranchOperatorSession,
  isBranchAccountSession,
  requestBranchOperatorUnlock,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import {
  collectRealStaffAccounts,
  resolveCanonicalSellerName,
} from '../../utils/teamAccountsRules';
import {
  AlertTriangle,
  Banknote,
  Bell,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';

interface SalesCargaPublicoTabProps {
  branchNames: string[];
  branchDisplayNames?: string[];
  batches: SalesBatchRecord[];
  productDict: UnifiedProductDictionary;
  userSession: UserSession;
  parserConfig?: DragonfishParserConfig;
  appearanceConfig?: SalesModuleAppearanceConfig;
  cashWithdrawals?: SalesCashWithdrawalRecord[];
  cashFloorConfig?: BranchCashFloorConfig;
  pettyCashMovements?: PettyCashMovement[];
}

export const SalesCargaPublicoTab: React.FC<SalesCargaPublicoTabProps> = ({
  branchNames,
  branchDisplayNames = [],
  batches,
  productDict,
  userSession,
  parserConfig = DEFAULT_DRAGONFISH_PARSER_CONFIG,
  appearanceConfig = DEFAULT_SALES_APPEARANCE_CONFIG,
  cashWithdrawals = [],
  cashFloorConfig = DEFAULT_BRANCH_CASH_FLOOR_CONFIG,
  pettyCashMovements = [],
}) => {
  const displayLocal = (raw?: string) => formatSalesLocalDisplay(raw, branchDisplayNames);
  const { collaborators, employees, activeOperator, staffAccounts: hookStaffAccounts, registeredUsers: hookRegisteredUsers } =
    useIndividualCollaborators();
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>(hookRegisteredUsers);

  useEffect(() => {
    const unsubUsers = subscribeToFirestoreUsers((list) => {
      if (Array.isArray(list)) setRegisteredUsers(list);
    });
    return () => unsubUsers();
  }, []);

  const realStaffAccounts = useMemo(
    () =>
      hookStaffAccounts.length > 0
        ? hookStaffAccounts
        : collectRealStaffAccounts(employees, registeredUsers),
    [hookStaffAccounts, employees, registeredUsers]
  );

  const [selectedLocal, setSelectedLocal] = useState<string>('');
  const [vendedor, setVendedor] = useState<string>('General');

  const resolveDragonfishSeller = useMemo(
    () => (rawSeller: string) =>
      resolveCanonicalSellerName(rawSeller, realStaffAccounts, {
        fallback: vendedor || 'General',
        configuredBranchNames: branchDisplayNames,
        includeBranchLabels: false,
      }),
    [realStaffAccounts, vendedor, branchDisplayNames]
  );
  const defaultLocal = useMemo(() => {
    if (branchNames.length > 0) return normalizeSalesLocal(branchNames[0]);
    return 'CIUDAD';
  }, [branchNames]);

  const localOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branchNames.forEach((b) => set.add(normalizeSalesLocal(b)));
    return Array.from(set);
  }, [branchNames]);

  const [fallbackDate, setFallbackDate] = useState<string>(getTodayIsoLocal());
  const [rawPaste, setRawPaste] = useState<string>('');
  const [uploadedMatrix, setUploadedMatrix] = useState<unknown[][] | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [summaryModal, setSummaryModal] = useState<string | null>(null);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState<boolean>(false);
  const [duplicateDateLabel, setDuplicateDateLabel] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  // Retiros de Efectivo (Automáticos al cerrar caja según fondo fijo -> Tilde -> Entrega y Confirmación)
  const [retError, setRetError] = useState<string | null>(null);
  const [retNotice, setRetNotice] = useState<string | null>(null);
  const [retListBranchFilter, setRetListBranchFilter] = useState<string>('TODOS');
  const [retStatusFilter, setRetStatusFilter] = useState<'todos' | CashWithdrawalStatus>('todos');
  const [selectedRetIds, setSelectedRetIds] = useState<Record<string, boolean>>({});
  const [selectedDeliveredIds, setSelectedDeliveredIds] = useState<Record<string, boolean>>({});
  const [deliverRecipientEmailOrName, setDeliverRecipientEmailOrName] = useState<string>('');
  const [confirmDeliveryOpen, setConfirmDeliveryOpen] = useState<boolean>(false);
  const [reassignRecipientValue, setReassignRecipientValue] = useState<string>('');
  const [singleReassignRecipient, setSingleReassignRecipient] = useState<string>('');
  const [isHandingOver, setIsHandingOver] = useState<boolean>(false);
  const [isManagingDelivered, setIsManagingDelivered] = useState<boolean>(false);
  const [previewWithdrawal, setPreviewWithdrawal] = useState<SalesCashWithdrawalRecord | null>(null);
  const [withdrawalActionModal, setWithdrawalActionModal] = useState<{
    record: SalesCashWithdrawalRecord;
    mode: 'edit' | 'confirm';
  } | null>(null);
  const [confirmDeleteRetId, setConfirmDeleteRetId] = useState<string | null>(null);
  const [editingSurplusBranch, setEditingSurplusBranch] = useState<{
    branchKey: string;
    displayName: string;
    floorAmount: number;
    currentBalance: number;
    currentSurplus: number;
  } | null>(null);

  const effectiveCashFloorConfig = useMemo(
    () => normalizeBranchCashFloorConfig(cashFloorConfig),
    [cashFloorConfig]
  );

  const canDeleteWithdrawals = useMemo(
    () => canUserDeleteWithdrawal(userSession, activeOperator, employees),
    [userSession, activeOperator, employees]
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeMatrix = useMemo(() => {
    if (uploadedMatrix && uploadedMatrix.length > 0) return uploadedMatrix;
    if (rawPaste.trim()) return rawInputToMatrix(rawPaste);
    return [];
  }, [uploadedMatrix, rawPaste]);

  const previewResult = useMemo(() => {
    if (activeMatrix.length === 0) return null;
    return parseDragonfishReport(activeMatrix, {
      batchId: 'preview',
      local: selectedLocal || defaultLocal,
      vendedor: vendedor || 'General',
      fallbackDateIso: fallbackDate || getTodayIsoLocal(),
      productDict: productDict.byCode,
      parserConfig,
      resolveSellerName: resolveDragonfishSeller,
    });
  }, [activeMatrix, selectedLocal, defaultLocal, vendedor, fallbackDate, productDict, parserConfig, resolveDragonfishSeller]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: false });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
        raw: true,
      });
      setUploadedMatrix(rows);
      setUploadedFileName(file.name);
      setRawPaste('');

      // Auto-detectar sucursal si viene en "Base de Datos CIUDA / MAIPU / LUJAN"
      const parsedDetect = parseDragonfishReport(rows, {
        batchId: 'detect',
        local: selectedLocal || defaultLocal,
        vendedor: vendedor || 'General',
        fallbackDateIso: fallbackDate,
        productDict: productDict.byCode,
        parserConfig,
        resolveSellerName: resolveDragonfishSeller,
      });
      if (!selectedLocal && parsedDetect.detectedBranches.length > 0) {
        const hit = parsedDetect.detectedBranches[0];
        if (hit.includes('CIUDA')) setSelectedLocal('CIUDAD');
        else if (hit.includes('LUJAN')) setSelectedLocal('LUJAN DE CUYO');
        else if (hit.includes('MAIPU')) setSelectedLocal('MAIPU');
      }
    } catch (err: any) {
      setErrorMsg(`No se pudo leer el archivo: ${err?.message || String(err)}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearInput = () => {
    setRawPaste('');
    setUploadedMatrix(null);
    setUploadedFileName('');
    setErrorMsg(null);
  };

  const executeConsolidation = async (skipDuplicateCheck = false) => {
    setErrorMsg(null);
    if (!selectedLocal) {
      setErrorMsg('Elegí el NOMBRE DEL LOCAL antes de presionar ENVIAR.');
      return;
    }
    if (activeMatrix.length === 0) {
      setErrorMsg('Pegá el reporte de Dragonfish o subí el archivo Excel antes de enviar.');
      return;
    }

    const batchId = `pub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const parsed = parseDragonfishReport(activeMatrix, {
      batchId,
      local: selectedLocal,
      vendedor: vendedor || 'General',
      fallbackDateIso: fallbackDate || getTodayIsoLocal(),
      productDict: productDict.byCode,
      parserConfig,
      resolveSellerName: resolveDragonfishSeller,
    });

    if (parsed.rows.length === 0) {
      setErrorMsg('No se encontraron ventas válidas en el reporte pegado.');
      return;
    }

    const mainDateIso = parsed.rows[0].dateIso;
    const localNorm = normalizeSalesLocal(selectedLocal);

    if (!skipDuplicateCheck && parserConfig.confirmOnSameDayBranchDuplicate) {
      const existsSameDay = batches.some(
        (b) =>
          b.source === 'publico' &&
          normalizeSalesLocal(b.branch) === localNorm &&
          (b.dateIso === mainDateIso || b.rows.some((r) => r.dateIso === mainDateIso))
      );
      if (existsSameDay) {
        setDuplicateDateLabel(toSalesDisplayDate(mainDateIso));
        setDuplicateConfirmOpen(true);
        return;
      }
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para consolidar el cierre diario de salón.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsProcessing(true);
    try {
      const batch: SalesBatchRecord = {
        id: batchId,
        source: 'publico',
        branch: localNorm,
        dateIso: mainDateIso,
        rows: parsed.rows,
        createdBy: actorName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const res = await saveSalesBatch(batch);
      if (!res.success) {
        setErrorMsg(`Error guardando el cierre: ${res.error || 'Error desconocido'}`);
        return;
      }

      if (parsed.newReceivables.length > 0) {
        await saveSalesCuentaCorrienteBulk(parsed.newReceivables as SalesCuentaCorrienteRecord[]);
      }

      // Cálculo y generación AUTOMÁTICA del retiro según fondo fijo y redondeo en miles por local
      const branchFloor = resolveBranchCashFloor(effectiveCashFloorConfig, localNorm);
      const currentPcBalance = computeBranchPettyCashBalance(pettyCashMovements, localNorm);
      const currentRoundingSurplus = computeBranchRoundingSurplus(
        pettyCashMovements,
        localNorm,
        branchFloor
      );
      const autoCalc = calculateAutoWithdrawalForClosing({
        branch: localNorm,
        closingEfectivo: parsed.totals.ef,
        currentPettyCashBalance: currentPcBalance,
        floorAmount: branchFloor,
        autoWithdrawalEnabled: effectiveCashFloorConfig.autoWithdrawalEnabled,
        roundWithdrawalsToThousands: effectiveCashFloorConfig.roundWithdrawalsToThousands,
        roundingStep: effectiveCashFloorConfig.roundingStep,
        currentRoundingSurplus,
      });

      let generatedAutoWithdrawal: SalesCashWithdrawalRecord | null = null;
      if (autoCalc.shouldCreateWithdrawal && autoCalc.autoWithdrawalAmount > 0) {
        const autoRec = buildAutoWithdrawalRecord({
          batchId,
          branch: localNorm,
          dateIso: mainDateIso,
          amount: autoCalc.autoWithdrawalAmount,
          actorName,
          floorAmount: autoCalc.floorAmount,
          closingEfectivo: parsed.totals.ef,
          rawCalculatedAmount: autoCalc.rawWithdrawalAmount,
          roundingRemainderToCaja: autoCalc.roundingRemainder,
          roundingStepApplied: autoCalc.roundedToStep ? autoCalc.roundingStep : undefined,
        });
        const autoRes = await saveSalesCashWithdrawal(autoRec);
        if (autoRes.success) {
          generatedAutoWithdrawal = autoRec;
        }
      }

      if (Math.abs(autoCalc.pettyCashDelta) >= 0.01) {
        const floorPcMovement = buildAutoFloorPettyCashMovement({
          batchId,
          branchDisplayName: displayLocal(localNorm),
          dateIso: mainDateIso,
          delta: autoCalc.pettyCashDelta,
          actorName,
          floorAmount: autoCalc.floorAmount,
          roundingRemainder: autoCalc.roundingRemainder,
          roundingStep: autoCalc.roundedToStep ? autoCalc.roundingStep : undefined,
        });
        if (floorPcMovement) {
          await savePettyCashMovement(floorPcMovement);
        }
      }

      const existingDayWithdrawals = cashWithdrawals.filter(
        (w) =>
          w.dateIso === mainDateIso &&
          normalizeSalesLocal(w.local) === localNorm &&
          (!generatedAutoWithdrawal || w.id !== generatedAutoWithdrawal.id)
      );
      const dayWithdrawals = generatedAutoWithdrawal
        ? [generatedAutoWithdrawal, ...existingDayWithdrawals]
        : existingDayWithdrawals;
      const dayWithdrawalsTotal = dayWithdrawals.reduce(
        (sum, w) => sum + (Number(w.amount) || 0),
        0
      );
      const apartadoPorNames = Array.from(
        new Set(dayWithdrawals.map((w) => w.createdBy || w.responsible).filter(Boolean))
      ).join(', ');
      const deliveredRecipients = Array.from(
        new Set(
          dayWithdrawals
            .filter((w) => getWithdrawalStatus(w) !== 'pendiente_entrega' && w.deliveredTo)
            .map((w) => w.deliveredTo as string)
        )
      ).join(', ');
      const allPending =
        dayWithdrawals.length > 0 &&
        dayWithdrawals.every((w) => getWithdrawalStatus(w) === 'pendiente_entrega');
      const allDelivered =
        dayWithdrawals.length > 0 &&
        dayWithdrawals.every((w) => getWithdrawalStatus(w) !== 'pendiente_entrega');
      const estadoRetiros = allPending
        ? 'pendiente de entrega'
        : allDelivered
        ? `entregado a ${deliveredRecipients || 'Administración'}`
        : `entrega parcial (${deliveredRecipients || 'en proceso'})`;

      const summaryVars: Record<string, string | number> = {
        local: displayLocal(localNorm),
        fecha: toSalesDisplayDate(mainDateIso),
        comprobantes: parsed.invoices.length,
        items: parsed.rows.length,
        articulos: parsed.rows.length,
        efectivo: formatARS(parsed.totals.ef),
        debito: formatARS(parsed.totals.db),
        credito: formatARS(parsed.totals.cr),
        mp: formatARS(parsed.totals.mp),
        modo: formatARS(parsed.totals.md),
        ctacte: formatARS(parsed.totals.cc),
        cheques: formatARS(parsed.totals.ch),
        total: formatARS(parsed.totals.total),
        retiros_cantidad: dayWithdrawals.length,
        retiros_total: formatARS(dayWithdrawalsTotal),
        apartado_por: apartadoPorNames || 'Sin especificar',
        entregado_a: deliveredRecipients || 'Pendiente de entrega',
        estado_retiros: estadoRetiros,
        ctacte_nuevas: parsed.newReceivables.length,
      };

      const mainTemplate =
        (parserConfig.closingSummaryTemplate || '').trim() || DEFAULT_CLOSING_SUMMARY_TEMPLATE;
      let msg = renderClosingSummaryTemplate(mainTemplate, summaryVars);

      if (dayWithdrawals.length > 0) {
        const withdrawalsTemplate =
          (parserConfig.closingSummaryWithdrawalsLine || '').trim() ||
          DEFAULT_CLOSING_SUMMARY_WITHDRAWALS_LINE;
        msg += `\n\n${renderClosingSummaryTemplate(withdrawalsTemplate, summaryVars)}`;
      }

      if (parsed.newReceivables.length > 0) {
        const receivablesTemplate =
          (parserConfig.closingSummaryReceivablesLine || '').trim() ||
          DEFAULT_CLOSING_SUMMARY_RECEIVABLES_LINE;
        msg += `\n\n${renderClosingSummaryTemplate(receivablesTemplate, summaryVars)}`;
      }

      if (generatedAutoWithdrawal) {
        const roundingLine =
          autoCalc.roundedToStep && autoCalc.roundingRemainder > 0
            ? `\n• Dejar en caja del local (sobrante de cambio): ${formatARS(autoCalc.roundingRemainder)} (no se toca, se suma al próximo cierre).`
            : autoCalc.roundedToStep && autoCalc.pettyCashDelta < 0
            ? `\n• Se aplicaron ${formatARS(Math.abs(autoCalc.pettyCashDelta))} de sobrante acumulado previo en caja.`
            : '';
        msg +=
          `\n\n💸 INSTRUCCIÓN DE EFECTIVO (${displayLocal(localNorm)}):\n` +
          `• Separar en sobre: ${formatARS(generatedAutoWithdrawal.amount)}${autoCalc.roundedToStep ? ` (redondo en ${formatARS(autoCalc.roundingStep)})` : ''}` +
          roundingLine +
          `\n• Saldo en caja del local: ${formatARS(autoCalc.projectedPettyCashBalance)} (Fondo fijo: ${formatARS(autoCalc.floorAmount)} · Queda pendiente para tildar entrega).`;
      } else if (autoCalc.enabled && parsed.totals.ef > 0) {
        msg += `\n\n🏦 INSTRUCCIÓN DE EFECTIVO (${displayLocal(localNorm)}): No separar retiro hoy ($0). ${autoCalc.explanation}`;
      }

      setSummaryModal(msg);
      if (generatedAutoWithdrawal) {
        showRetToast(
          autoCalc.roundingRemainder > 0
            ? `Separar ${formatARS(generatedAutoWithdrawal.amount)} (redondo) · ${formatARS(autoCalc.roundingRemainder)} quedan en la caja de ${displayLocal(localNorm)}.`
            : `Retiro automático de ${formatARS(generatedAutoWithdrawal.amount)} generado en pendientes (${displayLocal(localNorm)}). Tildalo abajo cuando se lo entreguen al Admin o Encargado.`
        );
      } else if (autoCalc.enabled && parsed.totals.ef > 0 && autoCalc.pettyCashDelta > 0) {
        showRetToast(
          `Sin retiro a separar hoy en ${displayLocal(localNorm)}: ${formatARS(autoCalc.pettyCashDelta)} quedaron acumulados en la caja del local.`
        );
      }
      setRawPaste('');
      setUploadedMatrix(null);
      setUploadedFileName('');
      setSelectedLocal('');
    } finally {
      setIsProcessing(false);
    }
  };

  // Lógica exacta de actualizarHorasHistoricas ("NO USAR")
  const handleActualizarHorasHistoricas = async () => {
    setErrorMsg(null);
    if (!selectedLocal) {
      setErrorMsg('Te olvidaste de elegir el NOMBRE DEL LOCAL antes de actualizar las horas.');
      return;
    }
    if (activeMatrix.length === 0) {
      setErrorMsg('No hay reporte pegado o subido para extraer las horas.');
      return;
    }

    const parsed = parseDragonfishReport(activeMatrix, {
      batchId: 'hours-lookup',
      local: selectedLocal,
      vendedor: 'General',
      fallbackDateIso: fallbackDate,
      parserConfig,
    });

    const detectedCount = Object.keys(parsed.hoursMap).length;
    if (detectedCount === 0) {
      setErrorMsg('No se detectaron comprobantes con formato de hora (HH:mm:ss) en este reporte.');
      return;
    }

    const localNorm = normalizeSalesLocal(selectedLocal);
    const modifiedBatches: SalesBatchRecord[] = [];
    let updatedRowsCount = 0;

    batches.forEach((b) => {
      let batchChanged = false;
      const nextRows = (b.rows || []).map((r) => {
        const rowLocal = normalizeSalesLocal(r.local);
        const comp = String(r.factura || '').trim().toUpperCase();
        const foundHour = parsed.hoursMap[comp];
        if (comp && foundHour && rowLocal === localNorm && (!r.hora || r.hora.trim() === '')) {
          batchChanged = true;
          updatedRowsCount++;
          return {
            ...r,
            hora: foundHour,
            horaGraf: extractHoraGraf(foundHour),
          };
        }
        return r;
      });
      if (batchChanged) {
        modifiedBatches.push({
          ...b,
          rows: nextRows,
          updatedAt: new Date().toISOString(),
        });
      }
    });

    if (modifiedBatches.length > 0) {
      setIsProcessing(true);
      try {
        await saveSalesBatchesBulk(modifiedBatches);
        setSummaryModal(
          `✅ ¡ÉXITO (NO USAR · Horas Históricas)!\n\n` +
            `Se cruzaron los datos validando el local '${localNorm}' y se inyectaron las horas exactas a ${updatedRowsCount} filas en Base_General.\n\n` +
            `Ya podés limpiar la carga y continuar.`
        );
        handleClearInput();
      } finally {
        setIsProcessing(false);
      }
    } else {
      setSummaryModal(
        `🔍 Búsqueda finalizada.\n\nNo se encontraron ventas sin hora para actualizar del local '${localNorm}'.`
      );
    }
  };

  const recentPublicBatches = useMemo(
    () => batches.filter((b) => b.source === 'publico').slice(0, 8),
    [batches]
  );

  const previewDayWithdrawals = useMemo(() => {
    const targetDate = previewResult?.rows[0]?.dateIso || fallbackDate || getTodayIsoLocal();
    const targetLocal = normalizeSalesLocal(selectedLocal || defaultLocal);
    return cashWithdrawals.filter(
      (w) => w.dateIso === targetDate && normalizeSalesLocal(w.local) === targetLocal
    );
  }, [cashWithdrawals, previewResult, fallbackDate, selectedLocal, defaultLocal]);

  const previewWithdrawalsTotal = useMemo(
    () => previewDayWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [previewDayWithdrawals]
  );

  const previewAutoWithdrawal = useMemo(() => {
    if (!previewResult) return null;
    const targetLocal = normalizeSalesLocal(selectedLocal || defaultLocal);
    const floorAmount = resolveBranchCashFloor(effectiveCashFloorConfig, targetLocal);
    const currentBalance = computeBranchPettyCashBalance(pettyCashMovements, targetLocal);
    const currentRoundingSurplus = computeBranchRoundingSurplus(
      pettyCashMovements,
      targetLocal,
      floorAmount
    );
    return calculateAutoWithdrawalForClosing({
      branch: targetLocal,
      closingEfectivo: previewResult.totals.ef,
      currentPettyCashBalance: currentBalance,
      floorAmount,
      autoWithdrawalEnabled: effectiveCashFloorConfig.autoWithdrawalEnabled,
      roundWithdrawalsToThousands: effectiveCashFloorConfig.roundWithdrawalsToThousands,
      roundingStep: effectiveCashFloorConfig.roundingStep,
      currentRoundingSurplus,
    });
  }, [previewResult, selectedLocal, defaultLocal, effectiveCashFloorConfig, pettyCashMovements]);

  const approverOptions = useMemo(
    () => getWithdrawalApprovers(employees, registeredUsers),
    [employees, registeredUsers]
  );

  // Nunca preseleccionar a otra persona (ej: approverOptions[0]).
  // Solo se preselecciona automáticamente si el usuario actual autenticado ES un aprobador (ej: Gustavo -> Gustavo).
  const defaultSelfRecipient = useMemo(
    () => resolveDefaultWithdrawalRecipient(approverOptions, userSession, activeOperator, employees),
    [approverOptions, userSession, activeOperator, employees]
  );

  const effectiveRecipientValue = useMemo(() => {
    if (deliverRecipientEmailOrName) return deliverRecipientEmailOrName;
    return defaultSelfRecipient;
  }, [deliverRecipientEmailOrName, defaultSelfRecipient]);

  const selectedDeliveryRecipient = useMemo(
    () =>
      approverOptions.find(
        (opt) =>
          (opt.email && opt.email === effectiveRecipientValue) ||
          opt.name === effectiveRecipientValue
      ) || null,
    [approverOptions, effectiveRecipientValue]
  );

  const withdrawalCounts = useMemo(() => {
    const byBranch = cashWithdrawals.filter(
      (w) => retListBranchFilter === 'TODOS' || normalizeSalesLocal(w.local) === retListBranchFilter
    );
    let pendiente = 0;
    let entregado = 0;
    let confirmado = 0;
    byBranch.forEach((w) => {
      const st = getWithdrawalStatus(w);
      if (st === 'pendiente_entrega') pendiente += 1;
      else if (st === 'entregado') entregado += 1;
      else confirmado += 1;
    });
    return { total: byBranch.length, pendiente, entregado, confirmado };
  }, [cashWithdrawals, retListBranchFilter]);

  const filteredWithdrawals = useMemo(() => {
    return cashWithdrawals.filter((w) => {
      if (retListBranchFilter !== 'TODOS' && normalizeSalesLocal(w.local) !== retListBranchFilter) {
        return false;
      }
      if (retStatusFilter !== 'todos' && getWithdrawalStatus(w) !== retStatusFilter) {
        return false;
      }
      return true;
    });
  }, [cashWithdrawals, retListBranchFilter, retStatusFilter]);

  const selectablePendingWithdrawals = useMemo(
    () => filteredWithdrawals.filter((w) => getWithdrawalStatus(w) === 'pendiente_entrega'),
    [filteredWithdrawals]
  );

  const selectedPendingWithdrawals = useMemo(
    () => selectablePendingWithdrawals.filter((w) => selectedRetIds[w.id]),
    [selectablePendingWithdrawals, selectedRetIds]
  );

  const selectedPendingTotal = useMemo(
    () => selectedPendingWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [selectedPendingWithdrawals]
  );

  const selectableDeliveredWithdrawals = useMemo(
    () =>
      filteredWithdrawals.filter((w) =>
        canUserManageDeliveredWithdrawal(w, userSession, activeOperator, employees)
      ),
    [filteredWithdrawals, userSession, activeOperator, employees]
  );

  const selectedDeliveredWithdrawals = useMemo(
    () => selectableDeliveredWithdrawals.filter((w) => selectedDeliveredIds[w.id]),
    [selectableDeliveredWithdrawals, selectedDeliveredIds]
  );

  const selectedDeliveredTotal = useMemo(
    () => selectedDeliveredWithdrawals.reduce((s, w) => s + (Number(w.amount) || 0), 0),
    [selectedDeliveredWithdrawals]
  );

  const showRetToast = (msg: string) => {
    setRetNotice(msg);
    setTimeout(() => setRetNotice(null), 5000);
  };

  const handleToggleSelectRet = (id: string) => {
    setSelectedRetIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleSelectDelivered = (id: string) => {
    setSelectedDeliveredIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleSelectAllVisible = () => {
    if (selectablePendingWithdrawals.length > 0 && retStatusFilter !== 'entregado') {
      const allSelected = selectablePendingWithdrawals.every((w) => selectedRetIds[w.id]);
      if (allSelected) {
        setSelectedRetIds({});
      } else {
        const next: Record<string, boolean> = {};
        selectablePendingWithdrawals.forEach((w) => {
          next[w.id] = true;
        });
        setSelectedRetIds(next);
      }
      return;
    }

    if (selectableDeliveredWithdrawals.length > 0) {
      const allSelected = selectableDeliveredWithdrawals.every((w) => selectedDeliveredIds[w.id]);
      if (allSelected) {
        setSelectedDeliveredIds({});
      } else {
        const next: Record<string, boolean> = {};
        selectableDeliveredWithdrawals.forEach((w) => {
          next[w.id] = true;
        });
        setSelectedDeliveredIds(next);
      }
    }
  };

  const handleRequestDeliverConfirmation = () => {
    setRetError(null);
    if (selectedPendingWithdrawals.length === 0) return;
    if (!selectedDeliveryRecipient) {
      setRetError('Seleccioná explícitamente qué Administrador o Encargado recibe el efectivo antes de continuar.');
      return;
    }
    setConfirmDeliveryOpen(true);
  };

  const handleDeliverSelectedWithdrawals = async () => {
    if (selectedPendingWithdrawals.length === 0) return;
    const recipient = selectedDeliveryRecipient;
    if (!recipient) {
      setRetError('Seleccioná a qué Administrador o Encargado le estás entregando el dinero.');
      return;
    }

    setConfirmDeliveryOpen(false);
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      `Validá tu usuario para entregar ${selectedPendingWithdrawals.length} retiro(s) a ${recipient.name}.`
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    setIsHandingOver(true);
    try {
      const updatedRecords = buildDeliveredWithdrawals(
        selectedPendingWithdrawals,
        recipient,
        actorName
      );
      const res = await saveSalesCashWithdrawalsBulk(
        updatedRecords,
        `${actorName} entregó ${updatedRecords.length} retiro(s) por ${formatARS(selectedPendingTotal)} a ${recipient.name} (pendiente de confirmación).`
      );
      if (!res.success) {
        setRetError(`Error al registrar entrega: ${res.error || 'Desconocido'}`);
        return;
      }
      setSelectedRetIds({});
      showRetToast(
        `Entrega registrada (${updatedRecords.length} retiro(s) · ${formatARS(selectedPendingTotal)}). Se envió notificación a ${recipient.name} para que lo confirme.`
      );
    } finally {
      setIsHandingOver(false);
    }
  };

  const handleReassignDeliveredWithdrawals = async (
    targetItems: SalesCashWithdrawalRecord[],
    targetRecipientKey: string
  ) => {
    setRetError(null);
    if (targetItems.length === 0) return;
    const newRecipient = approverOptions.find(
      (opt) => (opt.email && opt.email === targetRecipientKey) || opt.name === targetRecipientKey
    );
    if (!newRecipient) {
      setRetError('Elegí el nuevo receptor (Administrador o Encargado) antes de reasignar.');
      return;
    }

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      `Validá tu usuario para reasignar ${targetItems.length} retiro(s) a ${newRecipient.name}.`
    );
    if (!auth.ok) return;
    const effectiveOp = auth.operatorName || activeOperator;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, effectiveOp, employees);
    const actorRole = getActorWithdrawalRoleLabel(userSession, effectiveOp, employees);

    setIsManagingDelivered(true);
    try {
      const updated = applyWithdrawalReassignRecipient(targetItems, newRecipient, {
        actorName,
        actorRole,
      });
      const res = await saveSalesCashWithdrawalsBulk(
        updated,
        `${actorName} (${actorRole}) reasignó ${updated.length} retiro(s) a ${newRecipient.name}.`
      );
      if (!res.success) {
        setRetError(`No se pudo reasignar: ${res.error || 'Error de conexión'}`);
        return;
      }
      setSelectedDeliveredIds({});
      setReassignRecipientValue('');
      if (previewWithdrawal && updated.length === 1 && previewWithdrawal.id === updated[0].id) {
        setPreviewWithdrawal(updated[0]);
      }
      showRetToast(
        `Se reasignaron ${updated.length} retiro(s) a ${newRecipient.name}. Ahora le aparecerán para confirmar.`
      );
    } finally {
      setIsManagingDelivered(false);
    }
  };

  const handleRevertDeliveredWithdrawals = async (targetItems: SalesCashWithdrawalRecord[]) => {
    setRetError(null);
    if (targetItems.length === 0) return;

    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      `Validá tu usuario para devolver ${targetItems.length} retiro(s) a Pendiente en local.`
    );
    if (!auth.ok) return;
    const effectiveOp = auth.operatorName || activeOperator;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, effectiveOp, employees);
    const actorRole = getActorWithdrawalRoleLabel(userSession, effectiveOp, employees);

    setIsManagingDelivered(true);
    try {
      const updated = applyWithdrawalRevertToPending(targetItems, {
        actorName,
        actorRole,
      });
      const res = await saveSalesCashWithdrawalsBulk(
        updated,
        `${actorName} (${actorRole}) devolvió ${updated.length} retiro(s) a Pendiente en local.`
      );
      if (!res.success) {
        setRetError(`No se pudo revertir: ${res.error || 'Error de conexión'}`);
        return;
      }
      setSelectedDeliveredIds({});
      if (previewWithdrawal && updated.length === 1 && previewWithdrawal.id === updated[0].id) {
        setPreviewWithdrawal(updated[0]);
      }
      showRetToast(
        `Se devolvieron ${updated.length} retiro(s) a "Pendientes en local". Ya se pueden volver a entregar al receptor correcto.`
      );
    } finally {
      setIsManagingDelivered(false);
    }
  };

  const handleSaveWithdrawalUpdate = async (
    updated: SalesCashWithdrawalRecord,
    auditDescription: string
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await saveSalesCashWithdrawalsBulk([updated], auditDescription);
    if (res.success) {
      if (previewWithdrawal?.id === updated.id) {
        setPreviewWithdrawal(updated);
      }
      showRetToast(auditDescription);
    }
    return res;
  };

  const handleExportWithdrawalsXlsx = () => {
    const wsRows = filteredWithdrawals.map((w) => {
      const st = getWithdrawalStatus(w);
      const edited = hasWithdrawalBeenEdited(w);
      const lastEdit = w.editHistory && w.editHistory.length > 0 ? w.editHistory[w.editHistory.length - 1] : null;
      return {
        'Fecha Retiro Caja': w.fecha,
        Hora: w.hora,
        Local: w.local,
        'Apartado por': w.createdBy || w.responsible,
        Motivo: w.concept,
        'Monto Original': typeof w.originalAmount === 'number' ? w.originalAmount : Number(w.amount) || 0,
        Monto: Number(w.amount) || 0,
        Corregido: edited ? `Sí (${w.editHistory?.length || 1})` : 'No',
        'Última Corrección': lastEdit
          ? `${lastEdit.editedBy} (${lastEdit.editedByRole}) · ${lastEdit.editedFecha} ${lastEdit.editedHora} · ${lastEdit.reason}`
          : '-',
        Estado:
          st === 'confirmado'
            ? 'Confirmado'
            : st === 'entregado'
            ? 'Entregado (Falta confirmar)'
            : 'Pendiente en local',
        'Entregado a': w.deliveredTo || '-',
        'Fecha Entrega': w.deliveredFecha ? `${w.deliveredFecha} ${w.deliveredHora || ''}`.trim() : '-',
        'Confirmado por': w.confirmedBy || (w.signatureDataUrl ? w.responsible : '-'),
        'Fecha Confirmación': w.confirmedFecha
          ? `${w.confirmedFecha} ${w.confirmedHora || ''}`.trim()
          : '-',
      };
    });
    const ws = XLSX.utils.json_to_sheet(wsRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Planilla_Retiros');
    XLSX.writeFile(wb, `Planilla_Retiros_${retListBranchFilter}_${getTodayIsoLocal()}.xlsx`);
  };

  const handleDeleteWithdrawal = async (item: SalesCashWithdrawalRecord) => {
    if (!canUserDeleteWithdrawal(userSession, activeOperator, employees)) return;
    setConfirmDeleteRetId(null);
    await deleteSalesCashWithdrawal(item.id);
    if (item.linkedPettyCashId) {
      await deletePettyCashMovement(item.linkedPettyCashId).catch(() => {});
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabecera estilo Carga_Público */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#ECE5DC]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-[#18231C] mb-1 bg-[#FDB813]/35 px-2 py-0.5 border border-[#18231C]/30 rounded-xs">
                NOMBRE DEL LOCAL *
              </label>
              <select
                value={selectedLocal}
                onChange={(e) => setSelectedLocal(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold border-2 border-[#18231C] rounded-xs bg-amber-50 text-[#18231C] outline-none cursor-pointer"
              >
                <option value="">Seleccionar sucursal...</option>
                {localOptions.map((loc) => (
                  <option key={loc} value={loc}>
                    {displayLocal(loc)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                Vendedor respaldo (si el reporte no trae Nombre)
              </label>
              <input
                type="text"
                list="sales-publico-collaborators"
                value={vendedor}
                onChange={(e) => setVendedor(e.target.value)}
                placeholder="General"
                className="w-full px-3 py-2 text-xs font-semibold border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none focus:border-[#B9522F]"
              />
              <datalist id="sales-publico-collaborators">
                <option value="General" />
                {collaborators.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-[#6F6860] mb-1">
                Fecha Respaldo (si falta en el reporte)
              </label>
              <input
                type="date"
                value={fallbackDate}
                onChange={(e) => setFallbackDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none focus:border-[#B9522F]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => executeConsolidation(false)}
              style={{
                backgroundColor: appearanceConfig.sendButtonBg || '#FDB813',
                color: appearanceConfig.sendButtonText || '#18231C',
              }}
              className="px-6 py-3 hover:brightness-105 border-2 border-[#18231C] font-black text-xs uppercase tracking-widest rounded-xs shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{isProcessing ? 'PROCESANDO...' : appearanceConfig.sendButtonLabel || 'ENVIAR'}</span>
            </button>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleActualizarHorasHistoricas}
              title="Solo para completar la hora exacta en reportes históricos que ya estaban cargados previamente sin hora (cruza Local + Comprobante)"
              className="px-4 py-3 bg-[#FDB813]/40 hover:bg-[#FDB813]/70 text-[#18231C] border border-amber-700 font-black text-[11px] uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{appearanceConfig.noUsarButtonLabel || 'NO USAR (Horas Históricas)'}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 p-3 bg-red-50 border border-red-300 text-red-900 rounded-xs text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Zona de pegado o subida Excel Dragonfish */}
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 px-3 py-1 bg-[#FDB813]/50 border border-[#18231C] rounded-xs text-[11px] font-black uppercase text-[#18231C]">
              Pegar reporte Dragonfish aquí abajo (o subir Excel .xlsx / .xls)
            </span>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#FDB813] text-[11px] font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Subir Excel Dragonfish</span>
              </button>
              {(rawPaste || uploadedMatrix) && (
                <button
                  type="button"
                  onClick={handleClearInput}
                  className="px-3 py-1.5 bg-white hover:bg-red-50 border border-[#DCD4C9] text-red-700 text-[11px] font-bold uppercase rounded-xs flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpiar</span>
                </button>
              )}
            </div>
          </div>

          {uploadedFileName ? (
            <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xs flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-xs font-bold text-[#18231C]">
                    Archivo cargado: {uploadedFileName}
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    {activeMatrix.length} filas leídas · Listo para consolidar con ENVIAR
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearInput}
                className="text-xs font-bold text-red-700 hover:underline cursor-pointer"
              >
                Cambiar archivo
              </button>
            </div>
          ) : (
            <textarea
              value={rawPaste}
              onChange={(e) => setRawPaste(e.target.value)}
              rows={8}
              placeholder={
                'Copiá las celdas del reporte "Comprobantes de ventas con detalle" de Dragonfish y pegalas acá con Ctrl+V...\nTambién podés subir directamente el archivo .xlsx/.xls usando el botón "Subir Excel Dragonfish".'
              }
              className="w-full p-3 font-mono text-[11px] border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] focus:bg-white outline-none focus:border-[#18231C]"
            />
          )}
        </div>
      </div>

      {/* Vista previa automática antes de enviar */}
      {previewResult && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>
                Vista Previa Detectada: {previewResult.invoices.length} comprobantes · {previewResult.rows.length} artículos ·{' '}
                {previewResult.totals.units} prendas
              </span>
            </h4>
            <span className="text-sm font-black text-[#18231C] bg-amber-100 px-3 py-1 rounded-xs border border-amber-300">
              TOTAL: {formatARS(previewResult.totals.total)}
            </span>
          </div>

          {(previewResult.diagnostics.detectedBrutoColumn ||
            previewResult.diagnostics.skippedVueltoLines > 0 ||
            previewResult.diagnostics.unrecognizedPaymentLines.length > 0) && (
            <div className="text-[11px] text-[#4A453F] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-3 py-2 flex flex-wrap items-center gap-3">
              {previewResult.diagnostics.detectedBrutoColumn && (
                <span>Columna <strong>BRUTO</strong> detectada (descuentos aplicados)</span>
              )}
              {previewResult.diagnostics.skippedVueltoLines > 0 && (
                <span>· {previewResult.diagnostics.skippedVueltoLines} líneas de <strong>VUELTO</strong> ignoradas</span>
              )}
              {previewResult.diagnostics.unrecognizedPaymentLines.length > 0 && (
                <span className="text-red-700 font-bold">
                  · ⚠️ {previewResult.diagnostics.unrecognizedPaymentLines.length} líneas de pago sin regla conocida (revisar en Panel de Control &gt; Módulo Venta)
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px]">
            {[
              { label: 'Efectivo', val: previewResult.totals.ef },
              { label: 'Débito', val: previewResult.totals.db },
              { label: 'Crédito', val: previewResult.totals.cr },
              { label: 'Mercado Pago', val: previewResult.totals.mp },
              { label: 'MODO', val: previewResult.totals.md },
              { label: 'Cta. Cte.', val: previewResult.totals.cc },
              { label: 'Cheques', val: previewResult.totals.ch },
            ].map((m) => (
              <div key={m.label} className="p-2 bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs">
                <span className="text-[10px] font-bold text-[#6F6860] block">{m.label}</span>
                <span className="font-black text-[#18231C] tabular-nums">{formatARS(m.val)}</span>
              </div>
            ))}
          </div>

          {previewAutoWithdrawal && (
            <div className="bg-emerald-50/75 border-2 border-emerald-300 rounded-xs p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-950">
                  Instrucción de Efectivo al Enviar ({displayLocal(previewAutoWithdrawal.branchNormalized)})
                </span>
                <span className="text-[10px] text-emerald-900 font-black uppercase">
                  {previewAutoWithdrawal.shouldCreateWithdrawal
                    ? previewAutoWithdrawal.roundedToStep
                      ? `Redondo en ${formatARS(previewAutoWithdrawal.roundingStep)}`
                      : 'Se generará en pendientes de entrega'
                    : 'Sin retiro a separar hoy'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="bg-white border border-emerald-200 rounded-xs px-3 py-2">
                  <span className="text-[10px] font-black uppercase tracking-wide text-[#6F6860] block">
                    1) Separar en sobre (retiro)
                  </span>
                  <span className="text-lg font-black font-mono text-emerald-900 tabular-nums block leading-tight mt-0.5">
                    {formatARS(previewAutoWithdrawal.autoWithdrawalAmount)}
                  </span>
                  {previewAutoWithdrawal.roundedToStep &&
                    previewAutoWithdrawal.rawWithdrawalAmount !== previewAutoWithdrawal.autoWithdrawalAmount && (
                      <span className="text-[10px] text-[#6F6860] block mt-0.5">
                        Cálculo sin redondeo: <strong className="font-mono">{formatARS(previewAutoWithdrawal.rawWithdrawalAmount)}</strong>
                      </span>
                    )}
                </div>

                <div className="bg-white border border-amber-200 rounded-xs px-3 py-2">
                  <span className="text-[10px] font-black uppercase tracking-wide text-[#6F6860] block">
                    2) Queda en caja del local (no se toca)
                  </span>
                  <span className="text-lg font-black font-mono text-[#B9522F] tabular-nums block leading-tight mt-0.5">
                    {formatARS(previewAutoWithdrawal.roundingRemainder)}
                  </span>
                  <span className="text-[10px] text-[#6F6860] block mt-0.5">
                    {previewAutoWithdrawal.pettyCashDelta > 0
                      ? `Suma +${formatARS(previewAutoWithdrawal.pettyCashDelta)} a la caja del local`
                      : previewAutoWithdrawal.pettyCashDelta < 0
                      ? `Usa ${formatARS(Math.abs(previewAutoWithdrawal.pettyCashDelta))} del sobrante previo en caja`
                      : 'Sin variación en caja chica'}
                  </span>
                </div>
              </div>

              <div className="text-[10px] text-[#4A453F] flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-emerald-200/80">
                <span>
                  Fondo fijo: <strong className="font-mono">{formatARS(previewAutoWithdrawal.floorAmount)}</strong>
                </span>
                <span>
                  Caja actual: <strong className="font-mono">{formatARS(previewAutoWithdrawal.currentPettyCashBalance)}</strong>
                </span>
                <span>
                  Efectivo cierre: <strong className="font-mono">{formatARS(previewAutoWithdrawal.closingEfectivo)}</strong>
                </span>
                <span>
                  Saldo proyectado caja: <strong className="font-mono text-[#18231C]">{formatARS(previewAutoWithdrawal.projectedPettyCashBalance)}</strong>
                </span>
              </div>
            </div>
          )}

          {previewDayWithdrawals.length > 0 && (
            <div className="text-[11px] bg-amber-50/70 border border-amber-200 rounded-xs px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#18231C]">
                📝 Retiros en planilla hoy ({previewDayWithdrawals.length}):{' '}
                <strong>{formatARS(previewWithdrawalsTotal)}</strong> · Responsable:{' '}
                {Array.from(new Set(previewDayWithdrawals.map((w) => w.responsible))).join(', ')}
              </span>
              <span className="text-[10px] text-[#6F6860] font-bold uppercase">
                Tildá abajo para entregar a Admin/Encargado
              </span>
            </div>
          )}

          {previewResult.rows.length > 0 && (
            <div className="overflow-x-auto max-h-56 border border-[#DCD4C9] rounded-xs">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#18231C] sticky top-0">
                  <tr>
                    <th className="py-1.5 px-2">Fecha</th>
                    <th className="py-1.5 px-2">Hora</th>
                    <th className="py-1.5 px-2">Comprobante</th>
                    <th className="py-1.5 px-2">Vendedor</th>
                    <th className="py-1.5 px-2">Cliente</th>
                    <th className="py-1.5 px-2">Código</th>
                    <th className="py-1.5 px-2">Detalle</th>
                    <th className="py-1.5 px-2 text-right">Cant</th>
                    <th className="py-1.5 px-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE5DC]">
                  {previewResult.rows.slice(0, 40).map((r) => (
                    <tr key={r.id} className="hover:bg-amber-50/40">
                      <td className="py-1 px-2 whitespace-nowrap">{r.fecha}</td>
                      <td className="py-1 px-2 font-mono">{r.hora || '-'}</td>
                      <td className="py-1 px-2 font-mono font-semibold">{r.factura}</td>
                      <td className="py-1 px-2 font-semibold text-[#18231C] truncate max-w-[140px]">
                        {r.vendedor || 'General'}
                      </td>
                      <td className="py-1 px-2 truncate max-w-[140px]">{r.cliente}</td>
                      <td className="py-1 px-2 font-mono">{r.codigo}</td>
                      <td className="py-1 px-2 truncate max-w-[200px]">{r.detalle}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{r.cantidad}</td>
                      <td className="py-1 px-2 text-right font-bold tabular-nums">{formatARS(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Planilla Dinámica de Retiros de Efectivo (Caja Principal -> Entrega a Admin/Encargado -> Confirmación) */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#ECE5DC]">
          <div>
            <h4 className="font-bold text-xs sm:text-sm uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <Banknote className="w-4 h-4 text-[#B9522F]" />
              <span>Retiros Automáticos de Caja y Entregas a Administración</span>
            </h4>
            <p className="text-[11px] text-[#6F6860] mt-0.5">
              Los retiros se generan solos al cerrar caja según el efectivo fijo que debe quedar en cada local. Tildá abajo los retiros que entregás y elegí a qué Administrador o Encargado se los das para confirmar la recepción.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={retListBranchFilter}
              onChange={(e) => setRetListBranchFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] font-bold text-[#18231C] outline-none cursor-pointer"
            >
              <option value="TODOS">Todos los locales</option>
              {localOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {displayLocal(loc)}
                </option>
              ))}
            </select>

            {filteredWithdrawals.length > 0 && (
              <button
                type="button"
                onClick={handleExportWithdrawalsXlsx}
                className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Planilla</span>
              </button>
            )}
          </div>
        </div>

        {/* Caja Chica, Fondo Fijo y Sobrantes de Redondeo editables por local */}
        <div className="bg-[#FAF8F5] border border-[#ECE5DC] rounded-xs p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-black uppercase text-[10px] tracking-wider text-[#18231C]">
              Caja del Local · Fondo Fijo y Sobrantes por Redondeo
            </span>
            <span className="text-[10px] font-bold text-[#6F6860]">
              {effectiveCashFloorConfig.autoWithdrawalEnabled
                ? effectiveCashFloorConfig.roundWithdrawalsToThousands
                  ? `Retiro redondo en ${formatARS(effectiveCashFloorConfig.roundingStep || 1000)} · Vuelto automático a caja`
                  : 'Retiro automático exacto (sin redondeo)'
                : 'Retiro automático pausado en Panel de Control'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {localOptions.map((loc) => {
              const floor = resolveBranchCashFloor(effectiveCashFloorConfig, loc);
              const balance = computeBranchPettyCashBalance(pettyCashMovements, loc);
              const surplus = computeBranchRoundingSurplus(pettyCashMovements, loc, floor);
              const branchLabel = displayLocal(loc);
              return (
                <div
                  key={loc}
                  className="bg-white border border-[#DCD4C9] rounded-xs px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="text-[11px] font-black text-[#18231C] block truncate">
                      {branchLabel}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-[#6F6860] mt-0.5">
                      <span>
                        Fondo: <strong className="font-mono text-[#18231C]">{formatARS(floor)}</strong>
                      </span>
                      <span>
                        Sobrante:{' '}
                        <strong
                          className={`font-mono ${
                            surplus > 0
                              ? 'text-emerald-800'
                              : surplus < 0
                              ? 'text-rose-700'
                              : 'text-[#18231C]'
                          }`}
                        >
                          {formatARS(surplus)}
                        </strong>
                      </span>
                      <span>
                        Caja: <strong className="font-mono text-[#18231C]">{formatARS(balance)}</strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSurplusBranch({
                        branchKey: loc,
                        displayName: branchLabel,
                        floorAmount: floor,
                        currentBalance: balance,
                        currentSurplus: surplus,
                      })
                    }
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold text-[#18231C] bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs cursor-pointer"
                    title={`Editar sobrante de caja en ${branchLabel}`}
                  >
                    <Pencil className="w-3 h-3 text-[#B9522F]" />
                    <span>Editar sobrante</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Filtros de estado estilo Pedidos a Proveedor */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            {(
              [
                { key: 'todos', label: `Todos (${withdrawalCounts.total})` },
                { key: 'pendiente_entrega', label: `Pendientes en local (${withdrawalCounts.pendiente})` },
                { key: 'entregado', label: `Esperando confirmación (${withdrawalCounts.entregado})` },
                { key: 'confirmado', label: `Confirmados (${withdrawalCounts.confirmado})` },
              ] as const
            ).map((tab) => {
              const active = retStatusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRetStatusFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-xs border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-[#FAF8F5] text-[#4A453F] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {retError && (
          <div className="p-2.5 bg-red-50 border border-red-300 text-red-900 rounded-xs text-xs font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              {retError}
            </span>
            <button
              type="button"
              onClick={() => setRetError(null)}
              className="text-red-800 hover:text-black cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {retNotice && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs text-xs font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              {retNotice}
            </span>
            <button
              type="button"
              onClick={() => setRetNotice(null)}
              className="text-emerald-800 hover:text-black cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}



        {/* Barra de acción agrupada estilo Pedidos a Proveedor (aparece al tildar retiros pendientes) */}
        {selectedPendingWithdrawals.length > 0 && (
          <div className="p-3 bg-[#18231C] text-[#F5F2EC] rounded-xs border-2 border-[#FDB813] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Bell className="w-4 h-4 text-[#FDB813] shrink-0" />
              <div>
                <span className="font-black uppercase tracking-wider text-[#FDB813]">
                  {selectedPendingWithdrawals.length} retiro(s) tildado(s) para entregar
                </span>
                <span className="block text-[11px] text-[#DCD4C9]">
                  Total acumulado a entregar:{' '}
                  <strong className="font-mono text-white text-xs">
                    {formatARS(selectedPendingTotal)}
                  </strong>{' '}
                  · Verificá abajo quién recibe el efectivo antes de confirmar.
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#DCD4C9] whitespace-nowrap">
                  Entregar a:
                </span>
                <select
                  value={effectiveRecipientValue}
                  onChange={(e) => {
                    setDeliverRecipientEmailOrName(e.target.value);
                    setRetError(null);
                  }}
                  aria-label="Seleccionar quién recibe el efectivo"
                  className="px-2.5 py-1.5 bg-white text-[#18231C] border border-[#FDB813] rounded-xs text-xs font-bold outline-none cursor-pointer"
                >
                  <option value="">— Elegí quién recibe el efectivo —</option>
                  {approverOptions.map((opt) => {
                    const optVal = opt.email || opt.name;
                    const isSelf = Boolean(defaultSelfRecipient && optVal === defaultSelfRecipient);
                    return (
                      <option key={optVal} value={optVal}>
                        {opt.name} ({opt.roleLabel}){isSelf ? ' · Sos vos' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <button
                type="button"
                disabled={isHandingOver || !selectedDeliveryRecipient}
                onClick={handleRequestDeliverConfirmation}
                title={
                  selectedDeliveryRecipient
                    ? `Entregar ${selectedPendingWithdrawals.length} retiro(s) a ${selectedDeliveryRecipient.name}`
                    : 'Primero elegí quién recibe el efectivo'
                }
                className="px-3.5 py-1.5 bg-[#FDB813] hover:brightness-105 disabled:opacity-50 text-[#18231C] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {isHandingOver
                    ? 'Enviando...'
                    : selectedDeliveryRecipient
                    ? `Entregar a ${selectedDeliveryRecipient.name.split(' ')[0]}`
                    : 'Entregar y Notificar'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Barra de corrección masiva para retiros en estado "Esperando confirmación" (reasignar receptor o devolver a pendiente) */}
        {selectedDeliveredWithdrawals.length > 0 && (
          <div className="p-3 bg-amber-50 text-amber-950 rounded-xs border-2 border-amber-500 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <RefreshCw className="w-4 h-4 text-amber-700 shrink-0" />
              <div>
                <span className="font-black uppercase tracking-wider text-amber-950">
                  {selectedDeliveredWithdrawals.length} retiro(s) en espera seleccionado(s)
                </span>
                <span className="block text-[11px] text-amber-900">
                  Total:{' '}
                  <strong className="font-mono text-xs">{formatARS(selectedDeliveredTotal)}</strong> ·
                  Si se asignó mal el receptor, podés reasignarlos o volverlos a Pendiente en local.
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reassignRecipientValue}
                onChange={(e) => setReassignRecipientValue(e.target.value)}
                aria-label="Seleccionar nuevo receptor para reasignar"
                className="px-2.5 py-1.5 bg-white text-[#18231C] border border-amber-400 rounded-xs text-xs font-bold outline-none cursor-pointer"
              >
                <option value="">Reasignar receptor a...</option>
                {approverOptions.map((opt) => {
                  const optVal = opt.email || opt.name;
                  return (
                    <option key={optVal} value={optVal}>
                      {opt.name} ({opt.roleLabel})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={isManagingDelivered || !reassignRecipientValue}
                onClick={() =>
                  handleReassignDeliveredWithdrawals(
                    selectedDeliveredWithdrawals,
                    reassignRecipientValue
                  )
                }
                className="px-3 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reasignar</span>
              </button>
              <button
                type="button"
                disabled={isManagingDelivered}
                onClick={() => handleRevertDeliveredWithdrawals(selectedDeliveredWithdrawals)}
                className="px-3 py-1.5 bg-white hover:bg-red-50 disabled:opacity-50 text-red-700 border border-red-300 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Volver a Pendiente</span>
              </button>
            </div>
          </div>
        )}

        {/* Tabla dinámica de retiros con casillas de tilde, fecha de entrega y cartel de confirmación */}
        <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-black uppercase text-[#18231C] sticky top-0 z-10">
              <tr>
                <th className="py-2.5 px-2.5 w-9 text-center">
                  {(selectablePendingWithdrawals.length > 0 ||
                    (retStatusFilter === 'entregado' && selectableDeliveredWithdrawals.length > 0)) && (
                    <input
                      type="checkbox"
                      checked={
                        retStatusFilter === 'entregado'
                          ? selectableDeliveredWithdrawals.length > 0 &&
                            selectableDeliveredWithdrawals.every((w) => selectedDeliveredIds[w.id])
                          : selectablePendingWithdrawals.length > 0 &&
                            selectablePendingWithdrawals.every((w) => selectedRetIds[w.id])
                      }
                      onChange={handleToggleSelectAllVisible}
                      title={
                        retStatusFilter === 'entregado'
                          ? 'Seleccionar todos los retiros en espera para reasignar o devolver'
                          : 'Tildar todos los retiros pendientes'
                      }
                      className="accent-[#18231C] cursor-pointer w-3.5 h-3.5"
                    />
                  )}
                </th>
                <th className="py-2.5 px-3">Fecha Retiro</th>
                <th className="py-2.5 px-3">Local</th>
                <th className="py-2.5 px-3">Motivo / Cargado por</th>
                <th className="py-2.5 px-3 text-right">Monto</th>
                <th className="py-2.5 px-3">Entrega y Confirmación</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE5DC]">
              {filteredWithdrawals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#6F6860]">
                    No hay retiros de caja registrados en este filtro. Se generan automáticamente al enviar el cierre diario según el fondo fijo configurado por local.
                  </td>
                </tr>
              ) : (
                filteredWithdrawals.slice(0, 60).map((w) => {
                  const st = getWithdrawalStatus(w);
                  const canManageDelivered = canUserManageDeliveredWithdrawal(
                    w,
                    userSession,
                    activeOperator,
                    employees
                  );
                  const isChecked =
                    st === 'pendiente_entrega'
                      ? Boolean(selectedRetIds[w.id])
                      : st === 'entregado' && canManageDelivered
                      ? Boolean(selectedDeliveredIds[w.id])
                      : false;
                  const canConfirm = canUserConfirmWithdrawal(w, userSession, activeOperator, employees);
                  const canEdit = canUserEditWithdrawal(w, userSession, activeOperator, employees);
                  return (
                    <tr
                      key={w.id}
                      className={`${
                        isChecked
                          ? 'bg-amber-50/70'
                          : st === 'confirmado'
                          ? 'bg-emerald-50/25 hover:bg-emerald-50/45'
                          : 'hover:bg-[#FAF8F5]/70'
                      }`}
                    >
                      <td className="py-2 px-2.5 text-center">
                        {st === 'pendiente_entrega' ? (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSelectRet(w.id)}
                            className="accent-[#18231C] cursor-pointer w-3.5 h-3.5"
                            title="Tildar para entregar al Administrador / Encargado"
                          />
                        ) : st === 'confirmado' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 mx-auto" />
                        ) : canManageDelivered ? (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSelectDelivered(w.id)}
                            className="accent-amber-700 cursor-pointer w-3.5 h-3.5"
                            title="Seleccionar para reasignar receptor o devolver a Pendiente en local"
                          />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-amber-600 mx-auto" />
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono whitespace-nowrap">
                        <span className="font-bold text-[#18231C]">{w.fecha}</span>
                        <span className="text-[10px] text-[#6F6860] ml-1.5">{w.hora}</span>
                      </td>
                      <td className="py-2 px-3 font-bold text-[#18231C] whitespace-nowrap">
                        {displayLocal(w.local)}
                      </td>
                      <td className="py-2 px-3 max-w-[230px]">
                        <div className="text-[#18231C] font-semibold truncate" title={w.concept}>
                          {w.concept}
                        </div>
                        <div className="text-[10px] text-[#6F6860] truncate">
                          Apartó: {w.createdBy || w.responsible}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-black text-[#18231C] tabular-nums whitespace-nowrap">
                        <div>{formatARS(w.amount)}</div>
                        {typeof w.roundingRemainderToCaja === 'number' && w.roundingRemainderToCaja > 0 && (
                          <div className="text-[10px] font-semibold text-[#B9522F]">
                            +{formatARS(w.roundingRemainderToCaja)} a caja
                          </div>
                        )}
                        <WithdrawalEditedBadge withdrawal={w} />
                      </td>
                      <td className="py-2 px-3">
                        {st === 'confirmado' ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xs text-[11px]">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <div className="leading-tight">
                              <span className="font-black block">
                                Confirmado por {w.confirmedBy || w.deliveredTo || w.responsible}
                              </span>
                              <span className="text-[10px] text-emerald-800/80 font-mono">
                                {w.confirmedFecha
                                  ? `${w.confirmedFecha} · ${w.confirmedHora || ''}`
                                  : w.deliveredFecha
                                  ? `Entregado ${w.deliveredFecha}`
                                  : 'Confirmado'}
                              </span>
                            </div>
                          </div>
                        ) : st === 'entregado' ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 bg-amber-50 border border-amber-300 text-amber-950 rounded-xs text-[11px]">
                              <UserCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <div className="leading-tight">
                                <span className="font-bold block">
                                  Entregado a {w.deliveredTo || w.responsible}
                                </span>
                                <span className="text-[10px] text-amber-800 font-mono">
                                  {w.deliveredFecha || w.fecha} · {w.deliveredHora || w.hora} ·{' '}
                                  {canConfirm
                                    ? 'Pendiente de tu confirmación'
                                    : `Solo confirma ${w.deliveredTo || 'el receptor'}`}
                                </span>
                              </div>
                            </div>
                            {canConfirm ? (
                              <button
                                type="button"
                                onClick={() => setWithdrawalActionModal({ record: w, mode: 'confirm' })}
                                className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Revisar y Confirmar</span>
                              </button>
                            ) : (
                              isBranchAccountSession(userSession, employees) &&
                              Boolean(w.deliveredTo) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    requestBranchOperatorUnlock({
                                      preferredCollaborator: w.deliveredTo,
                                      reason: `Ingresá la contraseña de ${w.deliveredTo} para habilitar el botón de confirmación de este retiro.`,
                                    })
                                  }
                                  className="px-2 py-1 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                                >
                                  Soy {w.deliveredTo} · Validar
                                </button>
                              )
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] text-[#6F6860] rounded-xs text-[10px] font-bold">
                            En local · Tildá para entregar
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewWithdrawal(w)}
                            className="p-1.5 text-[#6F6860] hover:text-[#18231C] hover:bg-[#FAF8F5] rounded-xs cursor-pointer"
                            title="Ver detalle e historial"
                            aria-label={`Ver detalle del retiro de ${formatARS(w.amount)}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => setWithdrawalActionModal({ record: w, mode: 'edit' })}
                              className="p-1.5 text-[#6F6860] hover:text-amber-800 hover:bg-amber-50 rounded-xs cursor-pointer"
                              title={
                                st === 'pendiente_entrega'
                                  ? 'Modificar monto antes de entregar (queda en el historial)'
                                  : 'Corregir monto (queda en el historial)'
                              }
                              aria-label={`Corregir retiro de ${formatARS(w.amount)}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteWithdrawals &&
                            (confirmDeleteRetId === w.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWithdrawal(w)}
                                  className="px-2 py-1 bg-red-600 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteRetId(null)}
                                  className="px-2 py-1 bg-white border border-[#DCD4C9] text-[10px] font-bold rounded-xs cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRetId(w.id)}
                                className="p-1.5 text-[#6F6860] hover:text-red-700 hover:bg-red-50 rounded-xs cursor-pointer"
                                title="Eliminar retiro (solo Administrador)"
                                aria-label={`Eliminar retiro de ${formatARS(w.amount)}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Últimos cierres de salón cargados */}
      {recentPublicBatches.length > 0 && (
        <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs p-4">
          <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2 mb-3">
            <History className="w-4 h-4 text-[#B9522F]" />
            <span>Últimos Cierres de Salón Cargados</span>
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {recentPublicBatches.map((b) => {
              const total = (b.rows || []).reduce((s, r) => s + (Number(r.total) || 0), 0);
              return (
                <div key={b.id} className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-[#18231C] truncate">{displayLocal(b.branch)}</span>
                    <span className="text-[10px] font-mono text-[#6F6860] shrink-0">{toSalesDisplayDate(b.dateIso)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#6F6860]">{b.rows.length} artículos</span>
                    <span className="font-black text-emerald-800 tabular-nums">{formatARS(total)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Detalle de Retiro y Confirmación */}
      {previewWithdrawal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between text-white">
              <span className="font-bold text-xs uppercase tracking-wider text-[#FDB813]">
                Comprobante Digital de Retiro
              </span>
              <button
                type="button"
                onClick={() => setPreviewWithdrawal(null)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Fecha Retiro Caja</span>
                  <span className="font-mono font-bold text-[#18231C]">
                    {previewWithdrawal.fecha} · {previewWithdrawal.hora}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Local</span>
                  <span className="font-bold text-[#18231C]">{displayLocal(previewWithdrawal.local)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Apartado por</span>
                  <span className="font-bold text-[#18231C]">
                    {previewWithdrawal.createdBy || previewWithdrawal.responsible}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Monto</span>
                  <span className="font-mono font-black text-[#18231C]">
                    {formatARS(previewWithdrawal.amount)}
                  </span>
                  {typeof previewWithdrawal.originalAmount === 'number' &&
                    previewWithdrawal.originalAmount !== Number(previewWithdrawal.amount) && (
                      <span className="block text-[10px] font-mono text-amber-800">
                        Orig: {formatARS(previewWithdrawal.originalAmount)}
                      </span>
                    )}
                </div>
                <div className="col-span-2">
                  <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Motivo</span>
                  <span className="text-[#18231C]">{previewWithdrawal.concept}</span>
                </div>
                {previewWithdrawal.deliveredTo && (
                  <div className="col-span-2 pt-2 border-t border-[#DCD4C9]">
                    <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Entregado a</span>
                    <span className="font-bold text-[#18231C]">
                      {previewWithdrawal.deliveredTo}
                    </span>
                    <span className="text-[11px] text-[#6F6860] ml-1.5 font-mono">
                      ({previewWithdrawal.deliveredFecha} {previewWithdrawal.deliveredHora} · Por {previewWithdrawal.deliveredBy || 'Local'})
                    </span>
                  </div>
                )}
              </div>

              <WithdrawalHistoryTimeline withdrawal={previewWithdrawal} />

              {getWithdrawalStatus(previewWithdrawal) === 'confirmado' ? (
                <div className="p-3 bg-emerald-50 border-2 border-emerald-400 rounded-xs flex items-center gap-2.5 text-emerald-950">
                  <ShieldCheck className="w-6 h-6 text-emerald-700 shrink-0" />
                  <div>
                    <span className="font-black uppercase text-xs block">
                      Confirmado por {previewWithdrawal.confirmedBy || previewWithdrawal.deliveredTo || previewWithdrawal.responsible}
                    </span>
                    <span className="text-[11px] text-emerald-800 font-mono">
                      {previewWithdrawal.confirmedFecha
                        ? `${previewWithdrawal.confirmedFecha} · ${previewWithdrawal.confirmedHora || ''}`
                        : 'Recepción validada'}
                    </span>
                    {previewWithdrawal.confirmationNote && (
                      <span className="block text-[11px] text-emerald-900 mt-0.5">
                        Nota: {previewWithdrawal.confirmationNote}
                      </span>
                    )}
                  </div>
                </div>
              ) : getWithdrawalStatus(previewWithdrawal) === 'entregado' ? (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs text-amber-950 text-[11px] space-y-2.5">
                  <div className="font-semibold">
                    Entregado a <strong>{previewWithdrawal.deliveredTo}</strong>. Esperando confirmación de recepción.
                  </div>
                  {canUserManageDeliveredWithdrawal(
                    previewWithdrawal,
                    userSession,
                    activeOperator,
                    employees
                  ) && (
                    <div className="pt-2 border-t border-amber-200 space-y-2">
                      <span className="block text-[10px] font-black uppercase tracking-wider text-amber-900">
                        ¿Se asignó mal el receptor?
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={singleReassignRecipient}
                          onChange={(e) => setSingleReassignRecipient(e.target.value)}
                          aria-label="Cambiar receptor del retiro"
                          className="flex-1 min-w-[170px] px-2 py-1.5 bg-white text-[#18231C] border border-amber-400 rounded-xs text-[11px] font-bold outline-none cursor-pointer"
                        >
                          <option value="">Cambiar receptor a...</option>
                          {approverOptions.map((opt) => {
                            const optVal = opt.email || opt.name;
                            return (
                              <option key={optVal} value={optVal}>
                                {opt.name} ({opt.roleLabel})
                              </option>
                            );
                          })}
                        </select>
                        <button
                          type="button"
                          disabled={isManagingDelivered || !singleReassignRecipient}
                          onClick={() => {
                            handleReassignDeliveredWithdrawals(
                              [previewWithdrawal],
                              singleReassignRecipient
                            );
                            setSingleReassignRecipient('');
                          }}
                          className="px-2.5 py-1.5 bg-[#18231C] hover:bg-black disabled:opacity-50 text-[#FDB813] rounded-xs text-[10px] font-black uppercase cursor-pointer"
                        >
                          Reasignar
                        </button>
                        <button
                          type="button"
                          disabled={isManagingDelivered}
                          onClick={() => handleRevertDeliveredWithdrawals([previewWithdrawal])}
                          className="px-2.5 py-1.5 bg-white hover:bg-red-50 disabled:opacity-50 text-red-700 border border-red-300 rounded-xs text-[10px] font-black uppercase cursor-pointer flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Volver a Pendiente</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[#6F6860] text-[11px]">
                  Efectivo pendiente en el local. Tildalo en la planilla cuando se entregue al Administrador o Encargado.
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                {canUserEditWithdrawal(previewWithdrawal, userSession, activeOperator, employees) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = previewWithdrawal;
                      setPreviewWithdrawal(null);
                      setWithdrawalActionModal({ record: target, mode: 'edit' });
                    }}
                    className="px-3.5 py-2 text-xs font-black bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-xs uppercase cursor-pointer flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Corregir Monto</span>
                  </button>
                )}
                {canUserConfirmWithdrawal(previewWithdrawal, userSession, activeOperator, employees) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = previewWithdrawal;
                      setPreviewWithdrawal(null);
                      setWithdrawalActionModal({ record: target, mode: 'confirm' });
                    }}
                    className="px-4 py-2 text-xs font-black bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs uppercase cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Revisar y Confirmar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPreviewWithdrawal(null);
                    setSingleReassignRecipient('');
                  }}
                  className="px-4 py-2 text-xs font-black bg-[#18231C] text-[#FDB813] rounded-xs uppercase cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmación Previa de Entrega de Retiros (evita asignar al receptor equivocado o tildar de más) */}
      {confirmDeliveryOpen && selectedDeliveryRecipient && selectedPendingWithdrawals.length > 0 && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between text-white">
              <span className="font-black text-xs uppercase tracking-wider text-[#FDB813] flex items-center gap-2">
                <UserCheck className="w-4 h-4" />
                <span>Confirmar Entrega de Efectivo</span>
              </span>
              <button
                type="button"
                onClick={() => setConfirmDeliveryOpen(false)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5 text-xs">
              <div className="p-3 bg-amber-50 border-2 border-[#FDB813] rounded-xs">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
                  Persona que recibe el efectivo
                </span>
                <span className="text-base font-black text-[#18231C] block mt-0.5">
                  {selectedDeliveryRecipient.name}{' '}
                  <span className="text-xs font-semibold text-[#6F6860]">
                    ({selectedDeliveryRecipient.roleLabel})
                  </span>
                </span>
                <span className="text-[11px] text-amber-950 block mt-1">
                  Únicamente <strong>{selectedDeliveryRecipient.name}</strong> recibirá la alerta y podrá confirmar estos retiros.
                </span>
              </div>

              <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#6F6860] font-semibold">Retiros seleccionados:</span>
                  <strong className="font-mono text-[#18231C]">
                    {selectedPendingWithdrawals.length}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6F6860] font-semibold">Total acumulado:</span>
                  <strong className="font-mono font-black text-sm text-[#18231C]">
                    {formatARS(selectedPendingTotal)}
                  </strong>
                </div>
                <div className="pt-1.5 border-t border-[#ECE5DC] max-h-28 overflow-y-auto space-y-1">
                  {selectedPendingWithdrawals.map((w) => (
                    <div key={w.id} className="flex items-center justify-between text-[11px] gap-2">
                      <span className="truncate text-[#4A453F]">
                        <strong>{displayLocal(w.local)}</strong> · {w.fecha}
                      </span>
                      <span className="font-mono font-bold text-[#18231C] shrink-0">
                        {formatARS(w.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {new Set(selectedPendingWithdrawals.map((w) => normalizeSalesLocal(w.local))).size > 1 && (
                <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xs text-[11px] text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Atención: estás entregando retiros de <strong>varios locales a la vez</strong>. Revisá la lista antes de confirmar.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECE5DC]">
                <button
                  type="button"
                  onClick={() => setConfirmDeliveryOpen(false)}
                  className="px-3.5 py-2 text-xs font-bold text-[#6F6860] border border-[#DCD4C9] rounded-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isHandingOver}
                  onClick={handleDeliverSelectedWithdrawals}
                  className="px-4 py-2 text-xs font-black uppercase bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Confirmar Entrega</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Corregir / Confirmar Retiro con Historial */}
      <WithdrawalEditModal
        withdrawal={withdrawalActionModal?.record || null}
        mode={withdrawalActionModal?.mode || 'edit'}
        onClose={() => setWithdrawalActionModal(null)}
        userSession={userSession}
        activeOperator={activeOperator}
        employees={employees}
        onSaveRecord={handleSaveWithdrawalUpdate}
      />

      {/* Modal Alerta Cierre Duplicado */}
      {duplicateConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xs border-2 border-amber-500 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-800">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
              <h4 className="font-black text-sm uppercase">⚠️ CIERRE YA CARGADO</h4>
            </div>
            <p className="text-xs text-[#18231C] leading-relaxed">
              El local <strong>{displayLocal(selectedLocal)}</strong> ya tiene un cierre cargado con fecha{' '}
              <strong>{duplicateDateLabel}</strong>.
              <br />
              ¿Deseás cargarlo de todas formas?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ECE5DC]">
              <button
                type="button"
                onClick={() => setDuplicateConfirmOpen(false)}
                className="px-4 py-2 text-xs font-bold text-[#6F6860] border border-[#DCD4C9] rounded-xs cursor-pointer"
              >
                No, cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setDuplicateConfirmOpen(false);
                  executeConsolidation(true);
                }}
                className="px-4 py-2 text-xs font-black bg-amber-600 hover:bg-amber-700 text-white rounded-xs uppercase cursor-pointer"
              >
                Sí, cargar igual
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Resumen de Cierre (exacto al cartel de Apps Script) */}
      {summaryModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#18231C] px-4 py-3 flex items-center justify-between text-white">
              <span className="font-bold text-xs uppercase tracking-wider text-[#FDB813]">
                Resumen del Cierre
              </span>
              <button
                type="button"
                onClick={() => {
                  setSummaryModal(null);
                  setCopiedSummary(false);
                }}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <pre className="whitespace-pre-wrap font-sans text-xs text-[#18231C] bg-[#FAF8F5] p-3.5 rounded-xs border border-[#DCD4C9] leading-relaxed">
                {summaryModal}
              </pre>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(summaryModal).catch(() => {});
                    setCopiedSummary(true);
                  }}
                  className="px-3 py-2 text-xs font-bold bg-[#FAF8F5] hover:bg-neutral-100 border border-[#DCD4C9] text-[#18231C] rounded-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  <span>{copiedSummary ? 'Copiado' : 'Copiar resumen'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSummaryModal(null);
                    setCopiedSummary(false);
                  }}
                  className="px-5 py-2 text-xs font-black bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs uppercase cursor-pointer"
                >
                  Aceptar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal Editar Sobrante de Redondeo por Local */}
      {editingSurplusBranch && (
        <RoundingSurplusEditModal
          isOpen={true}
          branchDisplayName={editingSurplusBranch.displayName}
          floorAmount={editingSurplusBranch.floorAmount}
          currentPettyCashBalance={editingSurplusBranch.currentBalance}
          currentSurplus={editingSurplusBranch.currentSurplus}
          onClose={() => setEditingSurplusBranch(null)}
          onSave={async (targetSurplus, reason) => {
            const auth = await ensureBranchOperatorSession(
              userSession,
              employees,
              'Validá tu contraseña de colaborador para ajustar el sobrante de redondeo en caja.'
            );
            if (!auth.ok) return { success: false, error: 'Validación cancelada.' };
            const actorName =
              auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);
            const mov = buildRoundingSurplusAdjustmentMovement({
              branchDisplayName: editingSurplusBranch.displayName,
              dateIso: getTodayIsoLocal(),
              currentSurplus: editingSurplusBranch.currentSurplus,
              targetSurplus,
              reason,
              actorName,
              floorAmount: editingSurplusBranch.floorAmount,
            });
            if (!mov) return { success: false, error: 'No hubo diferencia para registrar.' };
            const res = await savePettyCashMovement(mov);
            if (res.success) {
              showRetToast(
                `Sobrante en caja de ${editingSurplusBranch.displayName} actualizado a ${formatARS(targetSurplus)} (ajuste guardado en Caja Chica).`
              );
            }
            return res;
          }}
        />
      )}
    </div>
  );
};
