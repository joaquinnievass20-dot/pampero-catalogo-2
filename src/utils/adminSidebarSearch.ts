export interface AdminSidebarTabItem<TKey extends string = string> {
  key: TKey;
  label: string;
  matchedKeyword?: string;
}

export interface AdminSidebarCategory<TTab extends AdminSidebarTabItem = AdminSidebarTabItem> {
  id: string;
  title: string;
  tabs: TTab[];
}

/**
 * Palabras clave y sinónimos en español para encontrar cualquier sección del Panel de Control
 * escribiendo términos del día a día (ej. "retiros", "caja chica", "herradura", "2fa", "actualizaciones").
 */
export const ADMIN_TAB_SEARCH_KEYWORDS: Record<string, string[]> = {
  products: [
    'productos',
    'sku',
    'articulos',
    'prendas',
    'catalogo',
    'stock',
    'alta producto',
    'editar producto',
    'excel productos',
    'ropa',
    'calzado',
  ],
  variants: [
    'talles',
    'especiales',
    'colores',
    'variantes',
    'medidas',
    'xxl',
    'talle grande',
    'curva',
  ],
  categories: [
    'categorias',
    'arbol',
    'rubros',
    'subcategorias',
    'hombre',
    'mujer',
    'infantil',
    'menu catalogo',
  ],
  mass_images: [
    'fotos',
    'imagenes',
    'carga masiva',
    'subir fotos',
    'galeria',
    'quitar fondo',
  ],
  lookbook: [
    'lookbook',
    'estilos',
    'campana',
    'fotos portada',
    'editorial',
    'combinaciones',
  ],
  uniform_simulator: [
    'simulador',
    'dotacion',
    'uniformes',
    'bordado',
    'ropa empresa',
    'pack corporativo',
  ],
  promos: [
    'promociones',
    'banners',
    'ofertas',
    'slider',
    'carrusel',
    'portada',
    'inicio',
    'descuentos web',
  ],
  calendar: [
    'calendario',
    'feriados',
    'fechas',
    'efemerides',
    'mendoza',
    'banners fecha',
  ],
  coupons: [
    'cupones',
    'codigo descuento',
    'voucher',
    'promo',
    'descuento cupon',
  ],
  quotes: [
    'solicitudes',
    'cotizaciones',
    'presupuestos',
    'pedidos',
    'aprobacion',
    'empresas',
  ],
  kanban_config: [
    'gestion',
    'crm',
    'kanban',
    'etapas',
    'columnas',
    'visitas',
    'tareas',
    'seguimiento',
    'embudo',
  ],
  sales_studio: [
    'venta',
    'ventas',
    'tableros',
    'codigos',
    'dragonfish',
    'resumen cierre',
    'cierres',
    'plantillas',
    'base general',
    'no ventas',
    'medios de pago',
  ],
  branches: [
    'sucursales',
    'locales',
    'mendoza',
    'ciudad',
    'maipu',
    'lujan',
    'direcciones',
    'whatsapp',
    'casa central',
    'horarios atencion',
  ],
  rrhh_admin: [
    'rrhh',
    'personal',
    'legajos',
    'horarios',
    'turnos',
    'sueldos',
    'vacaciones',
    'asistencia',
    'fichaje',
    'empleados',
    'colaboradores',
  ],
  prices: [
    'precios',
    'descuentos',
    'listas',
    'proveedores',
    'margenes',
    'volumen',
    'dolar',
    'cotizador',
    'recargo',
    'aumentos',
  ],
  cost_categories: [
    'caja chica',
    'costos',
    'gastos',
    'retiros',
    'fondo fijo',
    'monto fijo',
    'saldo fijo',
    'efectivo caja',
    'categorias gastos',
    'finanzas',
  ],
  theme: [
    'logo',
    'estilos',
    'colores',
    'fuentes',
    'tema',
    'visual',
    'herradura',
    'carga',
    'animaciones',
    'oscuro',
    'apariencia',
    'marca',
  ],
  site_texts: [
    'textos',
    'interfaz',
    'titulos',
    'mensajes',
    'footer',
    'pie de pagina',
    'copy',
    'etiquetas',
  ],
  sizing_portal: [
    'portal',
    'curva de talles',
    'guia talles',
    'link empresas',
    'formulario talles',
    'planilla talles',
  ],
  notifications: [
    'notificaciones',
    'alertas',
    'avisos',
    'recordatorios',
    'vencimientos',
    'campana',
  ],
  users: [
    'usuarios',
    'clientes',
    'colaboradores',
    'cuentas',
    'contrasenas',
    'alta usuario',
    'empresas registradas',
  ],
  permissions: [
    'permisos',
    'roles',
    'accesos',
    'bloquear',
    'habilitar',
    'base general',
    'centro tableros',
    'contactos',
    'tiempo inactividad',
    'bloqueo pc',
    'clave sucursal',
  ],
  security: [
    'seguridad',
    '2fa',
    'autenticacion',
    'google authenticator',
    'clave maestra',
    'doble factor',
  ],
  data_reset: [
    'reiniciar',
    'borrar datos',
    'reset',
    'de cero',
    'limpiar base',
  ],
  audit_logs: [
    'auditoria',
    'registro',
    'historial',
    'logs',
    'en linea',
    'conectados',
    'quien esta',
    'actividad',
    'cambios',
  ],
  analytics: [
    'metricas',
    'estadisticas',
    'busquedas web',
    'clics',
    'visitas web',
    'rendimiento',
  ],
  system_updates: [
    'actualizaciones',
    'novedades',
    'version',
    'changelog',
    'cargar actualizacion',
    'manual',
    'publicar actualizacion',
    'notas version',
  ],
};

function normalizeSearchText(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filtra las categorías y pestañas de la barra lateral del Panel de Control
 * por coincidencia en título visible, categoría o palabras clave/sinónimos.
 * Soporta múltiples palabras (todas deben coincidir) sin distinguir tildes ni mayúsculas.
 */
export function filterAdminSidebarCategories<TTab extends AdminSidebarTabItem>(
  categories: AdminSidebarCategory<TTab>[],
  rawQuery: string,
  extraKeywordsMap: Record<string, string[]> = ADMIN_TAB_SEARCH_KEYWORDS
): AdminSidebarCategory<TTab & { matchedKeyword?: string }>[] {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return categories;

  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return categories;

  const result: AdminSidebarCategory<TTab & { matchedKeyword?: string }>[] = [];

  for (const cat of categories) {
    const normCatTitle = normalizeSearchText(cat.title);
    const matchedTabs: TTab[] = [];

    for (const tab of cat.tabs) {
      const normLabel = normalizeSearchText(tab.label);
      const keywords = extraKeywordsMap[tab.key] || [];
      const normKeywords = keywords.map((kw) => normalizeSearchText(kw));
      const haystack = `${normLabel} ${normCatTitle} ${normKeywords.join(' ')}`;

      const allMatch = tokens.every((tok) => haystack.includes(tok));
      if (!allMatch) continue;

      // Si el término NO estaba en el título visible, mostramos qué palabra clave coincidió
      const matchedInLabel = tokens.every((tok) => normLabel.includes(tok));
      let matchedKeyword: string | undefined;
      if (!matchedInLabel) {
        const kwIdx = normKeywords.findIndex((nk) => tokens.some((tok) => nk.includes(tok)));
        if (kwIdx >= 0) {
          matchedKeyword = keywords[kwIdx];
        }
      }

      matchedTabs.push({
        ...tab,
        matchedKeyword,
      });
    }

    if (matchedTabs.length > 0) {
      result.push({
        ...cat,
        tabs: matchedTabs,
      });
    }
  }

  return result;
}
