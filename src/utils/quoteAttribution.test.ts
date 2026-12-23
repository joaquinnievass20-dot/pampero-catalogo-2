import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersonalQuoteSellerOptions,
  filterQuotesByBranchScope,
  formatQuoteCollaboratorsLabel,
  isBranchOrGenericQuoteSeller,
  parseQuoteCollaboratorList,
  resolveQuoteBranchScope,
  validateQuoteAttribution,
} from './quoteAttribution';
import { BranchLocation, EmployeeAccount, PriceQuoteRecord, UserSession } from '../types';

const BRANCHES: BranchLocation[] = [
  { id: '1', name: 'Pampero Ciudad de Mendoza', address: 'San Martín 477', phone: '261 527-6713' },
  { id: '2', name: 'Pampero Maipú', address: 'Pescara 250', phone: '261 527-6713' },
  { id: '3', name: 'Pampero Luján de Cuyo', address: 'Patricios 384', phone: '261 527-6713' },
];

const EMPLOYEES: EmployeeAccount[] = [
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
    id: 'emp-1',
    name: 'Joaquín Nievas',
    email: 'joaquin@pampero.com',
    password: '',
    role: 'employee',
    allowedTabs: [],
    branch: 'Pampero Ciudad de Mendoza',
    active: true,
    createdAt: '',
  },
  {
    id: 'emp-2',
    name: 'Laura Gómez',
    email: 'laura@pampero.com',
    password: '',
    role: 'employee',
    allowedTabs: [],
    branch: 'Pampero Maipú',
    active: true,
    createdAt: '',
  },
  {
    id: 'emp-3',
    name: 'Martín Rotativo',
    email: 'martin@pampero.com',
    password: '',
    role: 'employee',
    allowedTabs: [],
    branch: 'Rotativo',
    active: true,
    createdAt: '',
  },
];

describe('quoteAttribution helpers', () => {
  it('detects and rejects branch PC and generic labels as quote sellers', () => {
    assert.equal(isBranchOrGenericQuoteSeller('SUC. MAIPÚ', EMPLOYEES, BRANCHES), true);
    assert.equal(isBranchOrGenericQuoteSeller('Pampero Maipú', EMPLOYEES, BRANCHES), true);
    assert.equal(isBranchOrGenericQuoteSeller('Joaquín Nievas', EMPLOYEES, BRANCHES), false);
  });

  it('builds strictly personal account options excluding branch accounts and scopes by lockedBranch', () => {
    const allOptions = buildPersonalQuoteSellerOptions({
      collaborators: ['Suc. Maipú', 'Laura Gómez', 'Joaquín Nievas'],
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.deepEqual(allOptions, ['JOAQUÍN NIEVAS', 'LAURA GÓMEZ', 'MARTÍN ROTATIVO']);

    const maipuOnlyOptions = buildPersonalQuoteSellerOptions({
      collaborators: ['Suc. Maipú', 'Laura Gómez', 'Joaquín Nievas', 'Martín Rotativo'],
      employees: EMPLOYEES,
      branches: BRANCHES,
      lockedBranch: 'Pampero Maipú',
    });
    assert.deepEqual(maipuOnlyOptions, ['LAURA GÓMEZ', 'MARTÍN ROTATIVO']);
  });

  it('strictly locks branch accounts and single-branch employees to their own branch quotes', () => {
    const quotes = [
      { id: 'q1', branch: 'Pampero Maipú' },
      { id: 'q2', branch: 'Maipú' },
      { id: 'q3', branch: 'Pampero Ciudad de Mendoza' },
      { id: 'q4', branch: 'Pampero Luján de Cuyo' },
      { id: 'q5', branch: '' },
    ] as PriceQuoteRecord[];

    const maipuBranchSession: UserSession = {
      id: 'emp-branch',
      name: 'Suc. Maipú',
      email: 'maipu@pampero.com',
      role: 'employee',
      branch: 'Pampero Maipú',
      isBranchAccount: true,
    };
    const maipuScope = resolveQuoteBranchScope({
      userSession: maipuBranchSession,
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.equal(maipuScope.canViewAllBranches, false);
    assert.equal(maipuScope.lockedBranch, 'Pampero Maipú');
    assert.deepEqual(
      filterQuotesByBranchScope(quotes, maipuScope).map((q) => q.id),
      ['q1', 'q2']
    );

    const lauraSession: UserSession = {
      id: 'emp-2',
      name: 'Laura Gómez',
      email: 'laura@pampero.com',
      role: 'employee',
      branch: 'Pampero Maipú',
    };
    const lauraScope = resolveQuoteBranchScope({
      userSession: lauraSession,
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.equal(lauraScope.canViewAllBranches, false);
    assert.equal(lauraScope.lockedBranch, 'Pampero Maipú');

    const adminSession: UserSession = {
      id: 'admin-1',
      name: 'Joaquín Nievas',
      email: 'joaquinnievass20@gmail.com',
      role: 'admin',
    };
    const adminScope = resolveQuoteBranchScope({
      userSession: adminSession,
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.equal(adminScope.canViewAllBranches, true);
    assert.equal(filterQuotesByBranchScope(quotes, adminScope).length, 5);
  });

  it('requires both a valid branch and at least one personal collaborator account', () => {
    const missingBranch = validateQuoteAttribution({
      branch: '',
      quotedByCollaborators: ['LAURA GÓMEZ'],
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.equal(missingBranch.valid, false);

    const onlyBranchAccount = validateQuoteAttribution({
      branch: 'Pampero Maipú',
      quotedByCollaborators: [],
      createdBySeller: 'SUC. MAIPÚ',
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.equal(onlyBranchAccount.valid, false);

    const multiPersonal = validateQuoteAttribution({
      branch: 'Maipú',
      quotedByCollaborators: ['Laura Gómez', 'Joaquín Nievas'],
      employees: EMPLOYEES,
      branches: BRANCHES,
    });
    assert.equal(multiPersonal.valid, true);
    assert.equal(multiPersonal.cleanBranch, 'Pampero Maipú');
    assert.deepEqual(multiPersonal.cleanCollaborators, ['LAURA GÓMEZ', 'JOAQUÍN NIEVAS']);
    assert.equal(multiPersonal.createdBySeller, 'LAURA GÓMEZ / JOAQUÍN NIEVAS');
  });

  it('parses legacy multi-seller strings and drops generic labels', () => {
    const parsed = parseQuoteCollaboratorList(
      { createdBySeller: 'SUC. MAIPÚ / Laura Gómez / Joaquín Nievas' },
      EMPLOYEES,
      BRANCHES
    );
    assert.deepEqual(parsed, ['LAURA GÓMEZ', 'JOAQUÍN NIEVAS']);
    assert.equal(formatQuoteCollaboratorsLabel(parsed), 'LAURA GÓMEZ / JOAQUÍN NIEVAS');
  });
});
