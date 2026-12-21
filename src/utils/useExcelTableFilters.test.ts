import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExcelColumnRegistry } from './useExcelTableFilters';
import { applyColumnFiltersAndSort, getColumnUniqueValues } from './salesBaseTableHelpers';

interface SampleRow {
  fecha: string;
  cliente: string;
  monto: number;
  sucursal: string;
}

const sampleRows: SampleRow[] = [
  { fecha: '15/12/2026', cliente: 'Zeta S.A.', monto: 45000, sucursal: 'Ciudad' },
  { fecha: '03/12/2026', cliente: 'Andina SRL', monto: 120000, sucursal: 'Maipú' },
  { fecha: '20/12/2026', cliente: 'Bodega Norte', monto: 8500, sucursal: 'Ciudad' },
];

test('buildExcelColumnRegistry wires getters, numericKeys, dateKeys, and A-Z/Z-A/numeric/date sorting', () => {
  const reg = buildExcelColumnRegistry<SampleRow>([
    { key: 'fecha', label: 'Fecha', getValue: (r) => r.fecha, isDate: true },
    { key: 'cliente', label: 'Cliente', getValue: (r) => r.cliente },
    { key: 'monto', label: 'Monto', getValue: (r) => String(r.monto), isNumeric: true },
    { key: 'sucursal', label: 'Sucursal', getValue: (r) => r.sucursal },
  ]);

  assert.equal(reg.numericKeys.has('monto'), true);
  assert.equal(reg.dateKeys.has('fecha'), true);
  assert.equal(reg.aligns.monto, 'right');
  assert.equal(reg.aligns.cliente, 'left');

  // A -> Z sorting
  const ascClient = applyColumnFiltersAndSort(
    sampleRows,
    {},
    { key: 'cliente', direction: 'asc' },
    reg.getters,
    { numericKeys: reg.numericKeys, dateKeys: reg.dateKeys }
  );
  assert.deepEqual(
    ascClient.map((r) => r.cliente),
    ['Andina SRL', 'Bodega Norte', 'Zeta S.A.']
  );

  // Z -> A sorting
  const descClient = applyColumnFiltersAndSort(
    sampleRows,
    {},
    { key: 'cliente', direction: 'desc' },
    reg.getters,
    { numericKeys: reg.numericKeys, dateKeys: reg.dateKeys }
  );
  assert.deepEqual(
    descClient.map((r) => r.cliente),
    ['Zeta S.A.', 'Bodega Norte', 'Andina SRL']
  );

  // Numeric sorting (8500 < 45000 < 120000, NOT lexicographic)
  const ascMonto = applyColumnFiltersAndSort(
    sampleRows,
    {},
    { key: 'monto', direction: 'asc' },
    reg.getters,
    { numericKeys: reg.numericKeys, dateKeys: reg.dateKeys }
  );
  assert.deepEqual(
    ascMonto.map((r) => r.monto),
    [8500, 45000, 120000]
  );

  // Date sorting (03/12 < 15/12 < 20/12)
  const ascDate = applyColumnFiltersAndSort(
    sampleRows,
    {},
    { key: 'fecha', direction: 'asc' },
    reg.getters,
    { numericKeys: reg.numericKeys, dateKeys: reg.dateKeys }
  );
  assert.deepEqual(
    ascDate.map((r) => r.fecha),
    ['03/12/2026', '15/12/2026', '20/12/2026']
  );

  // Cross-column AutoFilter unique values
  const filters = { sucursal: new Set(['Ciudad']) };
  const clientOpts = getColumnUniqueValues(sampleRows, 'cliente', filters, reg.getters);
  assert.deepEqual(
    clientOpts.map((o) => o.label),
    ['Bodega Norte', 'Zeta S.A.']
  );
});
