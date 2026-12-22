import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard } from 'lucide-react';
import {
  BranchLocation,
  PaymentGatewayFeeRule,
  PaymentSettlementRecord,
  SalesBatchRecord,
  UserSession,
} from '../../types';
import {
  subscribeToPaymentGatewayRules,
  subscribeToPaymentSettlements,
  subscribeToSalesBatches,
} from '../../services/firebase';
import { CardAndMpSettlementsPanel } from '../finance/CardAndMpSettlementsPanel';

interface AdminFinanceGatewaysTabProps {
  branches?: BranchLocation[];
  userSession?: UserSession | null;
}

export const AdminFinanceGatewaysTab: React.FC<AdminFinanceGatewaysTabProps> = ({
  branches = [],
  userSession,
}) => {
  const [settlements, setSettlements] = useState<PaymentSettlementRecord[]>([]);
  const [rules, setRules] = useState<PaymentGatewayFeeRule[]>([]);
  const [salesBatches, setSalesBatches] = useState<SalesBatchRecord[]>([]);

  useEffect(() => {
    const u1 = subscribeToPaymentSettlements(setSettlements);
    const u2 = subscribeToPaymentGatewayRules(setRules);
    const u3 = subscribeToSalesBatches(setSalesBatches);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const branchNames = useMemo(() => {
    const names = (branches || []).map((b) => b.name).filter(Boolean);
    return names.length > 0
      ? names
      : ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];
  }, [branches]);

  const operatorName = userSession?.name || userSession?.email || 'Administrador';

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fadeIn">
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#0F4C5C] text-[#FDB813] rounded-xs shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
              Finanzas · Aranceles de Tarjetas, Mercado Pago & Cupones
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Editá las comisiones, IVA sobre arancel, retenciones de IIBB/Ganancias y plazos de acreditación de tarjetas bancarias, cuotas y Mercado Pago sincronizados en tiempo real con el Módulo Finanzas.
            </p>
          </div>
        </div>
      </div>

      <CardAndMpSettlementsPanel
        settlements={settlements}
        rules={rules}
        salesBatches={salesBatches}
        branches={branchNames}
        operatorName={operatorName}
        userSession={userSession || undefined}
        initialSubTab="rules"
      />
    </div>
  );
};
