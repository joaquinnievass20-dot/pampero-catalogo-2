import { ThemeConfig } from '../types';

export interface UnifiedSidebarPalette {
  bg: string;
  isDark: boolean;
  text: string;
  activeBg: string;
  accent: string;
  mutedText: string;
  borderClass: string;
  subtleBgClass: string;
  hoverBgClass: string;
  activeButtonText: string;
}

function isHexOrRgbDark(color?: string): boolean {
  if (!color) return false;
  const c = color.trim().toLowerCase();
  if (c === 'transparent' || c === 'inherit') return false;
  if (c === 'white' || c === '#fff' || c === '#ffffff') return false;
  if (c === 'black' || c === '#000' || c === '#000000') return true;

  if (c.startsWith('#')) {
    let hex = c.slice(1);
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((x) => x + x)
        .join('');
    }
    if (hex.length === 6) {
      const r = parseInt(hex.substring(0, 2), 16);
      const g = parseInt(hex.substring(2, 4), 16);
      const b = parseInt(hex.substring(4, 6), 16);
      const brightness = (r * 299 + g * 587 + b * 114) / 1000;
      return brightness < 155;
    }
  }

  const rgbMatch = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10);
    const g = parseInt(rgbMatch[2], 10);
    const b = parseInt(rgbMatch[3], 10);
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness < 155;
  }

  return false;
}

/**
 * Fuente única de verdad para la paleta de la Barra Lateral Interna en TODOS
 * los módulos del sistema (Panel de Control, Gestión/CRM, Ventas, Precios,
 * Costos, RRHH, Contactos y Centro de Tableros).
 */
export function resolveUnifiedSidebarPalette(theme?: ThemeConfig): UnifiedSidebarPalette {
  const bg = theme?.sidebarBgColor || theme?.primaryColor || '#18231C';
  const isDark = isHexOrRgbDark(bg);
  const text = theme?.sidebarTextColor || (isDark ? '#DCD4C9' : '#18231C');
  const activeBg = theme?.sidebarActiveBgColor || (isDark ? '#2B3B30' : '#ECE5DC');
  const accent = theme?.sidebarAccentColor || theme?.accentColor || '#FDB813';
  const mutedText = isDark ? '#A69E94' : '#6F6860';
  const borderClass = isDark ? 'border-white/10' : 'border-black/10';
  const subtleBgClass = isDark ? 'bg-white/5' : 'bg-black/5';
  const hoverBgClass = isDark ? 'hover:bg-white/10' : 'hover:bg-black/5';
  const activeButtonText = isDark ? '#FAF8F5' : '#18231C';

  return {
    bg,
    isDark,
    text,
    activeBg,
    accent,
    mutedText,
    borderClass,
    subtleBgClass,
    hoverBgClass,
    activeButtonText,
  };
}
