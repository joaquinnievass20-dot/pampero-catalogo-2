import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyOrderRejectionState,
  applyVisitRejectionState,
  clearOrderRejectionState,
  clearVisitRejectionState,
  getOrderRejectionReason,
  getVisitRejectionReason,
  isOrderActiveOnBoard,
  isOrderInHistory,
  isOrderRejected,
  isVisitActiveOnBoard,
  isVisitInHistory,
  isVisitRejected,
  matchesRejectionFilter,
  validateRejectionReason,
} from './crmRejection';
import {
  buildDateBranchHistoryFolders,
  REJECTED_HISTORY_FOLDER_KEY,
} from './historyFolders';
import { CRMOrder, LeadVisit } from '../types';

const sampleOrder: CRMOrder = {
  id: 'ord-1',
  orderNumber: 'SEG-001',
  date: '2026-12-21',
  clientName: 'Constructora Andina',
  clientPhone: '2615551234',
  clientEmail: 'compras@andina.com',
  clientType: 'empresa',
  status: 'cotizacion',
  columnId: 'cotizacion',
  seller: 'Sofía',
  branch: 'Pampero Ciudad de Mendoza',
  totalUnits: 20,
  totalEstimated: 500000,
  observations: '',
  updatedAt: '2026-12-21T10:00:00.000Z',
};

const sampleVisit: LeadVisit = {
  id: 'vis-1',
  date: '2026-12-21',
  companyName: 'Bodega Sol',
  contactName: 'Carlos',
  phone: '2615550000',
  email: 'carlos@sol.com',
  seller: 'Sofía',
  branch: 'Pampero Maipú',
  status: 'programada',
  objective: 'Presentar indumentaria',
  nextStep: 'Cotizar',
  nextStepDate: '2026-12-28',
  notes: '',
  createdAt: '2026-12-21T10:00:00.000Z',
  updatedAt: '2026-12-21T10:00:00.000Z',
};

test('validateRejectionReason enforces non-empty meaningful reason', () => {
  assert.equal(validateRejectionReason('').valid, false);
  assert.equal(validateRejectionReason('   ').valid, false);
  assert.equal(validateRejectionReason('no').valid, false);
  const ok = validateRejectionReason('  Precio fuera de presupuesto  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.reason, 'Precio fuera de presupuesto');
});

test('applyOrderRejectionState and clearOrderRejectionState round-trip cleanly', () => {
  assert.equal(isOrderRejected(sampleOrder), false);

  const rejected = applyOrderRejectionState(
    sampleOrder,
    'Eligieron proveedor local más económico',
    'Joaquín Nievas',
    '2026-12-21T14:00:00.000Z'
  );
  assert.equal(isOrderRejected(rejected), true);
  assert.equal(getOrderRejectionReason(rejected), 'Eligieron proveedor local más económico');
  assert.equal(rejected.rejectedBy, 'Joaquín Nievas');
  assert.equal(rejected.clientApprovalStatus, 'rechazada');

  const cleared = clearOrderRejectionState(rejected, '2026-12-21T15:00:00.000Z');
  assert.equal(isOrderRejected(cleared), false);
  assert.equal(getOrderRejectionReason(cleared), '');
  assert.equal(cleared.clientApprovalStatus, 'pendiente');
});

test('isOrderRejected recognizes legacy clientApprovalStatus=rechazada', () => {
  const legacy: CRMOrder = {
    ...sampleOrder,
    clientApprovalStatus: 'rechazada',
    clientRejectionReason: 'Demora de entrega',
  };
  assert.equal(isOrderRejected(legacy), true);
  assert.equal(getOrderRejectionReason(legacy), 'Demora de entrega');
});

test('applyVisitRejectionState and clearVisitRejectionState round-trip cleanly', () => {
  assert.equal(isVisitRejected(sampleVisit), false);

  const rejected = applyVisitRejectionState(
    sampleVisit,
    'Ya tienen convenio anual cerrado',
    'Sofía',
    '2026-12-21T14:00:00.000Z'
  );
  assert.equal(isVisitRejected(rejected), true);
  assert.equal(getVisitRejectionReason(rejected), 'Ya tienen convenio anual cerrado');
  assert.equal(rejected.rejectedBy, 'Sofía');

  const cleared = clearVisitRejectionState(rejected);
  assert.equal(isVisitRejected(cleared), false);
  assert.equal(getVisitRejectionReason(cleared), '');
});

test('matchesRejectionFilter filters todos, activos, rechazados accurately', () => {
  assert.equal(matchesRejectionFilter(true, 'todos'), true);
  assert.equal(matchesRejectionFilter(false, 'todos'), true);
  assert.equal(matchesRejectionFilter(true, 'activos'), false);
  assert.equal(matchesRejectionFilter(false, 'activos'), true);
  assert.equal(matchesRejectionFilter(true, 'rechazados'), true);
  assert.equal(matchesRejectionFilter(false, 'rechazados'), false);
});

test('rejected orders and visits leave active board and move to History', () => {
  assert.equal(isOrderActiveOnBoard(sampleOrder, false), true);
  assert.equal(isOrderInHistory(sampleOrder, false), false);

  const rejectedOrder = applyOrderRejectionState(sampleOrder, 'Precio alto', 'Joaquín');
  assert.equal(isOrderActiveOnBoard(rejectedOrder, false), false);
  assert.equal(isOrderInHistory(rejectedOrder, false), true);

  const restoredOrder = clearOrderRejectionState(rejectedOrder);
  assert.equal(isOrderActiveOnBoard(restoredOrder, false), true);
  assert.equal(isOrderInHistory(restoredOrder, false), false);

  assert.equal(isVisitActiveOnBoard(sampleVisit), true);
  assert.equal(isVisitInHistory(sampleVisit), false);

  const rejectedVisit = applyVisitRejectionState(sampleVisit, 'Sin interés actual', 'Sofía');
  assert.equal(isVisitActiveOnBoard(rejectedVisit), false);
  assert.equal(isVisitInHistory(rejectedVisit), true);

  const restoredVisit = clearVisitRejectionState(rejectedVisit);
  assert.equal(isVisitActiveOnBoard(restoredVisit), true);
  assert.equal(isVisitInHistory(restoredVisit), false);
});

test('buildDateBranchHistoryFolders isolates rejected items into dedicated Rechazados folder', () => {
  const archivedOrder: CRMOrder = {
    ...sampleOrder,
    id: 'ord-delivered',
    archivedToHistory: true,
    retiredAt: '2026-12-10T12:00:00.000Z',
    totalUnits: 15,
    totalEstimated: 300000,
  };
  const rejectedOrder = applyOrderRejectionState(
    { ...sampleOrder, id: 'ord-rej', branch: 'Pampero Maipú', totalUnits: 30, totalEstimated: 900000 },
    'Eligió otro proveedor',
    'Joaquín',
    '2026-12-21T15:00:00.000Z'
  );

  const folders = buildDateBranchHistoryFolders<CRMOrder>([archivedOrder, rejectedOrder], {
    configuredBranchNames: ['Pampero Ciudad de Mendoza', 'Pampero Maipú', 'Pampero Luján de Cuyo'],
    getDateIso: (o) => o.rejectedAt || o.retiredAt || o.date,
    getBranch: (o) => o.branch,
    getUnits: (o) => o.totalUnits || 0,
    getAmount: (o) => o.totalEstimated || 0,
    isRejected: (o) => isOrderRejected(o),
    alwaysShowRejectedFolder: true,
  });

  assert.equal(folders.length, 2);
  assert.equal(folders[0].key, REJECTED_HISTORY_FOLDER_KEY);
  assert.equal(folders[0].tone, 'rejected');
  assert.equal(folders[0].count, 1);
  assert.equal(folders[0].subFolders[0].label, 'Pampero Maipú');
  assert.equal(folders[0].subFolders[0].items[0].id, 'ord-rej');

  // Regular monthly folder contains ONLY the delivered/archived order, never the rejected one
  assert.equal(folders[1].key, '2026-12');
  assert.equal(folders[1].count, 1);
  assert.equal(folders[1].subFolders[0].items[0].id, 'ord-delivered');

  // Empty history with alwaysShowRejectedFolder still renders the Rechazados (0) folder
  const emptyFolders = buildDateBranchHistoryFolders<CRMOrder>([], {
    configuredBranchNames: ['Pampero Ciudad de Mendoza'],
    getDateIso: (o) => o.date,
    getBranch: (o) => o.branch,
    isRejected: (o) => isOrderRejected(o),
    alwaysShowRejectedFolder: true,
  });
  assert.equal(emptyFolders.length, 1);
  assert.equal(emptyFolders[0].key, REJECTED_HISTORY_FOLDER_KEY);
  assert.equal(emptyFolders[0].count, 0);
});

