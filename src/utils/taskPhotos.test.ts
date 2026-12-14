import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeTaskEvidencePhotos,
  resolvePhotoDisplayBranch,
  resolveTaskPhotoBranch,
} from './taskPhotos';
import { BranchLocation, CRMTaskEvidencePhoto, EmployeeAccount } from '../types';

const BRANCHES: BranchLocation[] = [
  { id: '1', name: 'Pampero Ciudad de Mendoza', address: 'San Martín 477', phone: '261 527-6713' },
  { id: '2', name: 'Pampero Maipú', address: 'Pescara 250', phone: '261 527-6713' },
  { id: '3', name: 'Pampero Luján de Cuyo', address: 'Patricios 384', phone: '261 527-6713' },
];

const EMPLOYEES: EmployeeAccount[] = [
  {
    id: 'emp-1',
    name: 'Carlos Gómez',
    email: 'carlos@pampero.com',
    password: '',
    role: 'employee',
    allowedTabs: [],
    branch: 'Pampero Maipú',
    active: true,
    createdAt: '',
  },
];

describe('taskPhotos helpers', () => {
  it('tags uploaded photo with selected branch on shared tasks', () => {
    const branch = resolveTaskPhotoBranch({
      selectedPhotoBranch: 'Pampero Luján de Cuyo',
      userAssignedBranch: 'Todas',
      taskBranch: 'Todas',
      isSharedTask: true,
      targetBranches: ['Pampero Maipú', 'Pampero Luján de Cuyo'],
      branches: BRANCHES,
    });
    assert.equal(branch, 'Pampero Luján de Cuyo');
  });

  it('auto-tags photo with branch PC location on shared tasks', () => {
    const branch = resolveTaskPhotoBranch({
      userAssignedBranch: 'Maipú',
      taskBranch: 'Todas',
      isSharedTask: true,
      targetBranches: ['Pampero Maipú', 'Pampero Ciudad de Mendoza'],
      branches: BRANCHES,
    });
    assert.equal(branch, 'Pampero Maipú');
  });

  it('infers compact branch label for legacy photos from employee record', () => {
    const legacyPhoto: CRMTaskEvidencePhoto = {
      id: 'ev-1',
      url: 'https://storage.example/photo.jpg',
      uploadedBy: 'Carlos Gómez',
      uploadedByEmail: 'carlos@pampero.com',
      createdAt: '2026-04-10T10:00:00.000Z',
    };
    const label = resolvePhotoDisplayBranch(
      legacyPhoto,
      { branch: 'Todas', multiBranchMode: 'shared', targetBranches: ['Pampero Maipú', 'Pampero Ciudad de Mendoza'] },
      EMPLOYEES,
      BRANCHES
    );
    assert.equal(label, 'Maipú');
  });

  it('merges concurrent uploads from two branches without losing either photo', () => {
    const p1: CRMTaskEvidencePhoto = {
      id: 'ev-maipu',
      url: 'https://storage.example/1.jpg',
      uploadedBy: 'Ana',
      branch: 'Pampero Maipú',
      createdAt: '2026-04-10T10:00:00.000Z',
    };
    const p2: CRMTaskEvidencePhoto = {
      id: 'ev-lujan',
      url: 'https://storage.example/2.jpg',
      uploadedBy: 'Luis',
      branch: 'Pampero Luján de Cuyo',
      createdAt: '2026-04-10T10:05:00.000Z',
    };
    const merged = mergeTaskEvidencePhotos([p1], [p2]);
    assert.equal(merged.length, 2);
    assert.deepEqual(
      merged.map((m) => m.branch),
      ['Pampero Maipú', 'Pampero Luján de Cuyo']
    );
  });
});
