import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import {
  AccountingAccount,
  AccountingManualEntry,
  AccountingReconciliationRecord,
  BranchLocation,
  UserSession,
} from '../../types';
import {
  subscribeToAccountingAccounts,
  subscribeToAccountingManualEntries,
  subscribeToAccountingReconciliations,
} from '../../services/firebase';
import { AccountingModulePanel } from '../costs/AccountingModulePanel';

interface AdminAccountingConfigTabProps {
  branches?: BranchLocation[];
  userSession?: UserSession | null;
}

export const AdminAccountingConfigTab: React.FC<AdminAccountingConfigTabProps> = ({
  branches = [],
  userSession,
}) => {
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [reconciliations, setReconciliations] = useState<AccountingReconciliationRecord[]>([]);
  const [manualEntries, setManualEntries] = useState<AccountingManualEntry[]>([]);

  useEffect(() => {
    const u1 = subscribeToAccountingAccounts(setAccounts);
    const u2 = subscribeToAccountingReconciliations(setReconciliations);
    const u3 = subscribeToAccountingManualEntries(setManualEntries);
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
          <div className="p-2.5 bg-[#4C1D95] text-[#FDB813] rounded-xs shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
              Contabilidad · Plan de Cuentas & Reglas Contables
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Creá, renombrá o ajustá las cuentas de Activo, Pasivo, Patrimonio, Ingresos y Egresos utilizadas automáticamente por el Módulo Contabilidad, Costos y Finanzas.
            </p>
          </div>
        </div>
      </div>

      <AccountingModulePanel
        accounts={accounts}
        reconciliations={reconciliations}
        manualEntries={manualEntries}
        sales={[]}
        invoices={[]}
        expenses={[]}
        pettyCash={[]}
        checks={[]}
        branches={branchNames}
        operatorName={operatorName}
        userSession={userSession || undefined}
        externalSubTab="chart"
        hideSubTabsBar={true}
      />
    </div>
  );
};
