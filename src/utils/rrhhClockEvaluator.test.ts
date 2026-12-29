import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCheckInAgainstSchedule,
  normalizeCheckInWithSchedule,
  resolvePeriodAwareDaySchedule,
  upsertLegajoSchedulePeriod,
} from './rrhhClockEvaluator';
import { BranchLocation, RRHHCheckInRecord, RRHHEmployeeRecord } from '../types';

const MOCK_BRANCHES: BranchLocation[] = [
  {
    id: 'b-maipu',
    name: 'Pampero Maipú',
    address: 'Ozamis 123',
    phone: '261',
    hours: 'Lun a Vie 08:30 a 13:00 y 16:30 a 20:30 · Sáb 09:00 a 13:00',
    openingHours: 'Lun a Vie 08:30 a 13:00 y 16:30 a 20:30 · Sáb 09:00 a 13:00',
  },
  {
    id: 'b-ciudad',
    name: 'Pampero Ciudad de Mendoza',
    address: 'San Martín 456',
    phone: '261',
    hours: 'Lun a Vie 09:00 a 18:00 · Sáb 09:00 a 13:00',
    openingHours: 'Lun a Vie 09:00 a 18:00 · Sáb 09:00 a 13:00',
  },
];

const splitShiftLegajo: RRHHEmployeeRecord = {
  id: 'leg-1',
  employeeId: 'emp-1',
  fullName: 'Lucía Pérez',
  email: 'lucia@pampero.com',
  assignedBranch: 'Pampero Maipú',
  scheduledStart: '08:30',
  scheduledEnd: '13:00',
  scheduledSecondStart: '16:30',
  scheduledSecondEnd: '20:30',
  workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
  schedulePeriods: [
    {
      id: 'per-2026-12',
      label: 'Diciembre 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      weeklySchedule: {
        Lun: {
          branch: 'Pampero Maipú',
          startTime: '08:30',
          endTime: '13:00',
          secondStartTime: '16:30',
          secondEndTime: '20:30',
          isOffDay: false,
        },
        Mar: {
          branch: 'Pampero Maipú',
          startTime: '08:30',
          endTime: '13:00',
          secondStartTime: '16:30',
          secondEndTime: '20:30',
          isOffDay: false,
        },
        Dom: { branch: 'Franco', isOffDay: true },
      },
    },
  ],
  vacations: [],
};

test('split shift midday exit (13:00) is evaluated against Block 1 end (13:00), NOT evening end (20:30)', () => {
  // 2026-12-14 es Lunes
  const daySched = resolvePeriodAwareDaySchedule(splitShiftLegajo, '2026-12-14', MOCK_BRANCHES);
  assert.equal(daySched.source, 'period');

  // Entrada mañana 08:32 -> on_time
  const entryMorning = evaluateCheckInAgainstSchedule({
    mode: 'entry',
    actualTimeStr: '08:32:00',
    actualBranch: 'Pampero Maipú',
    daySchedule: daySched,
    toleranceMinutes: 10,
  });
  assert.equal(entryMorning.status, 'on_time');
  assert.equal(entryMorning.shiftBlock, 1);
  assert.equal(entryMorning.expectedStart, '08:30');

  // Salida mediodía 12:58 -> on_time (NO early_exit!)
  const exitMorning = evaluateCheckInAgainstSchedule({
    mode: 'exit',
    actualTimeStr: '12:58:00',
    actualBranch: 'Pampero Maipú',
    daySchedule: daySched,
    toleranceMinutes: 10,
    sameDayPunches: [{ type: 'entry', timeStr: '08:32:00' }],
  });
  assert.equal(exitMorning.status, 'on_time');
  assert.equal(exitMorning.shiftBlock, 1);
  assert.equal(exitMorning.expectedEnd, '13:00');
  assert.equal(exitMorning.earlyLeaveMinutes, 2);

  // Salida realmente anticipada a las 12:15 -> early_exit (-45 min, no -495 min!)
  const earlyMorningExit = evaluateCheckInAgainstSchedule({
    mode: 'exit',
    actualTimeStr: '12:15:00',
    actualBranch: 'Pampero Maipú',
    daySchedule: daySched,
    toleranceMinutes: 10,
    sameDayPunches: [{ type: 'entry', timeStr: '08:32:00' }],
  });
  assert.equal(earlyMorningExit.status, 'early_exit');
  assert.equal(earlyMorningExit.shiftBlock, 1);
  assert.equal(earlyMorningExit.earlyLeaveMinutes, 45);

  // Entrada tarde 16:35 -> on_time en Bloque 2 (NO 485 min tarde!)
  const entryAfternoon = evaluateCheckInAgainstSchedule({
    mode: 'entry',
    actualTimeStr: '16:35:00',
    actualBranch: 'Pampero Maipú',
    daySchedule: daySched,
    toleranceMinutes: 10,
    sameDayPunches: [
      { type: 'entry', timeStr: '08:32:00' },
      { type: 'exit', timeStr: '13:00:00' },
    ],
  });
  assert.equal(entryAfternoon.status, 'on_time');
  assert.equal(entryAfternoon.shiftBlock, 2);
  assert.equal(entryAfternoon.expectedStart, '16:30');
  assert.equal(entryAfternoon.lateMinutes, 5);

  // Salida noche 20:30 -> on_time en Bloque 2
  const exitEvening = evaluateCheckInAgainstSchedule({
    mode: 'exit',
    actualTimeStr: '20:30:00',
    actualBranch: 'Pampero Maipú',
    daySchedule: daySched,
    toleranceMinutes: 10,
    sameDayPunches: [
      { type: 'entry', timeStr: '08:32:00' },
      { type: 'exit', timeStr: '13:00:00' },
      { type: 'entry', timeStr: '16:35:00' },
    ],
  });
  assert.equal(exitEvening.status, 'on_time');
  assert.equal(exitEvening.shiftBlock, 2);
  assert.equal(exitEvening.expectedEnd, '20:30');
});

test('period-scoped schedules do NOT apply retroactively to past months', () => {
  // Noviembre 2026 no tiene período cargado -> debe dar unscheduled, NO heredar diciembre
  const novDay = resolvePeriodAwareDaySchedule(splitShiftLegajo, '2026-11-16', MOCK_BRANCHES);
  assert.equal(novDay.source, 'unscheduled');

  // Un fichaje de noviembre (sin horario cargado) NO debe marcarse tarde ni salida anticipada
  const oldCheckIn: RRHHCheckInRecord = {
    id: 'chk-old',
    employeeId: 'emp-1',
    employeeName: 'Lucía Pérez',
    employeeEmail: 'lucia@pampero.com',
    type: 'entry',
    branch: 'Pampero Maipú',
    timestamp: '2026-11-16T10:00:00.000Z',
    dateStr: '2026-11-16',
    timeStr: '10:00:00',
    status: 'late',
    lateMinutes: 90,
  };
  const normalized = normalizeCheckInWithSchedule(oldCheckIn, [splitShiftLegajo], MOCK_BRANCHES, 10, [oldCheckIn]);
  assert.equal(normalized.status, 'on_time');
  assert.equal(normalized.isUnscheduled, true);
  assert.equal(normalized.lateMinutes, 0);
});

test('upsertLegajoSchedulePeriod saves January without overwriting December', () => {
  const updated = upsertLegajoSchedulePeriod(splitShiftLegajo, {
    label: 'Enero 2027',
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    weeklySchedule: {
      Lun: {
        branch: 'Pampero Ciudad de Mendoza',
        startTime: '09:00',
        endTime: '18:00',
        isOffDay: false,
      },
    },
  });

  // Diciembre sigue en Maipú cortado
  const decDay = resolvePeriodAwareDaySchedule(updated, '2026-12-14', MOCK_BRANCHES);
  assert.equal(decDay.entry.branch, 'Pampero Maipú');
  assert.equal(decDay.entry.secondStartTime, '16:30');

  // Enero (2027-01-04 es Lunes) está en Ciudad corrido
  const janDay = resolvePeriodAwareDaySchedule(updated, '2027-01-04', MOCK_BRANCHES);
  assert.equal(janDay.entry.branch, 'Pampero Ciudad de Mendoza');
  assert.equal(janDay.entry.startTime, '09:00');
  assert.equal(janDay.entry.secondStartTime, undefined);

  // Febrero (2027-02-01) sigue sin horario hasta que se cargue febrero
  const febDay = resolvePeriodAwareDaySchedule(updated, '2027-02-01', MOCK_BRANCHES);
  assert.equal(febDay.source, 'unscheduled');
});

test('upsertLegajoSchedulePeriod freezes legacy December schedule automatically before creating January', () => {
  const legacyDecLegajo: RRHHEmployeeRecord = {
    id: 'leg-legacy',
    employeeId: 'emp-2',
    fullName: 'Marcos Gómez',
    email: 'marcos@pampero.com',
    assignedBranch: 'Pampero Maipú',
    scheduledStart: '08:30',
    scheduledEnd: '13:00',
    scheduledSecondStart: '16:30',
    scheduledSecondEnd: '20:30',
    workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'],
    weeklySchedule: {
      Lun: {
        branch: 'Pampero Maipú',
        startTime: '08:30',
        endTime: '13:00',
        secondStartTime: '16:30',
        secondEndTime: '20:30',
        isOffDay: false,
      },
    },
    updatedAt: '2026-12-10T10:00:00.000Z',
    vacations: [],
  };

  // Al cargar enero 2027, diciembre 2026 DEBE congelarse automáticamente y quedar intacto
  const withJan = upsertLegajoSchedulePeriod(legacyDecLegajo, {
    label: 'Enero 2027',
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    weeklySchedule: {
      Lun: {
        branch: 'Pampero Ciudad de Mendoza',
        startTime: '09:00',
        endTime: '18:00',
        isOffDay: false,
      },
    },
  });

  assert.equal(withJan.schedulePeriods?.length, 2);
  const decDay = resolvePeriodAwareDaySchedule(withJan, '2026-12-14', MOCK_BRANCHES);
  assert.equal(decDay.source, 'period');
  assert.equal(decDay.entry.branch, 'Pampero Maipú');
  assert.equal(decDay.entry.secondStartTime, '16:30');

  const janDay = resolvePeriodAwareDaySchedule(withJan, '2027-01-04', MOCK_BRANCHES);
  assert.equal(janDay.source, 'period');
  assert.equal(janDay.entry.branch, 'Pampero Ciudad de Mendoza');
  assert.equal(janDay.entry.startTime, '09:00');
});

test('editing January inside a wider Dec-Feb period slices cleanly without modifying Dec or Feb', () => {
  const wideLegajo: RRHHEmployeeRecord = {
    ...splitShiftLegajo,
    schedulePeriods: [
      {
        id: 'per-wide',
        label: 'Verano',
        startDate: '2026-12-01',
        endDate: '2027-02-28',
        weeklySchedule: {
          Lun: {
            branch: 'Pampero Maipú',
            startTime: '08:30',
            endTime: '13:00',
            secondStartTime: '16:30',
            secondEndTime: '20:30',
            isOffDay: false,
          },
        },
      },
    ],
  };

  const edited = upsertLegajoSchedulePeriod(wideLegajo, {
    label: 'Enero 2027',
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    weeklySchedule: {
      Lun: {
        branch: 'Pampero Ciudad de Mendoza',
        startTime: '10:00',
        endTime: '19:00',
        isOffDay: false,
        isCustom: true,
      },
    },
  });

  // Diciembre 2026 intacto
  const decDay = resolvePeriodAwareDaySchedule(edited, '2026-12-14', MOCK_BRANCHES);
  assert.equal(decDay.entry.branch, 'Pampero Maipú');
  assert.equal(decDay.entry.startTime, '08:30');

  // Enero 2027 actualizado
  const janDay = resolvePeriodAwareDaySchedule(edited, '2027-01-04', MOCK_BRANCHES);
  assert.equal(janDay.entry.branch, 'Pampero Ciudad de Mendoza');
  assert.equal(janDay.entry.startTime, '10:00');

  // Febrero 2027 intacto
  const febDay = resolvePeriodAwareDaySchedule(edited, '2027-02-01', MOCK_BRANCHES);
  assert.equal(febDay.entry.branch, 'Pampero Maipú');
  assert.equal(febDay.entry.startTime, '08:30');
});

