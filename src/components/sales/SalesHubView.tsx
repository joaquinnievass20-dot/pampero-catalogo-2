import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchLocation,
  Product,
  SalesBaseProductoItem,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesHistorialCobroRecord,
  SalesNoVentaRecord,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  subscribeToFirestoreBranches,
  subscribeToSalesBaseProducto,
  subscribeToSalesBatches,
  subscribeToSalesCuentaCorriente,
  subscribeToSalesHistorialCobros,
  subscribeToSalesNoVentas,
} from '../../services/firebase';
import { buildProductDictionary, normalizeSalesLocal } from '../../utils/salesHelpers';
import { getSalesAllowedTabs } from '../../utils/permissions';
import { SalesTabPermissionKey } from '../../types';
import { PamperoLogo } from '../PamperoLogo';
import { SalesDashboardsTab } from './SalesDashboardsTab';
import { SalesCargaPublicoTab } from './SalesCargaPublicoTab';
import { SalesCargaEmpresasTab } from './SalesCargaEmpresasTab';
import { SalesCargaNoVentaTab } from './SalesCargaNoVentaTab';
import { SalesControlCierresTab } from './SalesControlCierresTab';
import { SalesCuentaCorrienteTab } from './SalesCuentaCorrienteTab';
import { SalesBasesTab } from './SalesBasesTab';
import {
  ArrowLeft,
  BarChart3,
  Building2,
  CalendarCheck2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  Landmark,
  Package,
  TrendingUp,
} from 'lucide-react';

interface SalesHubViewProps {
  userSession: UserSession;
  theme?: ThemeConfig;
  branches?: BranchLocation[];
  products?: Product[];
  onClose: () => void;
}

type SalesTabKey =
  | 'tableros'
  | 'carga_publico'
  | 'carga_empresas'
  | 'carga_no_venta'
  | 'control_cierres'
  | 'cuenta_corriente'
  | 'base_general'
  | 'base_no_ventas'
  | 'base_producto';

export const SalesHubView: React.FC<SalesHubViewProps> = ({
  userSession,
  theme,
  branches = [],
  products = [],
  onClose,
}) => {
  const allowedSalesTabs = useMemo(() => getSalesAllowedTabs(userSession), [userSession]);
  const allowedSet = useMemo(() => new Set<SalesTabPermissionKey>(allowedSalesTabs), [allowedSalesTabs]);

  const [activeTab, setActiveTab] = useState<SalesTabKey>(() => {
    const initialAllowed = new Set(getSalesAllowedTabs(userSession));
    if (initialAllowed.has('tableros')) return 'tableros';
    if (initialAllowed.has('carga_publico')) return 'carga_publico';
    if (initialAllowed.has('carga_empresas')) return 'carga_empresas';
    if (initialAllowed.has('carga_no_venta')) return 'carga_no_venta';
    if (initialAllowed.has('control_cierres')) return 'control_cierres';
    if (initialAllowed.has('cuenta_corriente')) return 'cuenta_corriente';
    return 'base_general';
  });

  const [batches, setBatches] = useState<SalesBatchRecord[]>([]);
  const [noVentas, setNoVentas] = useState<SalesNoVentaRecord[]>([]);
  const [cuentaCorriente, setCuentaCorriente] = useState<SalesCuentaCorrienteRecord[]>([]);
  const [historialCobros, setHistorialCobros] = useState<SalesHistorialCobroRecord[]>([]);
  const [baseProducto, setBaseProducto] = useState<SalesBaseProductoItem[]>([]);
  const [liveBranches, setLiveBranches] = useState<BranchLocation[]>(branches);

  useEffect(() => {
    const unsubBatches = subscribeToSalesBatches(setBatches);
    const unsubNoVentas = subscribeToSalesNoVentas(setNoVentas);
    const unsubCC = subscribeToSalesCuentaCorriente(setCuentaCorriente);
    const unsubHist = subscribeToSalesHistorialCobros(setHistorialCobros);
    const unsubProd = subscribeToSalesBaseProducto(setBaseProducto);
    const unsubBranches = subscribeToFirestoreBranches((list) => {
      if (Array.isArray(list) && list.length > 0) setLiveBranches(list);
    });

    return () => {
      unsubBatches();
      unsubNoVentas();
      unsubCC();
      unsubHist();
      unsubProd();
      unsubBranches();
    };
  }, []);

  const configuredBranchNames = useMemo(() => {
    const src = liveBranches.length > 0 ? liveBranches : branches;
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    src.forEach((b) => {
      if (b?.name) set.add(normalizeSalesLocal(b.name));
    });
    return Array.from(set);
  }, [liveBranches, branches]);

  const allRows = useMemo(() => {
    const flattened = batches.flatMap((b) => b.rows || []);
    return flattened.sort((a, b) => {
      const cmp = (b.dateIso || '').localeCompare(a.dateIso || '');
      if (cmp !== 0) return cmp;
      return (b.hora || '').localeCompare(a.hora || '');
    });
  }, [batches]);

  const productDict = useMemo(
    () => buildProductDictionary(baseProducto, products),
    [baseProducto, products]
  );

  const tabs = useMemo(() => {
    const allTabs: Array<{
      key: SalesTabKey;
      perm: SalesTabPermissionKey;
      label: string;
      icon: React.ReactNode;
    }> = [
      { key: 'tableros', perm: 'tableros', label: 'Tableros', icon: <BarChart3 className="w-3.5 h-3.5" /> },
      { key: 'carga_publico', perm: 'carga_publico', label: 'Carga_Público', icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
      { key: 'carga_empresas', perm: 'carga_empresas', label: 'Carga_Empresas', icon: <Building2 className="w-3.5 h-3.5" /> },
      { key: 'carga_no_venta', perm: 'carga_no_venta', label: 'Carga_No_Venta', icon: <ClipboardList className="w-3.5 h-3.5" /> },
      { key: 'control_cierres', perm: 'control_cierres', label: 'Control_Cierres', icon: <CalendarCheck2 className="w-3.5 h-3.5" /> },
      {
        key: 'cuenta_corriente',
        perm: 'cuenta_corriente',
        label: `Cuenta_Corriente (${cuentaCorriente.length})`,
        icon: <Landmark className="w-3.5 h-3.5" />,
      },
      { key: 'base_general', perm: 'bases', label: 'Base_General', icon: <Database className="w-3.5 h-3.5" /> },
      { key: 'base_no_ventas', perm: 'bases', label: 'Base_No_Ventas', icon: <TrendingUp className="w-3.5 h-3.5" /> },
      { key: 'base_producto', perm: 'bases', label: 'Base_Producto', icon: <Package className="w-3.5 h-3.5" /> },
    ];
    return allTabs.filter((t) => allowedSet.has(t.perm));
  }, [allowedSet, cuentaCorriente.length]);

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((t) => t.key === activeTab)) {
      setActiveTab(tabs[0].key);
    }
  }, [tabs, activeTab]);

  const operatorName =
    userSession.clientData?.fullName ||
    (userSession.role === 'admin' ? 'Administrador Maestro' : userSession.email);

  return (
    <div className="min-h-screen w-full bg-[#F5F2EC] flex flex-col font-sans">
      {/* Top Bar Pampero */}
      <header className="bg-[#18231C] text-[#F5F2EC] border-b border-black/30 sticky top-0 z-40 shadow-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={32}
              navBgColor="#18231C"
              onDarkBackground={true}
            />
            <div className="border-l border-white/20 pl-3.5">
              <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#FDB813] block leading-tight">
                MÓDULO VENTA
              </span>
              <span className="text-xs font-semibold text-[#DCD4C9]">
                Cierres Dragonfish, Empresas, No Venta, Cta. Cte. & Tableros
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-xs bg-white/10 border border-white/15 text-[11px] font-bold text-[#F5F2EC]">
              {operatorName}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xs bg-[#FDB813] hover:brightness-105 text-[#18231C] text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver al Hub
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="bg-[#111914] border-t border-white/10">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto py-1.5">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-3 py-2 rounded-xs text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[#FDB813] text-[#18231C]'
                      : 'text-[#DCD4C9] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto p-4 sm:p-6">
        {activeTab === 'tableros' && allowedSet.has('tableros') && (
          <SalesDashboardsTab
            allRows={allRows}
            noVentas={noVentas}
            branchNames={configuredBranchNames}
          />
        )}

        {activeTab === 'carga_publico' && allowedSet.has('carga_publico') && (
          <SalesCargaPublicoTab
            branchNames={configuredBranchNames}
            batches={batches}
            productDict={productDict}
            userSession={userSession}
          />
        )}

        {activeTab === 'carga_empresas' && allowedSet.has('carga_empresas') && (
          <SalesCargaEmpresasTab
            branchNames={configuredBranchNames}
            productDict={productDict}
            userSession={userSession}
          />
        )}

        {activeTab === 'carga_no_venta' && allowedSet.has('carga_no_venta') && (
          <SalesCargaNoVentaTab
            branchNames={configuredBranchNames}
            noVentas={noVentas}
            productDict={productDict}
            userSession={userSession}
          />
        )}

        {activeTab === 'control_cierres' && allowedSet.has('control_cierres') && (
          <SalesControlCierresTab
            rows={allRows}
            branchNames={configuredBranchNames}
          />
        )}

        {activeTab === 'cuenta_corriente' && allowedSet.has('cuenta_corriente') && (
          <SalesCuentaCorrienteTab
            cuentaCorriente={cuentaCorriente}
            historialCobros={historialCobros}
            batches={batches}
            allRows={allRows}
            userSession={userSession}
          />
        )}

        {(activeTab === 'base_general' ||
          activeTab === 'base_no_ventas' ||
          activeTab === 'base_producto') &&
          allowedSet.has('bases') && (
          <SalesBasesTab
            key={activeTab}
            initialSubTab={activeTab}
            batches={batches}
            allRows={allRows}
            noVentas={noVentas}
            baseProducto={baseProducto}
            productDict={productDict}
            userSession={userSession}
          />
        )}

        {tabs.length === 0 && (
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-8 text-center text-sm text-[#6F6860]">
            No tenés pestañas habilitadas dentro del Módulo Venta. Solicitale acceso al Administrador.
          </div>
        )}
      </main>
    </div>
  );
};
