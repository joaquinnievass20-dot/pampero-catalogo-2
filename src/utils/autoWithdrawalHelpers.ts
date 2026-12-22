import {
  BranchCashFloorConfig,
  PettyCashMovement,
  SalesCashWithdrawalRecord,
} from '../types';
import { formatARS, normalizeSalesLocal, toSalesDisplayDate } from './salesHelpers';

export const ROUNDING_SURPLUS_CATEGORY = 'Redondeo / Sobrante de Cierre';
export const ROUNDING_ADJUSTMENT_CATEGORY = 'Ajuste de Sobrante / Redondeo';
export const DEFAULT_WITHDRAWAL_ROUNDING_STEP = 1000;
export const ALLOWED_ROUNDING_STEPS = [1000, 2000, 5000, 10000] as const;

export const DEFAULT_BRANCH_CASH_FLOOR_CONFIG: BranchCashFloorConfig = {
  autoWithdrawalEnabled: true,
  roundWithdrawalsToThousands: true,
  roundingStep: DEFAULT_WITHDRAWAL_ROUNDING_STEP,
  floorsByBranch: {
    CIUDAD: 0,
    'LUJAN DE CUYO': 0,
    MAIPU: 0,
  },
};

const roundMoney = (value: unknown): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
};

export const sanitizeRoundingStep = (value: unknown): number => {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 100) return DEFAULT_WITHDRAWAL_ROUNDING_STEP;
  return n;
};

export const isRoundingSurplusMovement = (movement?: PettyCashMovement | null): boolean => {
  if (!movement) return false;
  const cat = String(movement.category || '').trim().toLowerCase();
  return (
    cat === ROUNDING_SURPLUS_CATEGORY.toLowerCase() ||
    cat === ROUNDING_ADJUSTMENT_CATEGORY.toLowerCase()
  );
};

export const normalizeBranchCashFloorConfig = (
  raw?: Partial<BranchCashFloorConfig> | null
): BranchCashFloorConfig => {
  const floors: Record<string, number> = {
    ...DEFAULT_BRANCH_CASH_FLOOR_CONFIG.floorsByBranch,
  };
  if (raw && raw.floorsByBranch && typeof raw.floorsByBranch === 'object') {
    Object.entries(raw.floorsByBranch).forEach(([branchKey, val]) => {
      const norm = normalizeSalesLocal(branchKey);
      if (!norm) return;
      const num = Math.max(0, roundMoney(val));
      floors[norm] = num;
    });
  }
  return {
    autoWithdrawalEnabled:
      raw && typeof raw.autoWithdrawalEnabled === 'boolean'
        ? raw.autoWithdrawalEnabled
        : true,
    roundWithdrawalsToThousands:
      raw && typeof raw.roundWithdrawalsToThousands === 'boolean'
        ? raw.roundWithdrawalsToThousands
        : true,
    roundingStep: sanitizeRoundingStep(raw?.roundingStep ?? DEFAULT_WITHDRAWAL_ROUNDING_STEP),
    floorsByBranch: floors,
    updatedAt: raw?.updatedAt,
    updatedBy: raw?.updatedBy,
  };
};

export const resolveBranchCashFloor = (
  config: BranchCashFloorConfig | null | undefined,
  branchName: string
): number => {
  const normalized = normalizeBranchCashFloorConfig(config);
  const key = normalizeSalesLocal(branchName);
  if (!key) return 0;
  const exact = normalized.floorsByBranch[key];
  if (typeof exact === 'number' && Number.isFinite(exact)) {
    return Math.max(0, roundMoney(exact));
  }
  return 0;
};

export const computeBranchPettyCashBalance = (
  movements: PettyCashMovement[],
  branchName: string
): number => {
  const targetNorm = normalizeSalesLocal(branchName);
  if (!targetNorm || !Array.isArray(movements) || movements.length === 0) return 0;
  let balance = 0;
  movements.forEach((m) => {
    if (!m) return;
    if (normalizeSalesLocal(m.branch) !== targetNorm) return;
    const amt = Math.max(0, roundMoney(m.amount));
    if (m.movementType === 'ingreso') balance += amt;
    else if (m.movementType === 'egreso') balance -= amt;
  });
  return roundMoney(balance);
};

/**
 * Calcula el sobrante de redondeo actualmente acumulado en la caja del local:
 * - Si el local tiene fondo fijo > $0: excedente neto por encima del fondo fijo (puede ser negativo si está bajo fondo).
 * - Si el local tiene fondo fijo = $0: saldo neto de movimientos etiquetados como redondeo/ajuste de sobrante,
 *   evitando mezclar movimientos manuales de gastos/reposiciones generales de caja chica.
 */
export const computeBranchRoundingSurplus = (
  movements: PettyCashMovement[],
  branchName: string,
  floorAmount: number
): number => {
  const targetNorm = normalizeSalesLocal(branchName);
  if (!targetNorm) return 0;
  const cleanFloor = Math.max(0, roundMoney(floorAmount));

  if (cleanFloor > 0) {
    const totalBalance = computeBranchPettyCashBalance(movements, targetNorm);
    return roundMoney(totalBalance - cleanFloor);
  }

  if (!Array.isArray(movements) || movements.length === 0) return 0;
  let surplus = 0;
  movements.forEach((m) => {
    if (!m || !isRoundingSurplusMovement(m)) return;
    if (normalizeSalesLocal(m.branch) !== targetNorm) return;
    const amt = Math.max(0, roundMoney(m.amount));
    if (m.movementType === 'ingreso') surplus += amt;
    else if (m.movementType === 'egreso') surplus -= amt;
  });
  return roundMoney(surplus);
};

export interface AutoWithdrawalCalculationInput {
  branch: string;
  closingEfectivo: number;
  currentPettyCashBalance: number;
  floorAmount: number;
  autoWithdrawalEnabled?: boolean;
  /** Por defecto true: redondea hacia abajo a múltiplos de roundingStep ($1.000) */
  roundWithdrawalsToThousands?: boolean;
  /** Múltiplo de redondeo (por defecto 1000) */
  roundingStep?: number;
  /**
   * Sobrante de redondeo acumulado previo cuando floorAmount === 0.
   * Cuando floorAmount > 0 ya está contenido en currentPettyCashBalance.
   */
  currentRoundingSurplus?: number;
}

export interface AutoWithdrawalCalculationResult {
  branchNormalized: string;
  enabled: boolean;
  floorAmount: number;
  currentPettyCashBalance: number;
  closingEfectivo: number;
  availableCash: number;
  /** Monto exacto sin redondear que correspondería retirar antes de aplicar el múltiplo de $1.000 */
  rawWithdrawalAmount: number;
  /** Múltiplo aplicado (0 si el redondeo está desactivado) */
  roundingStep: number;
  /** true si el redondeo a miles está habilitado */
  roundedToStep: boolean;
  /** Vuelto / resto que queda en la caja del local para que el retiro salga redondo (ej: $680) */
  roundingRemainder: number;
  /** Sobrante de redondeo previo incorporado a la sumatoria de este cierre */
  priorRoundingSurplusUsed: number;
  /** Monto final redondo a separar en sobre (ej: $50.000) */
  autoWithdrawalAmount: number;
  /**
   * Cambio neto sobre Caja Chica para que la sumatoria cierre al centavo:
   * SIEMPRE cumple: closingEfectivo === autoWithdrawalAmount + pettyCashDelta
   * - > 0: parte del efectivo del cierre queda en Caja Chica (reposición y/o sobrante de redondeo).
   * - < 0: se retiró excedente/sobrante acumulado previo junto con el retiro redondo de hoy.
   * - 0: sin variación en Caja Chica.
   */
  pettyCashDelta: number;
  projectedPettyCashBalance: number;
  /** Sobrante de redondeo que quedará acumulado en caja luego de este cierre */
  projectedRoundingSurplus: number;
  shouldCreateWithdrawal: boolean;
  /** Instrucción principal corta para el cajero (ej: "Separar $50.000 · $680 quedan en caja") */
  cashierActionSummary: string;
  explanation: string;
}

export const calculateAutoWithdrawalForClosing = (
  input: AutoWithdrawalCalculationInput
): AutoWithdrawalCalculationResult => {
  const branchNormalized = normalizeSalesLocal(input.branch);
  const enabled = input.autoWithdrawalEnabled !== false;
  const floorAmount = Math.max(0, roundMoney(input.floorAmount));
  const currentPettyCashBalance = roundMoney(input.currentPettyCashBalance);
  const closingEfectivo = Math.max(0, roundMoney(input.closingEfectivo));
  const availableCash = roundMoney(currentPettyCashBalance + closingEfectivo);
  const roundedToStep = input.roundWithdrawalsToThousands !== false;
  const roundingStep = roundedToStep
    ? sanitizeRoundingStep(input.roundingStep ?? DEFAULT_WITHDRAWAL_ROUNDING_STEP)
    : 0;

  const priorSurplusRaw =
    floorAmount > 0
      ? roundMoney(currentPettyCashBalance - floorAmount)
      : roundMoney(input.currentRoundingSurplus ?? 0);

  if (!enabled) {
    return {
      branchNormalized,
      enabled: false,
      floorAmount,
      currentPettyCashBalance,
      closingEfectivo,
      availableCash,
      rawWithdrawalAmount: 0,
      roundingStep,
      roundedToStep,
      roundingRemainder: 0,
      priorRoundingSurplusUsed: 0,
      autoWithdrawalAmount: 0,
      pettyCashDelta: 0,
      projectedPettyCashBalance: currentPettyCashBalance,
      projectedRoundingSurplus: priorSurplusRaw,
      shouldCreateWithdrawal: false,
      cashierActionSummary: 'Retiro automático pausado.',
      explanation: 'Retiro automático desactivado desde Panel de Control.',
    };
  }

  if (closingEfectivo <= 0) {
    return {
      branchNormalized,
      enabled: true,
      floorAmount,
      currentPettyCashBalance,
      closingEfectivo: 0,
      availableCash,
      rawWithdrawalAmount: 0,
      roundingStep,
      roundedToStep,
      roundingRemainder: 0,
      priorRoundingSurplusUsed: 0,
      autoWithdrawalAmount: 0,
      pettyCashDelta: 0,
      projectedPettyCashBalance: currentPettyCashBalance,
      projectedRoundingSurplus: priorSurplusRaw,
      shouldCreateWithdrawal: false,
      cashierActionSummary: 'Sin cobros en efectivo en este cierre.',
      explanation: 'Este cierre no tuvo cobros en efectivo, no se genera retiro.',
    };
  }

  // Caso 1: Fondo fijo en $0
  if (floorAmount <= 0) {
    if (!roundedToStep || roundingStep <= 0) {
      return {
        branchNormalized,
        enabled: true,
        floorAmount: 0,
        currentPettyCashBalance,
        closingEfectivo,
        availableCash,
        rawWithdrawalAmount: closingEfectivo,
        roundingStep: 0,
        roundedToStep: false,
        roundingRemainder: 0,
        priorRoundingSurplusUsed: 0,
        autoWithdrawalAmount: closingEfectivo,
        pettyCashDelta: 0,
        projectedPettyCashBalance: currentPettyCashBalance,
        projectedRoundingSurplus: priorSurplusRaw,
        shouldCreateWithdrawal: closingEfectivo > 0,
        cashierActionSummary: `Separar ${formatARS(closingEfectivo)}`,
        explanation: 'Fondo fijo en $0: se retira el 100% del efectivo del cierre.',
      };
    }

    // Con redondeo en miles y fondo fijo $0: sumamos el sobrante de redondeo acumulado previo
    const carryover = Math.max(0, priorSurplusRaw);
    const rawWithdrawalAmount = roundMoney(closingEfectivo + carryover);
    const autoWithdrawalAmount = Math.max(
      0,
      Math.floor(rawWithdrawalAmount / roundingStep) * roundingStep
    );
    const roundingRemainder = roundMoney(rawWithdrawalAmount - autoWithdrawalAmount);
    const pettyCashDelta = roundMoney(closingEfectivo - autoWithdrawalAmount);
    const projectedPettyCashBalance = roundMoney(currentPettyCashBalance + pettyCashDelta);
    const projectedRoundingSurplus = roundMoney(priorSurplusRaw + pettyCashDelta);

    let cashierActionSummary = '';
    let explanation = '';

    if (autoWithdrawalAmount <= 0) {
      cashierActionSummary = `Separar $0 · Dejar ${formatARS(closingEfectivo)} en caja del local`;
      explanation = `El efectivo acumulado (${formatARS(rawWithdrawalAmount)}) no alcanza el múltiplo de ${formatARS(roundingStep)}. Quedan ${formatARS(closingEfectivo)} en la caja del local (sobrante total: ${formatARS(projectedRoundingSurplus)}).`;
    } else if (roundingRemainder > 0) {
      cashierActionSummary = `Separar ${formatARS(autoWithdrawalAmount)} · Dejar ${formatARS(roundingRemainder)} en caja del local`;
      explanation =
        carryover > 0
          ? `Efectivo del cierre (${formatARS(closingEfectivo)}) + sobrante previo en caja (${formatARS(carryover)}) = ${formatARS(rawWithdrawalAmount)}. Separar ${formatARS(autoWithdrawalAmount)} (redondo en ${formatARS(roundingStep)}) y quedan ${formatARS(roundingRemainder)} en caja del local.`
          : `Separar ${formatARS(autoWithdrawalAmount)} (redondo en ${formatARS(roundingStep)}) y los ${formatARS(roundingRemainder)} restantes quedan en la caja del local como sobrante para el próximo cierre.`;
    } else {
      cashierActionSummary = `Separar ${formatARS(autoWithdrawalAmount)} exactos · Sobrante en caja $0`;
      explanation =
        carryover > 0
          ? `Efectivo del cierre (${formatARS(closingEfectivo)}) + sobrante previo en caja (${formatARS(carryover)}) dan exactamente ${formatARS(autoWithdrawalAmount)} redondos. Se separa todo y el sobrante queda en $0.`
          : `El efectivo del cierre (${formatARS(autoWithdrawalAmount)}) ya es múltiplo exacto de ${formatARS(roundingStep)}. Se separa completo.`;
    }

    return {
      branchNormalized,
      enabled: true,
      floorAmount: 0,
      currentPettyCashBalance,
      closingEfectivo,
      availableCash,
      rawWithdrawalAmount,
      roundingStep,
      roundedToStep: true,
      roundingRemainder,
      priorRoundingSurplusUsed: carryover,
      autoWithdrawalAmount,
      pettyCashDelta,
      projectedPettyCashBalance,
      projectedRoundingSurplus,
      shouldCreateWithdrawal: autoWithdrawalAmount > 0,
      cashierActionSummary,
      explanation,
    };
  }

  // Caso 2: Fondo fijo configurado (> $0)
  const rawWithdrawalAmount = Math.max(0, roundMoney(availableCash - floorAmount));
  const autoWithdrawalAmount =
    roundedToStep && roundingStep > 0
      ? Math.max(0, Math.floor(rawWithdrawalAmount / roundingStep) * roundingStep)
      : rawWithdrawalAmount;
  const roundingRemainder = roundMoney(rawWithdrawalAmount - autoWithdrawalAmount);
  const pettyCashDelta = roundMoney(closingEfectivo - autoWithdrawalAmount);
  const projectedPettyCashBalance = roundMoney(currentPettyCashBalance + pettyCashDelta);
  const projectedRoundingSurplus = roundMoney(projectedPettyCashBalance - floorAmount);
  const priorRoundingSurplusUsed = priorSurplusRaw > 0 ? priorSurplusRaw : 0;

  let cashierActionSummary = '';
  let explanation = '';

  if (autoWithdrawalAmount <= 0) {
    cashierActionSummary = `Separar $0 · Todo el efectivo (${formatARS(closingEfectivo)}) queda en caja`;
    if (rawWithdrawalAmount <= 0) {
      explanation = `El efectivo disponible (${formatARS(availableCash)}) no supera el fondo fijo (${formatARS(floorAmount)}). Todo queda en caja (saldo proyectado: ${formatARS(projectedPettyCashBalance)}).`;
    } else {
      explanation = `El excedente sobre el fondo fijo es ${formatARS(rawWithdrawalAmount)} (menor a ${formatARS(roundingStep)}). Queda todo en la caja del local como sobrante de cambio (saldo proyectado: ${formatARS(projectedPettyCashBalance)}).`;
    }
  } else if (roundedToStep && roundingRemainder > 0) {
    cashierActionSummary = `Separar ${formatARS(autoWithdrawalAmount)} · Dejar ${formatARS(roundingRemainder)} de sobrante en caja`;
    if (pettyCashDelta > roundingRemainder) {
      const floorReplenishment = roundMoney(pettyCashDelta - roundingRemainder);
      explanation = `Separar ${formatARS(autoWithdrawalAmount)} (redondo). Quedan ${formatARS(floorReplenishment)} para completar el fondo fijo (${formatARS(floorAmount)}) + ${formatARS(roundingRemainder)} de sobrante por redondeo en caja (saldo final: ${formatARS(projectedPettyCashBalance)}).`;
    } else if (pettyCashDelta < 0) {
      explanation = `Separar ${formatARS(autoWithdrawalAmount)} (redondo), usando ${formatARS(Math.abs(pettyCashDelta))} del sobrante previo en caja. Quedan ${formatARS(floorAmount)} de fondo fijo + ${formatARS(roundingRemainder)} de sobrante (saldo final: ${formatARS(projectedPettyCashBalance)}).`;
    } else {
      explanation = `Separar ${formatARS(autoWithdrawalAmount)} (redondo en ${formatARS(roundingStep)}) y los ${formatARS(roundingRemainder)} restantes quedan en la caja del local junto al fondo fijo (${formatARS(floorAmount)} → total ${formatARS(projectedPettyCashBalance)}).`;
    }
  } else if (pettyCashDelta > 0) {
    cashierActionSummary = `Separar ${formatARS(autoWithdrawalAmount)} · Reponer ${formatARS(pettyCashDelta)} en caja`;
    explanation = `Quedan ${formatARS(pettyCashDelta)} en caja para completar el fondo fijo (${formatARS(floorAmount)}) y se separa automáticamente el excedente de ${formatARS(autoWithdrawalAmount)}.`;
  } else if (pettyCashDelta < 0) {
    cashierActionSummary = `Separar ${formatARS(autoWithdrawalAmount)} · Caja vuelve a ${formatARS(floorAmount)}`;
    explanation = `Se separa el efectivo del cierre (${formatARS(closingEfectivo)}) más ${formatARS(Math.abs(pettyCashDelta))} de sobrante acumulado en caja para dejar exactamente ${formatARS(floorAmount)}.`;
  } else {
    cashierActionSummary = `Separar ${formatARS(autoWithdrawalAmount)} · Caja en ${formatARS(floorAmount)}`;
    explanation = `Caja ya cubierta en ${formatARS(floorAmount)}: se separa automáticamente todo el efectivo del cierre (${formatARS(autoWithdrawalAmount)}).`;
  }

  return {
    branchNormalized,
    enabled: true,
    floorAmount,
    currentPettyCashBalance,
    closingEfectivo,
    availableCash,
    rawWithdrawalAmount,
    roundingStep,
    roundedToStep,
    roundingRemainder,
    priorRoundingSurplusUsed,
    autoWithdrawalAmount,
    pettyCashDelta,
    projectedPettyCashBalance,
    projectedRoundingSurplus,
    shouldCreateWithdrawal: autoWithdrawalAmount > 0,
    cashierActionSummary,
    explanation,
  };
};

export interface BuildAutoWithdrawalRecordInput {
  batchId: string;
  branch: string;
  dateIso: string;
  amount: number;
  actorName: string;
  floorAmount: number;
  closingEfectivo: number;
  rawCalculatedAmount?: number;
  roundingRemainderToCaja?: number;
  roundingStepApplied?: number;
  now?: Date;
}

export const buildAutoWithdrawalRecord = (
  input: BuildAutoWithdrawalRecordInput
): SalesCashWithdrawalRecord => {
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const hora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const localNorm = normalizeSalesLocal(input.branch);
  const amount = Math.max(0, roundMoney(input.amount));
  const roundingRemainder = Math.max(0, roundMoney(input.roundingRemainderToCaja ?? 0));
  const rawCalculated =
    typeof input.rawCalculatedAmount === 'number' && Number.isFinite(input.rawCalculatedAmount)
      ? Math.max(0, roundMoney(input.rawCalculatedAmount))
      : undefined;
  const roundingStep =
    typeof input.roundingStepApplied === 'number' && input.roundingStepApplied > 0
      ? sanitizeRoundingStep(input.roundingStepApplied)
      : undefined;

  const parts: string[] = [];
  if (input.floorAmount > 0) {
    parts.push(`fondo fijo: ${formatARS(input.floorAmount)}`);
  } else {
    parts.push('sin fondo fijo');
  }
  if (roundingStep && roundingRemainder > 0) {
    parts.push(`redondo en ${formatARS(roundingStep)} · ${formatARS(roundingRemainder)} a caja`);
  } else if (roundingStep) {
    parts.push(`redondo en ${formatARS(roundingStep)}`);
  }

  return {
    id: `ret-auto-${input.batchId}`,
    dateIso: input.dateIso,
    fecha: toSalesDisplayDate(input.dateIso),
    hora,
    local: localNorm,
    amount,
    responsible: input.actorName || 'Cierre Automático',
    concept: `Retiro automático de cierre (${parts.join(' · ')})`,
    status: 'pendiente_entrega',
    syncToPettyCash: false,
    isAutoGenerated: true,
    configuredCashFloor: Math.max(0, roundMoney(input.floorAmount)),
    closingBatchId: input.batchId,
    ...(rawCalculated !== undefined ? { rawCalculatedAmount: rawCalculated } : {}),
    ...(roundingRemainder > 0 ? { roundingRemainderToCaja: roundingRemainder } : {}),
    ...(roundingStep ? { roundingStepApplied: roundingStep } : {}),
    createdBy: input.actorName || 'Cierre Automático',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

export interface BuildAutoFloorPettyCashMovementInput {
  batchId: string;
  branchDisplayName: string;
  dateIso: string;
  delta: number;
  actorName: string;
  floorAmount: number;
  roundingRemainder?: number;
  roundingStep?: number;
  now?: Date;
}

export const buildAutoFloorPettyCashMovement = (
  input: BuildAutoFloorPettyCashMovementInput
): PettyCashMovement | null => {
  const delta = roundMoney(input.delta);
  if (Math.abs(delta) < 0.01) return null;
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const isIngreso = delta > 0;
  const floorAmount = Math.max(0, roundMoney(input.floorAmount));
  const roundingRemainder = Math.max(0, roundMoney(input.roundingRemainder ?? 0));
  const roundingStep =
    typeof input.roundingStep === 'number' && input.roundingStep > 0
      ? sanitizeRoundingStep(input.roundingStep)
      : 0;

  // Determinamos si este movimiento corresponde a redondeo/sobrante o a reposición de fondo fijo
  const isPureRounding =
    roundingStep > 0 &&
    (floorAmount <= 0 ||
      (isIngreso && Math.abs(delta - roundingRemainder) < 0.01) ||
      (!isIngreso && Math.abs(delta) < roundingStep));

  const category = isPureRounding ? ROUNDING_SURPLUS_CATEGORY : 'Reposición de Caja';

  let concept = '';
  if (isPureRounding) {
    concept = isIngreso
      ? `Sobrante por redondeo de cierre a miles (${toSalesDisplayDate(input.dateIso)})`
      : `Aplicación de sobrante acumulado al retiro redondo (${toSalesDisplayDate(input.dateIso)})`;
  } else if (isIngreso && roundingRemainder > 0) {
    concept = `Reposición fondo fijo + sobrante redondeo ${formatARS(roundingRemainder)} (${toSalesDisplayDate(input.dateIso)})`;
  } else if (isIngreso) {
    concept = `Reposición automática fondo fijo desde cierre (${toSalesDisplayDate(input.dateIso)})`;
  } else {
    concept = `Ajuste automático excedente sobre fondo fijo (${formatARS(floorAmount)})`;
  }

  const notesParts = [`Sincronizado automáticamente con el cierre diario (${input.batchId})`];
  if (floorAmount > 0) {
    notesParts.push(`Fondo fijo objetivo: ${formatARS(floorAmount)}`);
  }
  if (roundingRemainder > 0) {
    notesParts.push(`Sobrante por redondeo en caja: ${formatARS(roundingRemainder)}`);
  }

  return {
    id: `pc-auto-floor-${input.batchId}`,
    branch: input.branchDisplayName,
    date: input.dateIso,
    movementType: isIngreso ? 'ingreso' : 'egreso',
    category,
    concept,
    amount: Math.abs(delta),
    responsible: input.actorName || 'Cierre Automático',
    notes: `${notesParts.join(' · ')}.`,
    registeredBy: input.actorName || 'Cierre Automático',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

export interface BuildRoundingSurplusAdjustmentInput {
  branchDisplayName: string;
  dateIso: string;
  currentSurplus: number;
  targetSurplus: number;
  reason: string;
  actorName: string;
  floorAmount?: number;
  now?: Date;
}

/**
 * Construye un movimiento auditable de Caja Chica para corregir el sobrante de redondeo
 * cuando el conteo físico en el local no coincide con el sobrante teórico acumulado.
 */
export const buildRoundingSurplusAdjustmentMovement = (
  input: BuildRoundingSurplusAdjustmentInput
): PettyCashMovement | null => {
  const currentSurplus = roundMoney(input.currentSurplus);
  const targetSurplus = roundMoney(input.targetSurplus);
  const diff = roundMoney(targetSurplus - currentSurplus);
  if (Math.abs(diff) < 0.01) return null;

  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const isIngreso = diff > 0;
  const cleanReason = (input.reason || '').trim() || 'Arqueo / corrección manual de sobrante en caja';
  const floorAmount = Math.max(0, roundMoney(input.floorAmount ?? 0));

  return {
    id: `pc-adj-surplus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    branch: input.branchDisplayName,
    date: input.dateIso,
    movementType: isIngreso ? 'ingreso' : 'egreso',
    category: ROUNDING_ADJUSTMENT_CATEGORY,
    concept: `Ajuste de sobrante de redondeo (${formatARS(currentSurplus)} → ${formatARS(targetSurplus)})`,
    amount: Math.abs(diff),
    responsible: input.actorName || 'Administrador',
    notes: `${cleanReason} · Fondo fijo: ${formatARS(floorAmount)} · Diferencia registrada: ${isIngreso ? '+' : '-'}${formatARS(Math.abs(diff))}.`,
    registeredBy: input.actorName || 'Administrador',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};
