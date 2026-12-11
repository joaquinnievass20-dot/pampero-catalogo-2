import test from 'node:test';
import assert from 'node:assert/strict';
import { CRMOrder, CRMTask, LeadVisit } from '../types';
import { matchesOrderFilters, matchesTaskFilters, matchesVisitFilters } from './crmFilterHelpers';

test('matchesTaskFilters filters by tag, delay/overdue, blocked reason, and progress', () => {
  const overdueBlockedTask: CRMTask = {
    id: 'T1',
    title: 'Controlar stock Maipú',
    columnId: 'en_curso',
    importance: 'urgente',
    assignedTo: 'Camila',
    createdBy: 'Admin',
    branch: 'Pampero Maipú',
    dueDate: '2026-12-08',
    progressPercent: 30,
    tags: ['Stock', 'Urgente'],
    blockReason: 'Falta confirmar remito',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
  };

  assert.equal(
    matchesTaskFilters(overdueBlockedTask, {
      search: '',
      tag: 'Stock',
      delay: 'overdue',
      blocked: 'blocked',
      progress: 'in_progress',
      importance: 'urgente',
      todayIso: '2026-12-11',
    }),
    true
  );

  assert.equal(
    matchesTaskFilters(overdueBlockedTask, {
      search: '',
      tag: 'Salón',
      delay: 'all',
      blocked: 'all',
      progress: 'all',
      importance: 'todas',
      todayIso: '2026-12-11',
    }),
    false
  );

  assert.equal(
    matchesTaskFilters(overdueBlockedTask, {
      search: '',
      tag: 'todos',
      delay: 'all',
      blocked: 'unblocked',
      progress: 'all',
      importance: 'todas',
      todayIso: '2026-12-11',
    }),
    false
  );
});

test('matchesOrderFilters filters by tag/prepTag, delay, blockReason, quote state, and stage', () => {
  const order: CRMOrder = {
    id: 'O1',
    date: '2026-12-01',
    clientName: 'Constructora Cuyo',
    clientType: 'empresa',
    status: 'cotizacion',
    columnId: 'cotizacion',
    seller: 'Camila',
    branch: 'Pampero Ciudad de Mendoza',
    totalUnits: 25,
    totalEstimated: 500000,
    quoteId: 'PQ-1',
    blockReason: 'Esperando CUIT actualizado',
    prepTags: ['en_bordados'],
    tags: ['Prioritario'],
    reminderDate: '2026-12-10',
    updatedAt: '2026-12-02T10:00:00Z',
  };

  const nowMs = new Date('2026-12-11T12:00:00Z').getTime();

  assert.equal(
    matchesOrderFilters(
      order,
      {
        search: 'cuyo',
        tag: 'Prioritario',
        delay: 'delayed_7d',
        blocked: 'blocked',
        stage: 'cotizacion',
        quoteState: 'with_quote',
        clientType: 'empresa',
        nowMs,
        todayIso: '2026-12-11',
      },
      'cotizacion',
      true
    ),
    true
  );

  assert.equal(
    matchesOrderFilters(
      order,
      {
        search: '',
        tag: 'En Bordados',
        delay: 'reminder_due',
        blocked: 'all',
        stage: 'todas',
        quoteState: 'with_shortages',
        clientType: 'todos',
        nowMs,
        todayIso: '2026-12-11',
      },
      'cotizacion',
      true
    ),
    true
  );

  assert.equal(
    matchesOrderFilters(
      order,
      {
        search: '',
        tag: 'todos',
        delay: 'all',
        blocked: 'unblocked',
        stage: 'todas',
        quoteState: 'all',
        clientType: 'todos',
        nowMs,
        todayIso: '2026-12-11',
      },
      'cotizacion',
      false
    ),
    false
  );
});

test('matchesVisitFilters filters by tag, stale delay, blockReason, and contact info', () => {
  const visit: LeadVisit = {
    id: 'V1',
    date: '2026-12-01',
    companyName: 'Viñedos del Sur',
    contactName: 'Martín',
    phone: '2615551234',
    email: 'martin@vinedos.com',
    companyLocation: 'Luján',
    seller: 'Camila',
    branch: 'Pampero Luján de Cuyo',
    status: 'realizada',
    columnId: 'reunion',
    objective: 'Uniformes vendimia',
    nextStep: 'Mandar muestras',
    blockReason: 'Responsable de compras de vacaciones',
    tags: ['Bodega', 'Alta'],
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
  };

  const nowMs = new Date('2026-12-11T12:00:00Z').getTime();

  assert.equal(
    matchesVisitFilters(
      visit,
      {
        search: 'viñedos',
        tag: 'Bodega',
        delay: 'stale_7d',
        blocked: 'blocked',
        stage: 'reunion',
        contact: 'with_phone',
        nowMs,
        todayIso: '2026-12-11',
      },
      'reunion'
    ),
    true
  );

  assert.equal(
    matchesVisitFilters(
      visit,
      {
        search: '',
        tag: 'todos',
        delay: 'all',
        blocked: 'unblocked',
        stage: 'todas',
        contact: 'all',
        nowMs,
        todayIso: '2026-12-11',
      },
      'reunion'
    ),
    false
  );
});
