import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EmployeeAccount,
  NotificationRoutingConfig,
  NotificationSettings,
  NotificationTypeKey,
  PriceSectorKey,
  PricingModuleConfig,
  RegisteredUser,
  UserSession,
} from '../../types';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  getOrderedPriceSectors,
} from '../../utils/pricingEngine';
import {
  DEFAULT_MONITORED_COST_SECTORS,
  resolveStalePriceAlertSettings,
} from '../../utils/pricingFormulaHelpers';
import {
  savePricingModuleConfig,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import {
  saveNotificationRoutingConfig,
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
  subscribeToNotificationRoutingConfig,
} from '../../services/firebase';
import {
  ALL_NOTIFICATION_TYPE_KEYS,
  collectAssignableNotificationAccounts,
  DEFAULT_NOTIFICATION_ROUTING_CONFIG,
  getDefaultNotificationEnabledForRole,
  getRecipientsForNotification,
  hasExplicitNotificationOverride,
  isNotificationEnabledForAccount,
  NOTIFICATION_CATALOG,
  NOTIFICATION_CATEGORY_LABELS,
  NotificationAssignableAccount,
  NotificationCategoryKey,
  normalizeNotificationRoutingConfig,
} from '../../utils/notificationRouting';
import {
  Bell,
  Save,
  Check,
  Clock,
  ShieldCheck,
  Tag,
  Users,
  Search,
  RotateCcw,
  Sliders,
  CheckCircle2,
  XCircle,
} from 'lucide-react';

interface AdminNotificationsTabProps {
  triggerSaveNotice: () => void;
  userSession?: UserSession | null;
}

const ROLE_BADGE_STYLES: Record<NotificationAssignableAccount['role'], string> = {
  admin: 'bg-[#18231C] text-[#FDB813] border-[#18231C]',
  encargado: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  local: 'bg-teal-50 text-teal-900 border-teal-300',
  vendedor: 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]',
  sucursal: 'bg-amber-50 text-amber-900 border-amber-300',
};

export const AdminNotificationsTab: React.FC<AdminNotificationsTabProps> = ({
  triggerSaveNotice,
  userSession,
}) => {
  const [routing, setRouting] = useState<NotificationRoutingConfig>(
    DEFAULT_NOTIFICATION_ROUTING_CONFIG
  );
  const [pricingConfig, setPricingConfig] = useState<PricingModuleConfig>(
    DEFAULT_PRICING_MODULE_CONFIG
  );
  const [employees, setEmployees] = useState<EmployeeAccount[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>([]);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filtros de matriz
  const [categoryFilter, setCategoryFilter] = useState<'all' | NotificationCategoryKey>('all');
  const [accountSearch, setAccountSearch] = useState('');
  const [focusedNotifKey, setFocusedNotifKey] = useState<NotificationTypeKey | null>(null);
  const matrixSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const uRouting = subscribeToNotificationRoutingConfig((cfg) => {
      setRouting(normalizeNotificationRoutingConfig(cfg));
    });
    const uPricing = subscribeToPricingModuleConfig((cfg) => {
      setPricingConfig(cfg);
      const resolved = resolveStalePriceAlertSettings(cfg);
      setRouting((prev) => ({
        ...prev,
        stalePriceDays: prev.updatedAt ? prev.stalePriceDays : resolved.thresholdDays,
        stalePriceSectors:
          prev.updatedAt && prev.stalePriceSectors?.length
            ? prev.stalePriceSectors
            : resolved.monitoredSectors,
      }));
    });
    const uEmps = subscribeToFirestoreEmployees(setEmployees);
    const uUsers = subscribeToFirestoreUsers(setRegisteredUsers);

    return () => {
      uRouting();
      uPricing();
      uEmps();
      uUsers();
    };
  }, []);

  const accounts = useMemo(
    () => collectAssignableNotificationAccounts(employees, registeredUsers),
    [employees, registeredUsers]
  );

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((acc) => {
      const hay = `${acc.name} ${acc.email} ${acc.roleLabel} ${acc.branch || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [accounts, accountSearch]);

  const visibleCatalog = useMemo(() => {
    if (categoryFilter === 'all') return NOTIFICATION_CATALOG;
    return NOTIFICATION_CATALOG.filter((n) => n.category === categoryFilter);
  }, [categoryFilter]);

  const monitoredSectors: PriceSectorKey[] =
    Array.isArray(routing.stalePriceSectors) && routing.stalePriceSectors.length > 0
      ? (routing.stalePriceSectors as PriceSectorKey[])
      : DEFAULT_MONITORED_COST_SECTORS;

  const toggleMonitoredSector = (sec: PriceSectorKey) => {
    const set = new Set<string>(monitoredSectors);
    if (set.has(sec)) set.delete(sec);
    else set.add(sec);
    setRouting((prev) => ({
      ...prev,
      stalePriceSectors: Array.from(set),
    }));
  };

  const handleToggleGlobal = (typeKey: NotificationTypeKey, enabled: boolean) => {
    setRouting((prev) => ({
      ...prev,
      globalEnabled: {
        ...prev.globalEnabled,
        [typeKey]: enabled,
      },
    }));
  };

  const handleToggleAccountCell = (
    account: NotificationAssignableAccount,
    typeKey: NotificationTypeKey
  ) => {
    const currentlyEnabled = isNotificationEnabledForAccount(typeKey, account, routing);
    const nextVal = !currentlyEnabled;
    const defaultVal = getDefaultNotificationEnabledForRole(typeKey, account.role);

    setRouting((prev) => {
      const nextOverrides = { ...(prev.accountOverrides || {}) };
      const accMap = { ...(nextOverrides[account.accountKey] || {}) };
      if (nextVal === defaultVal) {
        delete accMap[typeKey];
      } else {
        accMap[typeKey] = nextVal;
      }
      if (Object.keys(accMap).length === 0) {
        delete nextOverrides[account.accountKey];
      } else {
        nextOverrides[account.accountKey] = accMap;
      }

      // Si el usuario activa manualmente a alguien y el tipo estaba apagado globalmente, encendemos el global
      const nextGlobal = { ...(prev.globalEnabled || {}) };
      if (nextVal && nextGlobal[typeKey] === false) {
        nextGlobal[typeKey] = true;
      }

      return {
        ...prev,
        globalEnabled: nextGlobal,
        accountOverrides: nextOverrides,
      };
    });
  };

  const handleApplyAudiencePresetForType = (
    typeKey: NotificationTypeKey,
    preset: 'admins' | 'admins_and_encargados' | 'all' | 'none' | 'default'
  ) => {
    setRouting((prev) => {
      const nextOverrides = { ...(prev.accountOverrides || {}) };
      const nextGlobal = { ...(prev.globalEnabled || {}) };

      if (preset === 'none') {
        nextGlobal[typeKey] = false;
        return { ...prev, globalEnabled: nextGlobal };
      }

      nextGlobal[typeKey] = true;
      accounts.forEach((acc) => {
        const accMap = { ...(nextOverrides[acc.accountKey] || {}) };
        if (preset === 'default') {
          delete accMap[typeKey];
        } else {
          const desired =
            preset === 'all'
              ? true
              : preset === 'admins'
                ? acc.role === 'admin'
                : acc.role === 'admin' || acc.role === 'encargado' || acc.role === 'local';
          const defVal = getDefaultNotificationEnabledForRole(typeKey, acc.role);
          if (desired === defVal) delete accMap[typeKey];
          else accMap[typeKey] = desired;
        }
        if (Object.keys(accMap).length === 0) delete nextOverrides[acc.accountKey];
        else nextOverrides[acc.accountKey] = accMap;
      });

      return {
        ...prev,
        globalEnabled: nextGlobal,
        accountOverrides: nextOverrides,
      };
    });
  };

  const handleApplyAccountPreset = (
    account: NotificationAssignableAccount,
    preset: 'all' | 'critical' | 'none' | 'default'
  ) => {
    setRouting((prev) => {
      const nextOverrides = { ...(prev.accountOverrides || {}) };
      if (preset === 'default') {
        delete nextOverrides[account.accountKey];
        return { ...prev, accountOverrides: nextOverrides };
      }

      const accMap: Partial<Record<NotificationTypeKey, boolean>> = {};
      NOTIFICATION_CATALOG.forEach((entry) => {
        const desired =
          preset === 'all'
            ? true
            : preset === 'none'
              ? false
              : entry.priority === 'critical';
        const defVal = getDefaultNotificationEnabledForRole(entry.key, account.role);
        if (desired !== defVal) {
          accMap[entry.key] = desired;
        }
      });

      if (Object.keys(accMap).length === 0) delete nextOverrides[account.accountKey];
      else nextOverrides[account.accountKey] = accMap;

      return { ...prev, accountOverrides: nextOverrides };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const stalePriceDays = Math.max(1, Number(routing.stalePriceDays) || 60);
      const staleQuoteDays = Math.max(1, Number(routing.staleQuoteDays) || 7);

      const nextRouting: NotificationRoutingConfig = {
        ...routing,
        staleQuoteDays,
        stalePriceDays,
        stalePriceSectors: monitoredSectors,
        updatedBy: userSession?.name || userSession?.email || 'Administrador',
        updatedAt: new Date().toISOString(),
      };

      // 1. Guardar matriz completa en Firestore (app_settings/notification_routing)
      await saveNotificationRoutingConfig(nextRouting);

      // 2. Sincronizar settings legados de localStorage (compatibilidad con CRM bell)
      const legacySettings: NotificationSettings = {
        staleQuoteDays,
        notifyNewQuotes: nextRouting.globalEnabled.new_quotes !== false,
        notifyStaleOrders: nextRouting.globalEnabled.stale_orders !== false,
        notifyBlockedOrders: nextRouting.globalEnabled.blocked_orders !== false,
        notifyPendingVisits: nextRouting.globalEnabled.order_reminders !== false,
        notifyMissingOrderAmounts: nextRouting.globalEnabled.missing_order_amounts !== false,
        notifyStalePrices: nextRouting.globalEnabled.stale_prices !== false,
        stalePriceDays,
        stalePriceSectors: monitoredSectors,
      };
      try {
        localStorage.setItem('pampero_notification_settings', JSON.stringify(legacySettings));
      } catch {}

      // 3. Sincronizar umbrales de costos con pricing_module_config
      await savePricingModuleConfig({
        ...pricingConfig,
        stalePriceAlertEnabled: nextRouting.globalEnabled.stale_prices !== false,
        stalePriceAlertDays: stalePriceDays,
        stalePriceAlertSectors: monitoredSectors,
      });

      setSavedSuccess(true);
      triggerSaveNotice();
      setTimeout(() => setSavedSuccess(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const stalePriceRecipients = useMemo(
    () => getRecipientsForNotification('stale_prices', accounts, routing),
    [accounts, routing]
  );

  return (
    <div className="p-4 sm:p-6 space-y-6 animate-fadeIn">
      {/* Encabezado */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-base uppercase tracking-wider text-[#18231C]">
              Centro de Notificaciones & Destinatarios por Cuenta
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Revisá todas las notificaciones que existen en el sistema ({NOTIFICATION_CATALOG.length} alertas), configurá los umbrales de días y decidí exactamente a qué cuenta le llega cada aviso.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {savedSuccess && (
            <span className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-xs text-xs font-bold inline-flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" /> Guardado en vivo
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs inline-flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4 text-[#FDB813]" />
            <span>{saving ? 'Guardando...' : 'Guardar Destinatarios'}</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* BLOQUE 1: Umbrales de días (Costos sin actualizar + Pedidos estancados) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Costos / Precios sin actualizar */}
          <div className="p-5 bg-white border border-[#DCD4C9] rounded-xs space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#ECE5DC] pb-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xs bg-amber-50 text-[#B9522F] shrink-0">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
                    Costos / Precios sin actualizar
                  </h4>
                  <p className="text-[11px] text-[#6F6860] mt-0.5">
                    Sincronizado con el semáforo de Listas de Precios.
                  </p>
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={routing.globalEnabled.stale_prices !== false}
                  onChange={(e) => handleToggleGlobal('stale_prices', e.target.checked)}
                  className="accent-[#18231C]"
                />
                <span>Activa</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="admin-stale-price-days" className="text-xs font-bold text-[#18231C]">
                Avisar cuando pasen más de:
              </label>
              <input
                id="admin-stale-price-days"
                type="number"
                min={1}
                max={365}
                value={routing.stalePriceDays}
                onChange={(e) =>
                  setRouting((prev) => ({
                    ...prev,
                    stalePriceDays: Math.max(1, Number(e.target.value) || 60),
                  }))
                }
                className="w-20 px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-sm font-mono font-bold text-[#18231C] focus:border-[#18231C] outline-none"
              />
              <span className="text-xs font-semibold text-[#18231C]">días sin cambio de costo</span>
            </div>

            {/* Quién recibe hoy esta alerta de costos */}
            <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#B9522F]" />
                  A quién se le avisa hoy ({stalePriceRecipients.length}):
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleApplyAudiencePresetForType('stale_prices', 'admins')}
                    className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
                  >
                    Solo Admins
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyAudiencePresetForType('stale_prices', 'admins_and_encargados')
                    }
                    className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
                  >
                    + Encargados
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const enabled = isNotificationEnabledForAccount('stale_prices', acc, routing);
                  return (
                    <button
                      key={`stale-chip-${acc.accountKey}`}
                      type="button"
                      onClick={() => handleToggleAccountCell(acc, 'stale_prices')}
                      className={`px-2 py-1 rounded-xs border text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        enabled
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:border-[#18231C]'
                      }`}
                      title={`Clic para ${enabled ? 'quitar' : 'agregar'} a ${acc.name} en la alerta de costos sin actualizar`}
                    >
                      {enabled ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3 h-3 text-neutral-400" />
                      )}
                      <span>{acc.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rubros monitoreados */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                  Rubros monitoreados ({monitoredSectors.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRouting((prev) => ({
                      ...prev,
                      stalePriceSectors: [...DEFAULT_MONITORED_COST_SECTORS],
                    }))
                  }
                  className="text-[11px] font-bold text-[#B9522F] hover:underline cursor-pointer"
                >
                  Restaurar principales
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {getOrderedPriceSectors(pricingConfig).map((sec) => {
                  const rule = pricingConfig.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                  const active = monitoredSectors.includes(sec);
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => toggleMonitoredSector(sec)}
                      className={`px-2 py-1 rounded-xs border text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-[#FAF8F5] text-[#6F6860] border-[#DCD4C9] hover:border-[#18231C]'
                      }`}
                    >
                      {rule?.shortLabel || sec}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Cotizaciones & Pedidos Estancados */}
          <div className="p-5 bg-white border border-[#DCD4C9] rounded-xs space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#ECE5DC] pb-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xs bg-amber-50 text-amber-700 shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C]">
                    Umbral de Pedidos / Cotizaciones Estancadas
                  </h4>
                  <p className="text-[11px] text-[#6F6860] mt-0.5">
                    Marca en rojo y notifica pedidos que no avanzan de etapa durante más de este tiempo.
                  </p>
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={routing.globalEnabled.stale_orders !== false}
                  onChange={(e) => handleToggleGlobal('stale_orders', e.target.checked)}
                  className="accent-[#18231C]"
                />
                <span>Activa</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="admin-stale-quote-days" className="text-xs font-bold text-[#18231C]">
                Avisar después de:
              </label>
              <input
                id="admin-stale-quote-days"
                type="number"
                min={1}
                max={60}
                value={routing.staleQuoteDays}
                onChange={(e) =>
                  setRouting((prev) => ({
                    ...prev,
                    staleQuoteDays: Math.max(1, Number(e.target.value) || 7),
                  }))
                }
                className="w-20 px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-sm font-mono font-bold text-[#18231C] focus:border-[#18231C] outline-none"
              />
              <span className="text-xs font-semibold text-[#18231C]">días corridos sin movimiento</span>
              <span className="text-[11px] text-[#8C827A]">(Recomendado: 5 a 7 días)</span>
            </div>

            <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1.5 text-[11px] text-[#4A453F]">
              <p className="font-bold text-[#18231C] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                Cómo funciona el control de destinatarios:
              </p>
              <p>
                1. Cada notificación tiene un interruptor <strong>Global</strong>: si lo apagás, no le llega a nadie.
              </p>
              <p>
                2. En la matriz de abajo podés tildar o destildar exactamente qué alertas recibe cada cuenta (<strong>Administradores como Joaquín y Gustavo Nievas, Encargados y Vendedores</strong>).
              </p>
              <p>
                3. Los cambios se sincronizan en tiempo real con la campanita del Hub para todo el equipo.
              </p>
            </div>
          </div>
        </div>

        {/* BLOQUE 2: Catálogo de todas las notificaciones del sistema */}
        <div className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#B9522F]" />
                Catálogo Completo de Notificaciones del Sistema ({NOTIFICATION_CATALOG.length})
              </h4>
              <p className="text-[11px] text-[#6F6860] mt-0.5">
                Activá o desactivá cada tipo globalmente y mirá de un vistazo quiénes la reciben hoy.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todas (13)' },
                  { id: 'precios_finanzas', label: 'Precios & Caja' },
                  { id: 'comercial', label: 'Comercial' },
                  { id: 'gestion', label: 'Gestión' },
                  { id: 'equipo', label: 'Tareas & Chat' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-xs text-[11px] font-bold border transition-colors cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#ECE5DC]">
            {visibleCatalog.map((entry) => {
              const globalOn = routing.globalEnabled[entry.key] !== false;
              const recipients = getRecipientsForNotification(entry.key, accounts, routing);
              const isFocused = focusedNotifKey === entry.key;

              return (
                <div
                  key={entry.key}
                  className={`px-5 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors ${
                    !globalOn
                      ? 'bg-neutral-50 opacity-70'
                      : isFocused
                        ? 'bg-amber-50/50'
                        : 'hover:bg-[#FAF8F5]'
                  }`}
                >
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Activar globalmente ${entry.label}`}
                      checked={globalOn}
                      onChange={(e) => handleToggleGlobal(entry.key, e.target.checked)}
                      className="mt-1 accent-[#18231C] cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#18231C]">{entry.label}</span>
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#FAF8F5] border border-[#DCD4C9] text-[#6F6860] rounded-xs">
                          {entry.categoryLabel}
                        </span>
                        <span className="text-[10px] text-[#6F6860]">
                          Por defecto: <strong>{entry.defaultAudienceLabel}</strong>
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6F6860] mt-0.5">{entry.description}</p>
                      <div className="flex flex-wrap items-center gap-1 mt-1.5">
                        <span className="text-[10px] font-bold uppercase text-[#6F6860] mr-1">
                          Reciben ({recipients.length}):
                        </span>
                        {!globalOn || recipients.length === 0 ? (
                          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-xs">
                            Nadie (desactivada)
                          </span>
                        ) : recipients.length <= 5 ? (
                          recipients.map((r) => (
                            <span
                              key={r.accountKey}
                              className="text-[10px] font-bold text-[#18231C] bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-xs"
                            >
                              {r.name}
                            </span>
                          ))
                        ) : (
                          <>
                            {recipients.slice(0, 4).map((r) => (
                              <span
                                key={r.accountKey}
                                className="text-[10px] font-bold text-[#18231C] bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-xs"
                              >
                                {r.name}
                              </span>
                            ))}
                            <span className="text-[10px] font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 rounded-xs">
                              +{recipients.length - 4} más
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Presets rápidos para esta notificación */}
                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApplyAudiencePresetForType(entry.key, 'admins')}
                      className="px-2 py-1 text-[10px] font-bold bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs cursor-pointer"
                    >
                      Solo Admins
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleApplyAudiencePresetForType(entry.key, 'admins_and_encargados')
                      }
                      className="px-2 py-1 text-[10px] font-bold bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs cursor-pointer"
                    >
                      Admins + Enc.
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyAudiencePresetForType(entry.key, 'all')}
                      className="px-2 py-1 text-[10px] font-bold bg-white hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs cursor-pointer"
                    >
                      Todos
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = isFocused ? null : entry.key;
                        setFocusedNotifKey(next);
                        if (next) {
                          matrixSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                      }}
                      className={`px-2 py-1 text-[10px] font-bold border rounded-xs cursor-pointer ${
                        isFocused
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-[#FAF8F5] text-[#B9522F] border-[#DCD4C9] hover:border-[#B9522F]'
                      }`}
                    >
                      Elegir cuentas
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* BLOQUE 3: Matriz Interactiva Cuentas × Notificaciones */}
        <div ref={matrixSectionRef} className="bg-white border border-[#DCD4C9] rounded-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-[#18231C] text-[#F5F2EC] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-xs uppercase tracking-wider flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FDB813]" />
                Matriz de Destinatarios: Cuentas × Notificaciones ({accounts.length} cuentas activas)
              </h4>
              <p className="text-[11px] text-[#DCD4C9] mt-0.5">
                Hacé clic en cualquier casilla para encender o apagar esa notificación para una cuenta puntual. Las celdas con borde dorado tienen regla personalizada.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Buscar cuenta..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-white text-[#18231C] border border-[#DCD4C9] rounded-xs outline-none w-48"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  setRouting((prev) => ({
                    ...prev,
                    accountOverrides: {},
                    globalEnabled: { ...DEFAULT_NOTIFICATION_ROUTING_CONFIG.globalEnabled },
                  }))
                }
                className="px-2.5 py-1.5 text-[11px] font-bold bg-white/10 hover:bg-white/20 text-[#F5F2EC] border border-white/20 rounded-xs inline-flex items-center gap-1 cursor-pointer"
                title="Restaurar las reglas por defecto para todas las cuentas"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restaurar defaults</span>
              </button>
            </div>
          </div>

          <div className="overflow-auto max-h-[62vh]">
            <table className="w-full text-left text-xs border-separate border-spacing-0">
              <thead>
                <tr className="bg-[#FAF8F5] text-[#18231C] uppercase text-[10px] font-black tracking-wider">
                  <th className="py-3 px-4 sticky left-0 top-0 z-30 bg-[#FAF8F5] min-w-[230px] shadow-[inset_-1px_0_0_#DCD4C9,inset_0_-2px_0_#DCD4C9]">
                    Cuenta / Rol
                  </th>
                  {visibleCatalog.map((entry) => {
                    const globalOn = routing.globalEnabled[entry.key] !== false;
                    const isFocused = focusedNotifKey === entry.key;
                    return (
                      <th
                        key={`col-${entry.key}`}
                        className={`py-3 px-2 text-center sticky top-0 z-20 whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9] ${
                          isFocused
                            ? 'bg-amber-100 text-[#18231C]'
                            : globalOn
                              ? 'bg-[#FAF8F5]'
                              : 'bg-neutral-100 text-neutral-400 line-through'
                        }`}
                        title={entry.label}
                      >
                        <div>{entry.shortLabel}</div>
                        <span className="text-[9px] font-normal text-[#6F6860] normal-case">
                          {getRecipientsForNotification(entry.key, accounts, routing).length} cta
                        </span>
                      </th>
                    );
                  })}
                  <th className="py-3 px-3 text-center sticky top-0 z-20 bg-[#FAF8F5] whitespace-nowrap shadow-[inset_0_-2px_0_#DCD4C9]">
                    Acciones rápidas
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE5DC]">
                {filteredAccounts.map((acc) => {
                  const enabledCount = ALL_NOTIFICATION_TYPE_KEYS.filter((k) =>
                    isNotificationEnabledForAccount(k, acc, routing)
                  ).length;

                  return (
                    <tr key={acc.accountKey} className="hover:bg-[#FAF8F5]">
                      <td className="py-2.5 px-4 sticky left-0 z-10 bg-white shadow-[inset_-1px_0_0_#ECE5DC]">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-xs shrink-0 ${
                              acc.role === 'admin'
                                ? 'bg-[#18231C] text-[#FDB813]'
                                : 'bg-[#ECE5DC] text-[#18231C]'
                            }`}
                          >
                            {(acc.name || 'U').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-xs text-[#18231C] truncate">
                                {acc.name}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded-xs border ${ROLE_BADGE_STYLES[acc.role]}`}
                              >
                                {acc.isMaster ? 'Admin Maestro' : acc.roleLabel}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono text-[#6F6860] truncate">
                              {acc.email || acc.branch || 'Sin correo'} · {enabledCount}/
                              {ALL_NOTIFICATION_TYPE_KEYS.length} activas
                            </div>
                          </div>
                        </div>
                      </td>

                      {visibleCatalog.map((entry) => {
                        const globalOn = routing.globalEnabled[entry.key] !== false;
                        const enabled = isNotificationEnabledForAccount(entry.key, acc, routing);
                        const isCustom = hasExplicitNotificationOverride(
                          entry.key,
                          acc.accountKey,
                          routing
                        );
                        const isFocused = focusedNotifKey === entry.key;

                        return (
                          <td
                            key={`${acc.accountKey}-${entry.key}`}
                            className={`py-2.5 px-2 text-center ${
                              isFocused ? 'bg-amber-50/70' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleAccountCell(acc, entry.key)}
                              aria-label={`${entry.label} para ${acc.name}: ${enabled ? 'activada' : 'desactivada'}`}
                              title={`${acc.name} · ${entry.label}${
                                isCustom ? ' (Personalizado)' : ' (Por defecto)'
                              }${!globalOn ? ' — Apagada globalmente (clic para activar)' : ''}`}
                              className={`w-7 h-7 rounded-xs border inline-flex items-center justify-center transition-all cursor-pointer ${
                                enabled
                                  ? isCustom
                                    ? 'bg-[#18231C] text-[#FDB813] border-[#FDB813] ring-1 ring-[#FDB813]'
                                    : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                                  : isCustom
                                    ? 'bg-rose-50 text-rose-500 border-amber-400 hover:bg-rose-100'
                                    : 'bg-[#FAF8F5] text-neutral-300 border-[#DCD4C9] hover:border-[#18231C]'
                              }`}
                            >
                              {enabled ? <Check className="w-3.5 h-3.5" /> : '—'}
                            </button>
                          </td>
                        );
                      })}

                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleApplyAccountPreset(acc, 'all')}
                            className="px-2 py-1 text-[10px] font-bold bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#18231C] cursor-pointer"
                          >
                            Todas
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyAccountPreset(acc, 'critical')}
                            className="px-2 py-1 text-[10px] font-bold bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#B9522F] cursor-pointer"
                          >
                            Críticas
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyAccountPreset(acc, 'default')}
                            className="px-2 py-1 text-[10px] font-bold bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[#6F6860] cursor-pointer"
                          >
                            Default
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#18231C] hover:bg-black text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4 text-[#FDB813]" />
            <span>{saving ? 'Guardando...' : 'Guardar Configuración y Destinatarios'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
