import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeAccount, InternalChatThread } from '../types';
import {
  filterVisibleChatThreads,
  getChatMessageSeenStatus,
  isHiddenGhostChatAccount,
} from './chatHelpers';

const employeesFixture: EmployeeAccount[] = [
  {
    id: 'emp-branch-ciudad',
    name: 'Ventas Ciudad',
    email: 'ventas.ciudad@pampero.com',
    role: 'employee',
    active: true,
    branch: 'Pampero Ciudad',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-branch-maipu',
    name: 'Ventas Maipú',
    email: 'ventasmaipu@pampero.com',
    role: 'employee',
    active: true,
    branch: 'Pampero Maipú',
    isBranchAccount: true,
    sellerRole: 'local',
    allowedTabs: ['sales'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'emp-real-1',
    name: 'Romina Geminian',
    email: 'romina@pampero.com',
    role: 'employee',
    active: true,
    branch: 'Pampero Ciudad',
    isBranchAccount: false,
    sellerRole: 'vendedor',
    allowedTabs: ['crm', 'sales'],
    createdAt: '2026-01-01T00:00:00Z',
  },
];

test('isHiddenGhostChatAccount hides legacy Ventas Ciudad / Ventas Maipú ghosts while keeping Suc. branch accounts and real people visible', () => {
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'ventas.ciudad@pampero.com', name: 'Ventas Ciudad', email: 'ventas.ciudad@pampero.com' },
      employeesFixture
    ),
    true
  );
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'ventasmaipu@pampero.com', name: 'Ventas Maipú', email: 'ventasmaipu@pampero.com' },
      employeesFixture
    ),
    true
  );
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'operador.lujan@pampero.com', name: 'Operador Luján', email: 'operador.lujan@pampero.com' },
      employeesFixture
    ),
    true
  );

  // Real Sucursal accounts (Suc. Ciudad, Suc. Maipú, Suc. Luján) MUST stay visible!
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'suc.ciudad@pampero.local', name: 'Suc. Ciudad', email: 'suc.ciudad@pampero.local', isBranchAccount: true },
      employeesFixture
    ),
    false
  );
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'suc.maipu@pampero.local', name: 'Suc. Maipú', email: 'suc.maipu@pampero.local', isBranchAccount: true },
      employeesFixture
    ),
    false
  );
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'suc.lujan@pampero.local', name: 'Suc. Luján', email: 'suc.lujan@pampero.local', isBranchAccount: true },
      employeesFixture
    ),
    false
  );

  // Real collaborator, real client, and Master Admin stay visible
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'romina@pampero.com', name: 'Romina Geminian', email: 'romina@pampero.com' },
      employeesFixture
    ),
    false
  );
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'joaquinnievass20@gmail.com', name: 'Joaquín Nievas', email: 'joaquinnievass20@gmail.com' },
      employeesFixture
    ),
    false
  );
  assert.equal(
    isHiddenGhostChatAccount(
      { id: 'cliente@bodega.com', name: 'Bodega Los Andes S.A.', email: 'cliente@bodega.com', role: 'client' },
      employeesFixture
    ),
    false
  );
});

test('filterVisibleChatThreads removes legacy ghost threads while keeping Suc. branch and real collaborator threads', () => {
  const myKey = 'joaquinnievass20@gmail.com';
  const threads: InternalChatThread[] = [
    {
      id: 't-ghost-1',
      participantIds: [myKey, 'ventas.ciudad@pampero.com'],
      participants: [
        { id: myKey, name: 'Joaquín Nievas', role: 'admin' },
        { id: 'ventas.ciudad@pampero.com', name: 'Ventas Ciudad', email: 'ventas.ciudad@pampero.com', role: 'employee' },
      ],
      unreadCounts: { [myKey]: 3 },
      createdAt: '2026-12-19T10:00:00Z',
      updatedAt: '2026-12-19T10:00:00Z',
    },
    {
      id: 't-suc-maipu',
      participantIds: [myKey, 'suc.maipu@pampero.local'],
      participants: [
        { id: myKey, name: 'Joaquín Nievas', role: 'admin' },
        { id: 'suc.maipu@pampero.local', name: 'Suc. Maipú', email: 'suc.maipu@pampero.local', role: 'employee' },
      ],
      unreadCounts: { [myKey]: 2 },
      createdAt: '2026-12-19T10:30:00Z',
      updatedAt: '2026-12-19T10:30:00Z',
    },
    {
      id: 't-real-1',
      participantIds: [myKey, 'romina@pampero.com'],
      participants: [
        { id: myKey, name: 'Joaquín Nievas', role: 'admin' },
        { id: 'romina@pampero.com', name: 'Romina Geminian', email: 'romina@pampero.com', role: 'employee' },
      ],
      unreadCounts: { [myKey]: 1 },
      createdAt: '2026-12-19T11:00:00Z',
      updatedAt: '2026-12-19T11:00:00Z',
    },
  ];

  const visible = filterVisibleChatThreads(threads, myKey, employeesFixture);
  assert.equal(visible.length, 2);
  assert.deepEqual(
    visible.map((t) => t.id),
    ['t-suc-maipu', 't-real-1']
  );
});

test('getChatMessageSeenStatus accurately distinguishes unseen vs seen messages using lastReadAt and legacy fallback', () => {
  const myKey = 'joaquinnievass20@gmail.com';
  const otherKey = 'romina@pampero.com';

  const threadWithReceipts: Pick<
    InternalChatThread,
    'participantIds' | 'lastReadAt' | 'unreadCounts' | 'lastMessageAt'
  > = {
    participantIds: [myKey, otherKey],
    lastReadAt: {
      [myKey]: '2026-12-19T12:05:00.000Z',
      [otherKey]: '2026-12-19T12:02:00.000Z',
    },
    unreadCounts: { [myKey]: 0, [otherKey]: 1 },
    lastMessageAt: '2026-12-19T12:05:00.000Z',
  };

  // Earlier message before recipient lastReadAt -> SEEN
  const seenRes = getChatMessageSeenStatus(
    { senderId: myKey, createdAt: '2026-12-19T12:00:00.000Z' },
    threadWithReceipts,
    myKey
  );
  assert.equal(seenRes.seen, true);
  assert.equal(seenRes.seenAt, '2026-12-19T12:02:00.000Z');

  // Newer message sent AFTER recipient lastReadAt -> NOT SEEN
  const unseenRes = getChatMessageSeenStatus(
    { senderId: myKey, createdAt: '2026-12-19T12:05:00.000Z' },
    threadWithReceipts,
    myKey
  );
  assert.equal(unseenRes.seen, false);

  // Incoming message from other person -> does not show outgoing seen tick
  const incomingRes = getChatMessageSeenStatus(
    { senderId: otherKey, createdAt: '2026-12-19T12:01:00.000Z' },
    threadWithReceipts,
    myKey
  );
  assert.equal(incomingRes.seen, false);

  // Legacy thread without lastReadAt: unreadCounts[otherKey] === 1 -> NOT SEEN, === 0 -> SEEN
  const legacyUnread = getChatMessageSeenStatus(
    { senderId: myKey, createdAt: '2026-12-19T12:00:00.000Z' },
    { participantIds: [myKey, otherKey], unreadCounts: { [myKey]: 0, [otherKey]: 1 } },
    myKey
  );
  assert.equal(legacyUnread.seen, false);

  const legacyRead = getChatMessageSeenStatus(
    { senderId: myKey, createdAt: '2026-12-19T12:00:00.000Z' },
    { participantIds: [myKey, otherKey], unreadCounts: { [myKey]: 0, [otherKey]: 0 } },
    myKey
  );
  assert.equal(legacyRead.seen, true);
});
