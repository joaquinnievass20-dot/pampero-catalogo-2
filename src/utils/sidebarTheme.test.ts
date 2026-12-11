import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveUnifiedSidebarPalette } from './sidebarTheme';
import { ThemeConfig } from '../types';

test('resolveUnifiedSidebarPalette returns unified dark palette by default and respects custom sidebar colors', () => {
  const def = resolveUnifiedSidebarPalette(undefined);
  assert.equal(def.bg, '#18231C');
  assert.equal(def.isDark, true);
  assert.equal(def.text, '#DCD4C9');
  assert.equal(def.activeBg, '#2B3B30');
  assert.equal(def.accent, '#FDB813');
  assert.equal(def.borderClass, 'border-white/10');

  const customDark = resolveUnifiedSidebarPalette({
    sidebarBgColor: '#0F172A',
    sidebarTextColor: '#E2E8F0',
    sidebarActiveBgColor: '#1E293B',
    sidebarAccentColor: '#38BDF8',
  } as ThemeConfig);
  assert.equal(customDark.bg, '#0F172A');
  assert.equal(customDark.isDark, true);
  assert.equal(customDark.text, '#E2E8F0');
  assert.equal(customDark.activeBg, '#1E293B');
  assert.equal(customDark.accent, '#38BDF8');
});

test('resolveUnifiedSidebarPalette adapts borders and defaults when sidebar background is light', () => {
  const light = resolveUnifiedSidebarPalette({
    sidebarBgColor: '#F5F2EC',
  } as ThemeConfig);
  assert.equal(light.bg, '#F5F2EC');
  assert.equal(light.isDark, false);
  assert.equal(light.text, '#18231C');
  assert.equal(light.activeBg, '#ECE5DC');
  assert.equal(light.borderClass, 'border-black/10');
  assert.equal(light.activeButtonText, '#18231C');
});
