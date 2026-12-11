import {
  BranchLocation,
  CRMExpense,
  RRHHEmployeeRecord,
  RRHHPayrollBranchSplit,
  RRHHPayrollRow,
} from '../types';
import {
  getConfiguredBranchList,
  resolveConfiguredBranchName,
} from './rrhhBranches';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const WEEKDAY_KEYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

const round2 = (value: number): number =>
  Math.round((Number(value) || 0) * 100) / 100;

export function getCurrentPeriodKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatPeriodKeyToLabel(periodKey: string): string {
  if (!periodKey || !/^\d{4}-\d{2}$/.test(periodKey)) return periodKey || '';
  const [yStr, mStr] = periodKey.split('-');
  const mIdx = parseInt(mStr, 10) - 1;
  return `${MONTH_NAMES_ES[mIdx] || mStr} ${yStr}`;
}

export function getLastDayIsoOfPeriod(periodKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(periodKey)) {
    return new Date().toISOString().split('T')[0];
  }
  const [y, m] = periodKey.split('-').map((n) => parseInt(n, 10));
  const lastDay = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function slugifyBranchId(branchName: string): string {
  return (
    (branchName || 'general')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'general'
  );
}

/**
 * ID determinístico por período + sucursal para evitar duplicados al re-enviar sueldos a Costos.
 */
export function buildPayrollExpenseId(periodKey: string, branchName: string): string {
  return `payroll_${periodKey}_${slugifyBranchId(branchName)}`;
}

/**
 * Conversión exacta de monto numérico a letras en pesos argentinos ("... PESOS CON XX/100"),
 * replicando la lógica de la plantilla de recibos original.
 */
export function numeroALetras(num: number): string {
  const safeNum = Number(num) || 0;
  if (safeNum === 0) return 'CERO PESOS CON 00/100';

  const isNegative = safeNum < 0;
  const absNum = Math.abs(safeNum);

  function Unidades(n: number): string {
    switch (n) {
      case 1: return 'UN';
      case 2: return 'DOS';
      case 3: return 'TRES';
      case 4: return 'CUATRO';
      case 5: return 'CINCO';
      case 6: return 'SEIS';
      case 7: return 'SIETE';
      case 8: return 'OCHO';
      case 9: return 'NUEVE';
      default: return '';
    }
  }

  function DecenasY(strSin: string, numUnidades: number): string {
    if (numUnidades > 0) return `${strSin} Y ${Unidades(numUnidades)}`;
    return strSin;
  }

  function Decenas(n: number): string {
    const decena = Math.floor(n / 10);
    const unidad = n - decena * 10;
    switch (decena) {
      case 1:
        switch (unidad) {
          case 0: return 'DIEZ';
          case 1: return 'ONCE';
          case 2: return 'DOCE';
          case 3: return 'TRECE';
          case 4: return 'CATORCE';
          case 5: return 'QUINCE';
          default: return 'DIECI' + Unidades(unidad);
        }
      case 2:
        return unidad === 0 ? 'VEINTE' : 'VEINTI' + Unidades(unidad);
      case 3: return DecenasY('TREINTA', unidad);
      case 4: return DecenasY('CUARENTA', unidad);
      case 5: return DecenasY('CINCUENTA', unidad);
      case 6: return DecenasY('SESENTA', unidad);
      case 7: return DecenasY('SETENTA', unidad);
      case 8: return DecenasY('OCHENTA', unidad);
      case 9: return DecenasY('NOVENTA', unidad);
      case 0: return Unidades(unidad);
      default: return '';
    }
  }

  function Centenas(n: number): string {
    const centenas = Math.floor(n / 100);
    const decenas = n - centenas * 100;
    switch (centenas) {
      case 1:
        return decenas > 0 ? `CIENTO ${Decenas(decenas)}` : 'CIEN';
      case 2: return `DOSCIENTOS ${Decenas(decenas)}`.trim();
      case 3: return `TRESCIENTOS ${Decenas(decenas)}`.trim();
      case 4: return `CUATROCIENTOS ${Decenas(decenas)}`.trim();
      case 5: return `QUINIENTOS ${Decenas(decenas)}`.trim();
      case 6: return `SEISCIENTOS ${Decenas(decenas)}`.trim();
      case 7: return `SETECIENTOS ${Decenas(decenas)}`.trim();
      case 8: return `OCHOCIENTOS ${Decenas(decenas)}`.trim();
      case 9: return `NOVECIENTOS ${Decenas(decenas)}`.trim();
      default: return Decenas(decenas);
    }
  }

  function Seccion(n: number, divisor: number, strSingular: string, strPlural: string): string {
    const cientos = Math.floor(n / divisor);
    if (cientos <= 0) return '';
    if (cientos > 1) return `${Centenas(cientos)} ${strPlural}`;
    return strSingular;
  }

  function Miles(n: number): string {
    const divisor = 1000;
    const cientos = Math.floor(n / divisor);
    const resto = n - cientos * divisor;
    const strMiles = Seccion(n, divisor, 'UN MIL', 'MIL');
    const strCentenas = Centenas(resto);
    if (strMiles === '') return strCentenas;
    return strMiles + (strCentenas ? ` ${strCentenas}` : '');
  }

  function Millones(n: number): string {
    const divisor = 1000000;
    const cientos = Math.floor(n / divisor);
    const resto = n - cientos * divisor;
    const strMillones = Seccion(n, divisor, 'UN MILLON', 'MILLONES');
    const strMiles = Miles(resto);
    if (strMillones === '') return strMiles;
    return strMillones + (strMiles ? ` ${strMiles}` : '');
  }

  const numFijo = absNum.toFixed(2);
  const [enterosStr, centavosPart] = numFijo.split('.');
  const enteros = parseInt(enterosStr, 10);
  const centavosStr = `${centavosPart}/100`;

  const prefix = isNegative ? 'MENOS ' : '';
  if (enteros === 0) return `${prefix}CERO PESOS CON ${centavosStr}`;
  if (enteros === 1) return `${prefix}UN PESO CON ${centavosStr}`;
  return `${prefix}${Millones(enteros)} PESOS CON ${centavosStr}`.replace(/\s+/g, ' ').trim();
}

/**
 * Limpia y parsea montos copiados desde Excel en formato argentino ($ 1.500,50 / 450.000)
 * o con punto decimal (1500.50).
 */
export function parseExcelNumericValue(raw: string): number {
  let val = String(raw || '').trim();
  if (!val) return 0;
  val = val.replace(/[^0-9,.-]/g, '');
  if (!val || val === '-') return 0;

  if (val.includes(',')) {
    // Formato español/argentino: puntos son miles, coma es decimal (1.500,50 -> 1500.50)
    val = val.replace(/\./g, '').replace(',', '.');
  } else if (val.includes('.')) {
    const dotParts = val.split('.');
    // Si tiene un solo punto y exactamente 1 o 2 dígitos al final (ej. 1500.50), es decimal
    if (dotParts.length === 2 && dotParts[1].length > 0 && dotParts[1].length <= 2) {
      // mantener punto decimal
    } else {
      // Separador de miles (ej. 450.000 o 1.250.000)
      val = val.replace(/\./g, '');
    }
  }

  const parsed = parseFloat(val);
  return isNaN(parsed) ? 0 : round2(parsed);
}

export interface PayrollRowTotals {
  totalAdicionales: number;
  totalDescuentos: number;
  costoDevengado: number; // Básico + Bono + Hs Extras (enviado a Costos & Finanzas)
  netoACobrar: number; // Básico + Adicionales - Descuentos (impreso en Recibo)
  totalEnLetras: string;
}

export function computePayrollRowTotals(
  row: Pick<
    RRHHPayrollRow,
    'basico' | 'bono' | 'horasExtras' | 'compras' | 'adelantos' | 'transferencias'
  >
): PayrollRowTotals {
  const basico = round2(Number(row.basico) || 0);
  const bono = round2(Number(row.bono) || 0);
  const horasExtras = round2(Number(row.horasExtras) || 0);
  const compras = round2(Number(row.compras) || 0);
  const adelantos = round2(Number(row.adelantos) || 0);
  const transferencias = round2(Number(row.transferencias) || 0);

  const totalAdicionales = round2(bono + horasExtras);
  const totalDescuentos = round2(compras + adelantos + transferencias);
  const costoDevengado = round2(basico + totalAdicionales);
  const netoACobrar = round2(costoDevengado - totalDescuentos);

  return {
    totalAdicionales,
    totalDescuentos,
    costoDevengado,
    netoACobrar,
    totalEnLetras: numeroALetras(netoACobrar),
  };
}

export const EDITABLE_PASTE_COLUMNS = [
  'fullName',
  'basico',
  'bono',
  'horasExtras',
  'compras',
  'adelantos',
  'transferencias',
] as const;

export type EditablePasteColumnKey = (typeof EDITABLE_PASTE_COLUMNS)[number];

export function createEmptyPayrollRow(defaultBranch: string): RRHHPayrollRow {
  return {
    id: `prow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fullName: '',
    basico: 0,
    bono: 0,
    horasExtras: 0,
    compras: 0,
    adelantos: 0,
    transferencias: 0,
    branchSplits: defaultBranch ? [{ branch: defaultBranch, percent: 100 }] : [],
    isManualSplit: false,
  };
}

/**
 * Aplica pegado masivo desde Excel (TSV) sobre la tabla editable a partir de (startRowIndex, startColIndex),
 * creando filas nuevas automáticamente si se pegan más filas que las existentes.
 */
export function applyExcelPasteToPayrollRows(params: {
  pastedText: string;
  existingRows: RRHHPayrollRow[];
  startRowIndex: number;
  startColIndex: number;
  defaultBranch: string;
}): RRHHPayrollRow[] {
  const lines = (params.pastedText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) return params.existingRows;

  const nextRows: RRHHPayrollRow[] = params.existingRows.map((r) => ({
    ...r,
    branchSplits: r.branchSplits.map((s) => ({ ...s })),
  }));

  lines.forEach((line, rowOffset) => {
    const targetRowIdx = params.startRowIndex + rowOffset;
    while (nextRows.length <= targetRowIdx) {
      nextRows.push(createEmptyPayrollRow(params.defaultBranch));
    }
    const cols = line.split('\t');
    const rowObj = nextRows[targetRowIdx];

    cols.forEach((rawCell, colOffset) => {
      const targetColIdx = params.startColIndex + colOffset;
      if (targetColIdx < 0 || targetColIdx >= EDITABLE_PASTE_COLUMNS.length) return;
      const colKey = EDITABLE_PASTE_COLUMNS[targetColIdx];
      if (colKey === 'fullName') {
        rowObj.fullName = rawCell.trim();
      } else {
        rowObj[colKey] = parseExcelNumericValue(rawCell);
      }
    });
  });

  return nextRows;
}

const isNonConcreteBranch = (branchRaw?: string): boolean => {
  const norm = (branchRaw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  return (
    !norm ||
    norm === 'franco' ||
    norm === 'vacaciones' ||
    norm === 'rotativo' ||
    norm === 'todas' ||
    norm === 'sin local fijo'
  );
};

/**
 * Recorre todos los días del mes `periodKey` (YYYY-MM) en el Calendario de Turnos del legajo
 * (vacaciones, excepciones por fecha y grilla semanal) y devuelve la distribución porcentual por sucursal.
 * Si no hay turnos concretos registrados en ese mes, asigna 100% al Local base del Legajo.
 */
export function computeMonthlyBranchDistributionFromSchedule(
  legajo: RRHHEmployeeRecord | undefined | null,
  periodKey: string,
  branches: BranchLocation[] = []
): RRHHPayrollBranchSplit[] {
  const configuredBranches = getConfiguredBranchList(branches);
  const fallbackBranch =
    legajo?.assignedBranch && !isNonConcreteBranch(legajo.assignedBranch)
      ? resolveConfiguredBranchName(legajo.assignedBranch, configuredBranches, false)
      : configuredBranches[0]?.name || 'Pampero Maipú';

  if (!legajo || !/^\d{4}-\d{2}$/.test(periodKey)) {
    return [{ branch: fallbackBranch, percent: 100 }];
  }

  const [year, month] = periodKey.split('-').map((n) => parseInt(n, 10));
  const daysInMonth = new Date(year, month, 0).getDate();
  const hasExplicitSchedule =
    (legajo.dateSchedules && Object.keys(legajo.dateSchedules).length > 0) ||
    (legajo.weeklySchedule && Object.keys(legajo.weeklySchedule).length > 0);

  if (!hasExplicitSchedule) {
    return [{ branch: fallbackBranch, percent: 100 }];
  }

  const counts = new Map<string, number>();

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

    // 1. Vacaciones activas ese día -> no suma como día de turno en sucursal
    const isOnVacation = (legajo.vacations || []).some(
      (v) =>
        v.status !== 'finalizada' &&
        v.status !== 'cancelada' &&
        v.startDate <= dateStr &&
        v.endDate >= dateStr
    );
    if (isOnVacation) continue;

    // 2. Excepción puntual por fecha
    const override = legajo.dateSchedules?.[dateStr];
    if (override) {
      if (override.isOffDay || isNonConcreteBranch(override.branch)) continue;
      const resolved = resolveConfiguredBranchName(override.branch, configuredBranches, false);
      counts.set(resolved, (counts.get(resolved) || 0) + 1);
      continue;
    }

    // 3. Horario semanal fijo
    const dt = new Date(`${dateStr}T12:00:00`);
    const dayKey = WEEKDAY_KEYS[dt.getDay()];
    const weeklyEntry = legajo.weeklySchedule?.[dayKey];
    if (weeklyEntry) {
      if (weeklyEntry.isOffDay || isNonConcreteBranch(weeklyEntry.branch)) continue;
      const resolved = resolveConfiguredBranchName(weeklyEntry.branch, configuredBranches, false);
      counts.set(resolved, (counts.get(resolved) || 0) + 1);
    }
  }

  const totalDays = Array.from(counts.values()).reduce((acc, c) => acc + c, 0);
  if (totalDays <= 0) {
    return [{ branch: fallbackBranch, percent: 100 }];
  }

  // Redondeo con método de resto mayor para garantizar que la suma sea EXACTAMENTE 100%
  const rawEntries = Array.from(counts.entries())
    .map(([branch, shiftDays]) => {
      const exact = (shiftDays / totalDays) * 100;
      const floored = Math.floor(exact);
      return {
        branch,
        shiftDays,
        floored,
        remainder: exact - floored,
      };
    })
    .sort((a, b) => b.shiftDays - a.shiftDays);

  let remaining = 100 - rawEntries.reduce((acc, e) => acc + e.floored, 0);
  const byRemainder = [...rawEntries].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remaining && i < byRemainder.length; i++) {
    byRemainder[i].floored += 1;
  }

  return rawEntries
    .filter((e) => e.floored > 0)
    .map((e) => ({
      branch: e.branch,
      percent: e.floored,
      shiftDays: e.shiftDays,
    }));
}

export interface ConsolidatedBranchPayrollPreview {
  expenseId: string;
  branch: string;
  totalAmount: number;
  employeeCount: number;
  breakdown: Array<{
    fullName: string;
    costoDevengado: number;
    percent: number;
    proratedAmount: number;
  }>;
  expenseRecord: CRMExpense;
}

/**
 * Construye los gastos consolidados por sucursal para enviar a Costos & Finanzas (`crm_expenses`).
 * Toma el costo real devengado (Básico + Bono + Hs Extras), prorratea por porcentaje de local,
 * asigna Tipo: Fijo, Naturaleza: indirecto y genera un ID determinístico por período + sucursal.
 */
export function buildConsolidatedBranchSalaryExpenses(params: {
  periodKey: string;
  periodLabel: string;
  rows: RRHHPayrollRow[];
  expenseDate?: string;
  categoryName?: string;
  registeredBy?: string;
  fallbackBranch?: string;
}): ConsolidatedBranchPayrollPreview[] {
  const effectiveDate = params.expenseDate || getLastDayIsoOfPeriod(params.periodKey);
  const categoryName = params.categoryName || 'Sueldos y cargas sociales';
  const nowIso = new Date().toISOString();

  const branchBuckets = new Map<
    string,
    {
      branch: string;
      totalAmount: number;
      breakdown: Array<{
        fullName: string;
        costoDevengado: number;
        percent: number;
        proratedAmount: number;
      }>;
    }
  >();

  params.rows.forEach((row) => {
    const totals = computePayrollRowTotals(row);
    if (!(totals.costoDevengado > 0)) return;

    const validSplits = (row.branchSplits || []).filter(
      (s) => s.branch && Number(s.percent) > 0
    );
    const effectiveSplits: RRHHPayrollBranchSplit[] =
      validSplits.length > 0
        ? validSplits
        : [{ branch: params.fallbackBranch || 'Pampero Maipú', percent: 100 }];

    const sumPct = effectiveSplits.reduce((acc, s) => acc + (Number(s.percent) || 0), 0);
    if (!(sumPct > 0)) return;

    let allocatedSum = 0;
    effectiveSplits.forEach((split, idx) => {
      const normalizedPct = (Number(split.percent) / sumPct) * 100;
      const isLast = idx === effectiveSplits.length - 1;
      const proratedAmount = isLast
        ? round2(totals.costoDevengado - allocatedSum)
        : round2((totals.costoDevengado * normalizedPct) / 100);
      allocatedSum = round2(allocatedSum + proratedAmount);

      if (proratedAmount <= 0) return;

      const existing = branchBuckets.get(split.branch) || {
        branch: split.branch,
        totalAmount: 0,
        breakdown: [],
      };
      existing.totalAmount = round2(existing.totalAmount + proratedAmount);
      existing.breakdown.push({
        fullName: row.fullName.trim() || 'Empleado sin nombre',
        costoDevengado: totals.costoDevengado,
        percent: round2(normalizedPct),
        proratedAmount,
      });
      branchBuckets.set(split.branch, existing);
    });
  });

  return Array.from(branchBuckets.values())
    .sort((a, b) => b.totalAmount - a.totalAmount)
    .map((bucket) => {
      const expenseId = buildPayrollExpenseId(params.periodKey, bucket.branch);
      const employeeSummary = bucket.breakdown
        .map(
          (item) =>
            `${item.fullName} (${item.percent}%: $${Math.round(item.proratedAmount).toLocaleString('es-AR')})`
        )
        .join(' · ');

      const expenseRecord: CRMExpense = {
        id: expenseId,
        date: effectiveDate,
        branch: bucket.branch,
        type: 'Fijo',
        costNature: 'indirecto',
        category: categoryName,
        amount: bucket.totalAmount,
        detail: `Sueldos ${params.periodLabel} (${bucket.breakdown.length} emp.): ${employeeSummary}`,
        registeredBy: params.registeredBy,
        updatedAt: nowIso,
        createdAt: nowIso,
      };

      return {
        expenseId,
        branch: bucket.branch,
        totalAmount: bucket.totalAmount,
        employeeCount: bucket.breakdown.length,
        breakdown: bucket.breakdown,
        expenseRecord,
      };
    });
}
