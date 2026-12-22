import React, { useEffect, useMemo, useState } from 'react';
import { Truck } from 'lucide-react';
import {
  AccountingAccount,
  BranchLocation,
  CostCategoryConfig,
  ExpenseInvoiceRecord,
  SupplierCostProfile,
  UserSession,
} from '../../types';
import {
  DEFAULT_COST_CATEGORIES,
  subscribeToAccountingAccounts,
  subscribeToCostCategories,
  subscribeToExpenseInvoices,
  subscribeToSupplierCostProfiles,
} from '../../services/firebase';
import { SupplierCostProfilesPanel } from '../costs/SupplierCostProfilesPanel';

interface AdminSupplierCostProfilesTabProps {
  branches?: BranchLocation[];
  userSession?: UserSession | null;
}

export const AdminSupplierCostProfilesTab: React.FC<AdminSupplierCostProfilesTabProps> = ({
  branches = [],
  userSession,
}) => {
  const [profiles, setProfiles] = useState<SupplierCostProfile[]>([]);
  const [invoices, setInvoices] = useState<ExpenseInvoiceRecord[]>([]);
  const [categories, setCategories] = useState<CostCategoryConfig[]>(DEFAULT_COST_CATEGORIES);
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);

  useEffect(() => {
    const u1 = subscribeToSupplierCostProfiles(setProfiles);
    const u2 = subscribeToExpenseInvoices(setInvoices);
    const u3 = subscribeToCostCategories((cats) => {
      if (Array.isArray(cats) && cats.length > 0) setCategories(cats);
    });
    const u4 = subscribeToAccountingAccounts(setAccounts);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  const branchNames = useMemo(() => {
    const names = (branches || []).map((b) => b.name).filter(Boolean);
    return names.length > 0
      ? names
      : ['Pampero Ciudad de Mendoza', 'Pampero Luján de Cuyo', 'Pampero Maipú'];
  }, [branches]);

  const knownSupplierNames = useMemo(() => {
    const set = new Set<string>();
    profiles.forEach((p) => p.supplierName && set.add(p.supplierName));
    invoices.forEach((inv) => inv.supplier && set.add(inv.supplier));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [profiles, invoices]);

  const operatorName = userSession?.name || userSession?.email || 'Administrador';

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fadeIn">
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
              Parámetros de Proveedores, Fletes & Facturación (Costos)
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Configurá el rol predeterminado de cada proveedor (Mercadería, Transporte/Flete o Servicio), comprobante, medio de pago, cuenta contable y reglas de prorrateo sincronizadas con el Módulo Costos.
            </p>
          </div>
        </div>
        <span className="px-3 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] self-start md:self-auto">
          {profiles.length} proveedores configurados
        </span>
      </div>

      <SupplierCostProfilesPanel
        profiles={profiles}
        invoices={invoices}
        categories={categories}
        accountingAccounts={accounts}
        branches={branchNames}
        knownSupplierNames={knownSupplierNames}
        operatorName={operatorName}
      />
    </div>
  );
};
