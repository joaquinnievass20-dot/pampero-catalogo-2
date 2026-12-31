import test from 'node:test';
import assert from 'node:assert/strict';
import { BranchLocation, EmployeeAccount, RRHHEmployeeRecord } from '../types';
import {
  applyScheduleEntryToDates,
  buildCanonicalRRHHRoster,
  buildFrancoScheduleEntry,
  deduplicateRRHHRoster,
  formatCalendarShortName,
  formatFrancoBadgeLabel,
  getWeekDatesFromCells,
  resolveEffectiveFrancoHours,
} from './rrhhScheduleHelpers';
import { calcScheduleEntryMinutes } from './rrhhBranches';

const BRANCHES: BranchLocation[] = [
  {
    id: 'mza-maipu',
    name: 'Pampero Maipú',
    address: 'Pescara 250',
    zone: 'Maipú',
    phone: '2615276713',
    openingHours: 'Lunes a Sábados de 09:00 a 13:00 y 16:30 a 20:30',
  },
];

function makeLegajo(overrides: Partial<RRHHEmployeeRecord> = {}): RRHHEmployeeRecord {
  return {
    id: 'leg-1',
    fullName: 'Agustina Lopez',
    email: 'agustina@pampero.com',
    assignedBranch: 'Pampero Maipú',
    scheduledStart: '09:00',
    scheduledEnd: '13:00',
    scheduledSecondStart: '16:30',
    scheduledSecondEnd: '20:30',
    dailyHours: 8,
    workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
    weeklySchedule: {},
    dateSchedules: {},
    vacations: [],
    ...overrides,
  };
}

test('deduplicateRRHHRoster collapses duplicate legajos for the same person and merges schedules/vacations', () => {
  const dupes: RRHHEmployeeRecord[] = [
    makeLegajo({
      id: 'leg-agu-1',
      employeeId: 'emp-agu',
      fullName: 'Agustina Perez',
      email: 'agustina@pampero.com',
      dateSchedules: { '2026-12-02': { branch: 'Pampero Maipú', startTime: '09:00', endTime: '13:00' } },
    }),
    makeLegajo({
      id: 'legajo-custom-2',
      fullName: 'Agustina Perez',
      email: 'agustina@pampero.com',
      vacations: [{ id: 'v1', startDate: '2026-12-20', endDate: '2026-12-24', daysCount: 5, status: 'aprobada' }],
    }),
    makeLegajo({
      id: 'legajo-custom-3',
      fullName: '  agustina   pérez ',
      email: '',
    }),
    makeLegajo({
      id: 'leg-ramiro',
      employeeId: 'emp-ram',
      fullName: 'Ramiro Angelino',
      email: 'ramiro@pampero.com',
    }),
  ];

  const deduped = deduplicateRRHHRoster(dupes);
  assert.equal(deduped.length, 2);
  const agu = deduped.find((r) => r.email === 'agustina@pampero.com');
  assert.ok(agu);
  assert.equal(agu.vacations.length, 1);
  assert.ok(agu.dateSchedules?.['2026-12-02']);
});

test('deduplicateRRHHRoster preserves and merges schedulePeriods and earliest scheduleEffectiveFrom', () => {
  const dupes: RRHHEmployeeRecord[] = [
    makeLegajo({
      id: 'leg-p-1',
      employeeId: 'emp-p',
      fullName: 'Martín Quiroga',
      email: 'martin@pampero.com',
      scheduleEffectiveFrom: '2026-12-01',
      schedulePeriods: [
        {
          id: 'per-jan',
          label: 'Enero 2027',
          startDate: '2027-01-01',
          endDate: '2027-01-31',
          weeklySchedule: { Lun: { branch: 'Pampero Maipú', startTime: '09:00', endTime: '13:00' } },
          updatedAt: '2027-01-02T10:00:00Z',
        },
      ],
    }),
    makeLegajo({
      id: 'leg-p-2',
      fullName: 'Martín Quiroga',
      email: 'martin@pampero.com',
      scheduleEffectiveFrom: '2026-11-01',
      schedulePeriods: [
        {
          id: 'per-dec',
          label: 'Diciembre 2026',
          startDate: '2026-12-01',
          endDate: '2026-12-31',
          weeklySchedule: { Lun: { branch: 'Pampero Maipú', startTime: '08:30', endTime: '17:30' } },
          updatedAt: '2026-12-01T10:00:00Z',
        },
      ],
    }),
  ];

  const deduped = deduplicateRRHHRoster(dupes);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].scheduleEffectiveFrom, '2026-11-01');
  assert.equal(deduped[0].schedulePeriods?.length, 2);
  assert.equal(deduped[0].schedulePeriods?.[0].startDate, '2026-12-01');
  assert.equal(deduped[0].schedulePeriods?.[1].startDate, '2027-01-01');
});

test('deduplicateRRHHRoster excludes inactive employees', () => {
  const employees: EmployeeAccount[] = [
    {
      id: 'emp-old',
      name: 'Ex Empleado',
      email: 'ex@pampero.com',
      role: 'employee',
      active: false,
      allowedTabs: [],
      createdAt: '2026-01-01',
    },
  ];
  const roster = [
    makeLegajo({ id: 'leg-old', employeeId: 'emp-old', fullName: 'Ex Empleado', email: 'ex@pampero.com' }),
    makeLegajo({ id: 'leg-ok', fullName: 'Dana Fernandez', email: 'dana@pampero.com' }),
  ];

  const deduped = deduplicateRRHHRoster(roster, employees);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].fullName, 'Dana Fernandez');
});

test('formatCalendarShortName disambiguates distinct people sharing the same first name', () => {
  const roster = [
    makeLegajo({ id: '1', fullName: 'Agustina Gomez', email: 'ag@pampero.com' }),
    makeLegajo({ id: '2', fullName: 'Agustina Ruiz', email: 'ar@pampero.com' }),
    makeLegajo({ id: '3', fullName: 'Dana Fernandez', email: 'df@pampero.com' }),
  ];
  assert.equal(formatCalendarShortName(roster[0], roster), 'Agustina G.');
  assert.equal(formatCalendarShortName(roster[1], roster), 'Agustina R.');
  assert.equal(formatCalendarShortName(roster[2], roster), 'Dana');
});

test('half-day / custom-hours franco builds correct shift and calculates remaining work minutes', () => {
  const leg = makeLegajo({ francoHours: 4.5, dailyHours: 8 });
  assert.equal(resolveEffectiveFrancoHours(undefined, leg), 4.5);

  const halfMorning = buildFrancoScheduleEntry({
    branchName: 'Pampero Maipú',
    branches: BRANCHES,
    period: 'manana',
    francoHours: 4,
  });
  assert.equal(halfMorning.isHalfDayOff, true);
  assert.equal(halfMorning.isOffDay, false);
  assert.equal(halfMorning.startTime, '16:30');
  assert.equal(halfMorning.endTime, '20:30');
  assert.equal(calcScheduleEntryMinutes(halfMorning, BRANCHES[0], 8, 'Mié'), 240);
  assert.equal(formatFrancoBadgeLabel(halfMorning, leg), '½ Franco Mñn (4h)');

  const customFranco = buildFrancoScheduleEntry({
    branchName: 'Pampero Maipú',
    branches: BRANCHES,
    period: 'custom',
    francoHours: 3,
    baseDailyHours: 8,
  });
  assert.equal(customFranco.isHalfDayOff, true);
  assert.equal(customFranco.dailyHours, 5);
  assert.equal(calcScheduleEntryMinutes(customFranco, BRANCHES[0], 8, 'Jue'), 300);
  assert.equal(formatFrancoBadgeLabel(customFranco, leg), 'Franco 3h');
});

test('applyScheduleEntryToDates and getWeekDatesFromCells batch-assign an entire Lun-Sab week', () => {
  const cells = [
    { dateStr: '2026-12-07' },
    { dateStr: '2026-12-08' },
    { dateStr: '2026-12-09' },
    { dateStr: '2026-12-10' },
    { dateStr: '2026-12-11' },
    { dateStr: '2026-12-12' },
    { dateStr: '2026-12-13' },
  ];
  const weekDates = getWeekDatesFromCells(cells, 0, false);
  assert.equal(weekDates.length, 6);
  assert.equal(weekDates[5], '2026-12-12');

  const leg = makeLegajo();
  const updated = applyScheduleEntryToDates(leg, weekDates, {
    branch: 'Pampero Maipú',
    startTime: '09:00',
    endTime: '13:00',
    isOffDay: false,
  });
  assert.equal(Object.keys(updated.dateSchedules || {}).length, 6);
  assert.equal(updated.dateSchedules?.['2026-12-10']?.branch, 'Pampero Maipú');
  assert.equal(updated.dateSchedules?.['2026-12-13'], undefined);
});

test('buildCanonicalRRHHRoster merges active staff with saved legajos, filters branch accounts and inactive users, and hydrates defaults', () => {
  const employees: EmployeeAccount[] = [
    {
      id: 'emp-1',
      name: 'Dana Fernandez',
      email: 'dana@pampero.com',
      role: 'employee',
      branch: 'Pampero Maipú',
      active: true,
      allowedTabs: [],
      createdAt: '2026-01-01',
    },
    {
      id: 'emp-branch',
      name: 'Operador Maipú',
      email: 'ventas.maipu@pampero.com',
      role: 'employee',
      branch: 'Pampero Maipú',
      isBranchAccount: true,
      active: true,
      allowedTabs: [],
      createdAt: '2026-01-01',
    },
    {
      id: 'emp-inactive',
      name: 'Ex Colaborador',
      email: 'ex@pampero.com',
      role: 'employee',
      branch: 'Pampero Maipú',
      active: false,
      allowedTabs: [],
      createdAt: '2026-01-01',
    },
  ];

  const savedLegajos: RRHHEmployeeRecord[] = [
    makeLegajo({
      id: 'leg-old-dana',
      fullName: 'Dana Fernandez',
      email: 'dana@pampero.com',
      updatedAt: '2026-01-01T10:00:00Z',
    }),
    makeLegajo({
      id: 'leg-new-dana',
      employeeId: 'emp-1',
      fullName: 'Dana Fernandez',
      email: 'dana@pampero.com',
      updatedAt: '2026-12-01T10:00:00Z',
      dateSchedules: { '2026-12-15': { branch: 'Franco', isOffDay: true } },
    }),
    makeLegajo({
      id: 'leg-branch-legacy',
      employeeId: 'emp-branch',
      fullName: 'Operador Maipú',
      email: 'ventas.maipu@pampero.com',
    }),
  ];

  const roster = buildCanonicalRRHHRoster(savedLegajos, employees, BRANCHES);
  assert.equal(roster.length, 1);
  assert.equal(roster[0].fullName, 'Dana Fernandez');
  assert.equal(roster[0].id, 'leg-new-dana');
  assert.equal(roster[0].dateSchedules?.['2026-12-15']?.isOffDay, true);
  assert.equal(roster[0].weeklySchedule?.Lun?.startTime, '09:00');
});

