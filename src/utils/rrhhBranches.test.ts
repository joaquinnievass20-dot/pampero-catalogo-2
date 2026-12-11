import test from 'node:test';
import assert from 'node:assert/strict';
import { BranchLocation, RRHHEmployeeRecord, RRHHScheduleEntry } from '../types';
import {
  buildWeeklyScheduleFromBranch,
  calcScheduleEntryMinutes,
  formatHoursLabel,
  formatLegajoBaseScheduleSummary,
  formatScheduleEntryTimeRange,
  normalizeScheduleEntryWithBranch,
  parseBranchOpeningHours,
} from './rrhhBranches';

const lujanBranch: BranchLocation = {
  id: 'mza-lujan',
  name: 'Pampero Luján de Cuyo',
  address: 'Patricios 384',
  zone: 'Luján de Cuyo',
  phone: '261 527-6713',
  openingHours: 'Lunes a Viernes 08:30 a 12:30 y 16:30 a 20:30, Sábados 09:00 a 13:00',
};

const ciudadBranch: BranchLocation = {
  id: 'mza-ciudad',
  name: 'Pampero Ciudad de Mendoza',
  address: 'San Martín 477',
  zone: 'Ciudad de Mendoza',
  phone: '261 527-6713',
  openingHours: 'Lunes a Viernes 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30',
};

const continuousBranch: BranchLocation = {
  id: 'mza-corrido',
  name: 'Depósito Central',
  address: 'Ruta 40',
  zone: 'Mendoza',
  phone: '261 527-6713',
  openingHours: 'Lunes a Viernes 09:00 a 17:00',
};

test('parseBranchOpeningHours computes 8 hs (not 12 hs) for Luján split shift and 8.5 hs for Ciudad', () => {
  const lujan = parseBranchOpeningHours(lujanBranch);
  assert.equal(lujan.isSplitShift, true);
  assert.deepEqual(lujan.morningShift, { start: '08:30', end: '12:30' });
  assert.deepEqual(lujan.afternoonShift, { start: '16:30', end: '20:30' });
  assert.equal(lujan.effectiveWeekdayMinutes, 480);
  assert.equal(lujan.effectiveWeekdayHours, 8);
  assert.equal(lujan.effectiveSaturdayMinutes, 240);
  assert.equal(lujan.effectiveSaturdayHours, 4);

  const ciudad = parseBranchOpeningHours(ciudadBranch);
  assert.equal(ciudad.isSplitShift, true);
  assert.equal(ciudad.effectiveWeekdayHours, 8.5);
  assert.equal(ciudad.effectiveSaturdayHours, 4.5);

  const continuous = parseBranchOpeningHours(continuousBranch);
  assert.equal(continuous.isSplitShift, false);
  assert.equal(continuous.effectiveWeekdayHours, 8);
});

test('buildWeeklyScheduleFromBranch preserves both split segments and sets accurate dailyHours', () => {
  const built = buildWeeklyScheduleFromBranch(lujanBranch, 'full');
  assert.equal(built.dailyHours, 8);
  assert.equal(built.scheduledStart, '08:30');
  assert.equal(built.scheduledEnd, '12:30');
  assert.equal(built.scheduledSecondStart, '16:30');
  assert.equal(built.scheduledSecondEnd, '20:30');

  assert.equal(built.weeklySchedule['Lun'].startTime, '08:30');
  assert.equal(built.weeklySchedule['Lun'].endTime, '12:30');
  assert.equal(built.weeklySchedule['Lun'].secondStartTime, '16:30');
  assert.equal(built.weeklySchedule['Lun'].secondEndTime, '20:30');

  // Sábado solo tiene un bloque 09:00-13:00
  assert.equal(built.weeklySchedule['Sáb'].startTime, '09:00');
  assert.equal(built.weeklySchedule['Sáb'].endTime, '13:00');
  assert.equal(built.weeklySchedule['Sáb'].secondStartTime, undefined);

  assert.equal(built.weeklySchedule['Dom'].isOffDay, true);
});

test('legacy 08:30-20:30 entry on Luján auto-normalizes to split shift (8 hs instead of 12 hs)', () => {
  const legacyEntry: RRHHScheduleEntry = {
    branch: 'Pampero Luján de Cuyo',
    startTime: '08:30',
    endTime: '20:30',
    isOffDay: false,
  };

  const normalized = normalizeScheduleEntryWithBranch(legacyEntry, lujanBranch, 'Lun');
  assert.equal(normalized.startTime, '08:30');
  assert.equal(normalized.endTime, '12:30');
  assert.equal(normalized.secondStartTime, '16:30');
  assert.equal(normalized.secondEndTime, '20:30');

  const mins = calcScheduleEntryMinutes(legacyEntry, lujanBranch, undefined, 'Lun');
  assert.equal(mins, 480);
  assert.equal(formatHoursLabel(mins), '8 hs');
  assert.equal(formatScheduleEntryTimeRange(legacyEntry, lujanBranch, 'Lun'), '08:30–12:30 y 16:30–20:30');

  // Y el sábado con horario legado 08:30-20:30 se normaliza al sábado de Luján (09:00-13:00 = 4 hs)
  const satMins = calcScheduleEntryMinutes(legacyEntry, lujanBranch, 8, 'Sáb');
  assert.equal(satMins, 240);
  assert.equal(formatScheduleEntryTimeRange(legacyEntry, lujanBranch, 'Sáb'), '09:00–13:00');
});

test('collaborator custom dailyHours overrides weekday total without inflating half-day Saturday', () => {
  const weekdayEntry: RRHHScheduleEntry = {
    branch: 'Pampero Ciudad de Mendoza',
    startTime: '08:30',
    endTime: '13:00',
    secondStartTime: '16:30',
    secondEndTime: '20:30',
    isOffDay: false,
  };
  // Local abre 8.5 hs, pero colaborador tiene configurado 6 hs diarias
  assert.equal(calcScheduleEntryMinutes(weekdayEntry, ciudadBranch, 6, 'Lun'), 360);
  assert.equal(formatHoursLabel(calcScheduleEntryMinutes(weekdayEntry, ciudadBranch, 6, 'Lun')), '6 hs');

  // Sábado local abre 4 hs (09:00-13:00), colaborador tiene 8 hs diarias -> sábado cuenta 4 hs, no 8 hs
  const satEntry: RRHHScheduleEntry = {
    branch: 'Pampero Luján de Cuyo',
    startTime: '09:00',
    endTime: '13:00',
    isOffDay: false,
  };
  assert.equal(calcScheduleEntryMinutes(satEntry, lujanBranch, 8, 'Sáb'), 240);
});

test('formatLegajoBaseScheduleSummary renders Luján legacy legajo as 08:30–12:30 y 16:30–20:30 · 8 hs', () => {
  const legacyLegajo: RRHHEmployeeRecord = {
    id: 'leg-1',
    fullName: 'Juan Pérez',
    email: 'juan@pampero.com',
    assignedBranch: 'Pampero Luján de Cuyo',
    scheduledStart: '08:30',
    scheduledEnd: '20:30',
    vacations: [],
  };
  const summary = formatLegajoBaseScheduleSummary(legacyLegajo, [lujanBranch, ciudadBranch]);
  assert.equal(summary.isSplit, true);
  assert.equal(summary.rangeLabel, '08:30–12:30 y 16:30–20:30');
  assert.equal(summary.hoursLabel, '8 hs');
  assert.equal(summary.effectiveDailyHours, 8);
});

test('parseBranchOpeningHours handles "Lunes a Sábados de 09:00 a 13:00 y 16:30 a 20:30" as 8 hs split shift Mon-Sat (never 12 hs / 11.5 hs)', () => {
  const realLujan: BranchLocation = {
    id: 'mza-lujan-real',
    name: 'Pampero Luján de Cuyo',
    address: 'Patricios 384',
    zone: 'Luján de Cuyo',
    phone: '261 527-6713',
    openingHours: 'Lunes a Sábados de 09:00 a 13:00 y 16:30 a 20:30',
  };

  const parsed = parseBranchOpeningHours(realLujan);
  assert.equal(parsed.isSplitShift, true);
  assert.equal(parsed.isSaturdaySplitShift, true);
  assert.deepEqual(parsed.morningShift, { start: '09:00', end: '13:00' });
  assert.deepEqual(parsed.afternoonShift, { start: '16:30', end: '20:30' });
  assert.equal(parsed.effectiveWeekdayHours, 8);
  assert.equal(parsed.effectiveSaturdayHours, 8);
  assert.deepEqual(parsed.saturdayShift, { start: '09:00', end: '13:00' });
  assert.deepEqual(parsed.saturdaySecondShift, { start: '16:30', end: '20:30' });

  const built = buildWeeklyScheduleFromBranch(realLujan, 'full');
  assert.equal(built.dailyHours, 8);
  assert.equal(built.weeklySchedule['Lun'].startTime, '09:00');
  assert.equal(built.weeklySchedule['Lun'].endTime, '13:00');
  assert.equal(built.weeklySchedule['Lun'].secondStartTime, '16:30');
  assert.equal(built.weeklySchedule['Lun'].secondEndTime, '20:30');
  assert.equal(built.weeklySchedule['Sáb'].startTime, '09:00');
  assert.equal(built.weeklySchedule['Sáb'].secondEndTime, '20:30');

  // Legacy 08:30-20:30 (12 hs) and Saturday 09:00-20:30 (11.5 hs) normalize cleanly to 8 hs split shift
  assert.equal(
    calcScheduleEntryMinutes({ branch: realLujan.name, startTime: '08:30', endTime: '20:30' }, realLujan, undefined, 'Lun'),
    480
  );
  assert.equal(
    calcScheduleEntryMinutes({ branch: realLujan.name, startTime: '09:00', endTime: '20:30' }, realLujan, undefined, 'Sáb'),
    480
  );
});

