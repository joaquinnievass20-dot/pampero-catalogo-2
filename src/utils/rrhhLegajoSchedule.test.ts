import test from 'node:test';
import assert from 'node:assert/strict';
import { BranchLocation, RRHHEmployeeRecord } from '../types';
import {
  applyHabitualHoursToActiveDays,
  buildEditableWeeklySchedule,
  computeWeeklyScheduleSummary,
  copyDayScheduleToDays,
  prepareLegajoForSave,
  updateLegajoDaySchedule,
} from './rrhhLegajoSchedule';
import { syncLegajoScheduleWithBranchHours } from './rrhhBranches';

const branches: BranchLocation[] = [
  {
    id: 'br-ciudad',
    name: 'Pampero Ciudad de Mendoza',
    address: 'Av. San Martín 100',
    phone: '261-111',
    openingHours: 'Lun a Vie 08:30 a 12:30 y 16:30 a 20:30 · Sáb 09:00 a 13:30',
    isPrimary: true,
  },
  {
    id: 'br-maipu',
    name: 'Pampero Maipú',
    address: 'Ozamis 200',
    phone: '261-222',
    openingHours: 'Lun a Vie 09:00 a 13:00 y 17:00 a 21:00 · Sáb 09:00 a 13:00',
    isPrimary: false,
  },
];

function makeLegajo(overrides: Partial<RRHHEmployeeRecord> = {}): RRHHEmployeeRecord {
  return {
    id: 'leg-1',
    fullName: 'Agustín Abatte',
    email: 'agustin@pampero.com',
    assignedBranch: 'Pampero Maipú',
    scheduledStart: '09:00',
    scheduledEnd: '13:00',
    scheduledSecondStart: '17:00',
    scheduledSecondEnd: '21:00',
    dailyHours: 8,
    workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
    vacations: [],
    ...overrides,
  };
}

test('buildEditableWeeklySchedule hydrates all 7 days cleanly from a legacy legajo without weeklySchedule', () => {
  const leg = makeLegajo();
  const weekly = buildEditableWeeklySchedule(leg, branches);

  assert.equal(weekly['Lun'].branch, 'Pampero Maipú');
  assert.equal(weekly['Lun'].startTime, '09:00');
  assert.equal(weekly['Lun'].endTime, '13:00');
  assert.equal(weekly['Lun'].secondStartTime, '17:00');
  assert.equal(weekly['Lun'].secondEndTime, '21:00');
  assert.equal(weekly['Lun'].isOffDay, false);

  // Sábado toma horario de sábado del local cuando no había weeklySchedule previo
  assert.equal(weekly['Sáb'].startTime, '09:00');
  assert.equal(weekly['Sáb'].endTime, '13:00');
  assert.equal(weekly['Sáb'].secondStartTime, undefined);
  assert.equal(weekly['Sáb'].isOffDay, false);

  // Domingo franco
  assert.equal(weekly['Dom'].isOffDay, true);
  assert.equal(weekly['Dom'].branch, 'Franco');
});

test('updateLegajoDaySchedule supports different hours, continuous vs split shifts, branch rotation, and Franco per day', () => {
  let leg = makeLegajo();

  // Miércoles: turno corrido 09:00–18:00 (9 hs) en Ciudad
  leg = updateLegajoDaySchedule(
    leg,
    'Mié',
    {
      branch: 'Pampero Ciudad de Mendoza',
      startTime: '09:00',
      endTime: '18:00',
      isSplitShift: false,
    },
    branches
  );

  // Jueves: Franco
  leg = updateLegajoDaySchedule(leg, 'Jue', { isOffDay: true }, branches);

  // Sábado: 09:30–13:30 (4 hs)
  leg = updateLegajoDaySchedule(
    leg,
    'Sáb',
    { startTime: '09:30', endTime: '13:30', isSplitShift: false },
    branches
  );

  assert.equal(leg.weeklySchedule?.['Mié'].branch, 'Pampero Ciudad de Mendoza');
  assert.equal(leg.weeklySchedule?.['Mié'].startTime, '09:00');
  assert.equal(leg.weeklySchedule?.['Mié'].endTime, '18:00');
  assert.equal(leg.weeklySchedule?.['Mié'].secondStartTime, undefined);
  assert.equal(leg.weeklySchedule?.['Mié'].isCustom, true);

  assert.equal(leg.weeklySchedule?.['Jue'].isOffDay, true);
  assert.deepEqual(leg.workDays, ['Lun', 'Mar', 'Mié', 'Vie', 'Sáb']);

  const summary = computeWeeklyScheduleSummary(leg, branches);
  // Lun 8 + Mar 8 + Mié 9 + Jue 0 + Vie 8 + Sáb 4 + Dom 0 = 37 hs
  assert.equal(summary.perDay['Mié'].hours, 9);
  assert.equal(summary.perDay['Jue'].hours, 0);
  assert.equal(summary.perDay['Sáb'].hours, 4);
  assert.equal(summary.totalHours, 37);
  assert.equal(summary.activeDaysCount, 5);
  assert.equal(summary.hasVariableDayHours, true);
});

test('copyDayScheduleToDays copies Monday schedule to Mar..Vie in one step', () => {
  let leg = makeLegajo();
  leg = updateLegajoDaySchedule(
    leg,
    'Lun',
    {
      branch: 'Pampero Ciudad de Mendoza',
      startTime: '08:00',
      endTime: '16:00',
      isSplitShift: false,
    },
    branches
  );

  leg = copyDayScheduleToDays(leg, 'Lun', ['Mar', 'Mié', 'Jue', 'Vie'], branches);

  for (const d of ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'] as const) {
    assert.equal(leg.weeklySchedule?.[d].branch, 'Pampero Ciudad de Mendoza');
    assert.equal(leg.weeklySchedule?.[d].startTime, '08:00');
    assert.equal(leg.weeklySchedule?.[d].endTime, '16:00');
    assert.equal(leg.weeklySchedule?.[d].secondStartTime, undefined);
    assert.equal(leg.weeklySchedule?.[d].isCustom, true);
  }
});

test('applyHabitualHoursToActiveDays updates working days while preserving Franco days', () => {
  let leg = makeLegajo({
    scheduledStart: '10:00',
    scheduledEnd: '18:00',
    scheduledSecondStart: undefined,
    scheduledSecondEnd: undefined,
  });
  leg = updateLegajoDaySchedule(leg, 'Mié', { isOffDay: true }, branches);
  leg = applyHabitualHoursToActiveDays(leg, branches);

  assert.equal(leg.weeklySchedule?.['Mié'].isOffDay, true);
  assert.equal(leg.weeklySchedule?.['Dom'].isOffDay, true);
  assert.equal(leg.weeklySchedule?.['Lun'].startTime, '10:00');
  assert.equal(leg.weeklySchedule?.['Lun'].endTime, '18:00');
  assert.equal(leg.weeklySchedule?.['Sáb'].startTime, '10:00');
  assert.equal(leg.weeklySchedule?.['Sáb'].endTime, '18:00');
});

test('syncLegajoScheduleWithBranchHours preserves per-day custom schedules saved in the legajo', () => {
  let leg = makeLegajo();
  leg = updateLegajoDaySchedule(
    leg,
    'Mié',
    {
      branch: 'Pampero Maipú',
      startTime: '08:00',
      endTime: '14:00',
      isSplitShift: false,
    },
    branches
  );
  leg = updateLegajoDaySchedule(leg, 'Sáb', { isOffDay: true }, branches);
  const prepared = prepareLegajoForSave(leg, branches);

  // Branch opening hours change later — auto-sync must NOT wipe custom Wednesday or Saturday Franco!
  const updatedBranches: BranchLocation[] = branches.map((b) =>
    b.id === 'br-maipu'
      ? { ...b, openingHours: 'Lun a Vie 08:30 a 12:30 y 16:30 a 20:30 · Sáb 09:00 a 13:30' }
      : b
  );

  const { updated } = syncLegajoScheduleWithBranchHours(prepared, updatedBranches);

  // Custom Wednesday stays 08:00-14:00 continuous!
  assert.equal(updated.weeklySchedule?.['Mié'].startTime, '08:00');
  assert.equal(updated.weeklySchedule?.['Mié'].endTime, '14:00');
  assert.equal(updated.weeklySchedule?.['Mié'].secondStartTime, undefined);
  assert.equal(updated.weeklySchedule?.['Mié'].isCustom, true);

  // Custom Saturday Franco stays off and workDays stays preserved!
  assert.equal(updated.weeklySchedule?.['Sáb'].isOffDay, true);
  assert.deepEqual(updated.workDays, ['Lun', 'Mar', 'Mié', 'Jue', 'Vie']);

  // Non-custom Monday syncs cleanly to the updated branch hours
  assert.equal(updated.weeklySchedule?.['Lun'].startTime, '08:30');
  assert.equal(updated.weeklySchedule?.['Lun'].endTime, '12:30');
  assert.equal(updated.weeklySchedule?.['Lun'].secondStartTime, '16:30');
  assert.equal(updated.weeklySchedule?.['Lun'].secondEndTime, '20:30');
});
