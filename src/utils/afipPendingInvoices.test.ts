import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAfipComprobante,
  formatAfipCuit,
  mergeAfipPendingInvoices,
  normalizeAfipComprobanteKey,
  parseAfipComprobantesText,
  parseArgentineNumber,
} from './afipPendingInvoices';

const SAMPLE_ARCA_TSV = `Mis Comprobantes Emitidos - CUIT 30719398355
Fecha\tTipo\tPunto de Venta\tNúmero Desde\tNúmero Hasta\tCód. Autorización\tTipo Doc. Receptor\tNro. Doc. Receptor\tDenominación Receptor\tTipo Cambio\tMoneda\tNeto Grav. IVA 0%\tIVA 2,5%\tNeto Grav. IVA 2,5%\tIVA 5%\tNeto Grav. IVA 5%\tIVA 10,5%\tNeto Grav. IVA 10,5%\tIVA 21%\tNeto Grav. IVA 21%\tIVA 27%\tNeto Grav. IVA 27%\tNeto Gravado Total\tNeto No Gravado\tOp. Exentas\tOtros Tributos\tTotal IVA\tImp. Total
01/12/2026\t1 - Factura A\t1\t132\t132\t86485483846187\tCUIT\t30718643828\tTECNOLOGIA APLICADA AL RIEGO S. A. S.\t1\t$\t\t\t\t\t\t\t\t67729,91\t322523,38\t\t\t322523,38\t0\t0\t0\t67729,91\t390253,28
01/12/2026\t1 - Factura A\t2\t17\t17\t86485462203553\tCUIT\t30708321652\tMERCOSUR NONWOVENS S.A.\t1\t$\t\t\t\t\t\t\t\t552757,81\t2632180,05\t\t\t2632180,05\t0\t0\t0\t552757,81\t3184937,84
15/12/2026\t3 - Nota de Crédito A\t1\t11\t11\t86508029284674\tCUIT\t30699542454\tEMPRESA DISTRIBUIDORA DE ELECTRICIDAD DE MENDOZA SOCIEDAD ANONIMA\t1\t$\t\t\t\t\t\t\t\t1618,58\t7707,52\t\t\t7707,52\t0\t0\t0\t1618,58\t9326,12`;

test('parseArgentineNumber parses Argentine comma decimals, thousand dots, and currency symbols', () => {
  assert.equal(parseArgentineNumber('322523,38'), 322523.38);
  assert.equal(parseArgentineNumber('67729,91'), 67729.91);
  assert.equal(parseArgentineNumber('$ 1.234.567,89'), 1234567.89);
  assert.equal(parseArgentineNumber(390253.28), 390253.28);
  assert.equal(parseArgentineNumber(''), 0);
});

test('formatAfipCuit and normalizeAfipComprobanteKey normalize Pampero invoice formats cleanly', () => {
  assert.deepEqual(formatAfipCuit('30718643828'), {
    cuitRaw: '30718643828',
    cuitFormatted: '30-71864382-8',
  });
  assert.equal(formatAfipComprobante('FA', 1, 132), 'FA 00001-00000132');
  assert.equal(
    normalizeAfipComprobanteKey('FA 00001-00000132'),
    normalizeAfipComprobanteKey('FA 1-132')
  );
  assert.equal(
    normalizeAfipComprobanteKey('NCA 00001-00000011'),
    'NCA|1|11'
  );
});

test('parseAfipComprobantesText parses real AFIP/ARCA TSV including title row, Factura A, and Nota de Crédito A', () => {
  const res = parseAfipComprobantesText(SAMPLE_ARCA_TSV, 'Joaquín', '2026-12-20T10:00:00.000Z');
  assert.equal(res.headerDetected, true);
  assert.equal(res.skippedRows, 0);
  assert.equal(res.invoices.length, 3);

  const riego = res.invoices.find((i) => i.comprobante === 'FA 00001-00000132');
  assert.ok(riego);
  assert.equal(riego.fechaIso, '2026-12-01');
  assert.equal(riego.fechaDisplay, '01/12/2026');
  assert.equal(riego.cuitFormatted, '30-71864382-8');
  assert.equal(riego.razonSocial, 'TECNOLOGIA APLICADA AL RIEGO S. A. S.');
  assert.equal(riego.netoGravadoTotal, 322523.38);
  assert.equal(riego.totalIva, 67729.91);
  assert.equal(riego.impTotal, 390253.28);
  assert.equal(riego.suggestedCondicionIva, '21%');
  assert.equal(riego.isCreditNote, false);

  const nc = res.invoices.find((i) => i.comprobante === 'NCA 00001-00000011');
  assert.ok(nc);
  assert.equal(nc.isCreditNote, true);
  assert.equal(nc.fechaIso, '2026-12-15');
  assert.equal(nc.impTotal, 9326.12);
});

test('mergeAfipPendingInvoices auto-marks already loaded Base_General invoices and preserves prior statuses on re-upload', () => {
  const parsed = parseAfipComprobantesText(SAMPLE_ARCA_TSV, 'Joaquín');
  const loadedKeys = new Set([normalizeAfipComprobanteKey('FA 00001-00000132')]);

  const first = mergeAfipPendingInvoices([], parsed.invoices, loadedKeys);
  assert.equal(first.addedPendingCount, 2);
  assert.equal(first.autoMarkedLoadedCount, 1);
  assert.equal(
    first.merged.find((i) => i.comprobante === 'FA 00001-00000132')?.status,
    'cargada'
  );
  assert.equal(
    first.merged.find((i) => i.comprobante === 'FA 00002-00000017')?.status,
    'pendiente'
  );

  // Marcar la NC como descartada y volver a subir el mismo Excel: no debe duplicar ni reabrirla
  const withDiscarded = first.merged.map((inv) =>
    inv.comprobante === 'NCA 00001-00000011' ? { ...inv, status: 'descartada' as const } : inv
  );
  const second = mergeAfipPendingInvoices(withDiscarded, parsed.invoices, loadedKeys);
  assert.equal(second.addedPendingCount, 0);
  assert.equal(second.duplicateSkippedCount, 3);
  assert.equal(
    second.merged.find((i) => i.comprobante === 'NCA 00001-00000011')?.status,
    'descartada'
  );
});

const SAMPLE_ARCA_RECIBIDOS_TSV = `Mis Comprobantes Recibidos - CUIT 30719398355
Fecha\tTipo\tPunto de Venta\tNúmero Desde\tNúmero Hasta\tCód. Autorización\tTipo Doc. Emisor\tNro. Doc. Emisor\tDenominación Emisor\tTipo Cambio\tMoneda\tNeto Gravado\tNeto No Gravado\tOp. Exentas\tOtros Tributos\tIVA\tImp. Total
05/12/2026\t1 - Factura A\t12\t450\t450\t86512345678901\tCUIT\t30500012345\tPAMPERO USO INTENSIVO S.A.\t1\t$\t1000000,00\t0\t0\t0\t210000,00\t1210000,00
06/12/2026\t1 - Factura A\t12\t450\t450\t86512345678902\tCUIT\t30711112223\tEXPRESO MENDOZA S.R.L.\t1\t$\t50000,00\t0\t0\t0\t10500,00\t60500,00
07/12/2026\t3 - Nota de Crédito A\t12\t18\t18\t86512345678903\tCUIT\t30500012345\tPAMPERO USO INTENSIVO S.A.\t1\t$\t100000,00\t0\t0\t0\t21000,00\t121000,00`;

test('parseAfipComprobantesText parses Mis Comprobantes Recibidos (Proveedores) and keeps same invoice number from two different suppliers distinct', async () => {
  const {
    buildSupplierAfipMatchKey,
    formatAfipInvoiceNumberOnly,
    mapAfipTipoToExpenseInvoiceType,
    removeLoadedAfipInvoiceFromPending,
  } = await import('./afipPendingInvoices');

  const res = parseAfipComprobantesText(SAMPLE_ARCA_RECIBIDOS_TSV, 'Joaquín', '2026-12-20T10:00:00.000Z', 'recibidos');
  assert.equal(res.headerDetected, true);
  assert.equal(res.detectedMode, 'recibidos');
  // Both suppliers emitted PV 12 Nro 450 -> must stay as 2 separate records!
  assert.equal(res.invoices.length, 3);

  const pamperoInv = res.invoices.find((i) => i.cuitRaw === '30500012345' && !i.isCreditNote);
  const expresoInv = res.invoices.find((i) => i.cuitRaw === '30711112223');
  const ncInv = res.invoices.find((i) => i.isCreditNote);
  assert.ok(pamperoInv && expresoInv && ncInv);
  assert.notEqual(pamperoInv.id, expresoInv.id);
  assert.equal(formatAfipInvoiceNumberOnly(pamperoInv.puntoVenta, pamperoInv.numeroDesde), '00012-00000450');
  assert.equal(mapAfipTipoToExpenseInvoiceType(pamperoInv.tipoComprobanteRaw, pamperoInv.tipoCodigo), 'Factura A');
  assert.equal(mapAfipTipoToExpenseInvoiceType(ncInv.tipoComprobanteRaw, ncInv.tipoCodigo), 'Nota de Crédito');

  // Removing Pampero's 00012-00000450 must NOT remove Expreso's 00012-00000450!
  const afterLoadPampero = removeLoadedAfipInvoiceFromPending(res.invoices, {
    comprobanteOrNumber: '00012-00000450',
    cuit: '30-50001234-5',
    mode: 'recibidos',
  });
  assert.equal(afterLoadPampero.removedCount, 1);
  assert.equal(afterLoadPampero.remaining.length, 2);
  assert.ok(afterLoadPampero.remaining.some((i) => i.id === expresoInv.id));
  assert.ok(!afterLoadPampero.remaining.some((i) => i.id === pamperoInv.id));

  // Re-uploading the same Excel with Pampero already in loadedKeys marks Pampero as cargada and leaves Expreso pending
  const loadedSupplierKeys = new Set([
    buildSupplierAfipMatchKey({ cuit: '30-50001234-5', comprobanteOrNumber: '00012-00000450' }),
  ]);
  const merged = mergeAfipPendingInvoices([], res.invoices, loadedSupplierKeys, 'recibidos');
  assert.equal(merged.autoMarkedLoadedCount, 1);
  assert.equal(merged.addedPendingCount, 2);

  // Emitidos removal by comprobante works cleanly too
  const emitidos = parseAfipComprobantesText(SAMPLE_ARCA_TSV, 'Joaquín');
  const afterEmitido = removeLoadedAfipInvoiceFromPending(emitidos.invoices, {
    comprobanteOrNumber: 'FA 1-132',
    mode: 'emitidos',
  });
  assert.equal(afterEmitido.removedCount, 1);
  assert.equal(afterEmitido.remaining.length, 2);
});

