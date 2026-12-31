import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyExcelPasteToPayrollRows,
  buildConsolidatedBranchSalaryExpenses,
  buildPayrollExpenseId,
  computeMonthlyBranchDistributionFromSchedule,
  computePayrollRowTotals,
  numeroALetras,
  parseExcelNumericValue,
} from './rrhhPayrollEngine';
import { BranchLocation, RRHHEmployeeRecord, RRHHPayrollRow } from '../types';

const TEST_BRANCHES: BranchLocation[] = [
  { id: 'b-maipu', name: 'Pampero Maipú', address: 'Pescara 250', phone: '2615276713', hours: 'Lunes a Sábados 08:30 a 20:30' },
  { id: 'b-ciudad', name: 'Pampero Ciudad de Mendoza', address: 'San Martín 477', phone: '2615276713', hours: 'Lunes a Sábados 08:30 a 20:30' },
  { id: 'b-lujan', name: 'Pampero Luján de Cuyo', address: 'Patricios 384', phone: '2615276713', hours: 'Lunes a Sábados 08:30 a 20:30' },
];

test('numeroALetras convierte montos exactos a letras con centavos en español', () => {
  assert.equal(numeroALetras(0), 'CERO PESOS CON 00/100');
  assert.equal(numeroALetras(1), 'UN PESO CON 00/100');
  assert.equal(numeroALetras(1500.5), 'UN MIL QUINIENTOS PESOS CON 50/100');
  assert.equal(numeroALetras(485230.75), 'CUATROCIENTOS OCHENTA Y CINCO MIL DOSCIENTOS TREINTA PESOS CON 75/100');
  assert.equal(numeroALetras(1200000), 'UN MILLON DOSCIENTOS MIL PESOS CON 00/100');
});

test('parseExcelNumericValue y applyExcelPasteToPayrollRows limpian signos $, puntos de miles y comas decimales', () => {
  assert.equal(parseExcelNumericValue('$ 1.500,50'), 1500.5);
  assert.equal(parseExcelNumericValue('$ 450.000'), 450000);
  assert.equal(parseExcelNumericValue('1500.50'), 1500.5);
  assert.equal(parseExcelNumericValue('  $ 25.300,25 '), 25300.25);

  const pasted = [
    'Juan Pérez\t$ 500.000,00\t$ 50.000\t20.500,50\t15.000\t100.000\t200.000',
    'María Gómez\t$ 600.000\t0\t$ 30.000\t0\t50.000\t0',
  ].join('\n');

  const initial: RRHHPayrollRow[] = [
    {
      id: 'row-1',
      fullName: '',
      basico: 0,
      bono: 0,
      horasExtras: 0,
      compras: 0,
      adelantos: 0,
      transferencias: 0,
      branchSplits: [{ branch: 'Pampero Maipú', percent: 100 }],
    },
  ];

  const updated = applyExcelPasteToPayrollRows({
    pastedText: pasted,
    existingRows: initial,
    startRowIndex: 0,
    startColIndex: 0,
    defaultBranch: 'Pampero Maipú',
  });

  assert.equal(updated.length, 2);
  assert.equal(updated[0].fullName, 'Juan Pérez');
  assert.equal(updated[0].basico, 500000);
  assert.equal(updated[0].bono, 50000);
  assert.equal(updated[0].horasExtras, 20500.5);
  assert.equal(updated[0].compras, 15000);
  assert.equal(updated[0].adelantos, 100000);
  assert.equal(updated[0].transferencias, 200000);
  assert.equal(updated[1].fullName, 'María Gómez');
  assert.equal(updated[1].basico, 600000);
  assert.equal(updated[1].horasExtras, 30000);
});

test('computePayrollRowTotals separa correctamente Costo Devengado (Costos) de Neto a Cobrar (Recibo)', () => {
  const res = computePayrollRowTotals({
    basico: 500000,
    bono: 50000,
    horasExtras: 25000,
    compras: 15000,
    adelantos: 100000,
    transferencias: 200000,
  });

  assert.equal(res.totalAdicionales, 75000);
  assert.equal(res.totalDescuentos, 315000);
  assert.equal(res.costoDevengado, 575000); // Básico + Bono + Hs Extras
  assert.equal(res.netoACobrar, 260000); // 575000 - 315000
  assert.equal(res.totalEnLetras, 'DOSCIENTOS SESENTA MIL PESOS CON 00/100');
});

test('computeMonthlyBranchDistributionFromSchedule prorratea según turnos del mes y excluye francos/vacaciones', () => {
  // Marzo 2026: 1..31 -> Lun..Jue en Maipú, Vie..Sáb en Ciudad, Dom Franco; 2026-03-02 de vacaciones
  const legajoRotativo: RRHHEmployeeRecord = {
    id: 'leg-1',
    fullName: 'Lucía Fernández',
    email: 'lucia@pampero.com',
    assignedBranch: 'Pampero Maipú',
    scheduledStart: '08:30',
    scheduledEnd: '17:30',
    weeklySchedule: {
      Lun: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
      Mar: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
      Mié: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
      Jue: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
      Vie: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
      Sáb: { branch: 'Pampero Ciudad de Mendoza', startTime: '09:00', endTime: '13:30' },
      Dom: { branch: 'Franco', isOffDay: true },
    },
    vacations: [
      { id: 'v1', startDate: '2026-03-02', endDate: '2026-03-02', daysCount: 1, status: 'aprobada' },
    ],
  };

  const splits = computeMonthlyBranchDistributionFromSchedule(legajoRotativo, '2026-03', TEST_BRANCHES);
  const sumPct = splits.reduce((acc, s) => acc + s.percent, 0);
  assert.equal(sumPct, 100);
  assert.equal(splits.length, 2);
  assert.equal(splits[0].branch, 'Pampero Maipú');
  assert.equal(splits[1].branch, 'Pampero Ciudad de Mendoza');
  assert.ok((splits[0].shiftDays || 0) > (splits[1].shiftDays || 0));

  // Empleado sin calendario cargado -> 100% al local base del legajo
  const legajoSinTurnos: RRHHEmployeeRecord = {
    id: 'leg-2',
    fullName: 'Carlos Pérez',
    email: 'carlos@pampero.com',
    assignedBranch: 'Luján',
    scheduledStart: '08:30',
    scheduledEnd: '17:30',
    vacations: [],
  };
  const fallbackSplits = computeMonthlyBranchDistributionFromSchedule(legajoSinTurnos, '2026-03', TEST_BRANCHES);
  assert.deepEqual(fallbackSplits, [{ branch: 'Pampero Luján de Cuyo', percent: 100 }]);
});

test('computeMonthlyBranchDistributionFromSchedule respeta schedulePeriods por mes y no mezcla meses al liquidar', () => {
  const legajoConPeriodos: RRHHEmployeeRecord = {
    id: 'leg-periodos',
    fullName: 'Sofía Morales',
    email: 'sofia@pampero.com',
    assignedBranch: 'Pampero Ciudad de Mendoza',
    scheduledStart: '08:30',
    scheduledEnd: '17:30',
    // weeklySchedule ya refleja el mes más nuevo (Enero 2027 = Ciudad)
    weeklySchedule: {
      Lun: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
      Mar: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
      Mié: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
      Jue: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
      Vie: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
      Sáb: { branch: 'Pampero Ciudad de Mendoza', startTime: '09:00', endTime: '13:30' },
      Dom: { branch: 'Franco', isOffDay: true },
    },
    schedulePeriods: [
      {
        id: 'per-2026-12',
        label: 'Diciembre 2026',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        assignedBranch: 'Pampero Maipú',
        weeklySchedule: {
          Lun: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
          Mar: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
          Mié: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
          Jue: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
          Vie: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' },
          Sáb: { branch: 'Pampero Maipú', startTime: '09:00', endTime: '13:30' },
          Dom: { branch: 'Franco', isOffDay: true },
        },
        updatedAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'per-2027-01',
        label: 'Enero 2027',
        startDate: '2027-01-01',
        endDate: '2027-01-31',
        assignedBranch: 'Pampero Ciudad de Mendoza',
        weeklySchedule: {
          Lun: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
          Mar: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
          Mié: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
          Jue: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
          Vie: { branch: 'Pampero Ciudad de Mendoza', startTime: '08:30', endTime: '17:30' },
          Sáb: { branch: 'Pampero Ciudad de Mendoza', startTime: '09:00', endTime: '13:30' },
          Dom: { branch: 'Franco', isOffDay: true },
        },
        updatedAt: '2027-01-02T10:00:00Z',
      },
    ],
    vacations: [],
  };

  const decSplits = computeMonthlyBranchDistributionFromSchedule(legajoConPeriodos, '2026-12', TEST_BRANCHES);
  assert.equal(decSplits.length, 1);
  assert.equal(decSplits[0].branch, 'Pampero Maipú');
  assert.equal(decSplits[0].percent, 100);

  const janSplits = computeMonthlyBranchDistributionFromSchedule(legajoConPeriodos, '2027-01', TEST_BRANCHES);
  assert.equal(janSplits.length, 1);
  assert.equal(janSplits[0].branch, 'Pampero Ciudad de Mendoza');
  assert.equal(janSplits[0].percent, 100);
});

test('buildConsolidatedBranchSalaryExpenses consolida devengado por local con ID determinístico, Tipo Fijo e Indirecto', () => {
  const rows: RRHHPayrollRow[] = [
    {
      id: 'r1',
      fullName: 'Juan Pérez',
      basico: 400000,
      bono: 100000,
      horasExtras: 0, // Devengado = $500.000
      compras: 50000, // Descuentos NO deben restar del costo salarial en Costos
      adelantos: 100000,
      transferencias: 0,
      branchSplits: [
        { branch: 'Pampero Maipú', percent: 60 },
        { branch: 'Pampero Ciudad de Mendoza', percent: 40 },
      ],
    },
    {
      id: 'r2',
      fullName: 'Ana López',
      basico: 300000,
      bono: 0,
      horasExtras: 50000, // Devengado = $350.000
      compras: 0,
      adelantos: 0,
      transferencias: 150000,
      branchSplits: [{ branch: 'Pampero Maipú', percent: 100 }],
    },
  ];

  const expenses = buildConsolidatedBranchSalaryExpenses({
    periodKey: '2026-12',
    periodLabel: 'Diciembre 2026',
    rows,
    categoryName: 'Sueldos y cargas sociales',
    registeredBy: 'Joaquín Nievas',
  });

  assert.equal(expenses.length, 2);
  const maipu = expenses.find((e) => e.branch === 'Pampero Maipú');
  const ciudad = expenses.find((e) => e.branch === 'Pampero Ciudad de Mendoza');

  assert.ok(maipu);
  assert.ok(ciudad);
  assert.equal(maipu.expenseId, buildPayrollExpenseId('2026-12', 'Pampero Maipú'));
  assert.equal(maipu.expenseId, 'payroll_2026-12_pampero_maipu');
  assert.equal(maipu.totalAmount, 650000); // 300.000 (60% de Juan) + 350.000 (100% de Ana)
  assert.equal(maipu.expenseRecord.type, 'Fijo');
  assert.equal(maipu.expenseRecord.costNature, 'indirecto');
  assert.equal(maipu.expenseRecord.category, 'Sueldos y cargas sociales');
  assert.ok(maipu.expenseRecord.detail.includes('Juan Pérez'));
  assert.ok(maipu.expenseRecord.detail.includes('Ana López'));

  assert.equal(ciudad.expenseId, 'payroll_2026-12_pampero_ciudad_de_mendoza');
  assert.equal(ciudad.totalAmount, 200000); // 40% de Juan
});
