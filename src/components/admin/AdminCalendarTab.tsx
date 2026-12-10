import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarHolidayItem,
  CalendarHolidayScope,
  CalendarModuleConfig,
  Promotion,
} from '../../types';
import {
  DEFAULT_ARGENTINA_MENDOZA_DATES,
  DEFAULT_CALENDAR_MODULE_CONFIG,
  getScopeBadgeMeta,
} from '../../data/calendarDatesData';
import {
  saveCalendarHolidaysAndConfig,
  saveFirestorePromotion,
  subscribeToCalendarConfig,
} from '../../services/firebase';
import { fixUtf8Encoding, sanitizeObjectEncoding } from '../../utils/encodingUtils';
import {
  Calendar,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Megaphone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface AdminCalendarTabProps {
  promotions: Promotion[];
  onUpdatePromotions: (newPromos: Promotion[]) => void;
  setPromotions?: React.Dispatch<React.SetStateAction<Promotion[]>>;
  triggerSaveNotice: () => void;
}

type AdminCalSubTab = 'dates' | 'banners';

export const AdminCalendarTab: React.FC<AdminCalendarTabProps> = ({
  promotions,
  onUpdatePromotions,
  setPromotions,
  triggerSaveNotice,
}) => {
  const [subTab, setSubTab] = useState<AdminCalSubTab>('dates');
  const [holidays, setHolidays] = useState<CalendarHolidayItem[]>(DEFAULT_ARGENTINA_MENDOZA_DATES);
  const [config, setConfig] = useState<CalendarModuleConfig>(DEFAULT_CALENDAR_MODULE_CONFIG);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'argentina' | 'mendoza' | 'local' | 'comercial'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit Modal
  const [editingItem, setEditingItem] = useState<CalendarHolidayItem | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [formRecurring, setFormRecurring] = useState(true);
  const [formScope, setFormScope] = useState<CalendarHolidayScope>('mendoza');
  const [formCategory, setFormCategory] = useState<CalendarHolidayItem['category']>('fecha_importante');
  const [formDescription, setFormDescription] = useState('');
  const [formMarketingIdea, setFormMarketingIdea] = useState('');
  const [formLinkedPromoId, setFormLinkedPromoId] = useState('');

  useEffect(() => {
    const unsub = subscribeToCalendarConfig((data) => {
      if (Array.isArray(data.holidays) && data.holidays.length > 0) {
        setHolidays(data.holidays);
      }
      if (data.config) {
        setConfig({ ...DEFAULT_CALENDAR_MODULE_CONFIG, ...data.config });
      }
    });
    return () => unsub();
  }, []);

  const showToast = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3500);
  };

  const persistCalendarState = async (
    nextHolidays: CalendarHolidayItem[],
    nextConfig: CalendarModuleConfig,
    noticeText?: string
  ) => {
    setIsSaving(true);
    setHolidays(nextHolidays);
    setConfig(nextConfig);
    try {
      await saveCalendarHolidaysAndConfig(nextHolidays, nextConfig);
      triggerSaveNotice();
      if (noticeText) showToast(noticeText);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleConfigKey = (key: keyof CalendarModuleConfig, val: boolean | string) => {
    const nextConfig: CalendarModuleConfig = { ...config, [key]: val };
    persistCalendarState(holidays, nextConfig, 'Preferencia guardada.');
  };

  const handleToggleHolidayActive = (id: string) => {
    const nextHolidays = holidays.map((h) => (h.id === id ? { ...h, active: !h.active } : h));
    persistCalendarState(nextHolidays, config);
  };

  const handleMergeOfficialDefaults = () => {
    const existingIds = new Set(holidays.map((h) => h.id));
    const missing = DEFAULT_ARGENTINA_MENDOZA_DATES.filter((d) => !existingIds.has(d.id));
    if (missing.length === 0) {
      showToast('Ya están cargadas todas las fechas oficiales.');
      return;
    }
    persistCalendarState(
      [...holidays, ...missing],
      config,
      `Se agregaron ${missing.length} fechas oficiales faltantes.`
    );
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setIsCreating(true);
    setFormTitle('');
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormRecurring(true);
    setFormScope('mendoza');
    setFormCategory('fecha_importante');
    setFormDescription('');
    setFormMarketingIdea('');
    setFormLinkedPromoId('');
  };

  const openEditModal = (item: CalendarHolidayItem) => {
    setEditingItem(item);
    setIsCreating(true);
    setFormTitle(fixUtf8Encoding(item.title));
    setFormDate(item.date);
    setFormRecurring(Boolean(item.recurringAnnual));
    setFormScope(item.scope);
    setFormCategory(item.category);
    setFormDescription(fixUtf8Encoding(item.description || ''));
    setFormMarketingIdea(fixUtf8Encoding(item.marketingIdea || ''));
    setFormLinkedPromoId(item.linkedPromotionId || '');
  };

  const handleSaveHolidayForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDate) return;

    const payload: CalendarHolidayItem = sanitizeObjectEncoding({
      id: editingItem ? editingItem.id : `cal-${Date.now()}`,
      title: formTitle.trim(),
      date: formDate,
      recurringAnnual: formRecurring,
      scope: formScope,
      category: formCategory,
      description: formDescription.trim() || undefined,
      marketingIdea: formMarketingIdea.trim() || undefined,
      linkedPromotionId: formLinkedPromoId || undefined,
      active: editingItem ? editingItem.active : true,
    });

    const nextHolidays = editingItem
      ? holidays.map((h) => (h.id === editingItem.id ? payload : h))
      : [payload, ...holidays];

    setIsCreating(false);
    setEditingItem(null);
    persistCalendarState(nextHolidays, config, 'Fecha guardada.');
  };

  const handleDeleteHolidayConfirmed = (id: string) => {
    setConfirmDeleteId(null);
    const nextHolidays = holidays.filter((h) => h.id !== id);
    persistCalendarState(nextHolidays, config, 'Fecha eliminada.');
  };

  const handleTogglePromotionLive = async (promo: Promotion) => {
    const updatedPromo: Promotion = sanitizeObjectEncoding({
      ...promo,
      active: !promo.active,
    });
    const nextPromos = promotions.map((p) => (p.id === promo.id ? updatedPromo : p));
    if (setPromotions) setPromotions(nextPromos);
    onUpdatePromotions(nextPromos);
    try {
      localStorage.setItem('pampero_catalog_promotions', JSON.stringify(nextPromos));
    } catch {}
    await saveFirestorePromotion(updatedPromo);
    triggerSaveNotice();
    showToast(updatedPromo.active ? 'Banner activado en el catálogo.' : 'Banner pausado.');
  };

  const handleUpdatePromoScheduleOrHoliday = async (promo: Promotion, patch: Partial<Promotion>) => {
    const updatedPromo: Promotion = sanitizeObjectEncoding({ ...promo, ...patch });
    const nextPromos = promotions.map((p) => (p.id === promo.id ? updatedPromo : p));
    if (setPromotions) setPromotions(nextPromos);
    onUpdatePromotions(nextPromos);
    try {
      localStorage.setItem('pampero_catalog_promotions', JSON.stringify(nextPromos));
    } catch {}
    await saveFirestorePromotion(updatedPromo);
    triggerSaveNotice();
  };

  const filteredHolidays = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return holidays
      .filter((h) => {
        if (scopeFilter === 'argentina' && h.scope !== 'argentina') return false;
        if (scopeFilter === 'mendoza' && h.scope !== 'mendoza') return false;
        if (scopeFilter === 'local' && h.scope !== 'ciudad' && h.scope !== 'maipu' && h.scope !== 'lujan') {
          return false;
        }
        if (scopeFilter === 'comercial' && h.scope !== 'comercial') return false;
        if (
          q &&
          !fixUtf8Encoding(h.title).toLowerCase().includes(q) &&
          !fixUtf8Encoding(h.description || '').toLowerCase().includes(q) &&
          !h.date.includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.date.slice(5) || a.date).localeCompare(b.date.slice(5) || b.date));
  }, [holidays, scopeFilter, searchQuery]);

  const activePromosCount = promotions.filter((p) => p.active).length;

  return (
    <div className="space-y-4">
      {/* Header + 2-Tab Switcher */}
      <div className="bg-white px-5 py-4 rounded-xs border border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Calendar className="w-5 h-5 text-[#B9522F] shrink-0" />
          <div>
            <h3 className="font-display font-bold text-base text-[#18231C]">
              Configuración del Calendario
            </h3>
            <p className="text-xs text-[#6F6860]">
              Elegí qué feriados se muestran y gestioná fechas clave o banners vinculados.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center p-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
            <button
              type="button"
              onClick={() => setSubTab('dates')}
              className={`px-3 py-1.5 text-xs font-bold rounded-xs cursor-pointer transition-colors whitespace-nowrap ${
                subTab === 'dates' ? 'bg-[#18231C] text-white' : 'text-[#5C534A] hover:text-[#18231C]'
              }`}
            >
              Feriados y opciones ({holidays.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('banners')}
              className={`px-3 py-1.5 text-xs font-bold rounded-xs cursor-pointer transition-colors whitespace-nowrap ${
                subTab === 'banners' ? 'bg-[#18231C] text-white' : 'text-[#5C534A] hover:text-[#18231C]'
              }`}
            >
              Banners del catálogo ({activePromosCount})
            </button>
          </div>

          {subTab === 'dates' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold rounded-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva fecha</span>
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xs text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* === SUBTAB 1: OPTIONS + DATES LIST === */}
      {subTab === 'dates' && (
        <div className="space-y-4">
          {/* Clean Horizontal Preferences Bar */}
          <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#18231C]">Qué se muestra en el calendario</span>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleMergeOfficialDefaults}
                className="text-xs font-semibold text-[#6F6860] hover:text-[#18231C] flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restaurar feriados oficiales</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {[
                { key: 'showArgentinaHolidays' as const, label: 'Feriados nacionales' },
                { key: 'showMendozaHolidays' as const, label: 'Fechas de Mendoza' },
                { key: 'showLocalHolidays' as const, label: 'Ciudad / Maipú / Luján' },
                { key: 'showCommercialDates' as const, label: 'Fechas comerciales' },
                { key: 'allowStaffCreateEvents' as const, label: 'Equipo puede crear eventos' },
              ].map((opt) => {
                const active = Boolean(config[opt.key]);
                return (
                  <label
                    key={opt.key}
                    className={`px-3 py-2 rounded-xs border cursor-pointer flex items-center gap-2 transition-colors ${
                      active
                        ? 'bg-[#FAF8F5] border-[#18231C] text-[#18231C] font-semibold'
                        : 'bg-white border-[#DCD4C9] text-[#6F6860]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) => handleToggleConfigKey(opt.key, e.target.checked)}
                      className="accent-[#18231C] w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Filter & Clean Table of Dates */}
          <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#ECE5DC] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { key: 'all' as const, label: 'Todas' },
                  { key: 'argentina' as const, label: 'Argentina' },
                  { key: 'mendoza' as const, label: 'Mendoza' },
                  { key: 'local' as const, label: 'Locales' },
                  { key: 'comercial' as const, label: 'Comerciales' },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setScopeFilter(f.key)}
                    className={`px-3 py-1.5 rounded-xs text-xs font-semibold border cursor-pointer transition-colors ${
                      scopeFilter === f.key
                        ? 'bg-[#18231C] text-white border-[#18231C]'
                        : 'bg-white text-[#5C534A] border-[#DCD4C9] hover:text-[#18231C]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-[#8C827A] absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar fecha..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]"
                />
              </div>
            </div>

            <div className="divide-y divide-[#ECE5DC]">
              {filteredHolidays.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#6F6860]">
                  No se encontraron fechas con ese filtro.
                </div>
              ) : (
                filteredHolidays.map((item) => {
                  const meta = getScopeBadgeMeta(item.scope);
                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors hover:bg-[#FAF8F5] ${
                        item.active ? '' : 'opacity-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="font-mono text-xs font-bold text-[#18231C] tabular-nums w-20 shrink-0">
                          {item.recurringAnnual
                            ? `${item.date.slice(8, 10)}/${item.date.slice(5, 7)}`
                            : `${item.date.slice(8, 10)}/${item.date.slice(5, 7)}/${item.date.slice(2, 4)}`}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#18231C] truncate">
                            {fixUtf8Encoding(item.title)}
                          </div>
                          <div className="text-[11px] text-[#6F6860] flex items-center gap-1.5 flex-wrap">
                            <span>{meta.shortLabel}</span>
                            {item.recurringAnnual && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Todos los años</span>
                              </>
                            )}
                            {item.description && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-md">{fixUtf8Encoding(item.description)}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleHolidayActive(item.id)}
                          className="p-1.5 hover:bg-[#ECE5DC] rounded-xs cursor-pointer"
                          title={item.active ? 'Ocultar del calendario' : 'Mostrar en el calendario'}
                        >
                          {item.active ? (
                            <Eye className="w-4 h-4 text-emerald-700" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-[#8C827A]" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-1.5 hover:bg-[#ECE5DC] rounded-xs text-[#18231C] cursor-pointer"
                          title="Editar"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        {confirmDeleteId === item.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteHolidayConfirmed(item.id)}
                            className="px-2 py-1 text-[11px] font-bold bg-red-600 text-white rounded-xs cursor-pointer"
                          >
                            Borrar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="p-1.5 hover:bg-red-50 rounded-xs text-[#8C827A] hover:text-red-600 cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* === SUBTAB 2: BANNERS LINKED TO CALENDAR === */}
      {subTab === 'banners' && (
        <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] space-y-4">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#B9522F]" />
            <h4 className="font-bold text-sm text-[#18231C]">
              Promociones y banners vinculados al calendario
            </h4>
          </div>

          {promotions.length === 0 ? (
            <div className="p-8 text-center bg-[#FAF8F5] border border-dashed border-[#DCD4C9] rounded-xs text-xs text-[#6F6860]">
              No hay promociones cargadas todavía. Podés crearlas en la pestaña de Promociones.
            </div>
          ) : (
            <div className="divide-y divide-[#ECE5DC] border border-[#DCD4C9] rounded-xs overflow-hidden">
              {promotions.map((promo) => (
                <div
                  key={promo.id}
                  className="p-4 bg-white flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-16 h-12 rounded-xs overflow-hidden border border-[#DCD4C9] bg-neutral-100 shrink-0">
                      {promo.bannerImage ? (
                        <img
                          src={promo.bannerImage}
                          alt={promo.title}
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#18231C] truncate">
                        {fixUtf8Encoding(promo.title)}
                      </div>
                      <div className="text-[11px] text-[#6F6860]">
                        {promo.active ? 'Activo en catálogo' : 'Pausado'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={promo.linkedHolidayId || ''}
                      onChange={(e) =>
                        handleUpdatePromoScheduleOrHoliday(promo, {
                          linkedHolidayId: e.target.value || undefined,
                        })
                      }
                      className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs bg-white text-xs outline-none"
                    >
                      <option value="">Sin fecha vinculada</option>
                      {holidays.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.date.slice(5)} · {fixUtf8Encoding(h.title).slice(0, 28)}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleTogglePromotionLive(promo)}
                      className={`px-3 py-1.5 rounded-xs text-xs font-bold cursor-pointer transition-colors ${
                        promo.active
                          ? 'bg-white border border-red-300 text-red-700 hover:bg-red-50'
                          : 'bg-[#18231C] text-[#FDB813] hover:bg-black'
                      }`}
                    >
                      {promo.active ? 'Pausar' : 'Activar'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Date Modal */}
      {isCreating && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => {
            setIsCreating(false);
            setEditingItem(null);
          }}
        >
          <div
            className="bg-white rounded-xs border border-[#DCD4C9] shadow-xl max-w-md w-full overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <h4 className="font-bold text-sm">
                {editingItem ? 'Editar fecha' : 'Nueva fecha en calendario'}
              </h4>
              <button
                type="button"
                onClick={() => {
                  setIsCreating(false);
                  setEditingItem(null);
                }}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveHolidayForm} className="p-5 space-y-4 text-xs overflow-y-auto">
              <div>
                <label className="block font-bold text-[#18231C] mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ej: Aniversario Pampero Maipú"
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#18231C] mb-1">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs font-mono outline-none focus:border-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#18231C] mb-1">Ámbito</label>
                  <select
                    value={formScope}
                    onChange={(e) => setFormScope(e.target.value as CalendarHolidayScope)}
                    className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none font-semibold"
                  >
                    <option value="argentina">Argentina</option>
                    <option value="mendoza">Mendoza</option>
                    <option value="ciudad">Ciudad de Mendoza</option>
                    <option value="maipu">Maipú</option>
                    <option value="lujan">Luján de Cuyo</option>
                    <option value="comercial">Comercial</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 font-semibold text-[#18231C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formRecurring}
                  onChange={(e) => setFormRecurring(e.target.checked)}
                  className="accent-[#18231C] w-4 h-4 cursor-pointer"
                />
                <span>Se repite todos los años</span>
              </label>

              <div>
                <label className="block font-bold text-[#18231C] mb-1">Nota (opcional)</label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Descripción breve o acción comercial..."
                  className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs outline-none resize-none focus:border-[#18231C]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#ECE5DC]">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreating(false);
                    setEditingItem(null);
                  }}
                  className="px-4 py-2 text-[#6F6860] hover:text-[#18231C] font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] font-bold rounded-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
