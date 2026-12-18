import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDragonfishReport } from './salesHelpers';

test('parseDragonfishReport: dateless continuation/devolucion rows inherit lastValidDateIso instead of fallbackDateIso (today)', () => {
  const matrix: unknown[][] = [
    ['Base de Datos', 'Pampero Ciudad de Mendoza'],
    ['Fecha', 'Comprobante', 'Cliente', 'Hora', 'Vendedor'],
    ['09/05/2025', 'FCV B 0001-00000574', 'Consumidor Final', '17:32', 'Dana Fernandez'],
    ['Código', 'Descripción', 'Cant.', 'Precio'],
    ['711517000', 'MUSCULOSA EMMA', 1, 35700],
    ['Valores / Pagos'],
    ['EFECTIVO', '', '', 35700],
    // Subsequent dateless Seña / Devolución invoice block in the same historical 2025 export
    ['', 'FCV B 0001-00001433', 'Consumidor Final', '', ''],
    ['DEV', 'DEVOLUCIÓN / SALDO A FAVOR', 1, 0],
    ['EFECTIVO', '', '', 0],
  ];

  const result = parseDragonfishReport(matrix, {
    batchId: 'test-batch-2025',
    local: 'Pampero Ciudad de Mendoza',
    vendedor: 'General',
    fallbackDateIso: '2026-12-18',
  });

  assert.equal(result.invoices.length, 2);
  assert.equal(result.invoices[0].dateIso, '2025-05-09');
  assert.equal(
    result.invoices[1].dateIso,
    '2025-05-09',
    'Dateless historical invoice must inherit lastValidDateIso (2025-05-09), never fallbackDateIso (2026-12-18)'
  );
  assert.ok(result.invoices.every((f) => f.dateIso !== '2026-12-18'));
});

test('parseDragonfishReport: receipt number referenced inside payment block does not open a phantom dateless invoice', () => {
  const matrix: unknown[][] = [
    ['Fecha', 'Comprobante', 'Cliente'],
    ['15/11/2025', 'FCV B 0001-00001321', 'Consumidor Final'],
    ['Código', 'Descripción', 'Cant.', 'Precio'],
    ['CAMP TRUCKER', 'CAMPERA TRUCKER TERMICA ANORAK', 1, 63600],
    ['Valor', '', '', 'Recibido'],
    ['SEÑA APLICADA', '', '', 'FCV B 0001-00001200', 63600],
  ];

  const result = parseDragonfishReport(matrix, {
    batchId: 'test-batch-sena',
    local: 'Pampero Ciudad de Mendoza',
    vendedor: 'General',
    fallbackDateIso: '2026-12-18',
  });

  assert.equal(result.invoices.length, 1);
  assert.equal(result.invoices[0].comprobante, 'FCV B 0001-00001321');
  assert.equal(result.invoices[0].dateIso, '2025-11-15');
});
