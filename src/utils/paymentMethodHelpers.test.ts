import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPECTED_PAYMENT_METHOD_OPTIONS,
  evaluatePaymentCommercialImpact,
  formatExpectedPaymentSummary,
  getExpectedPaymentOption,
  mapExpectedPaymentToCrmPaymentMethod,
  normalizeExpectedPaymentMethod,
} from './paymentMethodHelpers';

describe('paymentMethodHelpers', () => {
  it('exposes all 9 expected payment methods and normalizes canonical keys and Spanish aliases', () => {
    assert.equal(EXPECTED_PAYMENT_METHOD_OPTIONS.length, 9);
    assert.equal(normalizeExpectedPaymentMethod(undefined), 'a_definir');
    assert.equal(normalizeExpectedPaymentMethod(''), 'a_definir');
    assert.equal(normalizeExpectedPaymentMethod('efectivo'), 'efectivo');
    assert.equal(normalizeExpectedPaymentMethod('Pago en Efectivo'), 'efectivo');
    assert.equal(normalizeExpectedPaymentMethod('Transferencia bancaria'), 'transferencia');
    assert.equal(normalizeExpectedPaymentMethod('E-cheq al día'), 'cheque_al_dia');
    assert.equal(normalizeExpectedPaymentMethod('Cheque diferido 30/60'), 'cheque_diferido');
    assert.equal(normalizeExpectedPaymentMethod('Tarjeta de Débito'), 'tarjeta_debito');
    assert.equal(normalizeExpectedPaymentMethod('Tarjeta de Crédito 6 cuotas'), 'tarjeta_credito');
    assert.equal(normalizeExpectedPaymentMethod('Cuenta Corriente'), 'cuenta_corriente');
    assert.equal(normalizeExpectedPaymentMethod('Mixto 50/50'), 'mixto');
  });

  it('formats expected payment summaries cleanly with and without notes', () => {
    assert.equal(formatExpectedPaymentSummary('a_definir'), 'A definir');
    assert.equal(formatExpectedPaymentSummary('a_definir', 'Consulta con finanzas'), 'A definir (Consulta con finanzas)');
    assert.equal(formatExpectedPaymentSummary('efectivo'), 'Efectivo');
    assert.equal(
      formatExpectedPaymentSummary('cheque_diferido', '30 y 60 días'),
      'Cheque / E-cheq diferido (30 / 60 / 90 días) · 30 y 60 días'
    );
  });

  it('maps expected payment methods to Gestión payment labels', () => {
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('a_definir'), '');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('efectivo'), 'Efectivo');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('transferencia'), 'Transferencia');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('cheque_al_dia'), 'Cheque al día');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('cheque_diferido'), 'Cheque diferido');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('tarjeta_debito'), 'Tarjeta de Débito');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('tarjeta_credito'), 'Tarjeta de Crédito');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('cuenta_corriente'), 'Cuenta Corriente');
    assert.equal(mapExpectedPaymentToCrmPaymentMethod('mixto'), 'Mixto');
    assert.equal(getExpectedPaymentOption('cheque_diferido').commercialTier, 'financed');
  });

  it('evaluates commercial impact accurately across favorable, neutral, financed, and undefined methods', () => {
    const financedDiscount = evaluatePaymentCommercialImpact({
      method: 'cheque_diferido',
      diffVsScalePct: -4,
      priceMode: 'auto_escala',
    });
    assert.equal(financedDiscount.tier, 'financed');
    assert.equal(financedDiscount.level, 'warning');
    assert.match(financedDiscount.headline, /Alerta comercial/i);

    const financedListaFinal = evaluatePaymentCommercialImpact({
      method: 'tarjeta_credito',
      diffVsScalePct: 5,
      priceMode: 'lista_final',
    });
    assert.equal(financedListaFinal.tier, 'financed');
    assert.equal(financedListaFinal.level, 'ok');

    const cashStandard = evaluatePaymentCommercialImpact({
      method: 'efectivo',
      diffVsScalePct: 0,
      priceMode: 'auto_escala',
    });
    assert.equal(cashStandard.tier, 'favorable');
    assert.equal(cashStandard.level, 'ok');

    const transferStrongDiscount = evaluatePaymentCommercialImpact({
      method: 'transferencia',
      diffVsScalePct: -8,
      priceMode: 'auto_escala',
    });
    assert.equal(transferStrongDiscount.tier, 'favorable');
    assert.equal(transferStrongDiscount.level, 'info');

    const undefinedWithDiscount = evaluatePaymentCommercialImpact({
      method: 'a_definir',
      diffVsScalePct: -3,
      priceMode: 'auto_escala',
    });
    assert.equal(undefinedWithDiscount.level, 'warning');
    assert.match(undefinedWithDiscount.headline, /sin medio de pago/i);
  });
});
