import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalSupplierContactPayload,
  buildDeduplicatedSupplierCandidates,
  findExactSupplierCandidate,
  findLikelyDuplicateSupplier,
  searchSupplierCandidates,
} from './supplierDirectorySync';

test('buildDeduplicatedSupplierCandidates merges duplicates prioritizing canonical Contactos and enriching CUIT/phone', () => {
  const candidates = buildDeduplicatedSupplierCandidates([
    {
      uid: 'psup-1',
      source: 'proveedor_precios',
      category: 'proveedor',
      name: 'Macata S.A.',
      companyOrOrg: 'Macata S.A.',
      cuitOrDni: '30-71122334-9',
      phone: '261-4445555',
    },
    {
      uid: 'custom-cnt-1',
      source: 'custom',
      category: 'proveedor',
      name: 'Macata',
      companyOrOrg: 'Macata',
      subCategory: 'Indumentaria / Textil',
      email: 'pagos@macata.com.ar',
      editableRecord: {
        id: 'cnt-1',
        category: 'proveedor',
        name: 'Macata',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    },
    {
      uid: 'cli-1',
      source: 'cliente',
      category: 'cliente',
      name: 'Bodega Norton',
    },
  ]);

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].supplierName, 'Macata');
  assert.equal(candidates[0].isCanonicalContact, true);
  assert.equal(candidates[0].cuit, '30-71122334-9');
  assert.equal(candidates[0].phone, '261-4445555');
  assert.equal(candidates[0].email, 'pagos@macata.com.ar');
});

test('findExactSupplierCandidate & findLikelyDuplicateSupplier prevent duplicate suppliers by name or CUIT', () => {
  const candidates = buildDeduplicatedSupplierCandidates([
    {
      uid: 'custom-1',
      source: 'custom',
      category: 'proveedor',
      name: 'Distribuidora Andina S.R.L.',
      companyOrOrg: 'Distribuidora Andina S.R.L.',
      cuitOrDni: '30-70987654-3',
    },
  ]);

  const byLegalVariant = findExactSupplierCandidate('Distribuidora Andina', candidates);
  assert.ok(byLegalVariant);
  assert.equal(byLegalVariant?.uid, 'custom-1');

  const byCuit = findExactSupplierCandidate('Otro Nombre', candidates, '30709876543');
  assert.ok(byCuit);
  assert.equal(byCuit?.uid, 'custom-1');

  const likely = findLikelyDuplicateSupplier('Andina', candidates);
  assert.ok(likely);
  assert.equal(likely?.uid, 'custom-1');
});

test('searchSupplierCandidates ranks exact and CUIT matches at top', () => {
  const candidates = buildDeduplicatedSupplierCandidates([
    {
      uid: 'custom-1',
      source: 'custom',
      category: 'proveedor',
      name: 'EDEMSA',
      cuitOrDni: '30-69700001-2',
      subCategory: 'Servicios / Alquiler',
    },
    {
      uid: 'custom-2',
      source: 'custom',
      category: 'proveedor',
      name: 'Ecogas',
      cuitOrDni: '30-65786522-9',
      subCategory: 'Servicios / Alquiler',
    },
  ]);

  const byName = searchSupplierCandidates('edem', candidates);
  assert.equal(byName[0].supplierName, 'EDEMSA');

  const byCuit = searchSupplierCandidates('657865', candidates);
  assert.equal(byCuit[0].supplierName, 'Ecogas');
});

test('buildCanonicalSupplierContactPayload creates clean proveedor CRMContactRecord', () => {
  const payload = buildCanonicalSupplierContactPayload({
    supplierName: '  Textil   Mendoza S.A. ',
    contactName: 'Martín Pérez',
    activity: 'Indumentaria / Textil',
    cuit: '30-71555666-8',
    phone: '2615550000',
    email: 'ventas@textilmendoza.com',
    branch: 'Todas',
    actorName: 'Joaquín',
    nowIso: '2026-12-18T12:00:00.000Z',
  });

  assert.equal(payload.category, 'proveedor');
  assert.equal(payload.name, 'Textil Mendoza S.A.');
  assert.equal(payload.companyOrOrg, 'Textil Mendoza S.A.');
  assert.equal(payload.subCategory, 'Indumentaria / Textil');
  assert.equal(payload.cuitOrDni, '30-71555666-8');
  assert.equal(payload.notes, 'Contacto: Martín Pérez');
  assert.equal(payload.createdBy, 'Joaquín');
});
