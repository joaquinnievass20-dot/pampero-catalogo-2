import React, { useMemo, useState } from 'react';
import {
  Sliders,
  Plus,
  Edit3,
  Trash2,
  Search,
  CheckCircle2,
  X,
  Truck,
  Package,
  Receipt,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import {
  AccountingAccount,
  CostCategoryConfig,
  ExpenseCostNature,
  ExpenseInvoiceRecord,
  ExpenseInvoiceRole,
  ExpenseType,
  SupplierCostProfile,
} from '../../types';
import {
  buildSupplierProfileId,
  normalizeSupplierProfileKey,
} from '../../utils/supplierCostProfiles';
import {
  inferAccountCodeForCategory,
  mergeChartOfAccounts,
} from '../../utils/accountingEngine';
import {
  deleteSupplierCostProfile,
  saveSupplierCostProfile,
} from '../../services/firebase';

interface SupplierCostProfilesPanelProps {
  profiles: SupplierCostProfile[];
  invoices: ExpenseInvoiceRecord[];
  categories: CostCategoryConfig[];
  accountingAccounts: AccountingAccount[];
  branches: string[];
  knownSupplierNames: string[];
  operatorName: string;
}

const ROLE_META: Record<
  ExpenseInvoiceRole,
  { label: string; short: string; color: string; icon: React.ComponentType<any> }
> = {
  compra_mercaderia: {
    label: 'Compra de Mercadería',
    short: 'Mercadería',
    color: 'bg-[#e6f0e9] text-[#19281e] border-[#c5dccb]',
    icon: Package,
  },
  transporte_flete: {
    label: 'Transporte / Flete',
    short: 'Transporte',
    color: 'bg-[#fdf2eb] text-[#a85124] border-[#f0cbb4]',
    icon: Truck,
  },
  gasto_servicio: {
    label: 'Gasto / Servicio',
    short: 'Servicio / Gasto',
    color: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Receipt,
  },
};

const INVOICE_TYPES = [
  'Factura A',
  'Factura B',
  'Factura C',
  'Remito / Compra Proveedor',
  'Servicio / Impuesto',
  'Recibo / Ticket',
];

const PAYMENT_METHODS = ['Transferencia', 'Efectivo', 'Cheque', 'Caja Chica', 'Tarjeta'];

export const SupplierCostProfilesPanel: React.FC<SupplierCostProfilesPanelProps> = ({
  profiles,
  invoices,
  categories,
  accountingAccounts,
  branches,
  knownSupplierNames,
  operatorName,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | ExpenseInvoiceRole>('all');
  const [editing, setEditing] = useState<SupplierCostProfile | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form state
  const [supplierName, setSupplierName] = useState('');
  const [cuit, setCuit] = useState('');
  const [defaultInvoiceRole, setDefaultInvoiceRole] =
    useState<ExpenseInvoiceRole>('gasto_servicio');
  const [defaultInvoiceType, setDefaultInvoiceType] = useState('Factura A');
  const [defaultCategory, setDefaultCategory] = useState('Servicios (Luz / Agua / Gas / Internet)');
  const [defaultCostType, setDefaultCostType] = useState<ExpenseType>('Fijo');
  const [defaultCostNature, setDefaultCostNature] = useState<ExpenseCostNature>('indirecto');
  const [defaultBranch, setDefaultBranch] = useState(branches[0] || 'Maipú');
  const [defaultPaymentTermDays, setDefaultPaymentTermDays] = useState('15');
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState('Transferencia');
  const [defaultAccountCode, setDefaultAccountCode] = useState('5.2.02');
  const [defaultExcludeVat21, setDefaultExcludeVat21] = useState(false);
  const [isRecurringMonthly, setIsRecurringMonthly] = useState(false);
  const [defaultMonthlyAmount, setDefaultMonthlyAmount] = useState('');
  const [notes, setNotes] = useState('');

  const chart = useMemo(
    () => mergeChartOfAccounts(accountingAccounts),
    [accountingAccounts]
  );
  const accountByCode = useMemo(() => {
    const map = new Map<string, AccountingAccount>();
    chart.forEach((a) => map.set(a.code, a));
    return map;
  }, [chart]);

  const categoryNames = useMemo(() => {
    const set = new Set<string>([
      'Mercadería / Proveedores',
      'Logística / Fletes',
      'Bordados / Personalización',
      'Alquiler y expensas',
      'Servicios (Luz / Agua / Gas / Internet)',
      'Sueldos y cargas sociales',
      'Impuestos / AFIP / Ingresos Brutos',
      'Marketing / Publicidad',
      'Mantenimiento / Limpieza',
      'Otros Gastos',
    ]);
    categories.forEach((c) => c.name && set.add(c.name));
    return Array.from(set);
  }, [categories]);

  // Proveedores detectados en facturas que aún NO tienen perfil parametrizado
  const unconfiguredSuppliers = useMemo(() => {
    const configuredKeys = new Set(
      profiles.map((p) => normalizeSupplierProfileKey(p.supplierName))
    );
    const candidates = new Map<string, { name: string; cuit?: string; count: number; lastCat?: string }>();
    invoices.forEach((inv) => {
      const name = (inv.supplierOrEntity || '').trim();
      if (!name) return;
      const key = normalizeSupplierProfileKey(name);
      if (!key || configuredKeys.has(key)) return;
      const existing = candidates.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.cuit && inv.cuit) existing.cuit = inv.cuit;
      } else {
        candidates.set(key, { name, cuit: inv.cuit, count: 1, lastCat: inv.category });
      }
    });
    knownSupplierNames.forEach((name) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = normalizeSupplierProfileKey(clean);
      if (!key || configuredKeys.has(key) || candidates.has(key)) return;
      candidates.set(key, { name: clean, count: 0 });
    });
    return Array.from(candidates.values())
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [profiles, invoices, knownSupplierNames]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (roleFilter !== 'all' && p.defaultInvoiceRole !== roleFilter) return false;
      if (!q) return true;
      return (
        p.supplierName.toLowerCase().includes(q) ||
        (p.cuit || '').toLowerCase().includes(q) ||
        (p.defaultCategory || '').toLowerCase().includes(q) ||
        (p.defaultAccountCode || '').toLowerCase().includes(q)
      );
    });
  }, [profiles, search, roleFilter]);

  const openModal = (prefill?: Partial<SupplierCostProfile>, existing?: SupplierCostProfile) => {
    setEditing(existing || null);
    const role: ExpenseInvoiceRole =
      existing?.defaultInvoiceRole || prefill?.defaultInvoiceRole || 'gasto_servicio';
    const cat =
      existing?.defaultCategory ||
      prefill?.defaultCategory ||
      (role === 'compra_mercaderia'
        ? 'Mercadería / Proveedores'
        : role === 'transporte_flete'
        ? 'Logística / Fletes'
        : 'Servicios (Luz / Agua / Gas / Internet)');

    setSupplierName(existing?.supplierName || prefill?.supplierName || '');
    setCuit(existing?.cuit || prefill?.cuit || '');
    setDefaultInvoiceRole(role);
    setDefaultInvoiceType(
      existing?.defaultInvoiceType ||
        prefill?.defaultInvoiceType ||
        (role === 'gasto_servicio' ? 'Servicio / Impuesto' : 'Factura A')
    );
    setDefaultCategory(cat);
    setDefaultCostType(
      existing?.defaultCostType ||
        (role === 'gasto_servicio' ? 'Fijo' : 'Variable')
    );
    setDefaultCostNature(
      existing?.defaultCostNature ||
        (role === 'transporte_flete' ? 'directo' : 'indirecto')
    );
    setDefaultBranch(existing?.defaultBranch || branches[0] || 'Maipú');
    setDefaultPaymentTermDays(
      existing?.defaultPaymentTermDays !== undefined
        ? String(existing.defaultPaymentTermDays)
        : role === 'compra_mercaderia'
        ? '30'
        : '15'
    );
    setDefaultPaymentMethod(existing?.defaultPaymentMethod || 'Transferencia');
    setDefaultAccountCode(
      existing?.defaultAccountCode || inferAccountCodeForCategory(cat, role, chart)
    );
    setDefaultExcludeVat21(
      existing?.defaultExcludeVat21 ?? (role === 'transporte_flete')
    );
    setIsRecurringMonthly(Boolean(existing?.isRecurringMonthly));
    setDefaultMonthlyAmount(
      existing?.defaultMonthlyAmount && existing.defaultMonthlyAmount > 0
        ? String(existing.defaultMonthlyAmount)
        : ''
    );
    setNotes(existing?.notes || '');
    setIsModalOpen(true);
  };

  const handleRoleChange = (nextRole: ExpenseInvoiceRole) => {
    setDefaultInvoiceRole(nextRole);
    if (nextRole === 'compra_mercaderia') {
      setDefaultCategory('Mercadería / Proveedores');
      setDefaultCostType('Variable');
      setDefaultCostNature('indirecto');
      setDefaultAccountCode('5.1.01');
      setDefaultInvoiceType('Factura A');
    } else if (nextRole === 'transporte_flete') {
      setDefaultCategory('Logística / Fletes');
      setDefaultCostType('Variable');
      setDefaultCostNature('directo');
      setDefaultAccountCode('5.1.02');
      setDefaultExcludeVat21(true);
      setDefaultInvoiceType('Factura A');
    } else {
      setDefaultCostType('Fijo');
      setDefaultCostNature('indirecto');
      setDefaultExcludeVat21(false);
      setDefaultAccountCode(inferAccountCodeForCategory(defaultCategory, nextRole, chart));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierName.trim()) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const record: SupplierCostProfile = {
        id: editing?.id || buildSupplierProfileId(supplierName),
        supplierName: supplierName.trim(),
        cuit: cuit.trim() || undefined,
        defaultInvoiceRole,
        defaultInvoiceType,
        defaultCategory,
        defaultCostType,
        defaultCostNature,
        defaultBranch,
        defaultPaymentTermDays: Math.max(0, Number(defaultPaymentTermDays) || 0),
        defaultPaymentMethod,
        defaultAccountCode,
        defaultExcludeVat21,
        isRecurringMonthly,
        defaultMonthlyAmount:
          Number(defaultMonthlyAmount) > 0 ? Number(defaultMonthlyAmount) : undefined,
        notes: notes.trim() || undefined,
        updatedBy: operatorName,
        createdAt: editing?.createdAt || now,
        updatedAt: now,
      };
      await saveSupplierCostProfile(record);
      setIsModalOpen(false);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (profile: SupplierCostProfile) => {
    await deleteSupplierCostProfile(profile.id);
  };

  return (
    <div className="space-y-5">
      {/* Header explicativo */}
      <div className="bg-white border border-[#e6e2d8] rounded-xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#19281e]">
            <Sliders className="w-5 h-5 text-[#a85124]" />
            <h3 className="text-base font-bold tracking-tight">
              Parámetros Automáticos por Proveedor
            </h3>
          </div>
          <p className="text-xs text-[#647067] max-w-2xl">
            Configurá una sola vez cómo se clasifica cada proveedor (rubro, Fijo/Variable, Directo/Indirecto,
            plazo de vencimiento y cuenta contable). Al cargar o escanear una factura, todo se completa solo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#19281e] text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-[#24382b] transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Parametrizar Proveedor
        </button>
      </div>

      {/* Sugerencias rápidas de proveedores usados en facturas sin parametrizar */}
      {unconfiguredSuppliers.length > 0 && (
        <div className="bg-[#fdfaf3] border border-[#e6dec8] rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-[#7a5a18] uppercase tracking-wider mb-2.5">
            <Sparkles className="w-3.5 h-3.5" />
            Proveedores detectados sin parametrizar (clic para configurar en 1 paso)
          </div>
          <div className="flex flex-wrap gap-2">
            {unconfiguredSuppliers.map((sup) => (
              <button
                key={sup.name}
                type="button"
                onClick={() =>
                  openModal({
                    supplierName: sup.name,
                    cuit: sup.cuit,
                    defaultCategory: sup.lastCat,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#e6dec8] hover:border-[#a85124] hover:text-[#a85124] rounded-lg text-xs font-semibold text-[#19281e] transition-colors"
              >
                <Plus className="w-3 h-3" />
                <span>{sup.name}</span>
                {sup.count > 0 && (
                  <span className="text-[10px] text-[#7a5a18] bg-[#fdf2eb] px-1.5 py-0.5 rounded font-bold">
                    {sup.count} fact.
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filtros y buscador */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#7c877f] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar proveedor, CUIT, rubro o cuenta contable..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#e6e2d8] rounded-lg focus:outline-none focus:border-[#19281e]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `Todos (${profiles.length})` },
              { id: 'compra_mercaderia', label: 'Mercadería' },
              { id: 'transporte_flete', label: 'Transporte / Flete' },
              { id: 'gasto_servicio', label: 'Servicios / Gastos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                roleFilter === tab.id
                  ? 'bg-[#19281e] text-white'
                  : 'bg-white border border-[#e6e2d8] text-[#556158] hover:bg-[#f5f3ec]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tabla de proveedores parametrizados */}
      <div className="bg-white border border-[#e6e2d8] rounded-xl overflow-hidden">
        {filteredProfiles.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Sliders className="w-8 h-8 text-[#c2bcb0] mx-auto" />
            <p className="text-sm font-bold text-[#19281e]">
              Todavía no hay proveedores parametrizados en esta vista
            </p>
            <p className="text-xs text-[#647067] max-w-md mx-auto">
              Agregá tus proveedores habituales (Pampero, transportes, luz, alquiler, servicios) para que cada factura se clasifique automáticamente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f8f6f0] border-b border-[#e6e2d8] text-[10px] font-black uppercase tracking-wider text-[#556158]">
                  <th className="py-3 px-4">Proveedor / CUIT</th>
                  <th className="py-3 px-3">Tipo de Factura</th>
                  <th className="py-3 px-3">Rubro & Clasificación</th>
                  <th className="py-3 px-3">Cuenta Contable</th>
                  <th className="py-3 px-3">Plazo & Pago</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeae0] text-xs">
                {filteredProfiles.map((prof) => {
                  const meta = ROLE_META[prof.defaultInvoiceRole] || ROLE_META.gasto_servicio;
                  const RoleIcon = meta.icon;
                  const acc = prof.defaultAccountCode
                    ? accountByCode.get(prof.defaultAccountCode)
                    : undefined;

                  return (
                    <tr key={prof.id} className="hover:bg-[#faf9f5] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#19281e]">{prof.supplierName}</div>
                        {prof.cuit && (
                          <div className="text-[11px] text-[#647067] font-mono">CUIT {prof.cuit}</div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-bold ${meta.color}`}
                        >
                          <RoleIcon className="w-3 h-3" />
                          {meta.short}
                        </span>
                        <div className="text-[10px] text-[#647067] mt-0.5">
                          {prof.defaultInvoiceType || 'Factura A'}
                          {prof.defaultExcludeVat21 ? ' · Sin IVA 21% al costo' : ''}
                          {prof.isRecurringMonthly
                            ? ` · Fijo Mensual${
                                prof.defaultMonthlyAmount
                                  ? ` ($ ${Math.round(prof.defaultMonthlyAmount).toLocaleString('es-AR')})`
                                  : ''
                              }`
                            : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#19281e]">{prof.defaultCategory}</div>
                        <div className="text-[11px] text-[#647067]">
                          {prof.defaultCostType} ·{' '}
                          <span
                            className={
                              prof.defaultCostNature === 'directo'
                                ? 'text-[#a85124] font-bold'
                                : 'text-[#556158]'
                            }
                          >
                            {prof.defaultCostNature === 'directo'
                              ? 'Directo a Productos'
                              : 'Indirecto (Estructura)'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {prof.defaultAccountCode ? (
                          <div className="inline-flex items-center gap-1.5 text-[11px]">
                            <BookOpen className="w-3.5 h-3.5 text-[#19281e]" />
                            <span className="font-mono font-bold text-[#19281e]">
                              {prof.defaultAccountCode}
                            </span>
                            {acc && <span className="text-[#647067]">{acc.name}</span>}
                          </div>
                        ) : (
                          <span className="text-[#9aa39c]">Automática</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#19281e]">
                          {prof.defaultPaymentTermDays !== undefined
                            ? `${prof.defaultPaymentTermDays} días`
                            : '15 días'}
                        </div>
                        <div className="text-[11px] text-[#647067]">
                          {prof.defaultPaymentMethod || 'Transferencia'}
                          {prof.defaultBranch ? ` · ${prof.defaultBranch}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openModal(undefined, prof)}
                            className="p-1.5 text-[#19281e] hover:bg-[#e6f0e9] rounded-lg transition-colors"
                            title="Editar parámetros"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(prof)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Eliminar parámetro"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de creación / edición de perfil */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#e6e2d8] w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#e6e2d8] bg-[#faf9f5]">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wider text-[#19281e]">
                  {editing ? 'Editar Parámetros del Proveedor' : 'Parametrizar Proveedor'}
                </h4>
                <p className="text-[11px] text-[#647067]">
                  Estos valores se completarán solos cada vez que cargues una factura suya.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-[#647067] hover:text-[#19281e] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Nombre / Razón Social *
                  </label>
                  <input
                    type="text"
                    required
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Ej: Transporte Andino / Pampero / EDEMSA"
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg focus:outline-none focus:border-[#19281e]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    CUIT (para detectar en escaneo)
                  </label>
                  <input
                    type="text"
                    value={cuit}
                    onChange={(e) => setCuit(e.target.value)}
                    placeholder="30-12345678-9"
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg font-mono focus:outline-none focus:border-[#19281e]"
                  />
                </div>
              </div>

              {/* Rol principal del proveedor */}
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1.5">
                  ¿Qué nos factura habitualmente?
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['compra_mercaderia', 'transporte_flete', 'gasto_servicio'] as ExpenseInvoiceRole[]).map(
                    (roleKey) => {
                      const m = ROLE_META[roleKey];
                      const Icon = m.icon;
                      const active = defaultInvoiceRole === roleKey;
                      return (
                        <button
                          key={roleKey}
                          type="button"
                          onClick={() => handleRoleChange(roleKey)}
                          className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border text-center transition-all ${
                            active
                              ? 'bg-[#19281e] text-white border-[#19281e]'
                              : 'bg-[#faf9f5] text-[#19281e] border-[#e6e2d8] hover:border-[#19281e]/40'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span className="text-[11px] font-bold">{m.short}</span>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Rubro / Categoría de Costo
                  </label>
                  <select
                    value={defaultCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setDefaultCategory(nextCat);
                      setDefaultAccountCode(
                        inferAccountCodeForCategory(nextCat, defaultInvoiceRole, chart)
                      );
                    }}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white focus:outline-none focus:border-[#19281e]"
                  >
                    {categoryNames.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Cuenta Contable Asociada
                  </label>
                  <select
                    value={defaultAccountCode}
                    onChange={(e) => setDefaultAccountCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white focus:outline-none focus:border-[#19281e]"
                  >
                    {chart.map((acc) => (
                      <option key={acc.code} value={acc.code}>
                        {acc.code} · {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Tipo de Costo
                  </label>
                  <select
                    value={defaultCostType}
                    onChange={(e) => setDefaultCostType(e.target.value as ExpenseType)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    <option value="Fijo">Costo Fijo</option>
                    <option value="Variable">Costo Variable</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Impacto en Costeo
                  </label>
                  <select
                    value={defaultCostNature}
                    onChange={(e) => setDefaultCostNature(e.target.value as ExpenseCostNature)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    <option value="indirecto">Indirecto (Estructura)</option>
                    <option value="directo">Directo (A Productos)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Tipo Comprobante
                  </label>
                  <select
                    value={defaultInvoiceType}
                    onChange={(e) => setDefaultInvoiceType(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    {INVOICE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Plazo Vto. (días)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="365"
                    value={defaultPaymentTermDays}
                    onChange={(e) => setDefaultPaymentTermDays(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Medio de Pago Habitual
                  </label>
                  <select
                    value={defaultPaymentMethod}
                    onChange={(e) => setDefaultPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                    Sucursal Habitual
                  </label>
                  <select
                    value={defaultBranch}
                    onChange={(e) => setDefaultBranch(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                  >
                    {branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-3 bg-[#faf9f5] border border-[#e6e2d8] rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={defaultExcludeVat21}
                  onChange={(e) => setDefaultExcludeVat21(e.target.checked)}
                  className="rounded border-[#dcd7cb]"
                />
                <span className="text-xs text-[#19281e]">
                  <strong>Descontar 21% IVA por defecto</strong> al prorratear fletes/costos directos sobre productos
                </span>
              </label>

              <div className="p-3 bg-[#fdfaf3] border border-[#e6dec8] rounded-lg space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRecurringMonthly}
                    onChange={(e) => setIsRecurringMonthly(e.target.checked)}
                    className="rounded border-[#dcd7cb] accent-[#19281e]"
                  />
                  <span className="text-xs text-[#19281e]">
                    <strong>Gasto Fijo Mensual recurrente</strong> (aparece en el Generador de Fijos del Mes)
                  </span>
                </label>
                {isRecurringMonthly && (
                  <div className="pl-6">
                    <label className="block text-[10px] font-bold uppercase text-[#7a5a18] mb-1">
                      Monto mensual estimado ($) — opcional
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={defaultMonthlyAmount}
                      onChange={(e) => setDefaultMonthlyAmount(e.target.value)}
                      placeholder="Ej: 450000 (si queda vacío usa la última factura)"
                      className="w-full sm:w-72 px-3 py-1.5 text-xs border border-[#dcd7cb] rounded-lg bg-white"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-[#556158] mb-1">
                  Notas internas (opcional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej: CBU, contacto pagos, condición habitual..."
                  className="w-full px-3 py-2 text-xs border border-[#dcd7cb] rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#efeae0]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-[#556158] hover:bg-[#f5f3ec] rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#19281e] text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-[#24382b] disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving ? 'Guardando...' : 'Guardar Parámetros'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
