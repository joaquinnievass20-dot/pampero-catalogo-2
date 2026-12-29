import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BranchLocation,
  CRMTask,
  RRHHCheckInRecord,
  RRHHEmployeeRecord,
  SalesGeneralRow,
  SalesNoVentaRecord,
} from '../types';
import { buildRRHHPerformanceAnalytics, personNameMatches } from './rrhhPerformanceAnalytics';

const branches: BranchLocation[] = [
  {
    id: 'b-maipu',
    name: 'Pampero Maipú',
    address: 'Ozamis 123',
    hours: 'Lun a Vie 9:00 a 13:00 y 16:30 a 20:30',
    phone: '261',
  },
  {
    id: 'b-ciudad',
    name: 'Pampero Ciudad de Mendoza',
    address: 'San Martín 456',
    hours: 'Lun a Vie 9:00 a 18:00',
    phone: '261',
  },
];

const legajos: RRHHEmployeeRecord[] = [
  {
    id: 'leg-lucas',
    employeeId: 'emp-lucas',
    name: 'Lucas Pérez',
    fullName: 'Lucas Pérez',
    email: 'lucas@pampero.com',
    assignedBranch: 'Rotativo',
    scheduledStart: '09:00',
    scheduledEnd: '18:00',
    vacations: [],
    updatedAt: '2026-12-01T00:00:00.000Z',
    schedulePeriods: [
      {
        id: 'per-2026-12',
        label: 'Diciembre 2026',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        weeklySchedule: {
          Lun: {
            branch: 'Pampero Maipú',
            startTime: '09:00',
            endTime: '13:00',
            secondStartTime: '16:30',
            secondEndTime: '20:30',
          },
          Mar: {
            branch: 'Pampero Ciudad de Mendoza',
            startTime: '09:00',
            endTime: '18:00',
          },
        },
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  },
];

test('personNameMatches handles exact, accentless, and single-token seller names safely', () => {
  assert.equal(personNameMatches('LUCAS PEREZ', 'Lucas Pérez'), true);
  assert.equal(personNameMatches('Lucas', 'Lucas Pérez'), true);
  assert.equal(personNameMatches('Lucas Gómez', 'Lucas Pérez'), false);
  assert.equal(personNameMatches('General', 'Lucas Pérez'), false);
});

test('RRHH analytics syncs split-shift midday exits, excludes unscheduled past months, and tracks rotative sales/no-ventas/tasks', () => {
  // 2026-12-07 is Monday (Cortado Maipú 09:00-13:00 / 16:30-20:30)
  // 2026-12-08 is Tuesday (Corrido Ciudad 09:00-18:00)
  // 2026-11-10 is in November (no schedule period loaded -> must be unscheduled, zero false tardanzas!)
  const checkIns: RRHHCheckInRecord[] = [
    // Noviembre (sin horario cargado -> viejo registro que marcaba 'late' falsamente)
    {
      id: 'chk-nov',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Maipú',
      type: 'entry',
      timestamp: '2026-11-10T10:15:00.000Z',
      dateStr: '2026-11-10',
      timeStr: '10:15',
      status: 'late',
      lateMinutes: 75,
    },
    // Lunes 2026-12-07 en Maipú (Cortado): entrada 09:02, salida mediodía 13:00 (NO debe ser early_exit!), entrada tarde 16:35, salida 20:30
    {
      id: 'chk-lun-e1',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Maipú',
      type: 'entry',
      timestamp: '2026-12-07T09:02:00.000Z',
      dateStr: '2026-12-07',
      timeStr: '09:02',
      status: 'on_time',
    },
    {
      id: 'chk-lun-x1',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Maipú',
      type: 'exit',
      timestamp: '2026-12-07T13:00:00.000Z',
      dateStr: '2026-12-07',
      timeStr: '13:00',
      status: 'early_exit', // stale status stored before fix!
      earlyLeaveMinutes: 450,
    },
    {
      id: 'chk-lun-e2',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Maipú',
      type: 'entry',
      timestamp: '2026-12-07T16:35:00.000Z',
      dateStr: '2026-12-07',
      timeStr: '16:35',
      status: 'late', // stale status stored before fix!
      lateMinutes: 455,
    },
    {
      id: 'chk-lun-x2',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Maipú',
      type: 'exit',
      timestamp: '2026-12-07T20:30:00.000Z',
      dateStr: '2026-12-07',
      timeStr: '20:30',
      status: 'on_time',
    },
    // Martes 2026-12-08 en Ciudad (Corrido 09:00-18:00): llega tarde 09:25 (25 min)
    {
      id: 'chk-mar-e1',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Ciudad de Mendoza',
      type: 'entry',
      timestamp: '2026-12-08T09:25:00.000Z',
      dateStr: '2026-12-08',
      timeStr: '09:25',
      status: 'late',
    },
    {
      id: 'chk-mar-x1',
      employeeId: 'emp-lucas',
      employeeName: 'Lucas Pérez',
      employeeEmail: 'lucas@pampero.com',
      branch: 'Pampero Ciudad de Mendoza',
      type: 'exit',
      timestamp: '2026-12-08T18:00:00.000Z',
      dateStr: '2026-12-08',
      timeStr: '18:00',
      status: 'on_time',
    },
  ];

  const salesRows: SalesGeneralRow[] = [
    {
      id: 's1',
      batchId: 'b1',
      dateIso: '2026-12-07',
      fecha: '7/12/2026',
      local: 'MAIPU',
      vendedor: 'Lucas Pérez',
      factura: 'FA-001',
      tipoCliente: 'Salón',
      cliente: 'Consumidor Final',
      codigo: 'PANT-1',
      detalle: 'Pantalón',
      cantidad: 2,
      precioUnitario: 50000,
      efectivo: 100000,
      debito: 0,
      credito: 0,
      mercadoPago: 0,
      modo: 0,
      cuentaCorriente: 0,
      cheque: 0,
      tipoEmpresa: '',
      fechaPago: '',
      mesAnioPago: '2026-12',
      mesAnio: 'diciembre 2026',
      dia: '1-Lunes',
      total: 100000,
      hora: '10:30:00',
      horaGraf: '10',
    },
    {
      id: 's2',
      batchId: 'b2',
      dateIso: '2026-12-08',
      fecha: '8/12/2026',
      local: 'CIUDAD',
      vendedor: 'General', // Venta de salón durante su turno en Ciudad!
      factura: 'FA-002',
      tipoCliente: 'Salón',
      cliente: 'Consumidor Final',
      codigo: 'BOT-1',
      detalle: 'Botín',
      cantidad: 1,
      precioUnitario: 80000,
      efectivo: 80000,
      debito: 0,
      credito: 0,
      mercadoPago: 0,
      modo: 0,
      cuentaCorriente: 0,
      cheque: 0,
      tipoEmpresa: '',
      fechaPago: '',
      mesAnioPago: '2026-12',
      mesAnio: 'diciembre 2026',
      dia: '2-Martes',
      total: 80000,
      hora: '11:15:00',
      horaGraf: '11',
    },
  ];

  const noVentas: SalesNoVentaRecord[] = [
    {
      id: 'nv1',
      dateIso: '2026-12-07',
      fecha: '7/12/2026',
      hora: '18:00',
      horaGraf: 18,
      local: 'MAIPU',
      vendedor: 'Lucas Pérez',
      codigo: 'BOT-42',
      articulo: 'Botín 42',
      sector: '5-CALZADO',
      razon: 'Sin talle',
      createdAt: '2026-12-07T18:00:00.000Z',
    },
  ];

  const tasks: CRMTask[] = [
    {
      id: 't1',
      title: 'Ordenar depósito calzado',
      importance: 'media',
      columnId: 'completada',
      branch: 'Pampero Maipú',
      assignedTo: 'Lucas Pérez',
      createdBy: 'Joaquín Nievas',
      progressPercent: 100,
      createdAt: '2026-12-07T09:00:00.000Z',
      updatedAt: '2026-12-07T12:10:00.000Z',
      activityLog: [
        {
          id: 'act-1',
          actor: 'Lucas Pérez',
          branch: 'Pampero Maipú',
          action: 'moved',
          summary: 'Movió la tarea a Completada (100%)',
          createdAt: '2026-12-07T12:10:00',
        },
      ],
    },
  ];

  // 1) Check November (unscheduled): 0 false lates!
  const novRes = buildRRHHPerformanceAnalytics({
    legajos,
    checkIns,
    salesRows,
    noVentas,
    tasks,
    branches,
    dateFrom: '2026-11-01',
    dateTo: '2026-11-30',
  });
  assert.equal(novRes.summary.lateCount, 0);
  assert.equal(novRes.summary.unscheduledPunchesCount, 1);
  assert.equal(novRes.summary.punctualityPct, null);

  // 2) Check December 7–8 (rotative across Maipú Cortado + Ciudad Corrido)
  const decRes = buildRRHHPerformanceAnalytics({
    legajos,
    checkIns,
    salesRows,
    noVentas,
    tasks,
    branches,
    dateFrom: '2026-12-07',
    dateTo: '2026-12-08',
  });

  // Zero false early exits on Monday split shift; 2 on-time entries (Mon 09:02 & 16:35) + 1 late entry (Tue 09:25)
  assert.equal(decRes.summary.earlyExitCount, 0);
  assert.equal(decRes.summary.onTimeCount, 2);
  assert.equal(decRes.summary.lateCount, 1);
  assert.equal(decRes.summary.avgLateMinutes, 25);
  assert.equal(decRes.summary.totalSalesAmount, 180000);
  assert.equal(decRes.summary.totalTicketsCount, 2);
  assert.equal(decRes.summary.totalNoVentasCount, 1);
  assert.equal(decRes.summary.totalTasksExecuted, 1);
  assert.equal(decRes.summary.totalTasksCompleted, 1);

  assert.equal(decRes.collaborators.length, 1);
  const lucas = decRes.collaborators[0];
  assert.equal(lucas.isRotative, true);
  assert.equal(lucas.branchBreakdown.length, 2);
  // Conversion: 2 tickets / (2 tickets + 1 no venta) = 66.7%
  assert.equal(lucas.conversionPct, 66.7);

  // Filter by branch = Ciudad -> only Tuesday shift ($80.000, 0 no ventas)
  const ciudadOnly = buildRRHHPerformanceAnalytics({
    legajos,
    checkIns,
    salesRows,
    noVentas,
    tasks,
    branches,
    dateFrom: '2026-12-07',
    dateTo: '2026-12-08',
    branchFilter: 'Pampero Ciudad de Mendoza',
  });
  assert.equal(ciudadOnly.summary.totalSalesAmount, 80000);
  assert.equal(ciudadOnly.summary.totalNoVentasCount, 0);
  assert.equal(ciudadOnly.dailyShifts.length, 1);
  assert.equal(ciudadOnly.dailyShifts[0].shiftCategory, 'corrido');

  // Filter by shiftCategory = cortado -> only Monday Maipú shift ($100.000, 1 no venta, 1 tarea)
  const cortadoOnly = buildRRHHPerformanceAnalytics({
    legajos,
    checkIns,
    salesRows,
    noVentas,
    tasks,
    branches,
    dateFrom: '2026-12-07',
    dateTo: '2026-12-08',
    shiftFilter: 'cortado',
  });
  assert.equal(cortadoOnly.summary.totalSalesAmount, 100000);
  assert.equal(cortadoOnly.summary.totalNoVentasCount, 1);
  assert.equal(cortadoOnly.summary.totalTasksCompleted, 1);
});
