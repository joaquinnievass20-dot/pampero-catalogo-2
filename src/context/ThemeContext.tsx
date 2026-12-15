import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { ThemeConfig } from '../types';
import { INITIAL_THEME } from '../data/initialData';
import { subscribeToFirestoreStoreConfig, saveFirestoreStoreConfig } from '../services/firebase';
import { mergeRemoteStoreTheme, hasThemeChanged } from '../utils/themeMerge';

/**
 * Calculates whether a given CSS color is perceived as dark or light
 * based on the standard luminance formula.
 */
export function isColorDark(color?: string): boolean {
  if (!color) return false;
  const c = color.trim().toLowerCase();
  if (c === 'transparent' || c === 'inherit') return false;
  if (c === 'white' || c === '#fff' || c === '#ffffff') return false;
  if (c === 'black' || c === '#000' || c === '#000000') return true;

  // Hex format (#RGB or #RRGGBB)
  if (c.startsWith('#')) {
    let hex = c.slice(1);
    if (hex.length === 3) {
      hex = hex.split('').map((x) => x + x).join('');
    }
    if (hex.length === 6) {
      const r = parseInt(hex.substring(0, 2), 16);
      const g = parseInt(hex.substring(2, 4), 16);
      const b = parseInt(hex.substring(4, 6), 16);
      const brightness = (r * 299 + g * 587 + b * 114) / 1000;
      return brightness < 155;
    }
  }

  // RGB or RGBA format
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
 * Applies theme properties directly to CSS variables and document head
 * for instant, 0-latency styling across the entire platform.
 */
export function applyThemeToDocument(theme: ThemeConfig) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // 1. Tipografía y Google Fonts
  const selectedFont = theme.fontFamily || 'Montserrat';
  document.body.style.fontFamily = `'${selectedFont}', sans-serif`;
  root.style.fontFamily = `'${selectedFont}', sans-serif`;
  root.style.setProperty('--font-family', `'${selectedFont}', sans-serif`);
  root.style.setProperty('--font-display', `'${selectedFont}', sans-serif`);

  const fontLinkId = 'pampero-dynamic-font';
  let linkEl = document.getElementById(fontLinkId) as HTMLLinkElement | null;
  if (!linkEl) {
    linkEl = document.createElement('link');
    linkEl.id = fontLinkId;
    linkEl.rel = 'stylesheet';
    document.head.appendChild(linkEl);
  }
  const fontQuery = encodeURIComponent(selectedFont).replace(/%20/g, '+');
  const targetHref = `https://fonts.googleapis.com/css2?family=${fontQuery}:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700&display=swap`;
  if (linkEl.href !== targetHref) {
    linkEl.href = targetHref;
  }

  // 2. Colores y variables de marca quirúrgicamente aisladas por sección
  const buttonBg = theme.buttonBgColor || theme.primaryColor || '#18231C';
  const buttonText = theme.buttonTextColor || (isColorDark(buttonBg) ? '#FFFFFF' : '#18231C');
  const accent = theme.accentColor || '#FDB813';
  const bg = theme.backgroundColor || '#F5F2EC';
  const text = theme.catalogTextColor || theme.textColor || '#22201D';
  const catalogTitle = theme.catalogTitleColor || theme.textColor || '#18231C';

  // Variables aisladas exclusivas del Navbar (NO afectan botones generales)
  const headerBg = theme.headerBgColor || '#FFFFFF';
  const darkNav = isColorDark(headerBg);
  const headerText = theme.headerTextColor || (darkNav ? '#F5F2EC' : '#18231C');
  const headerAccent = theme.headerAccentColor || theme.accentColor || '#FDB813';
  const headerBorder = theme.headerBorderColor || (darkNav ? 'rgba(255, 255, 255, 0.15)' : '#DCD4C9');

  // Variables aisladas exclusivas del Hub de Trabajo (Admin / Empleados)
  const hubBg = theme.hubBgColor || theme.panelBgColor || theme.primaryColor || '#18231C';
  const darkHub = isColorDark(hubBg);
  const hubText = theme.hubTextColor || theme.panelTextColor || (darkHub ? '#F5F2EC' : '#18231C');
  const hubAccent = theme.hubAccentColor || theme.panelAccentColor || accent;

  const cardBg = theme.cardBgColor || theme.panelBgColor || '#FAF8F5';
  const cardBorder = theme.cardBorderColor || '#DCD4C9';

  root.style.setProperty('--background', bg);
  root.style.setProperty('--foreground', text);
  root.style.setProperty('--primary', buttonBg);
  root.style.setProperty('--primary-foreground', buttonText);
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-foreground', isColorDark(accent) ? '#FFFFFF' : '#18231C');
  root.style.setProperty('--btn-bg', buttonBg);
  root.style.setProperty('--btn-text', buttonText);
  root.style.setProperty('--card', cardBg);
  root.style.setProperty('--border', cardBorder);

  // Variables exclusivas de Navbar
  root.style.setProperty('--header-bg', headerBg);
  root.style.setProperty('--header-text', headerText);
  root.style.setProperty('--header-accent', headerAccent);
  root.style.setProperty('--header-border', headerBorder);

  // Variables exclusivas de Hub
  root.style.setProperty('--hub-bg', hubBg);
  root.style.setProperty('--hub-text', hubText);
  root.style.setProperty('--hub-accent', hubAccent);

  root.style.setProperty('--catalog-title', catalogTitle);
  root.style.setProperty('--catalog-text', text);
  root.style.setProperty('--card-text', theme.cardTextColor || text);
  root.style.setProperty('--card-price', theme.catalogCardPriceColor || theme.cardPriceColor || catalogTitle);
  root.style.setProperty('--secondary-text', theme.secondaryTextColor || '#6F6860');
  if (theme.cardButtonBg) root.style.setProperty('--card-btn-bg', theme.cardButtonBg);
  if (theme.cardButtonText) root.style.setProperty('--card-btn-text', theme.cardButtonText);

  // Section variables
  if (theme.announcementBgColor) root.style.setProperty('--announcement-bg', theme.announcementBgColor);
  if (theme.announcementTextColor) root.style.setProperty('--announcement-text', theme.announcementTextColor);
  if (theme.hubBorderColor) root.style.setProperty('--hub-border', theme.hubBorderColor);
  if (theme.heroBgColor) root.style.setProperty('--hero-bg', theme.heroBgColor);
  if (theme.heroTextColor) root.style.setProperty('--hero-text', theme.heroTextColor);
  if (theme.quoteDrawerBgColor) root.style.setProperty('--quote-drawer-bg', theme.quoteDrawerBgColor);
  if (theme.quoteDrawerTextColor) root.style.setProperty('--quote-drawer-text', theme.quoteDrawerTextColor);
  if (theme.loginModalBgColor) root.style.setProperty('--login-modal-bg', theme.loginModalBgColor);
  if (theme.loginModalTextColor) root.style.setProperty('--login-modal-text', theme.loginModalTextColor);
  if (theme.crmHeaderBgColor) root.style.setProperty('--crm-header-bg', theme.crmHeaderBgColor);
  if (theme.crmHeaderTextColor) root.style.setProperty('--crm-header-text', theme.crmHeaderTextColor);
  if (theme.footerBgColor) root.style.setProperty('--footer-bg', theme.footerBgColor);
  if (theme.footerTextColor) root.style.setProperty('--footer-text', theme.footerTextColor);
  if (theme.footerBorderColor) root.style.setProperty('--footer-border', theme.footerBorderColor);

  if (theme.seasonBadgeBg) root.style.setProperty('--season-badge-bg', theme.seasonBadgeBg);
  if (theme.seasonBadgeText) root.style.setProperty('--season-badge-text', theme.seasonBadgeText);
  if (theme.discountBadgeBg) root.style.setProperty('--discount-badge-bg', theme.discountBadgeBg);
  if (theme.discountBadgeText) root.style.setProperty('--discount-badge-text', theme.discountBadgeText);
}

export interface ThemeContextType {
  theme: ThemeConfig;
  updateTheme: (newTheme: Partial<ThemeConfig> | ThemeConfig, persistRemote?: boolean) => void;
  resetToOfficial: () => void;
  isDarkHeader: boolean;
  isDarkNav: (bgColor?: string) => boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export interface ThemeProviderProps {
  children: ReactNode;
  initialTheme?: ThemeConfig;
  onThemeChanged?: (theme: ThemeConfig) => void;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  children,
  initialTheme,
  onThemeChanged,
}) => {
  const [theme, setTheme] = useState<ThemeConfig>(() => {
    if (initialTheme) return initialTheme;
    try {
      const saved = localStorage.getItem('pampero_theme_config') || localStorage.getItem('pampero_catalog_theme');
      if (saved) {
        const parsed = JSON.parse(saved);
        return mergeRemoteStoreTheme(INITIAL_THEME, parsed, parsed?.siteTexts || parsed?.screenTexts);
      }
    } catch {}
    return INITIAL_THEME;
  });

  const debounceTimerRef = useRef<any>(null);

  // Apply to document on mount and whenever theme changes
  useEffect(() => {
    applyThemeToDocument(theme);
    if (onThemeChanged) {
      onThemeChanged(theme);
    }
  }, [theme, onThemeChanged]);

  // Real-time Firestore configuration listener for theme changes across devices
  useEffect(() => {
    const unsub = subscribeToFirestoreStoreConfig((remoteConfig) => {
      if (remoteConfig && (remoteConfig.theme || remoteConfig.siteTexts)) {
        setTheme((prev) => {
          const merged = mergeRemoteStoreTheme(prev, remoteConfig.theme, remoteConfig.siteTexts);
          // Guard: prevent re-render loop if theme is identical
          if (!hasThemeChanged(prev, merged)) {
            return prev;
          }
          applyThemeToDocument(merged);
          try {
            localStorage.setItem('pampero_theme_config', JSON.stringify(merged));
            localStorage.setItem('pampero_catalog_theme', JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }
    });

    return () => unsub();
  }, []);

  const updateTheme = (newThemeOrPartial: Partial<ThemeConfig> | ThemeConfig, persistRemote: boolean = true) => {
    setTheme((prev) => {
      const merged: ThemeConfig = { ...prev, ...newThemeOrPartial };

      // 1. Immediately apply to DOM / CSS variables for instant 60fps update
      applyThemeToDocument(merged);

      // 2. Immediately save to localStorage
      try {
        localStorage.setItem('pampero_theme_config', JSON.stringify(merged));
        localStorage.setItem('pampero_catalog_theme', JSON.stringify(merged));
        if (merged.customLogoUrl) {
          localStorage.setItem('pampero_custom_logo', merged.customLogoUrl);
        }
        if (merged.logoHeight) {
          localStorage.setItem('pampero_logo_height', merged.logoHeight.toString());
        }
      } catch {}

      // 3. Debounce save to Firestore to prevent infinite loops and saturation
      if (persistRemote) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
          saveFirestoreStoreConfig({ theme: merged });
        }, 500);
      }

      return merged;
    });
  };

  const resetToOfficial = () => {
    updateTheme(INITIAL_THEME, true);
  };

  const isDarkHeader = isColorDark(theme.headerBgColor || '#FFFFFF');

  return (
    <ThemeContext.Provider
      value={{
        theme,
        updateTheme,
        resetToOfficial,
        isDarkHeader,
        isDarkNav: (bgColor?: string) => isColorDark(bgColor || theme.headerBgColor || '#FFFFFF'),
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    // Graceful fallback if called outside ThemeProvider
    return {
      theme: INITIAL_THEME,
      updateTheme: () => {},
      resetToOfficial: () => {},
      isDarkHeader: false,
      isDarkNav: () => false,
    };
  }
  return context;
};
