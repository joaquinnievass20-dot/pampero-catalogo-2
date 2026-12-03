import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ThemeConfig,
  SiteTextsConfig,
  NavCustomButton,
  SalesModuleAppearanceConfig,
  BranchLocation,
} from '../../types';
import { 
  Palette, 
  Type, 
  Save, 
  RotateCcw, 
  Check, 
  SlidersHorizontal, 
  Eye, 
  Sparkles,
  Layers,
  Layout,
  ShoppingBag,
  LogIn,
  LayoutGrid,
  Kanban,
  FileSpreadsheet,
  Globe,
  ChevronDown,
  PanelLeft,
  Users,
  Wallet,
  MessageSquare,
  Phone,
  TrendingUp,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  MousePointer
} from 'lucide-react';
import { isColorDark } from '../../context/ThemeContext';
import {
  syncCompanyColumnLabelFromText,
  subscribeToSalesAppearanceConfig,
  saveSalesAppearanceConfig,
  subscribeToFirestoreBranches,
} from '../../services/firebase';
import { DEFAULT_HUB_ORDER, HUB_CARD_DEFAULTS_MAP } from '../../utils/hubDefaults';
import { DEFAULT_SALES_APPEARANCE_CONFIG, normalizeSalesLocal } from '../../utils/salesHelpers';

export type SectionKey = 
  | 'navbar'
  | 'landing'
  | 'catalog'
  | 'product_detail'
  | 'quote_drawer'
  | 'auth'
  | 'hub'
  | 'crm'
  | 'corporate_services'
  | 'footer'
  | 'sidebar'
  | 'rrhh'
  | 'costs'
  | 'chat'
  | 'contacts'
  | 'sales';

interface SectionDefinition {
  id: SectionKey;
  name: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  description: string;
  badge: string;
}

export const SYSTEM_SECTIONS: SectionDefinition[] = [
  {
    id: 'navbar',
    name: '1. Menú Principal Superior (Navbar)',
    shortLabel: 'Navbar',
    icon: Layout,
    description: 'Barra superior, logo dinámico, orden/visibilidad de categorías, botones personalizados y enlaces de usuario.',
    badge: 'Cabecera'
  },
  {
    id: 'landing',
    name: '2. Portada & Landing (Hero, Lookbook, Herramientas, Tarjetas)',
    shortLabel: 'Portada',
    icon: Sparkles,
    description: 'Orden de bloques de portada, botones predeterminados del Hero, colores y visibilidad del Lookbook y tarjetas.',
    badge: 'Portada'
  },
  {
    id: 'catalog',
    name: '3. Catálogo Público (Filtros, Grilla, Tarjetas de Producto)',
    shortLabel: 'Catálogo',
    icon: LayoutGrid,
    description: 'Lienzo de la tienda, cabecera de colección, barra de búsqueda, botones principales/secundarios y tarjetas.',
    badge: 'Tienda'
  },
  {
    id: 'product_detail',
    name: '3. Ficha de Producto (Detalle y Modal)',
    shortLabel: 'Ficha Detalle',
    icon: Eye,
    description: 'Ventana emergente y vista completa del producto, selector de talles, colores, cantidades y botón de cotización.',
    badge: 'Producto'
  },
  {
    id: 'quote_drawer',
    name: '4. Ventana Emergente de "Mi Pedido" (Carrito)',
    shortLabel: 'Mi Pedido',
    icon: ShoppingBag,
    description: 'Panel lateral desplegable con el resumen de artículos agregados, observaciones y botón de envío a WhatsApp.',
    badge: 'Carrito'
  },
  {
    id: 'auth',
    name: '5. Pantalla/Modal de Login y Registro',
    shortLabel: 'Login & Registro',
    icon: LogIn,
    description: 'Formulario de acceso para clientes (Consumidor Final y Empresas), registro de nuevas cuentas y enlaces a Staff.',
    badge: 'Acceso'
  },
  {
    id: 'hub',
    name: '6. Hub de Trabajo / Menú Principal Interno',
    shortLabel: 'Hub Interno',
    icon: Layers,
    description: 'Menú principal de bienvenida para Administradores y Colaboradores autorizados con accesos a CRM, Panel y Catálogo.',
    badge: 'Interno'
  },
  {
    id: 'crm',
    name: '7. Módulo CRM y Tableros Kanban',
    shortLabel: 'CRM Kanban',
    icon: Kanban,
    description: 'Tablero de cotizaciones, estados de pedidos (Cotización, Seña 50%, Producción, Listo), filtros y métricas comerciales.',
    badge: 'Gestión'
  },
  {
    id: 'corporate_services',
    name: '8. Servicios Corporativos (Portal de Talles, Simulador)',
    shortLabel: 'Corporativo',
    icon: FileSpreadsheet,
    description: 'Herramientas B2B para relevamiento de talles de personal en cuadrillas y armador interactivo de uniformes.',
    badge: 'Servicios B2B'
  },
  {
    id: 'footer',
    name: '9. Footer (Pie de página)',
    shortLabel: 'Footer',
    icon: Globe,
    description: 'Bloque inferior con teléfonos, WhatsApp comercial, redes sociales, direcciones de sucursales y datos institucionales.',
    badge: 'Pie de Página'
  },
  {
    id: 'sidebar',
    name: '10. Barra Lateral Interna (CRM, Panel, RRHH, Costos)',
    shortLabel: 'Barra Lateral',
    icon: PanelLeft,
    description: 'Personalizá el color de fondo, textos, ítem activo y acento de la barra lateral izquierda en todos los módulos internos.',
    badge: 'Navegación'
  },
  {
    id: 'rrhh',
    name: '11. Módulo RRHH (Fichaje GPS & Legajos)',
    shortLabel: 'RRHH',
    icon: Users,
    description: 'Colores propios (cabecera, tarjetas, botones y acento), textos de fichaje GPS y barra lateral.',
    badge: 'Personal'
  },
  {
    id: 'costs',
    name: '12. Módulo Costos & Finanzas',
    shortLabel: 'Costos',
    icon: Wallet,
    description: 'Colores propios de Dashboard, Facturas, Cheques y Caja Chica, más textos y pestañas.',
    badge: 'Finanzas'
  },
  {
    id: 'chat',
    name: '13. Chat Interno & Mensajería',
    shortLabel: 'Chat Interno',
    icon: MessageSquare,
    description: 'Colores propios de cabecera, burbujas de mensajes, botón enviar y textos del chat en tiempo real.',
    badge: 'Mensajería'
  },
  {
    id: 'contacts',
    name: '14. Módulo Contactos & Directorio',
    shortLabel: 'Contactos',
    icon: Phone,
    description: 'Colores propios de cabecera, pestañas de filtro, tarjetas, botones y textos del directorio unificado.',
    badge: 'Directorio'
  },
  {
    id: 'sales',
    name: '15. Módulo Venta, Tableros & Cierres',
    shortLabel: 'Módulo Venta',
    icon: TrendingUp,
    description: 'Colores de tableros, gráficos, sucursales, botones ENVIAR/No Venta y nombres de pestañas (sincronizado con Estudio de Venta).',
    badge: 'Ventas'
  }
];

const SALES_TAB_LABEL_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'tableros', label: 'Pestaña Tableros' },
  { key: 'carga_publico', label: 'Pestaña Carga Público' },
  { key: 'carga_empresas', label: 'Pestaña Carga Empresas' },
  { key: 'carga_no_venta', label: 'Pestaña Carga No Venta' },
  { key: 'control_cierres', label: 'Pestaña Control Cierres' },
  { key: 'cuenta_corriente', label: 'Pestaña Cuenta Corriente' },
  { key: 'base_general', label: 'Pestaña Base General' },
  { key: 'base_no_ventas', label: 'Pestaña Base No Ventas' },
  { key: 'base_producto', label: 'Pestaña Base Producto' },
];

interface SectionThemeEditorProps {
  theme: ThemeConfig;
  onUpdateTheme: (newTheme: ThemeConfig) => void;
  onLiveChange: (field: keyof ThemeConfig, value: any) => void;
  onLiveTextChange: (field: keyof SiteTextsConfig, value: string) => void;
  onSaveAll: () => Promise<void>;
  triggerSaveNotice: () => void;
}

export const SectionThemeEditor: React.FC<SectionThemeEditorProps> = ({
  theme,
  onUpdateTheme,
  onLiveChange,
  onLiveTextChange,
  onSaveAll,
  triggerSaveNotice,
}) => {
  const [selectedSection, setSelectedSection] = useState<SectionKey>('navbar');
  const [savingNotice, setSavingNotice] = useState(false);

  const [salesAppearance, setSalesAppearance] = useState<SalesModuleAppearanceConfig>(
    DEFAULT_SALES_APPEARANCE_CONFIG
  );
  const [branches, setBranches] = useState<BranchLocation[]>([]);
  const salesSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const salesDirtyRef = useRef(false);
  const latestSalesRef = useRef<SalesModuleAppearanceConfig>(DEFAULT_SALES_APPEARANCE_CONFIG);

  useEffect(() => {
    const unsubSales = subscribeToSalesAppearanceConfig((cfg) => {
      const merged: SalesModuleAppearanceConfig = {
        ...DEFAULT_SALES_APPEARANCE_CONFIG,
        ...cfg,
        branchColors: {
          ...DEFAULT_SALES_APPEARANCE_CONFIG.branchColors,
          ...(cfg?.branchColors || {}),
        },
        tabLabels: {
          ...DEFAULT_SALES_APPEARANCE_CONFIG.tabLabels,
          ...(cfg?.tabLabels || {}),
        },
      };
      setSalesAppearance(merged);
      latestSalesRef.current = merged;
    });
    const unsubBranches = subscribeToFirestoreBranches((list) => {
      setBranches(list);
    });
    return () => {
      unsubSales();
      unsubBranches();
      if (salesSaveTimerRef.current) {
        clearTimeout(salesSaveTimerRef.current);
      }
    };
  }, []);

  const salesBranchOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branches.forEach((b) => b?.name && set.add(normalizeSalesLocal(b.name)));
    Object.keys(salesAppearance.branchColors || {}).forEach((k) => {
      if (k) set.add(normalizeSalesLocal(k));
    });
    return Array.from(set);
  }, [branches, salesAppearance.branchColors]);

  const scheduleSalesSave = (next: SalesModuleAppearanceConfig) => {
    setSalesAppearance(next);
    latestSalesRef.current = next;
    salesDirtyRef.current = true;
    if (salesSaveTimerRef.current) {
      clearTimeout(salesSaveTimerRef.current);
    }
    salesSaveTimerRef.current = setTimeout(async () => {
      await saveSalesAppearanceConfig(next);
      salesDirtyRef.current = false;
      salesSaveTimerRef.current = null;
    }, 450);
  };

  const activeSectionDef = SYSTEM_SECTIONS.find((s) => s.id === selectedSection) || SYSTEM_SECTIONS[0];
  const siteTexts: SiteTextsConfig = theme.siteTexts || theme.screenTexts || {};

  const handleSave = async () => {
    setSavingNotice(true);
    await onSaveAll();
    if (salesSaveTimerRef.current) {
      clearTimeout(salesSaveTimerRef.current);
      salesSaveTimerRef.current = null;
    }
    if (selectedSection === 'sales' || salesDirtyRef.current) {
      await saveSalesAppearanceConfig(latestSalesRef.current);
      salesDirtyRef.current = false;
    }
    triggerSaveNotice();
    setTimeout(() => setSavingNotice(false), 2000);
  };

  // Helper para renderizar un control de color completo con swatches
  const renderColorField = (
    label: string,
    field: keyof ThemeConfig,
    currentValue: string | undefined,
    fallbackValue: string,
    swatches: string[] = ['#18231C', '#FDB813', '#FFFFFF', '#F5F2EC', '#6F6860', '#DCD4C9']
  ) => {
    const val = currentValue || fallbackValue;
    const isDark = isColorDark(val);

    return (
      <div className="p-3.5 bg-white border border-[#DCD4C9] rounded-xs space-y-2 shadow-2xs hover:border-[#18231C] transition-colors">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#18231C]">
            {label}
          </label>
          <span className="text-[10px] font-mono font-bold text-[#6F6860] uppercase bg-[#FAF8F5] px-1.5 py-0.5 rounded-xs border border-[#DCD4C9]">
            {val}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative size-9 shrink-0 rounded-xs overflow-hidden border border-[#DCD4C9] shadow-xs">
            <input
              type="color"
              value={val.startsWith('#') ? val : '#18231C'}
              onChange={(e) => onLiveChange(field, e.target.value)}
              className="absolute -top-2 -left-2 w-14 h-14 cursor-pointer"
            />
          </div>
          <input
            type="text"
            value={val}
            onChange={(e) => onLiveChange(field, e.target.value)}
            className="flex-1 px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold uppercase text-[#18231C] focus:outline-none focus:border-[#FDB813]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[9px] uppercase tracking-wider text-[#8C827A] font-medium mr-1">Rápidos:</span>
          {swatches.map((swatch) => (
            <button
              key={swatch}
              type="button"
              onClick={() => onLiveChange(field, swatch)}
              title={swatch}
              className={`size-5 rounded-xs border border-black/20 hover:scale-110 transition-transform cursor-pointer ${
                val.toLowerCase() === swatch.toLowerCase() ? 'ring-2 ring-[#FDB813] scale-105' : ''
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
      </div>
    );
  };

  // Helper para renderizar un control de texto con contador
  const renderTextField = (
    label: string,
    field: keyof SiteTextsConfig,
    currentValue: string | undefined,
    fallbackValue: string,
    isTextarea = false,
    placeholder = ''
  ) => {
    const val = currentValue !== undefined ? currentValue : fallbackValue;

    return (
      <div className="p-3.5 bg-white border border-[#DCD4C9] rounded-xs space-y-1.5 shadow-2xs hover:border-[#18231C] transition-colors">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#18231C]">
            {label}
          </label>
          <span className="text-[10px] text-[#8C827A] font-mono">
            {val.length} caracteres
          </span>
        </div>

        {isTextarea ? (
          <textarea
            rows={3}
            value={val}
            placeholder={placeholder}
            onChange={(e) => onLiveTextChange(field, e.target.value)}
            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813] transition-colors leading-relaxed"
          />
        ) : (
          <input
            type="text"
            value={val}
            placeholder={placeholder}
            onChange={(e) => {
              const nextVal = e.target.value;
              onLiveTextChange(field, nextVal);
              if (field === 'crmColCotizacionText') syncCompanyColumnLabelFromText('cotizacion', nextVal);
              else if (field === 'crmColProduccionText') syncCompanyColumnLabelFromText('produccion', nextVal);
              else if (field === 'crmColListoText') syncCompanyColumnLabelFromText('listo', nextVal);
            }}
            className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813] transition-colors"
          />
        )}
      </div>
    );
  };

  // Helpers para campos directos (usados en Módulo Venta sincronizado)
  const renderCustomColorControl = (
    label: string,
    currentValue: string,
    onChangeValue: (val: string) => void,
    swatches: string[] = ['#18231C', '#FDB813', '#FFFFFF', '#1B1B1B', '#252525', '#34D399', '#F87171']
  ) => {
    const val = currentValue || '#18231C';
    return (
      <div className="p-3.5 bg-white border border-[#DCD4C9] rounded-xs space-y-2 shadow-2xs hover:border-[#18231C] transition-colors">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#18231C]">
            {label}
          </label>
          <span className="text-[10px] font-mono font-bold text-[#6F6860] uppercase bg-[#FAF8F5] px-1.5 py-0.5 rounded-xs border border-[#DCD4C9]">
            {val}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative size-9 shrink-0 rounded-xs overflow-hidden border border-[#DCD4C9] shadow-xs">
            <input
              type="color"
              value={val.startsWith('#') ? val : '#18231C'}
              onChange={(e) => onChangeValue(e.target.value)}
              className="absolute -top-2 -left-2 w-14 h-14 cursor-pointer"
            />
          </div>
          <input
            type="text"
            value={val}
            onChange={(e) => onChangeValue(e.target.value)}
            className="flex-1 px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold uppercase text-[#18231C] focus:outline-none focus:border-[#FDB813]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[9px] uppercase tracking-wider text-[#8C827A] font-medium mr-1">Rápidos:</span>
          {swatches.map((swatch) => (
            <button
              key={swatch}
              type="button"
              onClick={() => onChangeValue(swatch)}
              title={swatch}
              className={`size-5 rounded-xs border border-black/20 hover:scale-110 transition-transform cursor-pointer ${
                val.toLowerCase() === swatch.toLowerCase() ? 'ring-2 ring-[#FDB813] scale-105' : ''
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
      </div>
    );
  };

  const renderCustomTextControl = (
    label: string,
    currentValue: string,
    onChangeValue: (val: string) => void,
    isTextarea = false,
    placeholder = ''
  ) => {
    const val = currentValue || '';
    return (
      <div className="p-3.5 bg-white border border-[#DCD4C9] rounded-xs space-y-1.5 shadow-2xs hover:border-[#18231C] transition-colors">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#18231C]">
            {label}
          </label>
          <span className="text-[10px] text-[#8C827A] font-mono">
            {val.length} caracteres
          </span>
        </div>
        {isTextarea ? (
          <textarea
            rows={2}
            value={val}
            placeholder={placeholder}
            onChange={(e) => onChangeValue(e.target.value)}
            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813] transition-colors leading-relaxed"
          />
        ) : (
          <input
            type="text"
            value={val}
            placeholder={placeholder}
            onChange={(e) => onChangeValue(e.target.value)}
            className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813] transition-colors"
          />
        )}
      </div>
    );
  };

  // Helper para editar botones personalizados (Navbar, Footer, Hero Default)
  const renderCustomButtonsEditor = (
    title: string,
    description: string,
    field: 'customNavbarButtons' | 'customFooterButtons' | 'heroDefaultButtons',
    buttons: NavCustomButton[]
  ) => {
    const updateList = (next: NavCustomButton[]) => onLiveChange(field, next);

    const handleAdd = () => {
      const nextBtn: NavCustomButton = {
        id: `${field}-${Date.now()}`,
        label: 'NUEVO BOTÓN',
        actionType: 'catalog',
        actionValue: '',
        style: 'primary',
        visible: true,
      };
      updateList([...buttons, nextBtn]);
    };

    const handlePatch = (id: string, patch: Partial<NavCustomButton>) => {
      updateList(buttons.map((b) => (b.id === id ? { ...b, ...patch } : b)));
    };

    const handleMove = (idx: number, dir: -1 | 1) => {
      const target = idx + dir;
      if (target < 0 || target >= buttons.length) return;
      const copy = [...buttons];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      updateList(copy);
    };

    const handleRemove = (id: string) => {
      updateList(buttons.filter((b) => b.id !== id));
    };

    return (
      <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9] pb-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
              <MousePointer className="w-3.5 h-3.5 text-[#B9522F]" />
              {title} ({buttons.length})
            </span>
            <p className="text-[11px] text-[#6F6860] mt-0.5">{description}</p>
          </div>
          <button
            type="button"
            onClick={handleAdd}
            className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white rounded-xs text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-amber-400" />
            Agregar Botón
          </button>
        </div>

        {buttons.length === 0 ? (
          <p className="text-[11px] text-[#6F6860] italic">Sin botones personalizados configurados.</p>
        ) : (
          <div className="space-y-2.5">
            {buttons.map((btn, idx) => (
              <div key={btn.id} className="p-3 bg-white border border-[#DCD4C9] rounded-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9]/50 pb-1.5">
                  <span className="text-[11px] font-bold text-[#18231C]">
                    #{idx + 1} · {btn.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#4A453F] cursor-pointer mr-1">
                      <input
                        type="checkbox"
                        checked={btn.visible !== false}
                        onChange={(e) => handlePatch(btn.id, { visible: e.target.checked })}
                        className="accent-[#18231C]"
                      />
                      Visible
                    </label>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                      title="Subir"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, 1)}
                      disabled={idx === buttons.length - 1}
                      className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                      title="Bajar"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(btn.id)}
                      className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                      title="Eliminar botón"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[9px] uppercase font-bold text-[#6F6860] mb-0.5">Etiqueta</label>
                    <input
                      type="text"
                      value={btn.label}
                      onChange={(e) => handlePatch(btn.id, { label: e.target.value })}
                      className="w-full px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] uppercase font-bold text-[#6F6860] mb-0.5">Acción</label>
                    <select
                      value={btn.actionType}
                      onChange={(e) => handlePatch(btn.id, { actionType: e.target.value as any })}
                      className="w-full px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                    >
                      <option value="catalog">Abrir Catálogo</option>
                      <option value="category">Ir a Categoría</option>
                      <option value="lookbook">Abrir Lookbook / Interactivo</option>
                      <option value="simulator">Abrir Armador de Uniformes</option>
                      <option value="sizing">Abrir Portal de Talles</option>
                      <option value="whatsapp">Abrir WhatsApp</option>
                      <option value="auth">Abrir Acceso / Cuenta</option>
                      <option value="url">URL Externa / Enlace</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[9px] uppercase font-bold text-[#6F6860] mb-0.5">Valor / Destino</label>
                    <input
                      type="text"
                      value={btn.actionValue || ''}
                      onChange={(e) => handlePatch(btn.id, { actionValue: e.target.value })}
                      placeholder={btn.actionType === 'category' ? 'Hombre / Mujer...' : 'URL, filtro o mensaje'}
                      className="w-full px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] uppercase font-bold text-[#6F6860] mb-0.5">Estilo</label>
                    <select
                      value={btn.style || 'primary'}
                      onChange={(e) => handlePatch(btn.id, { style: e.target.value as any })}
                      className="w-full px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                    >
                      <option value="primary">Sólido Principal</option>
                      <option value="secondary">Sólido Secundario</option>
                      <option value="outline">Borde Transparente</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[9px] uppercase font-bold text-[#6F6860] mb-0.5">Color Fondo</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="color"
                        value={btn.bgColor || '#FDB813'}
                        onChange={(e) => handlePatch(btn.id, { bgColor: e.target.value })}
                        className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={btn.bgColor || ''}
                        onChange={(e) => handlePatch(btn.id, { bgColor: e.target.value })}
                        placeholder="Auto"
                        className="flex-1 min-w-0 px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[9px] uppercase font-bold text-[#6F6860] mb-0.5">Color Texto</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="color"
                        value={btn.textColor || '#FFFFFF'}
                        onChange={(e) => handlePatch(btn.id, { textColor: e.target.value })}
                        className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={btn.textColor || ''}
                        onChange={(e) => handlePatch(btn.id, { textColor: e.target.value })}
                        placeholder="Auto"
                        className="flex-1 min-w-0 px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // Helper para restablecer la sección activa
  const handleResetSection = () => {
    if (!confirm(`¿Restablecer los valores visuales de "${activeSectionDef.name}" a los predeterminados oficiales?`)) return;

    let updated = { ...theme };
    let updatedTexts = { ...siteTexts };

    switch (selectedSection) {
      case 'navbar':
        delete updated.navbarBgColor;
        delete updated.navbarTextColor;
        delete updated.navbarSecondaryTextColor;
        delete updated.navbarButtonBg;
        delete updated.navbarButtonTextColor;
        delete updated.navbarButtonHoverBg;
        delete updated.navbarBorderColor;
        delete updated.navbarCategoryOrder;
        delete updated.hiddenNavbarCategories;
        delete updated.customNavbarButtons;
        delete updatedTexts.announcementBarText;
        delete updatedTexts.searchPlaceholder;
        delete updatedTexts.quoteButtonText;
        delete updatedTexts.loginButtonText;
        break;
      case 'landing':
        delete updated.heroBgColor;
        delete updated.heroTextColor;
        delete updated.heroButtonBg;
        delete updated.heroButtonText;
        delete updated.heroSecondaryButtonBg;
        delete updated.heroSecondaryButtonText;
        delete updated.heroAccentColor;
        delete updated.heroDefaultButtons;
        delete updated.heroLookbookBg;
        delete updated.heroLookbookText;
        delete updated.heroLookbookBtnBg;
        delete updated.heroLookbookBtnText;
        delete updated.landingSectionOrder;
        delete updated.showLookbookBanner;
        delete updated.showToolsSpotlight;
        delete updated.showCategoryCardsSection;
        delete updatedTexts.heroTitleLine1;
        delete updatedTexts.heroTitleLine2;
        delete updatedTexts.heroSubtitle;
        delete updatedTexts.heroPrimaryBtnText;
        delete updatedTexts.heroCorporateBtnText;
        delete updatedTexts.heroWhatsAppBtnText;
        delete updatedTexts.landingLookbookBadge;
        delete updatedTexts.landingLookbookTitle;
        delete updatedTexts.landingLookbookDesc;
        delete updatedTexts.landingLookbookBtnText;
        delete updatedTexts.landingTool1Badge;
        delete updatedTexts.landingTool1Title;
        delete updatedTexts.landingTool1Desc;
        delete updatedTexts.landingTool1BtnText;
        delete updatedTexts.landingTool2Badge;
        delete updatedTexts.landingTool2Title;
        delete updatedTexts.landingTool2Desc;
        delete updatedTexts.landingTool2BtnText;
        delete updatedTexts.landingCatHombreDesc;
        delete updatedTexts.landingCatMujerDesc;
        delete updatedTexts.landingCatInfantilDesc;
        delete updatedTexts.landingCatCorporativaDesc;
        break;
      case 'catalog':
        delete updated.catalogBgColor;
        delete updated.catalogTitleColor;
        delete updated.catalogTextColor;
        delete updated.catalogSecondaryTextColor;
        delete updated.catalogCardBgColor;
        delete updated.catalogCardBorderColor;
        delete updated.catalogCardPriceColor;
        delete updated.catalogButtonBg;
        delete updated.catalogButtonTextColor;
        delete updated.catalogButtonHoverBg;
        delete updated.catalogSecondaryButtonBg;
        delete updated.catalogSecondaryButtonText;
        delete updatedTexts.catalogTitle;
        delete updatedTexts.catalogSubtitle;
        delete updatedTexts.catalogSearchPlaceholder;
        delete updatedTexts.viewProductCardText;
        delete updatedTexts.addToQuoteBtnText;
        delete updatedTexts.whatsappConsultBtnText;
        break;
      case 'product_detail':
        delete updated.productDetailBgColor;
        delete updated.productDetailTextColor;
        delete updated.productDetailSecondaryTextColor;
        delete updated.productDetailBorderColor;
        delete updated.productDetailButtonBg;
        delete updated.productDetailButtonTextColor;
        delete updated.productDetailButtonHoverBg;
        delete updatedTexts.productDetailSizeLabel;
        delete updatedTexts.productDetailColorLabel;
        delete updatedTexts.productDetailAddBtnText;
        delete updatedTexts.productDetailWhatsappBtnText;
        delete updatedTexts.productDetailGuaranteeText;
        break;
      case 'quote_drawer':
        delete updated.quoteDrawerBgColor;
        delete updated.quoteDrawerTextColor;
        delete updated.quoteDrawerSecondaryTextColor;
        delete updated.quoteDrawerBorderColor;
        delete updated.quoteDrawerButtonBg;
        delete updated.quoteDrawerButtonTextColor;
        delete updated.quoteDrawerButtonHoverBg;
        delete updatedTexts.quoteDrawerTitle;
        delete updatedTexts.quoteDrawerSendBtnText;
        delete updatedTexts.quoteDrawerObservationsPlaceholder;
        delete updatedTexts.emptyCartTitle;
        delete updatedTexts.emptyCartSubtitle;
        break;
      case 'auth':
        delete updated.loginModalBgColor;
        delete updated.loginModalTextColor;
        delete updated.loginModalSecondaryTextColor;
        delete updated.loginModalBorderColor;
        delete updated.loginModalButtonBg;
        delete updated.loginModalButtonTextColor;
        delete updated.loginModalButtonHoverBg;
        delete updatedTexts.authLoginTitle;
        delete updatedTexts.authLoginSubtitle;
        delete updatedTexts.authLoginBtnText;
        delete updatedTexts.authRegisterTitle;
        delete updatedTexts.authRegisterSubtitle;
        delete updatedTexts.authStaffTitle;
        delete updatedTexts.authStaffSubtitle;
        delete updatedTexts.authToRegisterLinkText;
        delete updatedTexts.authToStaffLinkText;
        break;
      case 'hub':
        delete updated.hubBgColor;
        delete updated.hubPageBgColor;
        delete updated.hubTextColor;
        delete updated.hubSecondaryTextColor;
        delete updated.hubCardBgColor;
        delete updated.hubBorderColor;
        delete updated.hubCardTextColor;
        delete updated.hubCardDescColor;
        delete updated.hubAccentColor;
        delete updated.hubButtonBg;
        delete updated.hubButtonTextColor;
        delete updated.hubButtonHoverBg;
        delete updated.hubUseAlphabeticalOrder;
        delete updated.hubCardsOrder;
        delete updated.hubHiddenCards;
        delete updated.hubCardBtnColors;
        delete updatedTexts.hubHeaderTag;
        delete updatedTexts.hubHeaderSub;
        delete updatedTexts.hubTitle;
        delete updatedTexts.hubSubtitle;
        delete updatedTexts.hubCrmCardText;
        delete updatedTexts.hubCrmCardDesc;
        delete updatedTexts.hubCrmBtnText;
        delete updatedTexts.hubRrhhCardText;
        delete updatedTexts.hubRrhhCardDesc;
        delete updatedTexts.hubRrhhBtnText;
        delete updatedTexts.hubCostsCardText;
        delete updatedTexts.hubCostsCardDesc;
        delete updatedTexts.hubCostsBtnText;
        delete updatedTexts.hubSalesCardText;
        delete updatedTexts.hubSalesCardDesc;
        delete updatedTexts.hubSalesBtnText;
        delete updatedTexts.hubContactsCardText;
        delete updatedTexts.hubContactsCardDesc;
        delete updatedTexts.hubContactsBtnText;
        delete updatedTexts.hubChatCardText;
        delete updatedTexts.hubChatCardDesc;
        delete updatedTexts.hubChatBtnText;
        delete updatedTexts.hubAdminCardText;
        delete updatedTexts.hubAdminCardDesc;
        delete updatedTexts.hubAdminBtnText;
        delete updatedTexts.hubCatalogCardText;
        delete updatedTexts.hubCatalogCardDesc;
        delete updatedTexts.hubCatalogBtnText;
        delete updatedTexts.hubLogoutBtnText;
        break;
      case 'crm':
        delete updated.crmHeaderBgColor;
        delete updated.crmHeaderTextColor;
        delete updated.crmSecondaryTextColor;
        delete updated.crmHeaderBorderColor;
        delete updated.crmCardBgColor;
        delete updated.crmCardTextColor;
        delete updated.crmCardBorderColor;
        delete updated.crmCardHeaderBg;
        delete updated.crmButtonBg;
        delete updated.crmButtonTextColor;
        delete updated.crmButtonHoverBg;
        delete updated.crmSecondaryButtonBg;
        delete updated.crmSecondaryButtonText;
        delete updatedTexts.crmTitle;
        delete updatedTexts.crmSubtitle;
        delete updatedTexts.crmBackBtnText;
        delete updatedTexts.crmTabOverviewText;
        delete updatedTexts.crmColCotizacionText;
        delete updatedTexts.crmColProduccionText;
        delete updatedTexts.crmColListoText;
        delete updatedTexts.crmNewOrderBtnText;
        delete updatedTexts.crmTabVisitsText;
        delete updatedTexts.crmTabBoardText;
        delete updatedTexts.crmTabTasksText;
        delete updatedTexts.crmTabCalendarText;
        delete updatedTexts.crmTabSuppliersText;
        delete updatedTexts.crmTabCostsText;
        delete updatedTexts.crmContactsTitle;
        delete updatedTexts.crmContactsSubtitle;
        delete updatedTexts.crmShortagePendingText;
        break;
      case 'corporate_services':
        delete updated.corporateServicesBgColor;
        delete updated.corporateServicesTextColor;
        delete updated.corporateServicesSecondaryTextColor;
        delete updated.corporateServicesBorderColor;
        delete updated.corporateServicesButtonBg;
        delete updated.corporateServicesButtonTextColor;
        delete updated.corporateServicesButtonHoverBg;
        delete updatedTexts.sizingPortalTitle;
        delete updatedTexts.sizingPortalSubtitle;
        delete updatedTexts.uniformSimulatorTitle;
        delete updatedTexts.uniformSimulatorSubtitle;
        delete updatedTexts.corporateQuoteBtnText;
        break;
      case 'footer':
        delete updated.footerBgColor;
        delete updated.footerTextColor;
        delete updated.footerSecondaryTextColor;
        delete updated.footerBorderColor;
        delete updated.footerAccentColor;
        delete updated.footerButtonBg;
        delete updated.footerButtonTextColor;
        delete updated.footerButtonHoverBg;
        delete updated.footerSecondaryButtonBg;
        delete updated.footerSecondaryButtonText;
        delete updated.customFooterButtons;
        delete updated.showFooterWhatsappBtn;
        delete updated.showFooterInstagramBtn;
        delete updated.showFooterAdminLink;
        delete updatedTexts.footerContactTitle;
        delete updatedTexts.footerBranchesTitle;
        delete updatedTexts.footerTagline;
        delete updatedTexts.footerAbout;
        delete updatedTexts.footerPhone;
        delete updatedTexts.footerEmail;
        delete updatedTexts.footerAddress;
        delete updatedTexts.footerWhatsappBtnText;
        delete updatedTexts.footerAdminLinkText;
        break;
      case 'sidebar':
        delete updated.sidebarBgColor;
        delete updated.sidebarTextColor;
        delete updated.sidebarActiveBgColor;
        delete updated.sidebarAccentColor;
        break;
      case 'rrhh':
        delete updated.rrhhPageBgColor;
        delete updated.rrhhHeaderBgColor;
        delete updated.rrhhHeaderTextColor;
        delete updated.rrhhCardBgColor;
        delete updated.rrhhCardBorderColor;
        delete updated.rrhhAccentColor;
        delete updated.rrhhButtonBg;
        delete updated.rrhhButtonTextColor;
        delete updated.rrhhExitButtonBg;
        delete updatedTexts.rrhhTitle;
        delete updatedTexts.rrhhSubtitle;
        delete updatedTexts.rrhhFichajeTabText;
        delete updatedTexts.rrhhLegajoTabText;
        delete updatedTexts.rrhhFichajeCardTitle;
        delete updatedTexts.rrhhFichajeCardSubtitle;
        delete updatedTexts.rrhhFichajeBtnText;
        delete updatedTexts.rrhhAdminBtnText;
        delete updatedTexts.rrhhBackBtnText;
        break;
      case 'costs':
        delete updated.costsPageBgColor;
        delete updated.costsHeaderBgColor;
        delete updated.costsHeaderTextColor;
        delete updated.costsCardBgColor;
        delete updated.costsCardBorderColor;
        delete updated.costsAccentColor;
        delete updated.costsButtonBg;
        delete updated.costsButtonTextColor;
        delete updatedTexts.costsTitle;
        delete updatedTexts.costsSubtitle;
        delete updatedTexts.costsTabDashboardText;
        delete updatedTexts.costsTabCostsText;
        delete updatedTexts.costsTabInvoicesText;
        delete updatedTexts.costsTabChecksText;
        delete updatedTexts.costsTabPettyCashText;
        delete updatedTexts.costsDashTitle;
        delete updatedTexts.costsDashSubtitle;
        delete updatedTexts.costsBackBtnText;
        break;
      case 'chat':
        delete updated.chatBgColor;
        delete updated.chatHeaderBgColor;
        delete updated.chatHeaderTextColor;
        delete updated.chatAccentColor;
        delete updated.chatMyBubbleBg;
        delete updated.chatMyBubbleText;
        delete updated.chatOtherBubbleBg;
        delete updated.chatSendButtonBg;
        delete updated.chatSendButtonText;
        delete updatedTexts.chatTitle;
        delete updatedTexts.chatSubtitle;
        delete updatedTexts.chatInputPlaceholder;
        delete updatedTexts.chatSendBtnText;
        delete updatedTexts.chatNavBtnText;
        break;
      case 'contacts':
        delete updated.contactsPageBgColor;
        delete updated.contactsHeaderBgColor;
        delete updated.contactsHeaderTextColor;
        delete updated.contactsHeaderSubColor;
        delete updated.contactsCardBgColor;
        delete updated.contactsCardBorderColor;
        delete updated.contactsButtonBg;
        delete updated.contactsButtonTextColor;
        delete updated.contactsActiveTabBg;
        delete updated.contactsActiveTabText;
        delete updatedTexts.contactsTitle;
        delete updatedTexts.contactsSubtitle;
        delete updatedTexts.contactsNewBtnText;
        delete updatedTexts.contactsBackBtnText;
        delete updatedTexts.contactsSearchPlaceholder;
        break;
      case 'sales': {
        if (salesSaveTimerRef.current) {
          clearTimeout(salesSaveTimerRef.current);
          salesSaveTimerRef.current = null;
        }
        const resetCfg: SalesModuleAppearanceConfig = {
          ...DEFAULT_SALES_APPEARANCE_CONFIG,
          branchColors: { ...DEFAULT_SALES_APPEARANCE_CONFIG.branchColors },
          tabLabels: { ...DEFAULT_SALES_APPEARANCE_CONFIG.tabLabels },
        };
        setSalesAppearance(resetCfg);
        latestSalesRef.current = resetCfg;
        salesDirtyRef.current = false;
        saveSalesAppearanceConfig(resetCfg).catch(() => {});
        break;
      }
    }

    updated.siteTexts = updatedTexts;
    updated.screenTexts = updatedTexts;
    onUpdateTheme(updated);
    try {
      localStorage.setItem('pampero_catalog_theme', JSON.stringify(updated));
      localStorage.setItem('pampero_theme_config', JSON.stringify(updated));
    } catch {}
    triggerSaveNotice();
  };

  return (
    <div className="space-y-6">
      {/* Selector Superior de Sección (Desplegable exhaustivo de 9 ventanas) */}
      <div className="bg-[#FAF8F5] p-4 sm:p-5 rounded-xs border-2 border-[#18231C] shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase tracking-wider">
              Aislamiento Activo
            </span>
            <span className="text-xs text-[#6F6860]">
              {SYSTEM_SECTIONS.length} Ventanas Disponibles
            </span>
          </div>
          <h4 className="font-bold text-sm sm:text-base uppercase tracking-wider text-[#18231C] flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
            Editor Exhaustivo por Secciones
          </h4>
          <p className="text-xs text-[#6F6860] max-w-xl">
            Seleccioná una ventana del desplegable. Modificar una sección altera <strong>únicamente</strong> sus propias variables sin afectar el resto de la plataforma.
          </p>
        </div>

        {/* Desplegable Principal Obligatorio */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <label htmlFor="section-select-dropdown" className="text-xs font-extrabold uppercase tracking-wider text-[#18231C]">
            Ventana a Editar:
          </label>
          <div className="relative">
            <select
              id="section-select-dropdown"
              value={selectedSection}
              onChange={(e) => setSelectedSection(e.target.value as SectionKey)}
              className="w-full sm:w-auto px-4 py-2.5 pr-10 bg-white border-2 border-[#18231C] rounded-xs text-xs font-bold text-[#18231C] uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#FDB813] cursor-pointer shadow-xs min-w-[320px]"
            >
              {SYSTEM_SECTIONS.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.name}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-[#18231C] absolute right-3 top-3 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Barra de Acceso Rápido por Pestañas */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-thin">
        {SYSTEM_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isActive = sec.id === selectedSection;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setSelectedSection(sec.id)}
              className={`px-3 py-2 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#18231C] text-white shadow-xs'
                  : 'bg-white border border-[#DCD4C9] text-[#4A453F] hover:bg-[#FAF8F5]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-[#8C827A]'}`} />
              <span>{sec.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Banner Informativo de la Sección Seleccionada */}
      <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xs bg-[#18231C] text-amber-400 flex items-center justify-center font-bold text-sm shrink-0">
            {activeSectionDef.shortLabel.substring(0, 3).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h5 className="font-bold text-sm uppercase tracking-wider text-[#18231C]">
                {activeSectionDef.name}
              </h5>
              <span className="px-2 py-0.5 rounded-full bg-[#F5F2EC] text-[#18231C] text-[10px] font-bold uppercase">
                {activeSectionDef.badge}
              </span>
            </div>
            <p className="text-xs text-[#6F6860] mt-0.5">
              {activeSectionDef.description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetSection}
            className="px-3 py-2 bg-white border border-[#DCD4C9] hover:bg-neutral-100 text-[#6F6860] hover:text-red-700 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Restablecer valores originales de esta sección"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Restablecer Sección</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={savingNotice}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            {savingNotice ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>{savingNotice ? '¡Guardado!' : 'Guardar Sección'}</span>
          </button>
        </div>
      </div>

      {/* CONTENEDOR DE DOS COLUMNAS: COLORES (IZQUIERDA) vs TEXTOS (DERECHA) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* ============================================================== */}
        {/* COLUMNA IZQUIERDA: PALETA DE COLORES AISLADA (6 Columnas)      */}
        {/* ============================================================== */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b-2 border-[#18231C]">
            <h5 className="font-extrabold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <Palette className="w-4 h-4 text-amber-500" />
              1. Colores de la Sección (Aislados)
            </h5>
            <span className="text-[10px] text-emerald-700 font-bold uppercase bg-emerald-50 px-2 py-0.5 rounded-xs border border-emerald-200">
              ✓ No Afecta Otras Ventanas
            </span>
          </div>

          <div className="space-y-3">
            {/* 1. NAVBAR */}
            {selectedSection === 'navbar' && (
              <>
                {renderColorField('Color de Fondo (Navbar)', 'navbarBgColor', theme.navbarBgColor, theme.headerBgColor || '#FFFFFF')}
                {renderColorField('Color de Textos Principales / Enlaces', 'navbarTextColor', theme.navbarTextColor, theme.headerTextColor || '#18231C')}
                {renderColorField('Color de Textos Secundarios / Acento Enlace Activo', 'navbarSecondaryTextColor', theme.navbarSecondaryTextColor, theme.headerAccentColor || theme.accentColor || '#FDB813')}
                {renderColorField('Color de Botones (Mi Pedido, Ingresar)', 'navbarButtonBg', theme.navbarButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Texto en Botones', 'navbarButtonTextColor', theme.navbarButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botón al pasar el Mouse (Hover)', 'navbarButtonHoverBg', theme.navbarButtonHoverBg, theme.hoverAccentColor || '#FDB813')}
                {renderColorField('Color de Borde Inferior', 'navbarBorderColor', theme.navbarBorderColor, theme.headerBorderColor || '#E5E5E5')}

                {/* Orden y Visibilidad de Categorías del Navbar */}
                {(() => {
                  const baseCats = ['Hombre', 'Mujer', 'Infantil', 'Venta Corporativa'];
                  const currentOrder = (theme.navbarCategoryOrder && theme.navbarCategoryOrder.length > 0)
                    ? [
                        ...theme.navbarCategoryOrder.filter((c) => baseCats.includes(c)),
                        ...baseCats.filter((c) => !theme.navbarCategoryOrder!.includes(c)),
                      ]
                    : baseCats;
                  const hiddenSet = new Set(theme.hiddenNavbarCategories || []);

                  const moveCat = (idx: number, dir: -1 | 1) => {
                    const target = idx + dir;
                    if (target < 0 || target >= currentOrder.length) return;
                    const copy = [...currentOrder];
                    [copy[idx], copy[target]] = [copy[target], copy[idx]];
                    onLiveChange('navbarCategoryOrder', copy);
                  };

                  const toggleCat = (cat: string) => {
                    const next = new Set(hiddenSet);
                    if (next.has(cat)) next.delete(cat);
                    else next.add(cat);
                    onLiveChange('hiddenNavbarCategories', Array.from(next));
                  };

                  return (
                    <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] block">
                        Orden y Visibilidad de Categorías en Navbar
                      </span>
                      <div className="space-y-1.5">
                        {currentOrder.map((cat, idx) => (
                          <div key={cat} className="flex items-center justify-between gap-2 p-2 bg-white border border-[#DCD4C9] rounded-xs">
                            <label className="flex items-center gap-2 text-xs font-bold text-[#18231C] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!hiddenSet.has(cat)}
                                onChange={() => toggleCat(cat)}
                                className="accent-[#18231C]"
                              />
                              <span>{cat}</span>
                            </label>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => moveCat(idx, -1)}
                                disabled={idx === 0}
                                className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveCat(idx, 1)}
                                disabled={idx === currentOrder.length - 1}
                                className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {renderCustomButtonsEditor(
                  'Botones Personalizados en Cabecera',
                  'Agregá accesos rápidos o botones extra a la derecha de las categorías.',
                  'customNavbarButtons',
                  theme.customNavbarButtons || []
                )}
              </>
            )}

            {/* 2. PORTADA & LANDING */}
            {selectedSection === 'landing' && (
              <>
                {renderColorField('Fondo Base de Portada (Hero)', 'heroBgColor', theme.heroBgColor, '#18231C')}
                {renderColorField('Color Título Principal (Hero)', 'heroTextColor', theme.heroTextColor, '#FFFFFF')}
                {renderColorField('Color Acento / Etiqueta Superior (Hero)', 'heroAccentColor', theme.heroAccentColor, theme.accentColor || '#FDB813')}
                {renderColorField('Color Botón Principal (Hero)', 'heroButtonBg', theme.heroButtonBg, theme.accentColor || '#FDB813')}
                {renderColorField('Color Texto Botón Principal (Hero)', 'heroButtonText', theme.heroButtonText, '#FFFFFF')}
                {renderColorField('Color Botón Secundario (Hero)', 'heroSecondaryButtonBg', theme.heroSecondaryButtonBg, '#FFFFFF')}
                {renderColorField('Color Texto Botón Secundario (Hero)', 'heroSecondaryButtonText', theme.heroSecondaryButtonText, '#18231C')}
                {renderColorField('Fondo Banner Lookbook / Interactivo', 'heroLookbookBg', theme.heroLookbookBg, '#18231C')}
                {renderColorField('Texto Banner Lookbook / Interactivo', 'heroLookbookText', theme.heroLookbookText, '#F5F2EC')}
                {renderColorField('Color Botón Lookbook', 'heroLookbookBtnBg', theme.heroLookbookBtnBg, theme.accentColor || '#FDB813')}
                {renderColorField('Color Texto Botón Lookbook', 'heroLookbookBtnText', theme.heroLookbookBtnText, '#FFFFFF')}

                {/* Orden y Visibilidad de Bloques de Portada */}
                {(() => {
                  const defaultOrder: Array<'hero' | 'lookbook' | 'tools' | 'categories'> = ['hero', 'lookbook', 'tools', 'categories'];
                  const labels: Record<'hero' | 'lookbook' | 'tools' | 'categories', string> = {
                    hero: 'Slider / Portada Principal',
                    lookbook: 'Banner Catálogo Interactivo (Lookbook)',
                    tools: 'Tarjetas Armador & Portal de Talles',
                    categories: 'Tarjetas de 4 Categorías Principales',
                  };
                  const currentOrder = (theme.landingSectionOrder && theme.landingSectionOrder.length > 0)
                    ? [
                        ...theme.landingSectionOrder,
                        ...defaultOrder.filter((k) => !theme.landingSectionOrder!.includes(k)),
                      ]
                    : defaultOrder;

                  const moveSec = (idx: number, dir: -1 | 1) => {
                    const target = idx + dir;
                    if (target < 0 || target >= currentOrder.length) return;
                    const copy = [...currentOrder];
                    [copy[idx], copy[target]] = [copy[target], copy[idx]];
                    onLiveChange('landingSectionOrder', copy);
                  };

                  return (
                    <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] block">
                        Orden y Visibilidad de Bloques de Portada
                      </span>
                      <div className="space-y-1.5">
                        {currentOrder.map((secKey, idx) => {
                          const toggleField =
                            secKey === 'lookbook'
                              ? 'showLookbookBanner'
                              : secKey === 'tools'
                              ? 'showToolsSpotlight'
                              : secKey === 'categories'
                              ? 'showCategoryCardsSection'
                              : null;
                          const isVisible = toggleField ? theme[toggleField] !== false : true;
                          return (
                            <div key={secKey} className="flex items-center justify-between gap-2 p-2 bg-white border border-[#DCD4C9] rounded-xs">
                              <label className="flex items-center gap-2 text-xs font-bold text-[#18231C] cursor-pointer">
                                {toggleField ? (
                                  <input
                                    type="checkbox"
                                    checked={isVisible}
                                    onChange={(e) => onLiveChange(toggleField, e.target.checked)}
                                    className="accent-[#18231C]"
                                  />
                                ) : (
                                  <span className="w-3.5 h-3.5 inline-block text-center text-[10px] text-emerald-700">✓</span>
                                )}
                                <span>{labels[secKey]}</span>
                              </label>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => moveSec(idx, -1)}
                                  disabled={idx === 0}
                                  className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveSec(idx, 1)}
                                  disabled={idx === currentOrder.length - 1}
                                  className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {renderCustomButtonsEditor(
                  'Botones Predeterminados del Hero (cuando una promo no define botones propios)',
                  'Personalizá los botones base del slider de portada.',
                  'heroDefaultButtons',
                  theme.heroDefaultButtons || []
                )}
              </>
            )}

            {/* 3. CATÁLOGO */}
            {selectedSection === 'catalog' && (
              <>
                {renderColorField('Color de Fondo del Catálogo', 'catalogBgColor', theme.catalogBgColor, theme.backgroundColor || '#F5F2EC')}
                {renderColorField('Color de Título Principal del Catálogo', 'catalogTitleColor', theme.catalogTitleColor, '#18231C')}
                {renderColorField('Color de Textos Secundarios / Subtítulos / Filtros', 'catalogSecondaryTextColor', theme.catalogSecondaryTextColor, theme.catalogTextColor || '#6F6860')}
                {renderColorField('Color de Fondo de Tarjeta de Producto', 'catalogCardBgColor', theme.catalogCardBgColor, theme.cardBgColor || '#ECE5DC')}
                {renderColorField('Color de Borde de Tarjeta de Producto', 'catalogCardBorderColor', theme.catalogCardBorderColor, theme.cardBorderColor || '#DCD4C9')}
                {renderColorField('Color de Botones Principales ("Ver Ficha", "Ver Promociones")', 'catalogButtonBg', theme.catalogButtonBg, theme.cardButtonBg || theme.buttonBgColor || '#18231C')}
                {renderColorField('Color de Texto en Botón Principal', 'catalogButtonTextColor', theme.catalogButtonTextColor, theme.cardButtonText || '#FFFFFF')}
                {renderColorField('Color de Botones Secundarios (Filtros, Precio, Orden)', 'catalogSecondaryButtonBg', theme.catalogSecondaryButtonBg, '#FAF8F5')}
                {renderColorField('Color de Texto en Botones Secundarios', 'catalogSecondaryButtonText', theme.catalogSecondaryButtonText, '#18231C')}
                {renderColorField('Color de Botón Catálogo (Hover)', 'catalogButtonHoverBg', theme.catalogButtonHoverBg, theme.hoverAccentColor || '#FDB813')}
              </>
            )}

            {/* 3. FICHA DE PRODUCTO */}
            {selectedSection === 'product_detail' && (
              <>
                {renderColorField('Color de Fondo de la Ficha / Modal', 'productDetailBgColor', theme.productDetailBgColor, '#FFFFFF')}
                {renderColorField('Color de Textos Principales (Nombre, Precios)', 'productDetailTextColor', theme.productDetailTextColor, '#18231C')}
                {renderColorField('Color de Textos Secundarios (Características, Código)', 'productDetailSecondaryTextColor', theme.productDetailSecondaryTextColor, '#6F6860')}
                {renderColorField('Color de Borde del Contenedor', 'productDetailBorderColor', theme.productDetailBorderColor, theme.cardBorderColor || '#DCD4C9')}
                {renderColorField('Color de Botón Principal ("Agregar a Mi Pedido")', 'productDetailButtonBg', theme.productDetailButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Texto de Botón Principal', 'productDetailButtonTextColor', theme.productDetailButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botón Principal (Hover)', 'productDetailButtonHoverBg', theme.productDetailButtonHoverBg, theme.hoverAccentColor || '#FDB813')}
              </>
            )}

            {/* 4. MI PEDIDO (QUOTE DRAWER) */}
            {selectedSection === 'quote_drawer' && (
              <>
                {renderColorField('Color de Fondo del Panel de Pedido', 'quoteDrawerBgColor', theme.quoteDrawerBgColor, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Textos Principales', 'quoteDrawerTextColor', theme.quoteDrawerTextColor, '#FFFFFF')}
                {renderColorField('Color de Textos Secundarios / Totales', 'quoteDrawerSecondaryTextColor', theme.quoteDrawerSecondaryTextColor, '#DCD4C9')}
                {renderColorField('Color de Borde del Panel', 'quoteDrawerBorderColor', theme.quoteDrawerBorderColor, '#324436')}
                {renderColorField('Color de Botón de Envío ("Pasar a WhatsApp")', 'quoteDrawerButtonBg', theme.quoteDrawerButtonBg, theme.accentColor || '#FDB813')}
                {renderColorField('Color de Texto en Botón de Envío', 'quoteDrawerButtonTextColor', theme.quoteDrawerButtonTextColor, '#18231C')}
                {renderColorField('Color de Botón de Envío (Hover)', 'quoteDrawerButtonHoverBg', theme.quoteDrawerButtonHoverBg, theme.hoverAccentColor || '#E0A310')}
              </>
            )}

            {/* 5. AUTH (LOGIN / REGISTRO) */}
            {selectedSection === 'auth' && (
              <>
                {renderColorField('Color de Fondo de la Pantalla de Ingreso', 'loginModalBgColor', theme.loginModalBgColor, theme.panelBgColor || '#FAF8F5')}
                {renderColorField('Color de Textos Principales / Títulos', 'loginModalTextColor', theme.loginModalTextColor, theme.textColor || '#18231C')}
                {renderColorField('Color de Textos Secundarios / Enlaces', 'loginModalSecondaryTextColor', theme.loginModalSecondaryTextColor, '#6F6860')}
                {renderColorField('Color de Borde de la Tarjeta de Ingreso', 'loginModalBorderColor', theme.loginModalBorderColor, theme.cardBorderColor || '#DCD4C9')}
                {renderColorField('Color de Botón de Ingreso / Registro', 'loginModalButtonBg', theme.loginModalButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Texto en Botón de Ingreso', 'loginModalButtonTextColor', theme.loginModalButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botón de Ingreso (Hover)', 'loginModalButtonHoverBg', theme.loginModalButtonHoverBg, theme.hoverAccentColor || '#FDB813')}
              </>
            )}

            {/* 6. HUB INTERNO */}
            {selectedSection === 'hub' && (
              <>
                {renderColorField('Color de Cabecera Superior del Hub', 'hubBgColor', theme.hubBgColor, '#18231C')}
                {renderColorField('Color de Fondo General de Página (Hub)', 'hubPageBgColor', theme.hubPageBgColor, '#F5F2EC')}
                {renderColorField('Color de Textos Principales / Saludo', 'hubTextColor', theme.hubTextColor, '#F5F2EC')}
                {renderColorField('Color de Textos Secundarios / Bajadas', 'hubSecondaryTextColor', theme.hubSecondaryTextColor, '#DCD4C9')}
                {renderColorField('Color Base de Fondo de Tarjetas', 'hubCardBgColor', theme.hubCardBgColor, '#FFFFFF')}
                {renderColorField('Color de Borde de Tarjetas', 'hubBorderColor', theme.hubBorderColor, '#DCD4C9')}
                {renderColorField('Color Base de Títulos en Tarjetas', 'hubCardTextColor', theme.hubCardTextColor, '#18231C')}
                {renderColorField('Color Base de Descripciones en Tarjetas', 'hubCardDescColor', theme.hubCardDescColor, '#4A453F')}
                {renderColorField('Color de Botón por Defecto (si la ficha no define propio)', 'hubButtonBg', theme.hubButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Texto en Botón por Defecto', 'hubButtonTextColor', theme.hubButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botón de Acción (Hover)', 'hubButtonHoverBg', theme.hubButtonHoverBg, theme.accentColor || '#FDB813')}

                {/* Orden, Visibilidad y Color por Tarjeta del Hub */}
                {(() => {
                  const defaultHubOrder = DEFAULT_HUB_ORDER;
                  const currentOrder = (theme.hubCardsOrder && theme.hubCardsOrder.length > 0)
                    ? [
                        ...theme.hubCardsOrder.filter((id) => defaultHubOrder.includes(id)),
                        ...defaultHubOrder.filter((id) => !theme.hubCardsOrder!.includes(id)),
                      ]
                    : defaultHubOrder;
                  const hiddenSet = new Set(theme.hubHiddenCards || []);
                  const btnColors = theme.hubCardBtnColors || {};
                  const useAlpha = theme.hubUseAlphabeticalOrder !== false;

                  const moveCard = (idx: number, dir: -1 | 1) => {
                    const target = idx + dir;
                    if (target < 0 || target >= currentOrder.length) return;
                    const copy = [...currentOrder];
                    [copy[idx], copy[target]] = [copy[target], copy[idx]];
                    onLiveChange('hubCardsOrder', copy);
                  };

                  const toggleCard = (id: string) => {
                    const next = new Set(hiddenSet);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    onLiveChange('hubHiddenCards', Array.from(next));
                  };

                  const patchCardColor = (
                    id: string,
                    key: 'bg' | 'text' | 'cardBg' | 'border' | 'iconBg' | 'iconColor',
                    value: string
                  ) => {
                    const next = {
                      ...btnColors,
                      [id]: {
                        ...(btnColors[id] || {}),
                        [key]: value || undefined,
                      },
                    };
                    onLiveChange('hubCardBtnColors', next);
                  };

                  const resetSingleCardColors = (id: string) => {
                    const next = { ...btnColors };
                    delete next[id];
                    onLiveChange('hubCardBtnColors', next);
                  };

                  return (
                    <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9] pb-2">
                        <div>
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] block">
                            Orden, Visibilidad y Colores Propios por Tarjeta del Hub (8 Módulos)
                          </span>
                          <span className="text-[10px] text-[#6F6860]">
                            Cada ficha muestra su color oficial actual y podés personalizar botón, ícono y tarjeta por separado.
                          </span>
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#18231C] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={useAlpha}
                            onChange={(e) => onLiveChange('hubUseAlphabeticalOrder', e.target.checked)}
                            className="accent-[#18231C]"
                          />
                          <span>Orden Alfabético (A-Z)</span>
                        </label>
                      </div>

                      <div className="space-y-2.5">
                        {currentOrder.map((cardId, idx) => {
                          const def = HUB_CARD_DEFAULTS_MAP[cardId];
                          if (!def) return null;
                          const cColors = btnColors[cardId] || {};
                          const activeBtnBg = cColors.bg || def.defaultBtnBg;
                          const activeBtnText = cColors.text || def.defaultBtnTextColor;
                          const activeIconBg = cColors.iconBg || def.defaultIconBg;
                          const activeIconColor = cColors.iconColor || def.defaultIconColor;
                          const activeCardBg = cColors.cardBg || theme.hubCardBgColor || def.defaultCardBg;
                          const hasCustom = Boolean(
                            cColors.bg || cColors.text || cColors.iconBg || cColors.iconColor || cColors.cardBg || cColors.border
                          );

                          return (
                            <div
                              key={cardId}
                              className="p-3 bg-white border border-[#DCD4C9] rounded-xs space-y-2.5 shadow-2xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="flex items-center gap-2 text-xs font-bold text-[#18231C] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={!hiddenSet.has(cardId)}
                                    onChange={() => toggleCard(cardId)}
                                    className="accent-[#18231C]"
                                  />
                                  <span
                                    className="inline-block w-3.5 h-3.5 rounded-xs border border-black/20 shrink-0"
                                    style={{ backgroundColor: activeBtnBg }}
                                    title={`Color actual del botón: ${activeBtnBg}`}
                                  />
                                  <span
                                    className="inline-block w-3.5 h-3.5 rounded-xs border border-black/15 shrink-0"
                                    style={{ backgroundColor: activeIconBg }}
                                    title={`Fondo de ícono: ${activeIconBg}`}
                                  />
                                  <span>{def.label}</span>
                                </label>
                                <div className="flex items-center gap-1">
                                  {hasCustom && (
                                    <button
                                      type="button"
                                      onClick={() => resetSingleCardColors(cardId)}
                                      className="px-2 py-0.5 text-[10px] font-bold uppercase text-[#6F6860] hover:text-red-700 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs cursor-pointer mr-1"
                                      title="Restaurar color original de esta ficha"
                                    >
                                      Restaurar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => moveCard(idx, -1)}
                                    disabled={idx === 0 || useAlpha}
                                    title={useAlpha ? 'Desactivá el orden alfabético para reordenar manualmente' : 'Subir'}
                                    className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveCard(idx, 1)}
                                    disabled={idx === currentOrder.length - 1 || useAlpha}
                                    title={useAlpha ? 'Desactivá el orden alfabético para reordenar manualmente' : 'Bajar'}
                                    className="p-1 border border-[#DCD4C9] rounded-xs disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] text-[#6F6860] w-16 shrink-0 font-semibold">Botón:</span>
                                  <input
                                    type="color"
                                    value={activeBtnBg.startsWith('#') ? activeBtnBg : def.defaultBtnBg}
                                    onChange={(e) => patchCardColor(cardId, 'bg', e.target.value)}
                                    className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer shrink-0"
                                  />
                                  <input
                                    type="text"
                                    value={activeBtnBg}
                                    onChange={(e) => patchCardColor(cardId, 'bg', e.target.value)}
                                    className="flex-1 min-w-0 px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-mono uppercase"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] text-[#6F6860] w-16 shrink-0 font-semibold">Texto Btn:</span>
                                  <input
                                    type="color"
                                    value={activeBtnText.startsWith('#') ? activeBtnText : def.defaultBtnTextColor}
                                    onChange={(e) => patchCardColor(cardId, 'text', e.target.value)}
                                    className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer shrink-0"
                                  />
                                  <input
                                    type="text"
                                    value={activeBtnText}
                                    onChange={(e) => patchCardColor(cardId, 'text', e.target.value)}
                                    className="flex-1 min-w-0 px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-mono uppercase"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] text-[#6F6860] w-16 shrink-0 font-semibold">Ícono Fondo:</span>
                                  <input
                                    type="color"
                                    value={activeIconBg.startsWith('#') ? activeIconBg : def.defaultIconBg}
                                    onChange={(e) => patchCardColor(cardId, 'iconBg', e.target.value)}
                                    className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer shrink-0"
                                  />
                                  <input
                                    type="text"
                                    value={activeIconBg}
                                    onChange={(e) => patchCardColor(cardId, 'iconBg', e.target.value)}
                                    className="flex-1 min-w-0 px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-mono uppercase"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] text-[#6F6860] w-16 shrink-0 font-semibold">Ícono Color:</span>
                                  <input
                                    type="color"
                                    value={activeIconColor.startsWith('#') ? activeIconColor : def.defaultIconColor}
                                    onChange={(e) => patchCardColor(cardId, 'iconColor', e.target.value)}
                                    className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer shrink-0"
                                  />
                                  <input
                                    type="text"
                                    value={activeIconColor}
                                    onChange={(e) => patchCardColor(cardId, 'iconColor', e.target.value)}
                                    className="flex-1 min-w-0 px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-mono uppercase"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5 sm:col-span-2">
                                  <span className="text-[10px] text-[#6F6860] w-16 shrink-0 font-semibold">Fondo Card:</span>
                                  <input
                                    type="color"
                                    value={activeCardBg.startsWith('#') ? activeCardBg : def.defaultCardBg}
                                    onChange={(e) => patchCardColor(cardId, 'cardBg', e.target.value)}
                                    className="w-6 h-6 rounded-xs border border-[#DCD4C9] cursor-pointer shrink-0"
                                  />
                                  <input
                                    type="text"
                                    value={activeCardBg}
                                    onChange={(e) => patchCardColor(cardId, 'cardBg', e.target.value)}
                                    className="flex-1 min-w-0 px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-mono uppercase"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}

            {/* 7. CRM KANBAN */}
            {selectedSection === 'crm' && (
              <>
                {renderColorField('Color de Fondo de Cabecera CRM', 'crmHeaderBgColor', theme.crmHeaderBgColor, '#FFFFFF')}
                {renderColorField('Color de Textos de Cabecera CRM', 'crmHeaderTextColor', theme.crmHeaderTextColor, '#18231C')}
                {renderColorField('Color de Textos Secundarios CRM', 'crmSecondaryTextColor', theme.crmSecondaryTextColor, '#6F6860')}
                {renderColorField('Color de Fondo de Tarjetas Kanban', 'crmCardBgColor', theme.crmCardBgColor, '#FFFFFF')}
                {renderColorField('Color de Textos en Tarjeta Kanban', 'crmCardTextColor', theme.crmCardTextColor, '#18231C')}
                {renderColorField('Color de Borde de Tarjeta Kanban', 'crmCardBorderColor', theme.crmCardBorderColor, '#DCD4C9')}
                {renderColorField('Color de Botones Principales CRM (Nuevo Pedido)', 'crmButtonBg', theme.crmButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Texto en Botón Principal CRM', 'crmButtonTextColor', theme.crmButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botones Secundarios CRM (Notificaciones, Faltantes)', 'crmSecondaryButtonBg', theme.crmSecondaryButtonBg, '#FFFFFF')}
                {renderColorField('Color de Texto en Botones Secundarios CRM', 'crmSecondaryButtonText', theme.crmSecondaryButtonText, '#18231C')}
                {renderColorField('Color de Botón CRM (Hover)', 'crmButtonHoverBg', theme.crmButtonHoverBg, theme.accentColor || '#FDB813')}
              </>
            )}

            {/* 8. SERVICIOS CORPORATIVOS */}
            {selectedSection === 'corporate_services' && (
              <>
                {renderColorField('Color de Fondo de la Pantalla', 'corporateServicesBgColor', theme.corporateServicesBgColor, theme.backgroundColor || '#F5F2EC')}
                {renderColorField('Color de Textos Principales', 'corporateServicesTextColor', theme.corporateServicesTextColor, '#18231C')}
                {renderColorField('Color de Textos Secundarios / Instrucciones', 'corporateServicesSecondaryTextColor', theme.corporateServicesSecondaryTextColor, '#6F6860')}
                {renderColorField('Color de Borde de Paneles de Dotación', 'corporateServicesBorderColor', theme.corporateServicesBorderColor, '#DCD4C9')}
                {renderColorField('Color de Botones de Relevamiento / Cotización', 'corporateServicesButtonBg', theme.corporateServicesButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Texto en Botón de Relevamiento', 'corporateServicesButtonTextColor', theme.corporateServicesButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botón de Relevamiento (Hover)', 'corporateServicesButtonHoverBg', theme.corporateServicesButtonHoverBg, theme.accentColor || '#FDB813')}
              </>
            )}

            {/* 9. FOOTER */}
            {selectedSection === 'footer' && (
              <>
                {renderColorField('Color de Fondo del Pie de Página', 'footerBgColor', theme.footerBgColor, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Textos Principales / Títulos de Columna', 'footerTextColor', theme.footerTextColor, '#F5F2EC')}
                {renderColorField('Color de Textos Secundarios / Descripciones', 'footerSecondaryTextColor', theme.footerSecondaryTextColor, '#DCD4C9')}
                {renderColorField('Color de Borde Superior del Footer', 'footerBorderColor', theme.footerBorderColor, '#28331E')}
                {renderColorField('Color de Botón de Contacto / WhatsApp', 'footerButtonBg', theme.footerButtonBg, theme.footerAccentColor || theme.accentColor || '#FDB813')}
                {renderColorField('Color de Texto en Botón de Contacto', 'footerButtonTextColor', theme.footerButtonTextColor, '#FFFFFF')}
                {renderColorField('Color de Botón Secundario Footer (Instagram)', 'footerSecondaryButtonBg', theme.footerSecondaryButtonBg, 'rgba(255, 255, 255, 0.1)')}
                {renderColorField('Color de Texto en Botón Secundario Footer', 'footerSecondaryButtonText', theme.footerSecondaryButtonText, '#FFFFFF')}
                {renderColorField('Color de Botón de Contacto (Hover)', 'footerButtonHoverBg', theme.footerButtonHoverBg, theme.hoverAccentColor || '#E0A310')}

                {/* Visibilidad de botones nativos del Footer */}
                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] block">
                    Visibilidad de Botones & Enlaces del Pie de Página
                  </span>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18231C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={theme.showFooterWhatsappBtn !== false}
                        onChange={(e) => onLiveChange('showFooterWhatsappBtn', e.target.checked)}
                        className="accent-[#18231C]"
                      />
                      <span>Mostrar Botón WhatsApp</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18231C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={theme.showFooterInstagramBtn !== false}
                        onChange={(e) => onLiveChange('showFooterInstagramBtn', e.target.checked)}
                        className="accent-[#18231C]"
                      />
                      <span>Mostrar Botón Instagram</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18231C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={theme.showFooterAdminLink !== false}
                        onChange={(e) => onLiveChange('showFooterAdminLink', e.target.checked)}
                        className="accent-[#18231C]"
                      />
                      <span>Mostrar Acceso Administrador</span>
                    </label>
                  </div>
                </div>

                {renderCustomButtonsEditor(
                  'Botones Personalizados del Footer',
                  'Agregá botones extra junto a WhatsApp e Instagram en el pie de página.',
                  'customFooterButtons',
                  theme.customFooterButtons || []
                )}
              </>
            )}

            {/* 10. BARRA LATERAL INTERNA */}
            {selectedSection === 'sidebar' && (
              <>
                {renderColorField('Color de Fondo de la Barra Lateral', 'sidebarBgColor', theme.sidebarBgColor, theme.primaryColor || '#18231C')}
                {renderColorField('Color de Textos en la Barra Lateral', 'sidebarTextColor', theme.sidebarTextColor, '#DCD4C9')}
                {renderColorField('Color de Fondo del Ítem Activo', 'sidebarActiveBgColor', theme.sidebarActiveBgColor, '#2B3B30')}
                {renderColorField('Color de Acento / Íconos Activos', 'sidebarAccentColor', theme.sidebarAccentColor, theme.accentColor || '#FDB813')}
              </>
            )}

            {/* 11. RRHH (AISLADO) */}
            {selectedSection === 'rrhh' && (
              <>
                {renderColorField('Fondo General de Página RRHH', 'rrhhPageBgColor', theme.rrhhPageBgColor, '#F5F2EC')}
                {renderColorField('Fondo Cabecera Móvil / Panel RRHH', 'rrhhHeaderBgColor', theme.rrhhHeaderBgColor, '#18231C')}
                {renderColorField('Color Texto Cabecera RRHH', 'rrhhHeaderTextColor', theme.rrhhHeaderTextColor, '#F5F2EC')}
                {renderColorField('Fondo de Tarjetas RRHH', 'rrhhCardBgColor', theme.rrhhCardBgColor, '#FFFFFF')}
                {renderColorField('Color de Borde de Tarjetas RRHH', 'rrhhCardBorderColor', theme.rrhhCardBorderColor, '#DCD4C9')}
                {renderColorField('Color de Acento / Ítems Activos RRHH', 'rrhhAccentColor', theme.rrhhAccentColor, '#FDB813')}
                {renderColorField('Color Botón Principal RRHH (Fichar / Guardar)', 'rrhhButtonBg', theme.rrhhButtonBg, '#18231C')}
                {renderColorField('Color Texto Botón Principal RRHH', 'rrhhButtonTextColor', theme.rrhhButtonTextColor, '#FFFFFF')}
                {renderColorField('Color Botón Marcar Salida RRHH', 'rrhhExitButtonBg', theme.rrhhExitButtonBg, '#B9522F')}

                <div className="pt-2 border-t border-[#DCD4C9] space-y-3">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6F6860] block">
                    Barra Lateral Compartida (Sidebar RRHH / CRM / Panel)
                  </span>
                  {renderColorField('Fondo Barra Lateral', 'sidebarBgColor', theme.sidebarBgColor, theme.primaryColor || '#18231C')}
                  {renderColorField('Texto Barra Lateral', 'sidebarTextColor', theme.sidebarTextColor, '#DCD4C9')}
                  {renderColorField('Ítem Activo Barra Lateral', 'sidebarActiveBgColor', theme.sidebarActiveBgColor, '#2B3B30')}
                  {renderColorField('Acento Barra Lateral', 'sidebarAccentColor', theme.sidebarAccentColor, theme.accentColor || '#FDB813')}
                </div>
              </>
            )}

            {/* 12. COSTOS & FINANZAS (AISLADO) */}
            {selectedSection === 'costs' && (
              <>
                {renderColorField('Fondo General de Página Costos', 'costsPageBgColor', theme.costsPageBgColor, '#F5F2EC')}
                {renderColorField('Fondo Cabecera Móvil Costos', 'costsHeaderBgColor', theme.costsHeaderBgColor, '#18231C')}
                {renderColorField('Color Texto Cabecera Costos', 'costsHeaderTextColor', theme.costsHeaderTextColor, '#F5F2EC')}
                {renderColorField('Fondo de Tarjetas Costos', 'costsCardBgColor', theme.costsCardBgColor, '#FFFFFF')}
                {renderColorField('Color de Borde de Tarjetas Costos', 'costsCardBorderColor', theme.costsCardBorderColor, '#DCD4C9')}
                {renderColorField('Color de Acento / Badges Costos', 'costsAccentColor', theme.costsAccentColor, '#FDB813')}
                {renderColorField('Color Botón Principal Costos', 'costsButtonBg', theme.costsButtonBg, '#18231C')}
                {renderColorField('Color Texto Botón Principal Costos', 'costsButtonTextColor', theme.costsButtonTextColor, '#FFFFFF')}

                <div className="pt-2 border-t border-[#DCD4C9] space-y-3">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6F6860] block">
                    Barra Lateral Compartida (Sidebar Costos / CRM / Panel)
                  </span>
                  {renderColorField('Fondo Barra Lateral', 'sidebarBgColor', theme.sidebarBgColor, theme.primaryColor || '#18231C')}
                  {renderColorField('Texto Barra Lateral', 'sidebarTextColor', theme.sidebarTextColor, '#DCD4C9')}
                  {renderColorField('Ítem Activo Barra Lateral', 'sidebarActiveBgColor', theme.sidebarActiveBgColor, '#2B3B30')}
                  {renderColorField('Acento Barra Lateral', 'sidebarAccentColor', theme.sidebarAccentColor, theme.accentColor || '#FDB813')}
                </div>
              </>
            )}

            {/* 13. CHAT INTERNO (AISLADO) */}
            {selectedSection === 'chat' && (
              <>
                {renderColorField('Fondo Cabecera del Chat', 'chatHeaderBgColor', theme.chatHeaderBgColor, theme.primaryColor || '#18231C')}
                {renderColorField('Color Texto Cabecera Chat', 'chatHeaderTextColor', theme.chatHeaderTextColor, '#FFFFFF')}
                {renderColorField('Color de Acento / Badges Chat', 'chatAccentColor', theme.chatAccentColor, theme.accentColor || '#FDB813')}
                {renderColorField('Fondo Área de Conversación', 'chatBgColor', theme.chatBgColor, '#FAF8F5')}
                {renderColorField('Fondo Mis Mensajes (Burbujas Propias)', 'chatMyBubbleBg', theme.chatMyBubbleBg, '#18231C')}
                {renderColorField('Color Texto Mis Mensajes', 'chatMyBubbleText', theme.chatMyBubbleText, '#FFFFFF')}
                {renderColorField('Fondo Mensajes Recibidos', 'chatOtherBubbleBg', theme.chatOtherBubbleBg, '#FFFFFF')}
                {renderColorField('Color Botón Enviar Mensaje', 'chatSendButtonBg', theme.chatSendButtonBg, theme.primaryColor || '#18231C')}
                {renderColorField('Color Texto Botón Enviar', 'chatSendButtonText', theme.chatSendButtonText, '#FFFFFF')}
              </>
            )}

            {/* 14. CONTACTOS & DIRECTORIO (AISLADO) */}
            {selectedSection === 'contacts' && (
              <>
                {renderColorField('Fondo General Contactos', 'contactsPageBgColor', theme.contactsPageBgColor, '#F5F2EC')}
                {renderColorField('Fondo Cabecera Superior Contactos', 'contactsHeaderBgColor', theme.contactsHeaderBgColor, '#18231C')}
                {renderColorField('Color Título Cabecera Contactos', 'contactsHeaderTextColor', theme.contactsHeaderTextColor, '#F5F2EC')}
                {renderColorField('Color Subtítulo Cabecera Contactos', 'contactsHeaderSubColor', theme.contactsHeaderSubColor, '#DCD4C9')}
                {renderColorField('Fondo Tarjetas / Tabla Contactos', 'contactsCardBgColor', theme.contactsCardBgColor, '#FFFFFF')}
                {renderColorField('Color Borde Tarjetas Contactos', 'contactsCardBorderColor', theme.contactsCardBorderColor, '#DCD4C9')}
                {renderColorField('Fondo Pestaña de Filtro Activa', 'contactsActiveTabBg', theme.contactsActiveTabBg, '#18231C')}
                {renderColorField('Texto Pestaña de Filtro Activa', 'contactsActiveTabText', theme.contactsActiveTabText, '#FDB813')}
                {renderColorField('Color Botón Nuevo Contacto', 'contactsButtonBg', theme.contactsButtonBg, '#FDB813')}
                {renderColorField('Color Texto Botón Nuevo Contacto', 'contactsButtonTextColor', theme.contactsButtonTextColor, '#18231C')}
              </>
            )}

            {/* 15. MÓDULO VENTA, TABLEROS & CIERRES */}
            {selectedSection === 'sales' && (
              <>
                {renderCustomColorControl('Fondo Cabecera Módulo Venta', salesAppearance.headerBgColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, headerBgColor: v })
                )}
                {renderCustomColorControl('Fondo Barra de Pestañas', salesAppearance.navBarBgColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, navBarBgColor: v })
                )}
                {renderCustomColorControl('Color de Acento / Pestaña Activa', salesAppearance.accentColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, accentColor: v })
                )}
                {renderCustomColorControl('Fondo Lienzo de Tableros', salesAppearance.dashboardBgColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, dashboardBgColor: v })
                )}
                {renderCustomColorControl('Fondo Tarjetas de Gráficos', salesAppearance.dashboardCardBgColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, dashboardCardBgColor: v })
                )}
                {renderCustomColorControl('Color Barras / Líneas Principal', salesAppearance.chartPrimaryColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, chartPrimaryColor: v })
                )}
                {renderCustomColorControl('Color Barras / Líneas Secundario', salesAppearance.chartSecondaryColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, chartSecondaryColor: v })
                )}
                {renderCustomColorControl('Indicador Aumento (+%)', salesAppearance.positiveColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, positiveColor: v })
                )}
                {renderCustomColorControl('Indicador Disminución (-%)', salesAppearance.negativeColor, (v) =>
                  scheduleSalesSave({ ...salesAppearance, negativeColor: v })
                )}
                {renderCustomColorControl('Fondo Botón Principal (ENVIAR)', salesAppearance.sendButtonBg, (v) =>
                  scheduleSalesSave({ ...salesAppearance, sendButtonBg: v })
                )}
                {renderCustomColorControl('Texto Botón Principal (ENVIAR)', salesAppearance.sendButtonText, (v) =>
                  scheduleSalesSave({ ...salesAppearance, sendButtonText: v })
                )}

                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] block">
                    Colores de Sucursales en Gráficos de Venta
                  </span>
                  <div className="space-y-2">
                    {salesBranchOptions.map((loc) => {
                      const cVal = salesAppearance.branchColors?.[loc] || '#FDB813';
                      return (
                        <div
                          key={loc}
                          className="flex items-center justify-between gap-2 p-2.5 bg-white border border-[#DCD4C9] rounded-xs"
                        >
                          <span className="text-xs font-bold text-[#18231C]">{loc}</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={cVal.startsWith('#') ? cVal : '#FDB813'}
                              onChange={(e) =>
                                scheduleSalesSave({
                                  ...salesAppearance,
                                  branchColors: {
                                    ...salesAppearance.branchColors,
                                    [loc]: e.target.value,
                                  },
                                })
                              }
                              className="w-7 h-7 rounded-xs border border-[#DCD4C9] cursor-pointer"
                            />
                            <input
                              type="text"
                              value={cVal}
                              onChange={(e) =>
                                scheduleSalesSave({
                                  ...salesAppearance,
                                  branchColors: {
                                    ...salesAppearance.branchColors,
                                    [loc]: e.target.value,
                                  },
                                })
                              }
                              className="w-24 px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-mono uppercase"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* ============================================================== */}
        {/* COLUMNA DERECHA: TEXTOS & CONTENIDOS DE LA SECCIÓN (6 Columnas) */}
        {/* ============================================================== */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b-2 border-[#18231C]">
            <h5 className="font-extrabold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
              <Type className="w-4 h-4 text-emerald-600" />
              2. Textos & Contenidos de la Sección
            </h5>
            <span className="text-[10px] text-amber-800 font-bold uppercase bg-amber-50 px-2 py-0.5 rounded-xs border border-amber-200">
              ⚡ Edición en Tiempo Real
            </span>
          </div>

          <div className="space-y-3">
            {/* 1. NAVBAR TEXTS */}
            {selectedSection === 'navbar' && (
              <>
                {renderTextField('Micro-anuncio superior (Barra informativa)', 'announcementBarText', siteTexts.announcementBarText, 'CATÁLOGO DIGITAL · EXHIBICIÓN DE PRODUCTO')}
                {renderTextField('Placeholder del buscador superior', 'searchPlaceholder', siteTexts.searchPlaceholder, 'Buscar en el catálogo...')}
                {renderTextField('Texto del Botón "Mi Pedido"', 'quoteButtonText', siteTexts.quoteButtonText, 'MI PEDIDO')}
                {renderTextField('Texto del Botón "Ingresar"', 'loginButtonText', siteTexts.loginButtonText, 'INGRESAR')}
                {renderTextField('Etiqueta Categoría 1', 'navHombreText', siteTexts.navHombreText, 'HOMBRE')}
                {renderTextField('Etiqueta Categoría 2', 'navMujerText', siteTexts.navMujerText, 'MUJER')}
                {renderTextField('Etiqueta Categoría 3', 'navInfantilText', siteTexts.navInfantilText, 'INFANTIL')}
                {renderTextField('Etiqueta Categoría 4', 'navCorporativaText', siteTexts.navCorporativaText, 'VENTA CORPORATIVA')}
                {renderTextField('Etiqueta Pestaña Promociones', 'navPromosText', siteTexts.navPromosText, 'PROMOS')}
              </>
            )}

            {/* 2. LANDING / PORTADA TEXTS */}
            {selectedSection === 'landing' && (
              <>
                {renderTextField('Título Hero (Línea 1)', 'heroTitleLine1', siteTexts.heroTitleLine1, 'INDUMENTARIA QUE')}
                {renderTextField('Título Hero (Línea 2)', 'heroTitleLine2', siteTexts.heroTitleLine2, 'AGUANTA EL TRABAJO')}
                {renderTextField('Subtítulo Hero', 'heroSubtitle', siteTexts.heroSubtitle, 'Catálogo digital de exhibición Pampero.', true)}
                {renderTextField('Botón Principal Hero', 'heroPrimaryBtnText', siteTexts.heroPrimaryBtnText, 'VER CATÁLOGO')}
                {renderTextField('Botón Corporativo Hero', 'heroCorporateBtnText', siteTexts.heroCorporateBtnText, 'CUENTA EMPRESA')}
                {renderTextField('Lookbook — Etiqueta Superior', 'landingLookbookBadge', siteTexts.landingLookbookBadge, 'Campaña Oficial 2026 · Experiencia Visual')}
                {renderTextField('Lookbook — Título', 'landingLookbookTitle', siteTexts.landingLookbookTitle, 'Catálogo Interactivo')}
                {renderTextField('Lookbook — Descripción', 'landingLookbookDesc', siteTexts.landingLookbookDesc, 'Descubrí nuestras prendas oficiales sobre modelos en situaciones reales de trabajo y campo.', true)}
                {renderTextField('Lookbook — Botón', 'landingLookbookBtnText', siteTexts.landingLookbookBtnText, 'Explorar Catálogo Interactivo')}
                {renderTextField('Herramienta 1 — Etiqueta', 'landingTool1Badge', siteTexts.landingTool1Badge, 'Herramienta Corporativa')}
                {renderTextField('Herramienta 1 — Título', 'landingTool1Title', siteTexts.landingTool1Title, 'Armador de Uniformes Virtual')}
                {renderTextField('Herramienta 1 — Descripción', 'landingTool1Desc', siteTexts.landingTool1Desc, 'Subí el logo de tu empresa y mirá el preview bordado en chombas, camisas y camperas Pampero.', true)}
                {renderTextField('Herramienta 1 — Botón', 'landingTool1BtnText', siteTexts.landingTool1BtnText, 'Probar Simulador')}
                {renderTextField('Herramienta 2 — Etiqueta', 'landingTool2Badge', siteTexts.landingTool2Badge, 'Automatización Empresas')}
                {renderTextField('Herramienta 2 — Título', 'landingTool2Title', siteTexts.landingTool2Title, 'Portal de Talles para Colaboradores')}
                {renderTextField('Herramienta 2 — Descripción', 'landingTool2Desc', siteTexts.landingTool2Desc, 'Enlace digital único por empresa para que tus colaboradores carguen sus talles sin planillas.', true)}
                {renderTextField('Herramienta 2 — Botón', 'landingTool2BtnText', siteTexts.landingTool2BtnText, 'Abrir Portal de Talles')}
                {renderTextField('Descripción Tarjeta Hombre', 'landingCatHombreDesc', siteTexts.landingCatHombreDesc, 'Trabajo, campo y ciudad con la misma nobleza de siempre.')}
                {renderTextField('Descripción Tarjeta Mujer', 'landingCatMujerDesc', siteTexts.landingCatMujerDesc, 'Prendas de carácter, pensadas para durar temporadas enteras.')}
                {renderTextField('Descripción Tarjeta Infantil', 'landingCatInfantilDesc', siteTexts.landingCatInfantilDesc, 'La misma resistencia, en talles chicos.')}
                {renderTextField('Descripción Tarjeta Venta Corporativa', 'landingCatCorporativaDesc', siteTexts.landingCatCorporativaDesc, 'Equipamiento e indumentaria para equipos de trabajo.')}
              </>
            )}

            {/* 3. CATALOG TEXTS */}
            {selectedSection === 'catalog' && (
              <>
                {renderTextField('Título Principal del Catálogo', 'catalogTitle', siteTexts.catalogTitle, 'CATÁLOGO OFICIAL')}
                {renderTextField('Subtítulo Descriptivo del Catálogo', 'catalogSubtitle', siteTexts.catalogSubtitle, 'Artículos de máxima resistencia para campo, industria y ciudad.', true)}
                {renderTextField('Placeholder de Búsqueda de Productos', 'catalogSearchPlaceholder', siteTexts.catalogSearchPlaceholder, 'Buscar por nombre, código PAM, sección o color...')}
                {renderTextField('Texto en Tarjeta de Producto ("Ver ficha")', 'viewProductCardText', siteTexts.viewProductCardText, 'Ver ficha')}
                {renderTextField('Texto de Botón "Agregar a Mi Pedido"', 'addToQuoteBtnText', siteTexts.addToQuoteBtnText, 'AGREGAR A MI PEDIDO')}
                {renderTextField('Texto de Botón "Consultar por WhatsApp"', 'whatsappConsultBtnText', siteTexts.whatsappConsultBtnText, 'CONSULTAR POR WHATSAPP')}
              </>
            )}

            {/* 3. PRODUCT DETAIL TEXTS */}
            {selectedSection === 'product_detail' && (
              <>
                {renderTextField('Etiqueta Selector de Talles', 'productDetailSizeLabel', siteTexts.productDetailSizeLabel, 'Seleccionar Talle:')}
                {renderTextField('Etiqueta Selector de Color', 'productDetailColorLabel', siteTexts.productDetailColorLabel, 'Color Seleccionado:')}
                {renderTextField('Texto Botón "Agregar a Mi Pedido"', 'productDetailAddBtnText', siteTexts.productDetailAddBtnText, 'AGREGAR A MI PEDIDO')}
                {renderTextField('Texto Botón "Consultar por WhatsApp"', 'productDetailWhatsappBtnText', siteTexts.productDetailWhatsappBtnText, 'CONSULTAR POR WHATSAPP')}
                {renderTextField('Texto de Garantía y Confianza', 'productDetailGuaranteeText', siteTexts.productDetailGuaranteeText, 'Garantía Oficial Pampero · Alta Resistencia y Nobleza', true)}
              </>
            )}

            {/* 4. QUOTE DRAWER TEXTS */}
            {selectedSection === 'quote_drawer' && (
              <>
                {renderTextField('Título de la Ventana Emergente', 'quoteDrawerTitle', siteTexts.quoteDrawerTitle, 'Mi Pedido')}
                {renderTextField('Texto de Botón de Envío', 'quoteDrawerSendBtnText', siteTexts.quoteDrawerSendBtnText, 'Pasar a WhatsApp')}
                {renderTextField('Placeholder para Observaciones del Cliente', 'quoteDrawerObservationsPlaceholder', siteTexts.quoteDrawerObservationsPlaceholder, 'Observaciones para el asesor: talles específicos, colores alternativos o sucursal de retiro preferida...', true)}
                {renderTextField('Título cuando el Carrito está Vacío', 'emptyCartTitle', siteTexts.emptyCartTitle, 'Tu pedido está vacío')}
                {renderTextField('Mensaje cuando el Carrito está Vacío', 'emptyCartSubtitle', siteTexts.emptyCartSubtitle, 'Explorá el catálogo Pampero y agregá los artículos que necesites cotizar.', true)}
              </>
            )}

            {/* 5. AUTH TEXTS */}
            {selectedSection === 'auth' && (
              <>
                {renderTextField('Título de Formulario de Ingreso', 'authLoginTitle', siteTexts.authLoginTitle, 'ACCESO AL CATÁLOGO')}
                {renderTextField('Bajada de Formulario de Ingreso', 'authLoginSubtitle', siteTexts.authLoginSubtitle, 'Elegí el tipo de cuenta según cómo comprás: consumidor final o empresa.', true)}
                {renderTextField('Texto de Botón Principal "Ingresar"', 'authLoginBtnText', siteTexts.authLoginBtnText, 'INGRESAR')}
                {renderTextField('Título de Formulario de Registro', 'authRegisterTitle', siteTexts.authRegisterTitle, 'ACCESO AL CATÁLOGO')}
                {renderTextField('Bajada de Formulario de Registro', 'authRegisterSubtitle', siteTexts.authRegisterSubtitle, 'Registrate para solicitar presupuestos y seguimiento comercial', true)}
                {renderTextField('Título Acceso Colaboradores / Admin', 'authStaffTitle', siteTexts.authStaffTitle, 'ADMINISTRACIÓN Y COLABORADORES')}
                {renderTextField('Bajada Acceso Colaboradores / Admin', 'authStaffSubtitle', siteTexts.authStaffSubtitle, 'Ingresá con tu usuario o email y contraseña autorizada.', true)}
                {renderTextField('Enlace para ir a Registro', 'authToRegisterLinkText', siteTexts.authToRegisterLinkText, 'Regístrate')}
                {renderTextField('Enlace para Acceso Colaboradores / Admin', 'authToStaffLinkText', siteTexts.authToStaffLinkText, 'Acceso para Colaboradores/Admin')}
              </>
            )}

            {/* 6. HUB TEXTS */}
            {selectedSection === 'hub' && (
              <>
                {renderTextField('Etiqueta Superior del Hub', 'hubHeaderTag', siteTexts.hubHeaderTag, 'HUB DE TRABAJO INTERNO')}
                {renderTextField('Subtítulo Barra del Hub', 'hubHeaderSub', siteTexts.hubHeaderSub, 'Pampero Gran Mendoza · Sistema Operativo')}
                {renderTextField('Título Principal del Hub', 'hubTitle', siteTexts.hubTitle, 'Hub de Trabajo Interno')}
                {renderTextField('Subtítulo del Hub (opcional)', 'hubSubtitle', siteTexts.hubSubtitle, '')}
                {renderTextField('Etiqueta Rol Super Administrador', 'hubRoleAdminText', siteTexts.hubRoleAdminText, 'Super Administrador')}
                {renderTextField('Etiqueta Rol Encargado General', 'hubRoleEmployeeText', siteTexts.hubRoleEmployeeText, 'Encargado General · Todos los Locales')}
                {renderTextField('Título Tarjeta Gestión / CRM', 'hubCrmCardText', siteTexts.hubCrmCardText, 'Gestión / CRM')}
                {renderTextField('Descripción Tarjeta CRM', 'hubCrmCardDesc', siteTexts.hubCrmCardDesc, 'Tablero Kanban con cotizaciones, pedidos, visitas y seguimiento.', true)}
                {renderTextField('Botón Tarjeta CRM', 'hubCrmBtnText', siteTexts.hubCrmBtnText, 'Ir a Gestión / CRM')}
                {renderTextField('Título Tarjeta RRHH', 'hubRrhhCardText', siteTexts.hubRrhhCardText, 'RRHH')}
                {renderTextField('Descripción Tarjeta RRHH', 'hubRrhhCardDesc', siteTexts.hubRrhhCardDesc, 'Legajos de personal, fichaje GPS por local, horarios y vacaciones.', true)}
                {renderTextField('Botón Tarjeta RRHH', 'hubRrhhBtnText', siteTexts.hubRrhhBtnText, 'Ir a RRHH')}
                {renderTextField('Título Tarjeta Costos & Finanzas', 'hubCostsCardText', siteTexts.hubCostsCardText, 'Costos & Finanzas')}
                {renderTextField('Descripción Tarjeta Costos', 'hubCostsCardDesc', siteTexts.hubCostsCardDesc, 'Dashboard financiero y de liquidez, cheques, caja chica por local y costos.', true)}
                {renderTextField('Botón Tarjeta Costos', 'hubCostsBtnText', siteTexts.hubCostsBtnText, 'Ir a Costos')}
                {renderTextField('Título Tarjeta Venta', 'hubSalesCardText', siteTexts.hubSalesCardText, 'Venta')}
                {renderTextField('Descripción Tarjeta Venta', 'hubSalesCardDesc', siteTexts.hubSalesCardDesc, 'Carga diaria Dragonfish, facturación de empresas, no venta, control de cierres y tableros.', true)}
                {renderTextField('Botón Tarjeta Venta', 'hubSalesBtnText', siteTexts.hubSalesBtnText, 'Ir a Venta')}
                {renderTextField('Título Tarjeta Contactos', 'hubContactsCardText', siteTexts.hubContactsCardText, 'Contactos & Directorio')}
                {renderTextField('Descripción Tarjeta Contactos', 'hubContactsCardDesc', siteTexts.hubContactsCardDesc, 'Directorio unificado de clientes, proveedores, colaboradores y cuentas clave.', true)}
                {renderTextField('Botón Tarjeta Contactos', 'hubContactsBtnText', siteTexts.hubContactsBtnText, 'Abrir Contactos')}
                {renderTextField('Título Tarjeta Chat Interno', 'hubChatCardText', siteTexts.hubChatCardText, 'Chat Interno')}
                {renderTextField('Descripción Tarjeta Chat', 'hubChatCardDesc', siteTexts.hubChatCardDesc, 'Mensajería directa en tiempo real con administradores, colaboradores y clientes.', true)}
                {renderTextField('Botón Tarjeta Chat', 'hubChatBtnText', siteTexts.hubChatBtnText, 'Abrir Chat')}
                {renderTextField('Título Tarjeta Panel de Control', 'hubAdminCardText', siteTexts.hubAdminCardText, 'Panel de Control')}
                {renderTextField('Descripción Tarjeta Panel', 'hubAdminCardDesc', siteTexts.hubAdminCardDesc, 'Administración de catálogo, precios, promociones y locales.', true)}
                {renderTextField('Botón Tarjeta Panel', 'hubAdminBtnText', siteTexts.hubAdminBtnText, 'Panel de Control')}
                {renderTextField('Título Tarjeta Catálogo Público', 'hubCatalogCardText', siteTexts.hubCatalogCardText, 'Catálogo Público')}
                {renderTextField('Descripción Tarjeta Catálogo', 'hubCatalogCardDesc', siteTexts.hubCatalogCardDesc, 'Acceso directo a la tienda y catálogo de productos.', true)}
                {renderTextField('Botón Tarjeta Catálogo', 'hubCatalogBtnText', siteTexts.hubCatalogBtnText, 'Ver Catálogo')}
                {renderTextField('Texto de Botón "Cerrar Sesión / Salir"', 'hubLogoutBtnText', siteTexts.hubLogoutBtnText, 'Salir')}
              </>
            )}

            {/* 7. CRM TEXTS */}
            {selectedSection === 'crm' && (
              <>
                {renderTextField('Título de la Cabecera CRM', 'crmTitle', siteTexts.crmTitle, 'Gestión Pampero')}
                {renderTextField('Subtítulo del CRM', 'crmSubtitle', siteTexts.crmSubtitle, 'Pampero Gran Mendoza')}
                {renderTextField('Botón Volver al Hub', 'crmBackBtnText', siteTexts.crmBackBtnText, 'Volver al Hub')}
                {renderTextField('Texto de Botón "Nuevo Pedido"', 'crmNewOrderBtnText', siteTexts.crmNewOrderBtnText, 'Nuevo Pedido')}
                {renderTextField('Pestaña 0: Tablero General', 'crmTabOverviewText', siteTexts.crmTabOverviewText, 'Tablero General')}
                {renderTextField('Pestaña 1: Visitas Comerciales', 'crmTabVisitsText', siteTexts.crmTabVisitsText, '1. Visitas Comerciales')}
                {renderTextField('Pestaña 2: Seguimiento Empresas', 'crmTabBoardText', siteTexts.crmTabBoardText, '2. Seguimiento Empresas')}
                {renderTextField('Pestaña 3: Tareas', 'crmTabTasksText', siteTexts.crmTabTasksText, '3. Tareas')}
                {renderTextField('Pestaña 4: Calendario', 'crmTabCalendarText', siteTexts.crmTabCalendarText, '4. Calendario')}
                {renderTextField('Pestaña Pedidos Proveedor', 'crmTabSuppliersText', siteTexts.crmTabSuppliersText, 'Pedidos Proveedor')}
                {renderTextField('Pestaña Control de Costos', 'crmTabCostsText', siteTexts.crmTabCostsText, 'Control de Costos')}
                {renderTextField('Título Columna 1 (Cotizaciones)', 'crmColCotizacionText', siteTexts.crmColCotizacionText, 'Cotización Recibida')}
                {renderTextField('Título Columna 2 (Producción)', 'crmColProduccionText', siteTexts.crmColProduccionText, 'En Producción')}
                {renderTextField('Título Columna 3 (Listo)', 'crmColListoText', siteTexts.crmColListoText, 'Listo para Retiro')}
                {renderTextField('Botón Notificaciones', 'crmNotifBtnText', siteTexts.crmNotifBtnText, 'Notificaciones')}
                {renderTextField('Título Ventana Notificaciones', 'crmNotifTitle', siteTexts.crmNotifTitle, 'Centro de Alertas & Notificaciones')}
                {renderTextField('Botón Faltantes', 'crmShortagesBtnText', siteTexts.crmShortagesBtnText, 'Faltantes')}
                {renderTextField('Título Ventana Faltantes', 'crmShortagesTitle', siteTexts.crmShortagesTitle, 'Faltantes & Pedido a Proveedor')}
                {renderTextField('Etiqueta faltantes pendientes en tarjeta', 'crmShortagePendingText', siteTexts.crmShortagePendingText, 'faltante(s) pendiente(s) de recepción')}
                {renderTextField('Botón Observaciones', 'crmObservationsBtnText', siteTexts.crmObservationsBtnText, 'Observaciones')}
                {renderTextField('Visitas — Título', 'crmVisitsTitle', siteTexts.crmVisitsTitle, 'Visitas Comerciales')}
                {renderTextField('Visitas — Subtítulo', 'crmVisitsSubtitle', siteTexts.crmVisitsSubtitle, 'Registro de visitas en terreno y prospección corporativa.', true)}
                {renderTextField('Visitas — Botón', 'crmNewVisitBtnText', siteTexts.crmNewVisitBtnText, 'Registrar Visita')}
                {renderTextField('Tareas — Título', 'crmTasksTitle', siteTexts.crmTasksTitle, 'Tablero de Tareas Operativas')}
                {renderTextField('Tareas — Subtítulo', 'crmTasksSubtitle', siteTexts.crmTasksSubtitle, 'Organización interna, entregas, cobros y seguimientos.', true)}
                {renderTextField('Tareas — Botón', 'crmNewTaskBtnText', siteTexts.crmNewTaskBtnText, 'Nueva Tarea')}
                {renderTextField('Calendario — Título', 'crmCalendarTitle', siteTexts.crmCalendarTitle, 'Calendario Comercial & Vencimientos')}
                {renderTextField('Calendario — Subtítulo', 'crmCalendarSubtitle', siteTexts.crmCalendarSubtitle, 'Feriados, tareas, visitas y recordatorios.', true)}
                {renderTextField('Calendario — Botón', 'crmNewEventBtnText', siteTexts.crmNewEventBtnText, 'Nuevo Evento / Recordatorio')}
                {renderTextField('Proveedores — Título', 'crmSuppliersTitle', siteTexts.crmSuppliersTitle, 'Pedidos a Proveedores & Stock')}
                {renderTextField('Proveedores — Subtítulo', 'crmSuppliersSubtitle', siteTexts.crmSuppliersSubtitle, 'Agrupación automática de faltantes del catálogo.', true)}
                {renderTextField('Contactos — Título', 'crmContactsTitle', siteTexts.crmContactsTitle, 'Contactos & Directorio Integral')}
                {renderTextField('Contactos — Subtítulo', 'crmContactsSubtitle', siteTexts.crmContactsSubtitle, 'Base unificada de colaboradores, clientes, proveedores y organismos.', true)}
              </>
            )}

            {/* 8. CORPORATE SERVICES TEXTS */}
            {selectedSection === 'corporate_services' && (
              <>
                {renderTextField('Título Portal de Curva de Talles', 'sizingPortalTitle', siteTexts.sizingPortalTitle, 'Portal de Curva de Talles Corporativos')}
                {renderTextField('Subtítulo Portal de Talles', 'sizingPortalSubtitle', siteTexts.sizingPortalSubtitle, 'Planilla y relevamiento de indumentaria para personal de empresas', true)}
                {renderTextField('Título Simulador de Uniformes', 'uniformSimulatorTitle', siteTexts.uniformSimulatorTitle, 'Armador de Uniformes Virtual · Pampero Mendoza')}
                {renderTextField('Subtítulo Simulador de Uniformes', 'uniformSimulatorSubtitle', siteTexts.uniformSimulatorSubtitle, 'Diseñá y previsualizá la dotación completa de tu cuadrilla', true)}
                {renderTextField('Texto de Botón de Cotización B2B', 'corporateQuoteBtnText', siteTexts.corporateQuoteBtnText, 'SOLICITAR COTIZACIÓN DE DOTACIÓN')}
              </>
            )}

            {/* 9. FOOTER TEXTS */}
            {selectedSection === 'footer' && (
              <>
                {renderTextField('Título Columna Contacto', 'footerContactTitle', siteTexts.footerContactTitle, 'CONTACTO')}
                {renderTextField('Título Columna Locales', 'footerBranchesTitle', siteTexts.footerBranchesTitle, 'LOCALES')}
                {renderTextField('Lema o Bajada Institucional', 'footerTagline', siteTexts.footerTagline, 'Atención personalizada a particulares y ventas corporativas.')}
                {renderTextField('Párrafo de Presentación de la Empresa', 'footerAbout', siteTexts.footerAbout, 'Catálogo digital de exhibición oficial en Gran Mendoza.', true)}
                {renderTextField('Teléfono de Contacto', 'footerPhone', siteTexts.footerPhone, '261 527-6713')}
                {renderTextField('Email de Contacto', 'footerEmail', siteTexts.footerEmail, 'pamperogranmendoza@gmail.com')}
                {renderTextField('Dirección de Sucursales', 'footerAddress', siteTexts.footerAddress, 'Pescara 250 (Maipú) · San Martín 477 (Ciudad) · Patricios 384 (Luján)', true)}
                {renderTextField('Texto Botón WhatsApp Footer', 'footerWhatsappBtnText', siteTexts.footerWhatsappBtnText, 'WhatsApp 261 527-6713')}
                {renderTextField('Enlace Acceso Administrador Footer', 'footerAdminLinkText', siteTexts.footerAdminLinkText, 'Acceso Administrador (Panel de Control)')}
              </>
            )}

            {/* 10. BARRA LATERAL TEXTS INFO */}
            {selectedSection === 'sidebar' && (
              <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#4A453F] space-y-2">
                <p className="font-bold text-[#18231C] uppercase">Barra Lateral Unificada</p>
                <p>
                  Los 4 controles de color a la izquierda actualizan la barra lateral en <strong>Gestión Pampero</strong>, <strong>Panel de Control</strong>, <strong>RRHH</strong> y <strong>Costos & Finanzas</strong>. Para editar los nombres de cada módulo o pestaña, elegí la sección correspondiente arriba.
                </p>
              </div>
            )}

            {/* 11. RRHH TEXTS */}
            {selectedSection === 'rrhh' && (
              <>
                {renderTextField('Título Módulo RRHH', 'rrhhTitle', siteTexts.rrhhTitle, 'Recursos Humanos')}
                {renderTextField('Subtítulo Módulo RRHH', 'rrhhSubtitle', siteTexts.rrhhSubtitle, 'Control de asistencia GPS, legajo de personal y cronograma por sucursal.', true)}
                {renderTextField('Pestaña 1: Fichaje GPS', 'rrhhFichajeTabText', siteTexts.rrhhFichajeTabText, '1. Fichaje GPS')}
                {renderTextField('Pestaña 2: Mi Legajo', 'rrhhLegajoTabText', siteTexts.rrhhLegajoTabText, '2. Mi Legajo & Horarios')}
                {renderTextField('Título Tarjeta Fichaje', 'rrhhFichajeCardTitle', siteTexts.rrhhFichajeCardTitle, 'Fichaje de Llegada al Local')}
                {renderTextField('Subtítulo Tarjeta Fichaje', 'rrhhFichajeCardSubtitle', siteTexts.rrhhFichajeCardSubtitle, 'Registrá tu ingreso o salida con fecha, hora exacta y ubicación GPS verificada.', true)}
                {renderTextField('Botón Registrar Llegada', 'rrhhFichajeBtnText', siteTexts.rrhhFichajeBtnText, 'Registrar Llegada Ahora')}
                {renderTextField('Botón Configurar en Panel', 'rrhhAdminBtnText', siteTexts.rrhhAdminBtnText, 'Configurar en Panel')}
                {renderTextField('Botón Volver al Hub', 'rrhhBackBtnText', siteTexts.rrhhBackBtnText, 'Volver al Hub')}
              </>
            )}

            {/* 12. COSTOS & FINANZAS TEXTS */}
            {selectedSection === 'costs' && (
              <>
                {renderTextField('Título Módulo Costos', 'costsTitle', siteTexts.costsTitle, 'Costos & Finanzas')}
                {renderTextField('Subtítulo Módulo Costos', 'costsSubtitle', siteTexts.costsSubtitle, 'Liquidez, cheques, caja chica por local y control operativo', true)}
                {renderTextField('Pestaña 1: Dashboard', 'costsTabDashboardText', siteTexts.costsTabDashboardText, '1. Dashboard & Liquidez')}
                {renderTextField('Pestaña 2: Costos y Ventas', 'costsTabCostsText', siteTexts.costsTabCostsText, '2. Costos y Ventas')}
                {renderTextField('Pestaña 3: Facturas & Gastos', 'costsTabInvoicesText', siteTexts.costsTabInvoicesText, '3. Facturas & Gastos')}
                {renderTextField('Pestaña 4: Cheques', 'costsTabChecksText', siteTexts.costsTabChecksText, '4. Cheques Emitidos y Recibidos')}
                {renderTextField('Pestaña 5: Caja Chica', 'costsTabPettyCashText', siteTexts.costsTabPettyCashText, '5. Caja Chica por Local')}
                {renderTextField('Título Dashboard Liquidez', 'costsDashTitle', siteTexts.costsDashTitle, 'Tablero Financiero & Liquidez Global')}
                {renderTextField('Subtítulo Dashboard Liquidez', 'costsDashSubtitle', siteTexts.costsDashSubtitle, 'Cruce en tiempo real de ventas CRM, costos, cheques y caja chica.', true)}
                {renderTextField('Botón Volver al Hub', 'costsBackBtnText', siteTexts.costsBackBtnText, 'Volver al Hub')}
              </>
            )}

            {/* 13. CHAT INTERNO TEXTS */}
            {selectedSection === 'chat' && (
              <>
                {renderTextField('Título Ventana Chat', 'chatTitle', siteTexts.chatTitle, 'Chat Interno Pampero')}
                {renderTextField('Subtítulo Ventana Chat', 'chatSubtitle', siteTexts.chatSubtitle, 'Mensajería directa en tiempo real con administradores, colaboradores y clientes.', true)}
                {renderTextField('Botón Menú / Acceso Chat', 'chatNavBtnText', siteTexts.chatNavBtnText, 'Chat / Mensajes')}
                {renderTextField('Placeholder Caja de Mensaje', 'chatInputPlaceholder', siteTexts.chatInputPlaceholder, 'Escribí un mensaje directo...')}
                {renderTextField('Botón Enviar', 'chatSendBtnText', siteTexts.chatSendBtnText, 'Enviar')}
              </>
            )}

            {/* 14. CONTACTOS & DIRECTORIO TEXTS */}
            {selectedSection === 'contacts' && (
              <>
                {renderTextField('Título Cabecera Contactos', 'contactsTitle', siteTexts.contactsTitle, 'Contactos & Directorio')}
                {renderTextField('Subtítulo Cabecera Contactos', 'contactsSubtitle', siteTexts.contactsSubtitle, 'Base unificada de colaboradores, clientes, proveedores y cuentas importantes.', true)}
                {renderTextField('Texto Botón Nuevo Contacto', 'contactsNewBtnText', siteTexts.contactsNewBtnText, 'Nuevo Contacto')}
                {renderTextField('Texto Botón Volver al Hub', 'contactsBackBtnText', siteTexts.contactsBackBtnText, 'Volver al Hub')}
                {renderTextField('Placeholder del Buscador', 'contactsSearchPlaceholder', siteTexts.contactsSearchPlaceholder, 'Buscar por nombre, empresa, CUIT, teléfono, rubro...')}
              </>
            )}

            {/* 15. MÓDULO VENTA TEXTS & PESTAÑAS */}
            {selectedSection === 'sales' && (
              <>
                {renderCustomTextControl('Título Superior Módulo Venta', salesAppearance.moduleTitle, (v) =>
                  scheduleSalesSave({ ...salesAppearance, moduleTitle: v })
                )}
                {renderCustomTextControl('Subtítulo Superior Módulo Venta', salesAppearance.moduleSubtitle, (v) =>
                  scheduleSalesSave({ ...salesAppearance, moduleSubtitle: v }), true
                )}
                {renderCustomTextControl('Texto Botón Carga Público', salesAppearance.sendButtonLabel, (v) =>
                  scheduleSalesSave({ ...salesAppearance, sendButtonLabel: v })
                )}
                {renderCustomTextControl('Texto Botón Secundario (No Usar)', salesAppearance.noUsarButtonLabel, (v) =>
                  scheduleSalesSave({ ...salesAppearance, noUsarButtonLabel: v })
                )}
                {renderCustomTextControl('Texto Botón Carga Empresas', salesAppearance.registerInvoiceLabel, (v) =>
                  scheduleSalesSave({ ...salesAppearance, registerInvoiceLabel: v })
                )}
                {renderCustomTextControl('Texto Botón Carga No Venta', salesAppearance.registerNoVentaLabel, (v) =>
                  scheduleSalesSave({ ...salesAppearance, registerNoVentaLabel: v })
                )}

                <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C] block">
                    Nombres de Pestañas del Módulo Venta
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SALES_TAB_LABEL_FIELDS.map(({ key, label }) => (
                      <div key={key} className="bg-white p-2.5 border border-[#DCD4C9] rounded-xs">
                        <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                          {label}
                        </label>
                        <input
                          type="text"
                          value={salesAppearance.tabLabels?.[key] || ''}
                          onChange={(e) =>
                            scheduleSalesSave({
                              ...salesAppearance,
                              tabLabels: {
                                ...salesAppearance.tabLabels,
                                [key]: e.target.value,
                              },
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* TARJETA DE PREVISUALIZACIÓN DE LA SECCIÓN */}
      <div className="bg-[#FAF8F5] p-5 rounded-xs border border-[#DCD4C9] space-y-3 shadow-2xs">
        <div className="flex items-center justify-between">
          <h5 className="font-extrabold text-xs uppercase tracking-wider text-[#18231C] flex items-center gap-2">
            <Eye className="w-4 h-4 text-amber-500" />
            Previsualización Rápida de {activeSectionDef.name}
          </h5>
          <span className="text-[10px] text-[#8C827A] uppercase font-mono">
            Muestra de Elementos con Variables Asignadas
          </span>
        </div>

        {/* Live Preview Box */}
        {selectedSection === 'hub' ? (
          <div
            className="rounded-xs border overflow-hidden transition-all"
            style={{
              backgroundColor: theme.hubPageBgColor || '#F5F2EC',
              borderColor: theme.hubBorderColor || '#DCD4C9',
            }}
          >
            <div
              className="px-4 py-3 flex items-center justify-between border-b"
              style={{
                backgroundColor: theme.hubBgColor || '#18231C',
                borderColor: theme.hubBorderColor || '#28331E',
              }}
            >
              <div>
                <span
                  className="text-xs font-extrabold uppercase tracking-wider block"
                  style={{ color: theme.hubTextColor || '#F5F2EC' }}
                >
                  {siteTexts.hubTitle || 'Hub de Trabajo Interno'}
                </span>
                <span
                  className="text-[10px]"
                  style={{ color: theme.hubSecondaryTextColor || '#DCD4C9' }}
                >
                  {siteTexts.hubHeaderSub || 'Pampero Gran Mendoza · Sistema Operativo'}
                </span>
              </div>
              <span
                className="px-2.5 py-1 rounded-xs text-[10px] font-bold uppercase border"
                style={{
                  color: theme.hubTextColor || '#F5F2EC',
                  borderColor: 'rgba(255,255,255,0.25)',
                }}
              >
                {siteTexts.hubLogoutBtnText || 'Salir'}
              </span>
            </div>
            <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(() => {
                const hiddenSet = new Set(theme.hubHiddenCards || []);
                const order = (theme.hubCardsOrder && theme.hubCardsOrder.length > 0)
                  ? [
                      ...theme.hubCardsOrder.filter((id) => DEFAULT_HUB_ORDER.includes(id)),
                      ...DEFAULT_HUB_ORDER.filter((id) => !theme.hubCardsOrder!.includes(id)),
                    ]
                  : DEFAULT_HUB_ORDER;
                return order
                  .filter((id) => !hiddenSet.has(id) && HUB_CARD_DEFAULTS_MAP[id])
                  .map((cardId) => {
                    const def = HUB_CARD_DEFAULTS_MAP[cardId];
                    const custom = theme.hubCardBtnColors?.[cardId] || {};
                    const cardBg = custom.cardBg || theme.hubCardBgColor || def.defaultCardBg;
                    const cardBorder = custom.border || theme.hubBorderColor || def.defaultCardBorder;
                    const iconBg = custom.iconBg || def.defaultIconBg;
                    const iconColor = custom.iconColor || def.defaultIconColor;
                    const btnBg = custom.bg || def.defaultBtnBg;
                    const btnText = custom.text || def.defaultBtnTextColor;
                    const titleText =
                      (cardId === 'crm' && siteTexts.hubCrmCardText) ||
                      (cardId === 'rrhh' && siteTexts.hubRrhhCardText) ||
                      (cardId === 'costs' && siteTexts.hubCostsCardText) ||
                      (cardId === 'sales' && siteTexts.hubSalesCardText) ||
                      (cardId === 'contacts' && siteTexts.hubContactsCardText) ||
                      (cardId === 'chat' && siteTexts.hubChatCardText) ||
                      (cardId === 'admin' && siteTexts.hubAdminCardText) ||
                      (cardId === 'catalog' && siteTexts.hubCatalogCardText) ||
                      def.defaultTitle;

                    return (
                      <div
                        key={cardId}
                        className="p-2.5 rounded-xs border flex flex-col justify-between gap-2 shadow-2xs"
                        style={{ backgroundColor: cardBg, borderColor: cardBorder }}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="size-6 rounded-xs border flex items-center justify-center text-[10px] font-black shrink-0"
                            style={{
                              backgroundColor: iconBg,
                              color: iconColor,
                              borderColor: def.defaultIconBorder,
                            }}
                          >
                            {titleText.slice(0, 2).toUpperCase()}
                          </span>
                          <span
                            className="text-[11px] font-extrabold uppercase truncate"
                            style={{ color: theme.hubCardTextColor || '#18231C' }}
                          >
                            {titleText}
                          </span>
                        </div>
                        <div
                          className="px-2 py-1 rounded-xs text-[10px] font-bold uppercase text-center truncate"
                          style={{ backgroundColor: btnBg, color: btnText }}
                        >
                          {def.defaultBtnText}
                        </div>
                      </div>
                    );
                  });
              })()}
            </div>
          </div>
        ) : selectedSection === 'sales' ? (
          <div
            className="rounded-xs border overflow-hidden transition-all"
            style={{
              backgroundColor: salesAppearance.dashboardBgColor || '#1B1B1B',
              borderColor: '#DCD4C9',
            }}
          >
            <div
              className="px-4 py-3 flex items-center justify-between border-b border-white/10"
              style={{ backgroundColor: salesAppearance.headerBgColor || '#18231C' }}
            >
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-white block">
                  {salesAppearance.moduleTitle || 'MÓDULO VENTA'}
                </span>
                <span className="text-[10px] text-white/70">
                  {salesAppearance.moduleSubtitle || 'Cierres Dragonfish, Empresas, No Venta & Tableros'}
                </span>
              </div>
              <button
                type="button"
                className="px-3 py-1 rounded-xs text-[10px] font-black uppercase"
                style={{
                  backgroundColor: salesAppearance.sendButtonBg || '#FDB813',
                  color: salesAppearance.sendButtonText || '#18231C',
                }}
              >
                {salesAppearance.sendButtonLabel || 'ENVIAR'}
              </button>
            </div>
            <div
              className="px-4 py-2 flex items-center gap-2 overflow-x-auto border-b border-white/10"
              style={{ backgroundColor: salesAppearance.navBarBgColor || '#111914' }}
            >
              {SALES_TAB_LABEL_FIELDS.slice(0, 5).map(({ key }, i) => (
                <span
                  key={key}
                  className="px-2.5 py-1 rounded-xs text-[10px] font-bold uppercase shrink-0"
                  style={{
                    backgroundColor: i === 0 ? salesAppearance.accentColor || '#FDB813' : 'transparent',
                    color: i === 0 ? '#18231C' : '#DCD4C9',
                  }}
                >
                  {salesAppearance.tabLabels?.[key] || key}
                </span>
              ))}
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div
                className="p-3 rounded-xs border border-white/10 sm:col-span-2 space-y-2"
                style={{ backgroundColor: salesAppearance.dashboardCardBgColor || '#252525' }}
              >
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-white/80">
                  <span>Comparativa por Sucursal</span>
                  <span style={{ color: salesAppearance.positiveColor || '#34D399' }}>+14,2% vs mes ant.</span>
                </div>
                <div className="space-y-1.5">
                  {salesBranchOptions.slice(0, 3).map((loc, idx) => (
                    <div key={loc} className="flex items-center gap-2 text-[10px] text-white/80">
                      <span className="w-24 truncate font-semibold">{loc}</span>
                      <div className="flex-1 h-2 bg-black/30 rounded-xs overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${82 - idx * 18}%`,
                            backgroundColor:
                              salesAppearance.branchColors?.[loc] ||
                              (idx === 0
                                ? salesAppearance.chartPrimaryColor
                                : salesAppearance.chartSecondaryColor),
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div
                className="p-3 rounded-xs border border-white/10 flex flex-col justify-between"
                style={{ backgroundColor: salesAppearance.dashboardCardBgColor || '#252525' }}
              >
                <span className="text-[10px] uppercase font-bold text-white/70">Variación No Venta</span>
                <span className="text-lg font-black" style={{ color: salesAppearance.negativeColor || '#F87171' }}>
                  -3,5%
                </span>
                <span className="text-[10px] text-white/60">Colores de indicadores</span>
              </div>
            </div>
          </div>
        ) : selectedSection === 'chat' ? (
          <div
            className="rounded-xs border overflow-hidden transition-all"
            style={{
              backgroundColor: theme.chatBgColor || '#FAF8F5',
              borderColor: '#DCD4C9',
            }}
          >
            <div
              className="px-4 py-3 flex items-center justify-between"
              style={{ backgroundColor: theme.chatHeaderBgColor || '#18231C' }}
            >
              <div>
                <span
                  className="text-xs font-extrabold uppercase block"
                  style={{ color: theme.chatHeaderTextColor || '#FFFFFF' }}
                >
                  {siteTexts.chatTitle || 'Chat Interno Pampero'}
                </span>
                <span className="text-[10px] opacity-80" style={{ color: theme.chatHeaderTextColor || '#FFFFFF' }}>
                  {siteTexts.chatSubtitle || 'Mensajería directa en tiempo real'}
                </span>
              </div>
              <span
                className="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase text-[#18231C]"
                style={{ backgroundColor: theme.chatAccentColor || '#FDB813' }}
              >
                En línea
              </span>
            </div>
            <div className="p-4 space-y-2">
              <div
                className="max-w-xs px-3 py-2 rounded-xs border border-[#DCD4C9] text-xs text-[#18231C]"
                style={{ backgroundColor: theme.chatOtherBubbleBg || '#FFFFFF' }}
              >
                Hola, ¿ya ingresó el pedido de Ciudad?
              </div>
              <div className="flex justify-end">
                <div
                  className="max-w-xs px-3 py-2 rounded-xs text-xs font-medium"
                  style={{
                    backgroundColor: theme.chatMyBubbleBg || '#18231C',
                    color: theme.chatMyBubbleText || '#FFFFFF',
                  }}
                >
                  ¡Sí! Ya lo cargamos en seguimiento.
                </div>
              </div>
              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  className="px-4 py-1.5 rounded-xs text-xs font-bold uppercase"
                  style={{
                    backgroundColor: theme.chatSendButtonBg || '#18231C',
                    color: theme.chatSendButtonText || '#FFFFFF',
                  }}
                >
                  {siteTexts.chatSendBtnText || 'Enviar'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="p-5 rounded-xs border transition-all"
            style={{
              backgroundColor:
                selectedSection === 'navbar' ? (theme.navbarBgColor || theme.headerBgColor || '#FFFFFF') :
                selectedSection === 'landing' ? (theme.heroBgColor || '#18231C') :
                selectedSection === 'catalog' ? (theme.catalogBgColor || theme.backgroundColor || '#F5F2EC') :
                selectedSection === 'product_detail' ? (theme.productDetailBgColor || '#FFFFFF') :
                selectedSection === 'quote_drawer' ? (theme.quoteDrawerBgColor || theme.primaryColor || '#18231C') :
                selectedSection === 'auth' ? (theme.loginModalBgColor || theme.panelBgColor || '#FAF8F5') :
                selectedSection === 'crm' ? (theme.crmHeaderBgColor || '#FFFFFF') :
                selectedSection === 'corporate_services' ? (theme.corporateServicesBgColor || theme.backgroundColor || '#F5F2EC') :
                selectedSection === 'sidebar' ? (theme.sidebarBgColor || theme.primaryColor || '#18231C') :
                selectedSection === 'rrhh' ? (theme.rrhhPageBgColor || '#F5F2EC') :
                selectedSection === 'costs' ? (theme.costsPageBgColor || '#F5F2EC') :
                selectedSection === 'contacts' ? (theme.contactsPageBgColor || '#F5F2EC') :
                (theme.footerBgColor || theme.primaryColor || '#18231C'),
              borderColor:
                selectedSection === 'rrhh' ? (theme.rrhhCardBorderColor || '#DCD4C9') :
                selectedSection === 'costs' ? (theme.costsCardBorderColor || '#DCD4C9') :
                selectedSection === 'contacts' ? (theme.contactsCardBorderColor || '#DCD4C9') :
                '#DCD4C9'
            }}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <span
                  className="text-sm font-extrabold uppercase tracking-wider block"
                  style={{
                    color:
                      selectedSection === 'navbar' ? (theme.navbarTextColor || theme.headerTextColor || '#18231C') :
                      selectedSection === 'landing' ? (theme.heroTextColor || '#FFFFFF') :
                      selectedSection === 'catalog' ? (theme.catalogTitleColor || '#18231C') :
                      selectedSection === 'product_detail' ? (theme.productDetailTextColor || '#18231C') :
                      selectedSection === 'quote_drawer' ? (theme.quoteDrawerTextColor || '#FFFFFF') :
                      selectedSection === 'auth' ? (theme.loginModalTextColor || theme.textColor || '#18231C') :
                      selectedSection === 'crm' ? (theme.crmHeaderTextColor || '#18231C') :
                      selectedSection === 'corporate_services' ? (theme.corporateServicesTextColor || '#18231C') :
                      selectedSection === 'sidebar' ? (theme.sidebarTextColor || '#F5F2EC') :
                      selectedSection === 'rrhh' ? '#18231C' :
                      selectedSection === 'costs' ? '#18231C' :
                      selectedSection === 'contacts' ? '#18231C' :
                      (theme.footerTextColor || '#F5F2EC')
                  }}
                >
                  {selectedSection === 'navbar' && (siteTexts.announcementBarText || 'CATÁLOGO DIGITAL · EXHIBICIÓN DE PRODUCTO')}
                  {selectedSection === 'landing' && `${siteTexts.heroTitleLine1 || 'INDUMENTARIA QUE'} ${siteTexts.heroTitleLine2 || 'AGUANTA EL TRABAJO'}`}
                  {selectedSection === 'catalog' && (siteTexts.catalogTitle || 'CATÁLOGO OFICIAL')}
                  {selectedSection === 'product_detail' && 'Camisa Ombú Manga Larga (Ejemplo)'}
                  {selectedSection === 'quote_drawer' && (siteTexts.quoteDrawerTitle || 'Mi Pedido')}
                  {selectedSection === 'auth' && (siteTexts.authLoginTitle || 'ACCESO AL CATÁLOGO')}
                  {selectedSection === 'crm' && (siteTexts.crmTitle || 'Gestión Pampero')}
                  {selectedSection === 'corporate_services' && (siteTexts.sizingPortalTitle || 'Portal de Curva de Talles')}
                  {selectedSection === 'sidebar' && 'Barra Lateral · Menú Activo'}
                  {selectedSection === 'rrhh' && (siteTexts.rrhhTitle || 'Recursos Humanos')}
                  {selectedSection === 'costs' && (siteTexts.costsTitle || 'Costos & Finanzas')}
                  {selectedSection === 'contacts' && (siteTexts.contactsTitle || 'Contactos & Directorio')}
                  {selectedSection === 'footer' && (siteTexts.footerTagline || 'Catálogo digital de exhibición oficial')}
                </span>
                <p
                  className="text-xs"
                  style={{
                    color:
                      selectedSection === 'navbar' ? (theme.navbarSecondaryTextColor || theme.headerAccentColor || '#6F6860') :
                      selectedSection === 'landing' ? '#DCD4C9' :
                      selectedSection === 'catalog' ? (theme.catalogSecondaryTextColor || '#6F6860') :
                      selectedSection === 'product_detail' ? (theme.productDetailSecondaryTextColor || '#6F6860') :
                      selectedSection === 'quote_drawer' ? (theme.quoteDrawerSecondaryTextColor || '#DCD4C9') :
                      selectedSection === 'auth' ? (theme.loginModalSecondaryTextColor || '#6F6860') :
                      selectedSection === 'crm' ? (theme.crmSecondaryTextColor || '#6F6860') :
                      selectedSection === 'corporate_services' ? (theme.corporateServicesSecondaryTextColor || '#6F6860') :
                      selectedSection === 'sidebar' ? (theme.sidebarTextColor || '#DCD4C9') :
                      (selectedSection === 'rrhh' || selectedSection === 'costs' || selectedSection === 'contacts') ? '#6F6860' :
                      (theme.footerSecondaryTextColor || '#DCD4C9')
                  }}
                >
                  Previsualización en tiempo real de tipografía, contraste y botones asignados.
                </p>
              </div>

              <button
                type="button"
                className="px-4 py-2 rounded-xs text-xs font-bold uppercase tracking-wider transition-all shadow-xs cursor-pointer"
                style={{
                  backgroundColor:
                    selectedSection === 'navbar' ? (theme.navbarButtonBg || theme.primaryColor || '#18231C') :
                    selectedSection === 'landing' ? (theme.heroButtonBg || theme.accentColor || '#FDB813') :
                    selectedSection === 'catalog' ? (theme.catalogButtonBg || theme.cardButtonBg || '#18231C') :
                    selectedSection === 'product_detail' ? (theme.productDetailButtonBg || theme.primaryColor || '#18231C') :
                    selectedSection === 'quote_drawer' ? (theme.quoteDrawerButtonBg || theme.accentColor || '#FDB813') :
                    selectedSection === 'auth' ? (theme.loginModalButtonBg || theme.primaryColor || '#18231C') :
                    selectedSection === 'crm' ? (theme.crmButtonBg || theme.primaryColor || '#18231C') :
                    selectedSection === 'corporate_services' ? (theme.corporateServicesButtonBg || theme.primaryColor || '#18231C') :
                    selectedSection === 'sidebar' ? (theme.sidebarAccentColor || theme.accentColor || '#FDB813') :
                    selectedSection === 'rrhh' ? (theme.rrhhButtonBg || '#18231C') :
                    selectedSection === 'costs' ? (theme.costsButtonBg || '#18231C') :
                    selectedSection === 'contacts' ? (theme.contactsButtonBg || '#FDB813') :
                    (theme.footerButtonBg || theme.footerAccentColor || '#FDB813'),
                  color:
                    selectedSection === 'navbar' ? (theme.navbarButtonTextColor || '#FFFFFF') :
                    selectedSection === 'landing' ? (theme.heroButtonText || '#FFFFFF') :
                    selectedSection === 'catalog' ? (theme.catalogButtonTextColor || '#FFFFFF') :
                    selectedSection === 'product_detail' ? (theme.productDetailButtonTextColor || '#FFFFFF') :
                    selectedSection === 'quote_drawer' ? (theme.quoteDrawerButtonTextColor || '#18231C') :
                    selectedSection === 'auth' ? (theme.loginModalButtonTextColor || '#FFFFFF') :
                    selectedSection === 'crm' ? (theme.crmButtonTextColor || '#FFFFFF') :
                    selectedSection === 'corporate_services' ? (theme.corporateServicesButtonTextColor || '#FFFFFF') :
                    selectedSection === 'sidebar' ? '#18231C' :
                    selectedSection === 'rrhh' ? (theme.rrhhButtonTextColor || '#FFFFFF') :
                    selectedSection === 'costs' ? (theme.costsButtonTextColor || '#FFFFFF') :
                    selectedSection === 'contacts' ? (theme.contactsButtonTextColor || '#18231C') :
                    (theme.footerButtonTextColor || '#FFFFFF')
                }}
              >
                {selectedSection === 'navbar' && (siteTexts.quoteButtonText || 'MI PEDIDO')}
                {selectedSection === 'landing' && (siteTexts.heroPrimaryBtnText || 'VER CATÁLOGO')}
                {selectedSection === 'catalog' && (siteTexts.viewProductCardText || 'Ver ficha')}
                {selectedSection === 'product_detail' && (siteTexts.productDetailAddBtnText || 'AGREGAR A MI PEDIDO')}
                {selectedSection === 'quote_drawer' && (siteTexts.quoteDrawerSendBtnText || 'Pasar a WhatsApp')}
                {selectedSection === 'auth' && (siteTexts.authLoginBtnText || 'INGRESAR')}
                {selectedSection === 'crm' && (siteTexts.crmNewOrderBtnText || 'Nuevo Pedido')}
                {selectedSection === 'corporate_services' && (siteTexts.corporateQuoteBtnText || 'SOLICITAR COTIZACIÓN')}
                {selectedSection === 'sidebar' && 'Ítem Activo'}
                {selectedSection === 'rrhh' && (siteTexts.rrhhFichajeBtnText || 'Registrar Llegada Ahora')}
                {selectedSection === 'costs' && (siteTexts.costsTabDashboardText || 'Dashboard & Liquidez')}
                {selectedSection === 'contacts' && (siteTexts.contactsNewBtnText || 'Nuevo Contacto')}
                {selectedSection === 'footer' && 'CONSULTAR POR WHATSAPP'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
