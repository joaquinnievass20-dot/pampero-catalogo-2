import React from 'react';
import { CRMUniformSimulatorTab } from '../crm/CRMUniformSimulatorTab';
import { ArrowLeft, Sparkles, Building2, ShieldCheck, HelpCircle } from 'lucide-react';
import { ThemeConfig } from '../../types';

interface ClientUniformSimulatorViewProps {
  onBackToHome: () => void;
  theme: ThemeConfig;
}

export const ClientUniformSimulatorView: React.FC<ClientUniformSimulatorViewProps> = ({
  onBackToHome,
  theme,
}) => {
  const st = theme?.siteTexts || theme?.screenTexts;
  const corpBg = theme?.corporateServicesBgColor || '#FAF8F5';
  const corpText = theme?.corporateServicesTextColor || '#18231C';
  const corpSecondaryText = theme?.corporateServicesSecondaryTextColor || '#6F6860';
  const corpBorder = theme?.corporateServicesBorderColor || '#DCD4C9';
  const corpBtnBg = theme?.corporateServicesButtonBg || theme?.primaryColor || '#18231C';
  const corpBtnText = theme?.corporateServicesButtonTextColor || '#F5F2EC';
  const corpBtnHoverBg = theme?.corporateServicesButtonHoverBg || corpBtnBg;

  return (
    <div 
      style={{ backgroundColor: corpBg, color: corpText }}
      className="min-h-screen pb-16"
    >
      {/* Top Banner Navigation */}
      <div
        style={{ backgroundColor: theme?.primaryColor || '#18231C' }}
        className="text-white border-b border-black py-4 px-4 sm:px-8"
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToHome}
              className="p-2 hover:bg-white/10 rounded-xs text-[#FAF8F5] transition-colors flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a Inicio</span>
            </button>
            <span className="text-neutral-500 hidden sm:inline">|</span>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FDB813]" />
              <span className="font-display font-bold uppercase tracking-wider text-sm sm:text-base">
                {st?.uniformSimulatorTitle || 'Armador de Uniformes Virtual · Pampero Mendoza'}
              </span>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs text-neutral-300">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Bordados Computarizados IRAM
            </span>
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {/* Intro highlight for companies */}
        <div
          style={{ borderColor: corpBorder }}
          className="mb-6 p-4 sm:p-5 bg-white border rounded-xs shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div>
            <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#B9522F] block">
              HERRAMIENTA CORPORATIVA PARA EMPRESAS Y PROFESIONALES
            </span>
            <h1
              style={{ color: corpText }}
              className="font-display font-bold text-xl sm:text-2xl uppercase tracking-wider mt-1"
            >
              {st?.uniformSimulatorTitle || 'Visualizá el logo de tu empresa bordado sobre prendas Pampero'}
            </h1>
            <p
              style={{ color: corpSecondaryText }}
              className="text-xs mt-1 max-w-2xl leading-relaxed"
            >
              {st?.uniformSimulatorSubtitle || 'Seleccioná tu prenda (chomba piqué, campera softshell, camisa grafa o chaleco), subí el logo en formato PNG o JPG, elegí la ubicación y el tamaño, y solicitá una cotización inmediata con ficha técnica incluida.'}
            </p>
          </div>

          <div
            style={{ backgroundColor: corpBtnBg, color: corpBtnText, borderColor: corpBorder, '--corp-sim-hover': corpBtnHoverBg } as React.CSSProperties}
            className="flex items-center gap-2 p-3 rounded-xs border text-xs shrink-0 hover:bg-[var(--corp-sim-hover)] transition-colors"
          >
            <Building2 className="w-5 h-5 text-[#FDB813] shrink-0" />
            <div>
              <span className="font-bold block">Ventas Corporativas</span>
              <span className="text-[11px] opacity-85">Descuentos por escala +10 prendas</span>
            </div>
          </div>
        </div>

        {/* Embedded Simulator */}
        <CRMUniformSimulatorTab />
      </div>
    </div>
  );
};
