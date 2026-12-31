import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLegajoBaseScheduleSummary,
  getUpcomingBranchHoursChange,
  normalizeScheduleEntryWithBranch,
  parseBranchOpeningHours,
  resolveBranchForDate,
  syncLegajoScheduleWithBranchHours,
  upsertBranchOpeningHoursHistory,
} from './rrhhBranches';
import {
  convertIndividualEmployeesToRotative,
  convertLegajosToRotative,
} from './rrhhScheduleHelpers';
import { BranchLocation, EmployeeAccount, RRHHEmployeeRecord } from '../types';

const SAMPLE_BRANCHES: BranchLocation[] = [
  {
    id: 'mza-ciudad',
    name: 'Pampero Ciudad de Mendoza',
    address: 'San Martín 477',
    phone: '261 527-6713',
    openingHours: 'Lunes a Viernes 9 a 13 y 16:30 a 20:30, Sábados 9 a 13',
  },
  {
    id: 'mza-lujan',
    name: 'Pampero Luján de Cuyo',
    address: 'Patricios 384',
    phone: '261 527-6713',
    openingHours: 'Lunes a Viernes 09:00 a 18:00, Sábados 09:30 a 13:30',
  },
];

describe('parseBranchOpeningHours with shorthand hours', () => {
  it('parses hours written without minutes (e.g. "9 a 13") and split shifts', () => {
    const parsed = parseBranchOpeningHours(SAMPLE_BRANCHES[0]);
    assert.equal(parsed.isSplitShift, true);
    assert.deepEqual(parsed.morningShift, { start: '09:00', end: '13:00' });
    assert.deepEqual(parsed.afternoonShift, { start: '16:30', end: '20:30' });
    assert.deepEqual(parsed.saturdayShift, { start: '09:00', end: '13:00' });
    assert.equal(parsed.effectiveWeekdayHours, 8);
    assert.equal(parsed.effectiveSaturdayHours, 4);
  });

  it('parses continuous weekday shifts with separate Saturday shift', () => {
    const parsed = parseBranchOpeningHours(SAMPLE_BRANCHES[1]);
    assert.equal(parsed.isSplitShift, false);
    assert.deepEqual(parsed.fullShift, { start: '09:00', end: '18:00' });
    assert.deepEqual(parsed.saturdayShift, { start: '09:30', end: '13:30' });
  });
});

describe('syncLegajoScheduleWithBranchHours', () => {
  it('updates stale base and weekly schedules to match latest branch hours while preserving Franco days', () => {
    const legajo: RRHHEmployeeRecord = {
      id: 'leg-1',
      fullName: 'Juan Pérez',
      email: 'juan@test.com',
      assignedBranch: 'Pampero Ciudad de Mendoza',
      scheduledStart: '08:30',
      scheduledEnd: '12:30',
      scheduledSecondStart: '16:00',
      scheduledSecondEnd: '20:00',
      dailyHours: 8,
      workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
      vacations: [],
      weeklySchedule: {
        Lun: {
          branch: 'Pampero Ciudad de Mendoza',
          startTime: '08:30',
          endTime: '12:30',
          secondStartTime: '16:00',
          secondEndTime: '20:00',
          isOffDay: false,
        },
        Mié: { branch: 'Franco', isOffDay: true },
        Sáb: {
          branch: 'Pampero Ciudad de Mendoza',
          startTime: '09:00',
          endTime: '13:30',
          isOffDay: false,
        },
        Dom: { branch: 'Franco', isOffDay: true },
      },
      dateSchedules: {
        '2026-05-01': {
          branch: 'Pampero Luján de Cuyo',
          startTime: '10:00',
          endTime: '14:00',
          isOffDay: false,
        },
      },
    };

    const { updated, changed } = syncLegajoScheduleWithBranchHours(
      legajo,
      SAMPLE_BRANCHES,
      'Pampero Ciudad de Mendoza'
    );

    assert.equal(changed, true);
    assert.equal(updated.scheduledStart, '09:00');
    assert.equal(updated.scheduledEnd, '13:00');
    assert.equal(updated.scheduledSecondStart, '16:30');
    assert.equal(updated.scheduledSecondEnd, '20:30');
    assert.equal(updated.weeklySchedule?.Lun?.startTime, '09:00');
    assert.equal(updated.weeklySchedule?.Lun?.endTime, '13:00');
    assert.equal(updated.weeklySchedule?.Lun?.secondStartTime, '16:30');
    assert.equal(updated.weeklySchedule?.Lun?.secondEndTime, '20:30');
    assert.equal(updated.weeklySchedule?.Mié?.isOffDay, true);
    assert.equal(updated.weeklySchedule?.Sáb?.endTime, '13:00');
    // Date overrides remain preserved
    assert.equal(updated.dateSchedules?.['2026-05-01']?.startTime, '10:00');
  });

  it('clears second shift when branch switches from split shift to continuous shift', () => {
    const legajo: RRHHEmployeeRecord = {
      id: 'leg-2',
      fullName: 'María López',
      email: 'maria@test.com',
      assignedBranch: 'Pampero Luján de Cuyo',
      scheduledStart: '08:30',
      scheduledEnd: '12:30',
      scheduledSecondStart: '16:30',
      scheduledSecondEnd: '20:30',
      vacations: [],
      weeklySchedule: {
        Lun: {
          branch: 'Pampero Luján de Cuyo',
          startTime: '08:30',
          endTime: '12:30',
          secondStartTime: '16:30',
          secondEndTime: '20:30',
          isOffDay: false,
        },
      },
    };

    const { updated, changed } = syncLegajoScheduleWithBranchHours(
      legajo,
      SAMPLE_BRANCHES,
      'Pampero Luján de Cuyo'
    );

    assert.equal(changed, true);
    assert.equal(updated.scheduledStart, '09:00');
    assert.equal(updated.scheduledEnd, '18:00');
    assert.equal(updated.scheduledSecondStart, undefined);
    assert.equal(updated.scheduledSecondEnd, undefined);
    assert.equal(updated.weeklySchedule?.Lun?.startTime, '09:00');
    assert.equal(updated.weeklySchedule?.Lun?.endTime, '18:00');
    assert.equal(updated.weeklySchedule?.Lun?.secondStartTime, undefined);
  });

  it('handles "Sábados cerrado" and middle-dot separators cleanly', () => {
    const branchClosedSat: BranchLocation = {
      id: 'mza-closed-sat',
      name: 'Pampero Depósito',
      address: 'Ruta 40',
      phone: '261 000',
      openingHours: 'Lun a Vie 08:30 a 17:30 · Sábados cerrado',
    };
    const parsed = parseBranchOpeningHours(branchClosedSat);
    assert.equal(parsed.isSplitShift, false);
    assert.deepEqual(parsed.fullShift, { start: '08:30', end: '17:30' });
    assert.equal(parsed.saturdayShift, undefined);
    assert.deepEqual(parsed.openDays, ['Lun', 'Mar', 'Mié', 'Jue', 'Vie']);
  });

  it('supports forceOverwriteCustom to reset legacy stuck manual schedules back to branch hours', () => {
    const legajo: RRHHEmployeeRecord = {
      id: 'leg-stuck',
      fullName: 'Carlos Test',
      email: 'carlos@test.com',
      assignedBranch: 'Pampero Ciudad de Mendoza',
      scheduledStart: '08:00',
      scheduledEnd: '16:00',
      vacations: [],
      weeklySchedule: {
        Lun: {
          branch: 'Pampero Ciudad de Mendoza',
          startTime: '08:00',
          endTime: '16:00',
          isOffDay: false,
          isCustom: true,
        },
        Mié: { branch: 'Franco', isOffDay: true, isCustom: true },
      },
    };

    const { updated: normalUpdated } = syncLegajoScheduleWithBranchHours(
      legajo,
      SAMPLE_BRANCHES
    );
    // Normal sync respects custom Monday
    assert.equal(normalUpdated.weeklySchedule?.Lun?.startTime, '08:00');

    const { updated: forcedUpdated, changed } = syncLegajoScheduleWithBranchHours(
      legajo,
      SAMPLE_BRANCHES,
      undefined,
      { forceOverwriteCustom: true }
    );
    assert.equal(changed, true);
    assert.equal(forcedUpdated.weeklySchedule?.Lun?.startTime, '09:00');
    assert.equal(forcedUpdated.weeklySchedule?.Lun?.endTime, '13:00');
    assert.equal(forcedUpdated.weeklySchedule?.Lun?.secondStartTime, '16:30');
    assert.equal(forcedUpdated.weeklySchedule?.Lun?.secondEndTime, '20:30');
    assert.equal(Boolean(forcedUpdated.weeklySchedule?.Lun?.isCustom), false);
    // Still preserves explicit Franco days!
    assert.equal(forcedUpdated.weeklySchedule?.Mié?.isOffDay, true);
  });

  it('formatLegajoBaseScheduleSummary preserves manual custom hours and resolves active month period', () => {
    const legajo: RRHHEmployeeRecord = {
      id: 'leg-agu',
      fullName: 'Agustina Demo',
      email: 'agu@pampero.com',
      assignedBranch: 'Pampero Ciudad de Mendoza',
      scheduledStart: '17:00',
      scheduledEnd: '21:00',
      dailyHours: 8,
      workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'],
      vacations: [],
      schedulePeriods: [
        {
          id: 'per-dec',
          label: 'Diciembre 2026',
          startDate: '2026-12-01',
          endDate: '2026-12-31',
          assignedBranch: 'Pampero Ciudad de Mendoza',
          weeklySchedule: {
            Lun: {
              branch: 'Pampero Ciudad de Mendoza',
              startTime: '09:00',
              endTime: '13:00',
              secondStartTime: '16:30',
              secondEndTime: '20:30',
              isOffDay: false,
            },
          },
        },
        {
          id: 'per-jan',
          label: 'Enero 2027',
          startDate: '2027-01-01',
          endDate: '2027-01-31',
          assignedBranch: 'Pampero Ciudad de Mendoza',
          weeklySchedule: {
            Lun: {
              branch: 'Pampero Ciudad de Mendoza',
              startTime: '17:00',
              endTime: '21:00',
              isOffDay: false,
              isCustom: true,
            },
          },
        },
      ],
    };

    const decSummary = formatLegajoBaseScheduleSummary(legajo, SAMPLE_BRANCHES, '2026-12-15');
    assert.equal(decSummary.rangeLabel, '09:00–13:00 y 16:30–20:30');
    assert.equal(decSummary.isSplit, true);
    assert.equal(decSummary.effectiveDailyHours, 8);

    const janSummary = formatLegajoBaseScheduleSummary(legajo, SAMPLE_BRANCHES, '2027-01-10');
    assert.equal(janSummary.rangeLabel, '17:00–21:00');
    assert.equal(janSummary.isSplit, false);
    assert.equal(janSummary.effectiveDailyHours, 4);
  });

  it('upsertBranchOpeningHoursHistory schedules next-month branch hours without altering past dates', () => {
    const baseBranch = SAMPLE_BRANCHES[0]; // 9-13 y 16:30-20:30
    const nextHours = 'Lunes a Viernes 09:00 a 18:00, Sábados 09:00 a 13:00';
    const updatedBranch = upsertBranchOpeningHoursHistory(
      baseBranch,
      nextHours,
      '2027-01-01',
      '2026-12-31'
    );

    // On Dec 31, current display hours stay on December's hours and Jan 1 is marked upcoming
    assert.equal(updatedBranch.openingHours, baseBranch.openingHours);
    const upcoming = getUpcomingBranchHoursChange(updatedBranch, '2026-12-31');
    assert.equal(upcoming?.effectiveFrom, '2027-01-01');
    assert.equal(upcoming?.openingHours, nextHours);

    // Historical date (Dec 15) resolves to OLD split hours; future date (Jan 5) resolves to NEW continuous hours
    const decBranch = resolveBranchForDate(updatedBranch, '2026-12-15');
    const janBranch = resolveBranchForDate(updatedBranch, '2027-01-05');
    assert.equal(decBranch?.openingHours, baseBranch.openingHours);
    assert.equal(janBranch?.openingHours, nextHours);

    const decNormalized = normalizeScheduleEntryWithBranch(
      { date: '2026-12-15', branch: updatedBranch.name, startTime: '09:00', endTime: '13:00', isOffDay: false },
      updatedBranch,
      'Mar'
    );
    assert.equal(decNormalized.startTime, '09:00');
    assert.equal(decNormalized.endTime, '13:00');
    assert.equal(decNormalized.secondStartTime, '16:30');
    assert.equal(decNormalized.secondEndTime, '20:30');

    const janNormalized = normalizeScheduleEntryWithBranch(
      { date: '2027-01-05', branch: updatedBranch.name, startTime: '09:00', endTime: '13:00', isOffDay: false },
      updatedBranch,
      'Mar'
    );
    assert.equal(janNormalized.startTime, '09:00');
    assert.equal(janNormalized.endTime, '18:00');
    assert.equal(janNormalized.secondStartTime, undefined);
  });

  it('convertLegajosToRotative and convertIndividualEmployeesToRotative preserve schedules and skip branch PC accounts', () => {
    const legajos: RRHHEmployeeRecord[] = [
      {
        id: 'leg-fixed',
        fullName: 'Romi Demo',
        email: 'romi@pampero.com',
        assignedBranch: 'Pampero Ciudad de Mendoza',
        scheduledStart: '09:00',
        scheduledEnd: '13:00',
        workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'],
        vacations: [],
        weeklySchedule: {},
        schedulePeriods: [
          {
            id: 'p-jan',
            label: 'Enero 2027',
            startDate: '2027-01-01',
            endDate: '2027-01-31',
            assignedBranch: 'Pampero Ciudad de Mendoza',
            weeklySchedule: {
              Lun: { branch: 'Pampero Ciudad de Mendoza', startTime: '17:00', endTime: '21:00', isOffDay: false, isCustom: true },
            },
          },
        ],
      },
      {
        id: 'leg-already',
        fullName: 'Agu Demo',
        email: 'agu@pampero.com',
        assignedBranch: 'Rotativo',
        scheduledStart: '09:00',
        scheduledEnd: '18:00',
        workDays: ['Lun', 'Mar'],
        vacations: [],
        weeklySchedule: {},
      },
    ];

    const { updated: rotLegajos, changedLegajos } = convertLegajosToRotative(legajos, SAMPLE_BRANCHES);
    assert.equal(changedLegajos.length, 1);
    assert.equal(rotLegajos[0].assignedBranch, 'Rotativo');
    // Materialized weekly schedule so no shift was lost, and preserved schedulePeriods untouched
    assert.ok(rotLegajos[0].weeklySchedule?.Lun?.branch === 'Pampero Ciudad de Mendoza');
    assert.equal(rotLegajos[0].schedulePeriods?.[0]?.weeklySchedule?.Lun?.startTime, '17:00');

    const employees: EmployeeAccount[] = [
      {
        id: 'emp-branch',
        name: 'Suc. Maipú',
        email: 'maipu@pampero.com',
        password: '',
        role: 'employee',
        allowedTabs: [],
        branch: 'Pampero Maipú',
        isBranchAccount: true,
        active: true,
        createdAt: '',
      },
      {
        id: 'emp-romi',
        name: 'Romi Demo',
        email: 'romi@pampero.com',
        password: '',
        role: 'employee',
        allowedTabs: [],
        branch: 'Pampero Ciudad de Mendoza',
        active: true,
        createdAt: '',
      },
    ];

    const { updated: rotEmps, changedEmployees } = convertIndividualEmployeesToRotative(employees);
    assert.equal(changedEmployees.length, 1);
    assert.equal(rotEmps[0].branch, 'Pampero Maipú'); // Shared branch PC account untouched!
    assert.equal(rotEmps[1].branch, 'Rotativo');
  });
});

