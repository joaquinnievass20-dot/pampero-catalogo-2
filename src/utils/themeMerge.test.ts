import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeRemoteStoreTheme,
  hasThemeChanged,
  resolveEditableColor,
  normalizeCrmLabelToGestion,
} from './themeMerge';
import { ThemeConfig } from '../types';

const BASE_THEME: ThemeConfig = {
  primaryColor: '#18231C',
  secondaryColor: '#2B3B30',
  accentColor: '#FDB813',
  backgroundColor: '#F5F2EC',
  textColor: '#22201D',
  headerBgColor: '#FFFFFF',
  headerTextColor: '#18231C',
  hubBgColor: '#18231C',
  fontFamily: 'Montserrat',
  brandTagline: 'Indumentaria de Trabajo',
  whatsappNumber: '5492615276713',
  instagramHandle: 'pamperogranmendoza',
  emailContact: 'ventas@pamperomaipu.com.ar',
  siteTexts: {
    heroSubtitle: 'Indumentaria Original',
    navHombreText: 'Hombre',
  },
};

test('mergeRemoteStoreTheme preserves dark headerBgColor (#18231C) and light hubBgColor (#FFFFFF)', () => {
  const merged = mergeRemoteStoreTheme(BASE_THEME, {
    headerBgColor: '#18231C',
    headerTextColor: '#F5F2EC',
    hubBgColor: '#FFFFFF',
    hubTextColor: '#18231C',
  });

  assert.equal(merged.headerBgColor, '#18231C');
  assert.equal(merged.headerTextColor, '#F5F2EC');
  assert.equal(merged.hubBgColor, '#FFFFFF');
  assert.equal(merged.hubTextColor, '#18231C');
});

test('mergeRemoteStoreTheme merges top-level remoteSiteTexts into both siteTexts and screenTexts', () => {
  const merged = mergeRemoteStoreTheme(
    BASE_THEME,
    { accentColor: '#E63946' },
    { navHombreText: 'Tienda Hombre', productDetailGuaranteeText: 'Garantía Oficial Pampero' }
  );

  assert.equal(merged.accentColor, '#E63946');
  assert.equal(merged.siteTexts?.heroSubtitle, 'Indumentaria Original');
  assert.equal(merged.siteTexts?.navHombreText, 'Tienda Hombre');
  assert.equal(merged.siteTexts?.productDetailGuaranteeText, 'Garantía Oficial Pampero');
  assert.equal(merged.screenTexts?.navHombreText, 'Tienda Hombre');
  assert.equal(merged.screenTexts?.productDetailGuaranteeText, 'Garantía Oficial Pampero');
});

test('mergeRemoteStoreTheme returns same reference when remote payload is empty', () => {
  const merged = mergeRemoteStoreTheme(BASE_THEME, null, null);
  assert.equal(merged, BASE_THEME);
  assert.equal(hasThemeChanged(BASE_THEME, merged), false);
});

test('resolveEditableColor respects light hex colors without blocking them', () => {
  assert.equal(resolveEditableColor('#FFFFFF', '#18231C'), '#FFFFFF');
  assert.equal(resolveEditableColor('#FAF8F5', '#18231C'), '#FAF8F5');
  assert.equal(resolveEditableColor('', undefined, '#18231C'), '#18231C');
});

test('normalizeCrmLabelToGestion and mergeRemoteStoreTheme sanitize legacy Firestore CRM labels cleanly', () => {
  assert.equal(normalizeCrmLabelToGestion('Gestión / CRM'), 'Gestión');
  assert.equal(normalizeCrmLabelToGestion('Ir a Gestión / CRM'), 'Ir a Gestión');
  assert.equal(normalizeCrmLabelToGestion('CRM Pampero'), 'Gestión Pampero');
  assert.equal(normalizeCrmLabelToGestion('GESTIÓN / CRM'), 'GESTIÓN');

  const merged = mergeRemoteStoreTheme(
    BASE_THEME,
    {
      siteTexts: {
        hubCrmCardText: 'Gestión / CRM',
        hubCrmCardDesc: 'CRM Pampero para seguimiento de clientes',
      },
    },
    {
      hubCrmBtnText: 'Ir a Gestión / CRM',
    }
  );

  assert.equal(merged.siteTexts?.hubCrmCardText, 'Gestión');
  assert.equal(merged.siteTexts?.hubCrmCardDesc, 'Gestión Pampero para seguimiento de clientes');
  assert.equal(merged.siteTexts?.hubCrmBtnText, 'Ir a Gestión');
});

