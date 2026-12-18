import {
  BranchCashFloorConfig,
  PettyCashMovement,
  SalesCashWithdrawalRecord,
} from '../types';
import { formatARS, normalizeSalesLocal, toSalesDisplayDate } from './salesHelpers';

export const DEFAULT_BRANCH_CASH_FLOOR_CONFIG: BranchCashFloorConfig = {
  autoWithdrawalEnabled: true,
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

export interface AutoWithdrawalCalculationInput {
  branch: string;
  closingEfectivo: number;
  currentPettyCashBalance: number;
  floorAmount: number;
  autoWithdrawalEnabled?: boolean;
}

export interface AutoWithdrawalCalculationResult {
  branchNormalized: string;
  enabled: boolean;
  floorAmount: number;
  currentPettyCashBalance: number;
  closingEfectivo: number;
  availableCash: number;
  autoWithdrawalAmount: number;
  /**
   * Cambio neto sobre Caja Chica para que el saldo en el local quede alineado con el fondo fijo:
   * - > 0: parte del efectivo del cierre queda en Caja Chica como reposición (ingreso).
   * - < 0: se retiró excedente adicional que había por encima del fondo fijo (egreso).
   * - 0: Caja Chica ya estaba en el fondo fijo (o fondo fijo = $0).
   */
  pettyCashDelta: number;
  projectedPettyCashBalance: number;
  shouldCreateWithdrawal: boolean;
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

  if (!enabled) {
    return {
      branchNormalized,
      enabled: false,
      floorAmount,
      currentPettyCashBalance,
      closingEfectivo,
      availableCash,
      autoWithdrawalAmount: 0,
      pettyCashDelta: 0,
      projectedPettyCashBalance: currentPettyCashBalance,
      shouldCreateWithdrawal: false,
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
      autoWithdrawalAmount: 0,
      pettyCashDelta: 0,
      projectedPettyCashBalance: currentPettyCashBalance,
      shouldCreateWithdrawal: false,
      explanation: 'Este cierre no tuvo cobros en efectivo, no se genera retiro.',
    };
  }

  // Si el administrador dejó el fondo fijo en $0, se retira el 100% del efectivo cobrado en el cierre.
  if (floorAmount <= 0) {
    return {
      branchNormalized,
      enabled: true,
      floorAmount: 0,
      currentPettyCashBalance,
      closingEfectivo,
      availableCash,
      autoWithdrawalAmount: closingEfectivo,
      pettyCashDelta: 0,
      projectedPettyCashBalance: currentPettyCashBalance,
      shouldCreateWithdrawal: closingEfectivo > 0,
      explanation: 'Fondo fijo en $0: se retira el 100% del efectivo del cierre.',
    };
  }

  const autoWithdrawalAmount = Math.max(0, roundMoney(availableCash - floorAmount));
  const pettyCashDelta = roundMoney(closingEfectivo - autoWithdrawalAmount);
  const projectedPettyCashBalance = roundMoney(currentPettyCashBalance + pettyCashDelta);

  let explanation = '';
  if (autoWithdrawalAmount <= 0) {
    explanation = `El efectivo disponible (${formatARS(availableCash)}) no supera el fondo fijo (${formatARS(floorAmount)}). Todo queda en caja.`;
  } else if (pettyCashDelta > 0) {
    explanation = `Quedan ${formatARS(pettyCashDelta)} en caja para completar el fondo fijo (${formatARS(floorAmount)}) y se retira automáticamente el excedente de ${formatARS(autoWithdrawalAmount)}.`;
  } else if (pettyCashDelta < 0) {
    explanation = `Se retira el efectivo del cierre (${formatARS(closingEfectivo)}) más ${formatARS(Math.abs(pettyCashDelta))} de excedente en caja chica para dejar exactamente ${formatARS(floorAmount)}.`;
  } else {
    explanation = `Caja ya cubierta en ${formatARS(floorAmount)}: se retira automáticamente todo el efectivo del cierre (${formatARS(autoWithdrawalAmount)}).`;
  }

  return {
    branchNormalized,
    enabled: true,
    floorAmount,
    currentPettyCashBalance,
    closingEfectivo,
    availableCash,
    autoWithdrawalAmount,
    pettyCashDelta,
    projectedPettyCashBalance,
    shouldCreateWithdrawal: autoWithdrawalAmount > 0,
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
  const floorLabel =
    input.floorAmount > 0
      ? `fondo fijo en caja: ${formatARS(input.floorAmount)}`
      : 'sin fondo fijo configurado';

  return {
    id: `ret-auto-${input.batchId}`,
    dateIso: input.dateIso,
    fecha: toSalesDisplayDate(input.dateIso),
    hora,
    local: localNorm,
    amount,
    responsible: input.actorName || 'Cierre Automático',
    concept: `Retiro automático de cierre (${floorLabel})`,
    status: 'pendiente_entrega',
    syncToPettyCash: false,
    isAutoGenerated: true,
    configuredCashFloor: Math.max(0, roundMoney(input.floorAmount)),
    closingBatchId: input.batchId,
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
  return {
    id: `pc-auto-floor-${input.batchId}`,
    branch: input.branchDisplayName,
    date: input.dateIso,
    movementType: isIngreso ? 'ingreso' : 'egreso',
    category: 'Reposición de Caja',
    concept: isIngreso
      ? `Reposición automática fondo fijo desde cierre (${toSalesDisplayDate(input.dateIso)})`
      : `Ajuste automático excedente sobre fondo fijo (${formatARS(input.floorAmount)})`,
    amount: Math.abs(delta),
    responsible: input.actorName || 'Cierre Automático',
    notes: `Sincronizado automáticamente con el cierre diario (${input.batchId}) · Fondo fijo objetivo: ${formatARS(input.floorAmount)}.`,
    registeredBy: input.actorName || 'Cierre Automático',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};
