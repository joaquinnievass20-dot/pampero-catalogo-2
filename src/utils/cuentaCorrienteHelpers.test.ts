import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRMOrder,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../types';
import {
  getVoidedComprobanteSet,
  isVoidedHistoryRecord,
  planVoidCuentaCorrienteInvoice,
} from './cuentaCorrienteHelpers';

const makeRow = (id: string, batchId: string, factura: string, total: number): SalesGeneralRow => ({
  id,
  batchId,
  dateIso: '2026-12-10',
  fecha: '10/12/2026',
  local: 'Pampero Maipú',
  vendedor: 'General',
  factura,
  tipoCliente: 'Empresa',
  cliente: 'BODEGA TEST SA',
  codigo: '111',
  detalle: 'BOMBACHA DE CAMPO',
  cantidad: 2,
  precioUnitario: total / 2,
  efectivo: 0,
  debito: 0,
  credito: 0,
  mercadoPago: 0,
  modo: 0,
  cuentaCorriente: total,
  cheque: 0,
  tipoEmpresa: 'EMPRESA NUEVA',
  fechaPago: '-',
  mesAnioPago: '-',
  hora: '10:00',
  horaGraf: '10',
  mesAnio: 'diciembre 2026',
  dia: '4-Jueves',
  total,
});

test('planVoidCuentaCorrienteInvoice removes matching Base_General rows, deletes empty batches, keeps sibling rows, and updates linked CRM order', () => {
  const ccRow: SalesCuentaCorrienteRecord = {
    id: 'cc-1',
    cuit: '30-71111111-9',
    cliente: 'BODEGA TEST SA',
    fechaFactura: '10/12/2026',
    fechaFacturaIso: '2026-12-10',
    comprobante: 'FCV A 0001-00001234',
    origen: 'Empresa',
    montoDeuda: 150000,
    linkedCrmOrderId: 'crm-1',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
  };

  const batches: SalesBatchRecord[] = [
    {
      id: 'batch-mixed',
      source: 'empresas',
      branch: 'Pampero Maipú',
      dateIso: '2026-12-10',
      rows: [
        makeRow('r1', 'batch-mixed', 'FCV A 0001-00001234', 100000),
        makeRow('r2', 'batch-mixed', 'FCV A 0001-00009999', 80000),
      ],
      createdBy: 'Lucas',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'batch-only-voided',
      source: 'empresas',
      branch: 'Pampero Maipú',
      dateIso: '2026-12-10',
      rows: [makeRow('r3', 'batch-only-voided', 'fcv a 0001-00001234', 50000)],
      createdBy: 'Lucas',
      createdAt: '2026-12-10T11:00:00.000Z',
      updatedAt: '2026-12-10T11:00:00.000Z',
    },
  ];

  const crmOrders: CRMOrder[] = [
    {
      id: 'crm-1',
      orderNumber: 'P-1',
      clientName: 'BODEGA TEST SA',
      date: '2026-12-10',
      status: 'facturado',
      branch: 'Pampero Maipú',
      totalInvoiced: 200000,
      linkedSalesInvoices: [
        { comprobante: 'FCV A 0001-00001234', montoTotal: 150000, montoPagado: 0, fecha: '10/12/2026' },
        { comprobante: 'FCV A 0001-00009999', montoTotal: 50000, montoPagado: 50000, fecha: '10/12/2026' },
      ],
      items: [],
    } as unknown as CRMOrder,
  ];

  const plan = planVoidCuentaCorrienteInvoice({
    ccRow,
    batches,
    crmOrders,
    actorName: 'Joaquín Nievas',
    reason: 'Rechazada por el cliente',
    now: new Date('2026-12-11T15:00:00.000Z'),
  });

  assert.equal(plan.removedBaseGeneralRows, 2);
  assert.equal(plan.batchesToUpdate.length, 1);
  assert.equal(plan.batchesToUpdate[0].id, 'batch-mixed');
  assert.equal(plan.batchesToUpdate[0].rows.length, 1);
  assert.equal(plan.batchesToUpdate[0].rows[0].id, 'r2');

  assert.deepEqual(plan.batchIdsToDelete, ['batch-only-voided']);

  assert.equal(plan.historyRecord.recordType, 'anulada');
  assert.equal(plan.historyRecord.medioPago, 'ANULADA');
  assert.equal(plan.historyRecord.settledBy, 'Joaquín Nievas');
  assert.ok(plan.historyRecord.observaciones?.includes('Rechazada por el cliente'));
  assert.equal(isVoidedHistoryRecord(plan.historyRecord), true);

  assert.equal(plan.updatedCrmOrders.length, 1);
  assert.equal(plan.updatedCrmOrders[0].totalInvoiced, 50000);
  assert.equal(plan.updatedCrmOrders[0].linkedSalesInvoices?.length, 1);
});

test('getVoidedComprobanteSet identifies voided invoices and ignores normal settled payments', () => {
  const history: SalesHistorialCobroRecord[] = [
    {
      id: 'h1',
      cuit: '-',
      cliente: 'A',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-000001',
      origen: 'Empresa',
      monto: 10000,
      fechaPago: '11/12/2026',
      fechaPagoIso: '2026-12-11',
      medioPago: 'TRANSFERENCIA',
      settledAt: '2026-12-11T12:00:00.000Z',
    },
    {
      id: 'h2',
      cuit: '-',
      cliente: 'B',
      fechaFactura: '10/12/2026',
      comprobante: 'fcv a 0001-000002',
      origen: 'Empresa',
      monto: 20000,
      fechaPago: '11/12/2026',
      fechaPagoIso: '2026-12-11',
      medioPago: 'ANULADA',
      recordType: 'anulada',
      settledAt: '2026-12-11T12:00:00.000Z',
    },
  ];

  const set = getVoidedComprobanteSet(history);
  assert.equal(set.has('FCV A 0001-000001'), false);
  assert.equal(set.has('FCV A 0001-000002'), true);
});
