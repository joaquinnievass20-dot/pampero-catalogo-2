import React, { useEffect, useState } from 'react';
import { Calculator } from 'lucide-react';
import { PriceListItem, PricingModuleConfig, UserSession } from '../../types';
import { DEFAULT_PRICING_MODULE_CONFIG } from '../../utils/pricingEngine';
import {
  subscribeToPriceListItems,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import { PricingRulesTab } from '../pricing/PricingRulesTab';

interface AdminPricingFormulasTabProps {
  userSession?: UserSession | null;
  triggerSaveNotice?: () => void;
}

export const AdminPricingFormulasTab: React.FC<AdminPricingFormulasTabProps> = ({
  userSession,
}) => {
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(
    DEFAULT_PRICING_MODULE_CONFIG
  );
  const [priceItems, setPriceItems] = useState<PriceListItem[]>([]);

  useEffect(() => {
    const unsubCfg = subscribeToPricingModuleConfig(setPricingConfig);
    const unsubItems = subscribeToPriceListItems(setPriceItems);
    return () => {
      unsubCfg();
      unsubItems();
    };
  }, []);

  const effectiveSession: UserSession = userSession || {
    role: 'admin',
    name: 'Joaquín Nievas',
    email: 'joaquinnievass20@gmail.com',
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fadeIn">
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
              Fórmulas, Multiplicadores & Reglas de Precios
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Editá acá las fórmulas de cada rubro (Planilla Excel o Porcentajes directos), Lista 1 %, Trabajo x, Cotización Dólar, Escala F18, sincronización con catálogo y plantilla de presupuesto.
            </p>
          </div>
        </div>
        <span className="px-3 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] self-start md:self-auto">
          {priceItems.length} artículos en listas activas
        </span>
      </div>

      <PricingRulesTab
        config={pricingConfig}
        priceItems={priceItems}
        userSession={effectiveSession}
      />
    </div>
  );
};
