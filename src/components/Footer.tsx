import React from 'react';
import { BranchLocation, ThemeConfig, NavCustomButton } from '../types';
import { PamperoLogo } from './PamperoLogo';
import { 
  Phone, 
  MapPin, 
  Instagram, 
  MessageCircle, 
  ShieldCheck,
  Building2,
  Clock,
  ArrowRight
} from 'lucide-react';

interface FooterProps {
  theme: ThemeConfig;
  branches: BranchLocation[];
  onOpenAdmin: () => void;
  onOpenCRM?: () => void;
  onOpenUniformSimulator?: () => void;
  onOpenSizingPortal?: () => void;
  onSelectCategory: (cat: string) => void;
  onOpenLookbook?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  theme,
  branches,
  onOpenAdmin,
  onOpenCRM,
  onOpenUniformSimulator,
  onOpenSizingPortal,
  onSelectCategory,
  onOpenLookbook,
}) => {
  const accent = theme.accentColor || '#FDB813';
  const iconColor = theme.iconColor || accent;

  const footerBg = theme.footerBgColor || theme.primaryColor || '#18231C';
  const footerText = theme.footerTextColor || '#F5F2EC';
  const footerSecondaryText = theme.footerSecondaryTextColor || '#A3998F';
  const footerBorder = theme.footerBorderColor || 'rgba(255, 255, 255, 0.1)';
  const footerAccent = theme.footerAccentColor || accent;
  const footerBtnBg = theme.footerButtonBg || footerAccent;
  const footerBtnHoverBg = theme.footerButtonHoverBg || footerBtnBg;
  const footerBtnTextColor = theme.footerButtonTextColor || '#FFFFFF';
  const footerSecBtnBg = theme.footerSecondaryButtonBg || 'rgba(255, 255, 255, 0.1)';
  const footerSecBtnText = theme.footerSecondaryButtonText || '#FFFFFF';
  const visibleCustomFooterBtns = (theme.customFooterButtons || []).filter((b) => b.visible !== false);

  const handleCustomFooterClick = (btn: NavCustomButton) => {
    switch (btn.actionType) {
      case 'catalog':
        onSelectCategory('Hombre');
        break;
      case 'category':
        onSelectCategory(btn.actionValue || 'Hombre');
        break;
      case 'lookbook':
        if (onOpenLookbook) onOpenLookbook();
        break;
      case 'simulator':
        if (onOpenUniformSimulator) onOpenUniformSimulator();
        break;
      case 'sizing':
        if (onOpenSizingPortal) onOpenSizingPortal();
        break;
      case 'whatsapp': {
        const msg = btn.actionValue || 'Hola Pampero Gran Mendoza! Quisiera realizar una consulta.';
        window.open(`https://wa.me/${(theme.whatsappNumber || '5492615276713').replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`, '_blank');
        break;
      }
      case 'url':
        if (btn.actionValue) {
          if (btn.actionValue.startsWith('http')) {
            window.open(btn.actionValue, '_blank');
          } else {
            window.location.href = btn.actionValue;
          }
        }
        break;
      case 'auth':
        onOpenAdmin();
        break;
      default:
        break;
    }
  };

  return (
    <footer 
      id="pampero-footer" 
      className="pt-14 pb-10 border-t transition-colors"
      style={{ 
        backgroundColor: footerBg,
        color: footerText,
        borderColor: footerBorder
      }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
          
          {/* Col 1: Brand & PamperoLogo */}
          <div className="space-y-4">
            <div className="inline-flex items-center gap-3 select-none">
              <PamperoLogo 
                customUrl={theme.customLogoUrl || theme.logoUrl} 
                variant="light" 
                onDarkBackground={true}
                imageClassName="brightness-0 invert filter"
                size="lg" 
                height={theme.logoHeight || 52} 
              />
            </div>

            <p style={{ color: footerSecondaryText }} className="text-xs leading-relaxed max-w-sm">
              {theme.siteTexts?.footerAbout || 'Catálogo digital de exhibición. Precios e imágenes sujetos a actualización. Distribución oficial en Gran Mendoza.'}
            </p>

            <div className="pt-2 flex flex-wrap gap-2">
              {theme.showFooterWhatsappBtn !== false && (
                <a
                  href={`https://wa.me/${(theme.whatsappNumber || '5492615276713').replace(/\D/g, '')}?text=Hola%20Pampero%20Gran%20Mendoza,%20quisiera%20consultar%20su%20cat%C3%A1logo.`}
                  target="_blank"
                  rel="noreferrer"
                  style={
                    {
                      backgroundColor: footerBtnBg,
                      color: footerBtnTextColor,
                      '--footer-btn-hover': footerBtnHoverBg,
                    } as React.CSSProperties
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-[11px] font-bold uppercase tracking-wider transition-all hover:bg-[var(--footer-btn-hover)] hover:brightness-110 shadow-xs"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  {theme.siteTexts?.footerWhatsappBtnText || `WhatsApp ${theme.siteTexts?.footerPhone || theme.whatsappNumber || '261 527-6713'}`}
                </a>
              )}

              {theme.showFooterInstagramBtn !== false && (
                <a
                  href={`https://instagram.com/${(theme.instagramHandle || 'pamperogranmendoza').replace(/^@/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ backgroundColor: footerSecBtnBg, color: footerSecBtnText }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs hover:brightness-110 text-[11px] font-bold uppercase tracking-wider transition-colors"
                >
                  <Instagram className="w-3.5 h-3.5" style={{ color: iconColor }} />
                  @{theme.instagramHandle || 'pamperogranmendoza'}
                </a>
              )}

              {visibleCustomFooterBtns.map((btn) => {
                const isOutline = btn.style === 'outline';
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => handleCustomFooterClick(btn)}
                    style={{
                      backgroundColor: isOutline ? 'transparent' : (btn.bgColor || footerSecBtnBg),
                      color: btn.textColor || footerSecBtnText,
                      borderColor: btn.bgColor || 'rgba(255,255,255,0.35)',
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer hover:brightness-110 ${
                      isOutline ? 'border' : 'shadow-xs'
                    }`}
                  >
                    <span>{btn.label}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Col 2: Contacto con los textos exactos solicitados */}
          <div className="space-y-3">
            <h4 style={{ color: footerText }} className="font-display text-xl tracking-[0.08em] uppercase font-bold">
              {theme.siteTexts?.footerContactTitle || 'CONTACTO'}
            </h4>
            <div style={{ color: footerSecondaryText }} className="space-y-2.5 text-xs">
              <p className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 shrink-0" style={{ color: iconColor }} />
                <span>Teléfono / Celular: <strong style={{ color: footerText }}>{theme.siteTexts?.footerPhone || '261 527-6713'}</strong></span>
              </p>
              <p className="flex items-center gap-2">
                <Instagram className="w-3.5 h-3.5 shrink-0" style={{ color: iconColor }} />
                <span>Instagram: <strong style={{ color: footerText }}>@{theme.instagramHandle || 'pamperogranmendoza'}</strong></span>
              </p>
              <p style={{ color: footerSecondaryText }} className="leading-relaxed text-[11px] pt-1">
                {theme.siteTexts?.footerTagline || 'Atención personalizada a particulares y ventas corporativas para cualquier tipo de empresa.'}
              </p>
            </div>
          </div>

          {/* Col 3: Locales */}
          <div className="space-y-3">
            <h4 style={{ color: footerText }} className="font-display text-xl tracking-[0.08em] uppercase font-bold">
              {theme.siteTexts?.footerBranchesTitle || 'LOCALES'} ({branches.length})
            </h4>
            <div style={{ color: footerSecondaryText }} className="space-y-3 text-xs">
              {branches.map((b) => (
                <div key={b.id} className="border-b border-neutral-800 pb-2.5 last:border-0">
                  <div className="font-bold text-white flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5" style={{ color: iconColor }} />
                      {b.name}
                    </span>
                    {b.isPrimary && (
                      <span 
                        style={{ backgroundColor: accent }}
                        className="text-[9px] uppercase px-1.5 py-0.5 rounded-xs font-mono text-white"
                      >
                        Casa Central
                      </span>
                    )}
                  </div>
                  <p className="text-neutral-400 mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3 h-3 text-neutral-500 shrink-0" />
                    {b.address}{b.city ? `, ${b.city}` : ''}
                  </p>
                  <p className="text-neutral-500 text-[10px] mt-0.5 flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-neutral-600 shrink-0" />
                    {b.openingHours || b.hours || 'Lun a Vie 8:30 a 19:30 | Sáb 9:00 a 13:30'}
                  </p>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Footer bottom bar */}
        <div className="pt-6 border-t border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-neutral-400">
          <div className="flex items-center gap-4 flex-wrap">
            <span>© {new Date().getFullYear()} Pampero Gran Mendoza · Distribución Oficial</span>
            <span className="uppercase tracking-wider font-medium text-neutral-400">
              Armador de Uniformes
            </span>
            <span className="text-neutral-600">·</span>
            <span className="uppercase tracking-wider font-medium text-neutral-400">
              Portal de Talles
            </span>
            <span className="text-neutral-600">·</span>
            <span className="uppercase tracking-wider font-medium text-neutral-400">
              Gestión / CRM
            </span>
            <span className="text-neutral-600">·</span>
            <span className="uppercase tracking-wider font-medium text-neutral-400">
              Catálogo Interactivo / Lookbook
            </span>
          </div>

          {theme.showFooterAdminLink !== false && (
            <button
              id="btn-footer-admin-login"
              type="button"
              onClick={onOpenAdmin}
              className="text-neutral-400 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: iconColor }} />
              <span>{theme.siteTexts?.footerAdminLinkText || 'Acceso Administrador (Panel de Control)'}</span>
            </button>
          )}
        </div>
      </div>
    </footer>
  );
};
