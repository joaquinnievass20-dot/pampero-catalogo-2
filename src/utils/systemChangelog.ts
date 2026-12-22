export interface SystemReleaseItem {
  area: string;
  title: string;
  detail: string;
}

export interface SystemReleaseNote {
  id?: string;
  draftId?: string;
  dismissed?: boolean;
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: SystemReleaseItem[];
  isCustom?: boolean;
  createdAt?: string;
  createdBy?: string;
}

export interface SystemReleaseDraft {
  draftId: string;
  date: string;
  title: string;
  summary: string;
  highlights: SystemReleaseItem[];
}

// Última versión base publicada en código (las mejoras nuevas quedan como borrador para que Joaquín les ponga su número y las publique)
export const CURRENT_APP_VERSION = '6.10';
export const CURRENT_RELEASE_DATE = '10/12/2026';

/**
 * Novedades y mejoras listas para publicar.
 * Solo le aparecen al administrador principal (Joaquín Nievas) para que les ponga
 * su número de versión exacto y las publique en vivo para todo el equipo.
 */
export const PENDING_SYSTEM_RELEASE_DRAFTS: SystemReleaseDraft[] = [
  {
    draftId: 'draft-2026-12-22-costos-finanzas-contabilidad-pro',
    date: '22/12/2026',
    title: 'Suite Financiera Pro: Costos, Finanzas (Cashflow & Tarjetas/MP) y Contabilidad (P&L & Partida Doble)',
    summary:
      'Se separó e integró de punta a punta la gestión económica en tres módulos profesionales — Costos, Finanzas y Contabilidad — con partida doble automática sin duplicaciones, proyección de flujo de caja a 7/15/30/60 días, Estado de Resultados (P&L), asientos contables manuales, conciliación masiva, generador de gastos fijos mensuales, fletes prorrateados directo a Lista de Precios y permisos granulares.',
    highlights: [
      {
        area: 'Finanzas & Cashflow',
        title: 'Proyección de Flujo de Caja (7/15/30/60 días), Radar de Alertas y Tarjetas/MP',
        detail:
          'Nuevo tablero financiero con Cta. Cte. Proveedores y Clientes, importación de cupones de Tarjetas y Mercado Pago desde cierres de Ventas con cálculo de aranceles, Caja Chica por sucursal con pisos mínimos, Cheques y proyección diaria de liquidez exportable a Excel.',
      },
      {
        area: 'Contabilidad Profesional',
        title: 'Partida Doble sin duplicaciones, Estado de Resultados (P&L), Asientos Manuales y Conciliación en Lote',
        detail:
          'Todas las operaciones (ventas, facturas con pasivo 2.1.01, pagos, cobros de clientes, comisiones de tarjetas, caja chica, retiros confirmados y cheques) se consolidan automáticamente. Incluye Cuadro de Resultados estructurado, carga de asientos manuales balanceados, conciliación masiva y Excel de 3 hojas para el contador.',
      },
      {
        area: 'Costos & Proveedores',
        title: 'Generador de Gastos Fijos del Mes, Escaneo de Facturas, Antiduplicados y Fletes a Precios',
        detail:
          'Parametrización de proveedores con marca de Gasto Fijo Mensual para generar facturas del mes en 1 clic sin duplicados, alerta de comprobantes repetidos y propagación de fletes y costos directos a la Lista de Precios.',
      },
      {
        area: 'Panel de Control & Seguridad',
        title: 'Permisos granulares, Respaldos completos y Personalización de los 3 módulos',
        detail:
          'Permisos independientes por sub-pestaña para Costos, Finanzas y Contabilidad, inclusión total en Respaldos JSON/Excel y Reset por módulo, y personalización de cabeceras y botones rápidos desde Panel de Control.',
      },
    ],
  },
  {
    draftId: 'draft-2026-12-21-chat-rrhh-filtros-rechazados',
    date: '21/12/2026',
    title: 'Chat Suc. Reparado, RRHH Francos ½ Día & Semanas, Filtros Excel A-Z y Rechazados en CRM',
    summary:
      'Se restauraron las cuentas Suc. y conversaciones en el Chat Interno, se actualizaron los francos por horas (medio día) y carga agrupada por semana en RRHH sin duplicados en el calendario, se restringieron las herramientas avanzadas de Ventas y Cuenta Corriente únicamente a Joaquín Nievas, se sumaron filtros y orden A→Z / Z→A estilo Excel en todas las tablas del sistema, y se agregó el botón Rechazado con motivo obligatorio en Seguimiento y Visitas.',
    highlights: [
      {
        area: 'Chat Interno',
        title: 'Cuentas Suc. restauradas junto con sus historiales de conversación',
        detail:
          'Volvieron a estar operativas las cuentas de sucursal (Suc. Maipú, Suc. Ciudad, Suc. Luján) para enviar y recibir mensajes con todo su historial intacto, manteniendo ocultas solo las cuentas fantasma viejas.',
      },
      {
        area: 'RRHH & Calendario',
        title: 'Francos de medio día con horas configurables, carga semanal y sin nombres duplicados',
        detail:
          'Cada colaborador ahora tiene sus horas de franco configurables (ej. 4 hs / medio día), podés seleccionar múltiples días o semanas completas (Sem 1 a 5) para asignar turnos más rápido, y se corrigió la grilla mensual para que no repita nombres ni confunda homónimos.',
      },
      {
        area: 'Ventas & Tablas Excel',
        title: 'Herramientas avanzadas solo para Joaquín Nievas + filtros y orden A→Z / Z→A en todas las tablas',
        detail:
          'Planilla Pagos, importaciones masivas, reconciliaciones y anulaciones quedaron visibles exclusivamente para Joaquín Nievas. Todas las tablas tipo Excel (Listas de Precios, Cuenta Corriente, Control de Cierres, Costos, Contactos, Presupuestos y No Ventas) ahora permiten filtrar por columna y ordenar A→Z / Z→A.',
      },
      {
        area: 'Seguimiento & Visitas',
        title: 'Botón "Rechazado" con detalle obligatorio y filtro rápido',
        detail:
          'En cada tarjeta y ficha de Seguimiento Empresas y Visitas Comerciales ahora tenés el botón "Rechazado" que solicita el motivo del rechazo, lo muestra destacado en rojo y permite filtrar rápidamente los casos rechazados.',
      },
    ],
  },
  {
    draftId: 'draft-2026-12-19-paquete-mejoras',
    date: '19/12/2026',
    title: 'Buscador en Panel de Control, Permisos Sincronizados, Chat con Imágenes & Retiros Automáticos',
    summary:
      'Nuevo paquete de mejoras operativas: retiros automáticos según fondo fijo por caja, guías rápidas (?) por módulo, auditoría completa con usuarios en línea, alta rápida de proveedores (+), permisos sincronizados, No Ventas normalizado a Ciudad, chat con imágenes y visto, y lupita buscadora en el Panel de Control.',
    highlights: [
      {
        area: 'Panel de Control',
        title: 'Lupita buscadora por palabras clave en la barra lateral (Ctrl+K)',
        detail:
          'Tocando la lupita al lado de la X podés buscar cualquier sección por nombre o palabra clave (ej. "retiros", "caja chica", "herradura", "2FA", "base general", "en línea", "actualizaciones") y saltar directo con Enter.',
      },
      {
        area: 'Permisos & Roles',
        title: 'Sincronización total: Centro de Tableros, Contactos y Base General',
        detail:
          'Se sumaron controles en Panel de Control para Centro de Tableros (sección por sección) y Contactos, se habilitó activar o desactivar Base General en modo solo lectura por local y se eliminó "Sin local" en No Ventas (asignado a Ciudad).',
      },
      {
        area: 'Chat Interno',
        title: 'Envío de imágenes (Ctrl+V o archivo), confirmación de "Visto" y sin cuentas fantasma',
        detail:
          'Se ocultaron las cuentas genéricas de sucursal (Ventas Ciudad / Ventas Maipú), se agregó carga de fotos con vista ampliada y doble tilde celeste cuando el mensaje fue leído.',
      },
      {
        area: 'Costos, Auditoría & Retiros',
        title: 'Alta rápida de proveedores (+), usuarios en línea y retiro automático por fondo fijo',
        detail:
          'Se agregó el botón "+" para crear proveedores desde facturas y costos, el monitor de cuentas conectadas en vivo en Auditoría, las guías rápidas (?) en cada módulo y el cálculo automático del retiro según el fondo fijo definido por sucursal.',
      },
    ],
  },
];

export const SYSTEM_CHANGELOG: SystemReleaseNote[] = [
  {
    version: '6.10',
    date: '10/12/2026',
    title: 'Buscador Rápido de Precios con Historial & Responsables Reales en Tareas',
    summary:
      'Se reemplazó la primera pestaña de Listas de Precios por un Buscador Rápido con cuadrito de precios e historial de corto plazo, y se depuró el listado de responsables en Gestión → Tareas para mostrar únicamente cuentas activas.',
    highlights: [
      {
        area: 'Lista de Precios',
        title: '1. Listas de Precios abre primero con Buscador Rápido e historial corto',
        detail:
          'Al entrar a Precios & Cotizaciones se abre directamente "1. Listas de Precios" (antes que "2. Cotizador & Presupuestos") con un buscador por código o artículo que muestra el precio al instante y guarda tus consultas recientes con botón de "Borrar historial".',
      },
      {
        area: 'Gestión / Tareas',
        title: 'Responsables asignados filtrados solo a cuentas reales activas',
        detail:
          'Se quitaron cuentas de sucursal y nombres viejos que no existían. Ahora aparecen únicamente Empleados, Encargados y Administradores activos (incluyendo Joaquín Nievas y Gustavo Nievas).',
      },
    ],
  },
  {
    version: '6.09',
    date: '10/12/2026',
    title: 'Control de Retiros: Correcciones con Historial & Bloqueo de Eliminación',
    summary:
      'Se reforzó la validez de la planilla de retiros de efectivo bloqueando el borrado para sucursales y sumando edición auditada antes de la entrega y al momento de confirmar la recepción.',
    highlights: [
      {
        area: 'Retiros de Caja',
        title: 'Bloqueo de eliminación para sucursales y colaboradores',
        detail:
          'Quienes cargan un retiro ya no pueden eliminarlo; el borrado excepcional quedó restringido exclusivamente a cuentas Administradoras.',
      },
      {
        area: 'Retiros de Caja',
        title: 'Corrección auditada antes de entregar y al confirmar recepción',
        detail:
          'El local puede corregir un error de tipeo antes de entregar el sobre, y el Admin o Encargado puede ajustar el monto real recibido al confirmar. Cada cambio exige motivo, conserva el monto original y queda visible en el historial del comprobante y en el Excel.',
      },
    ],
  },
  {
    version: '6.08',
    date: '10/12/2026',
    title: 'Herradura Giratoria de Carga, Efectos GPU & Resumen de Cierre Editable',
    summary:
      'Se sumó la herradura minimalista giratoria en blanco y negro (con 4 estilos elegibles en vivo desde Panel de Control), efectos visuales fluidos sin peso extra y plantilla editable para el resumen del cierre de caja.',
    highlights: [
      {
        area: 'Diseño & Carga',
        title: 'Herradura minimalista giratoria en B&N (4 estilos elegibles)',
        detail:
          'Al cargar módulos ahora gira una herradura minimalista en blanco y negro. Desde Panel de Control → Logo, Colores & Fuentes podés ver las 4 opciones girando en vivo y elegir tu favorita, además de activar o pausar efectos suaves GPU.',
      },
      {
        area: 'Módulo Venta',
        title: 'Resumen de cierre corregido ("Apartado por") y 100% editable',
        detail:
          'El resumen al enviar el reporte ahora aclara que los retiros del primer cierre fueron apartados en caja (pendiente de entrega) en lugar de "Se lo llevó", y podés editar todo el formato del resumen desde Panel de Control → Venta → Dragonfish & Resumen Cierre.',
      },
    ],
  },
  {
    version: '6.07',
    date: '09/12/2026',
    title: 'Calendarios Rediseñados & Optimización Profunda de Velocidad',
    summary:
      'Rediseño completo de los calendarios de Gestión, RRHH y Configuración a ancho completo sin panel lateral fijo, junto con una optimización profunda de carga, caché local y sincronización en tiempo real.',
    highlights: [
      {
        area: 'Calendario de Gestión',
        title: 'Ancho completo, vistas Mes / Semana / Pendientes y acciones reales',
        detail:
          'Se eliminó la ficha fija lateral. Ahora al hacer clic en cualquier evento o día se abre una ventana flotante donde podés completar tareas o recordatorios, editar, reprogramar fecha (+1 día / +1 semana), eliminar o abrir directo la Visita, Pedido o Tarea.',
      },
      {
        area: 'RRHH & Configuración',
        title: 'Horarios RRHH y Configuración de Calendario simplificados',
        detail:
          'El calendario de turnos de RRHH pasó a pantalla completa con edición rápida al hacer clic y ventana separada para Semana Habitual. La configuración del calendario quedó dividida en dos pestañas claras.',
      },
      {
        area: 'Velocidad & Rendimiento',
        title: 'Carga modular por pantalla y caché local persistente',
        detail:
          'El sistema ahora descarga solo el módulo que abrís, guarda caché local persistente para abrir más rápido en recargas, evita descargas duplicadas al iniciar y comparte conexiones en vivo con la base de datos.',
      },
      {
        area: 'Retiros de Caja',
        title: 'Todas las cuentas administradoras habilitadas para recibir retiros',
        detail:
          'Se corrigió el listado de receptores para que figuren todos los administradores configurados en el sistema.',
      },
    ],
  },
  {
    version: '6.06',
    date: '09/12/2026',
    title: 'Tableros Unificados, Horarios RRHH en Sucursales & Kanban Alineado',
    summary:
      'Todos los tableros gerenciales adoptaron el diseño oscuro de Ventas con nuevos indicadores clave, las PCs de sucursal se sincronizan con la grilla de RRHH y los tableros Kanban quedaron centrados y parejos.',
    highlights: [
      {
        area: 'Centro de Tableros',
        title: 'Diseño oscuro unificado y nuevos tableros',
        detail:
          'Resumen General, Costos & Márgenes, Gestión / CRM, Catálogo Web y los nuevos tableros de Cotizaciones & Precios y RRHH & Asistencia adoptaron el estilo oscuro de Ventas con barras de desplazamiento negras.',
      },
      {
        area: 'Dashboard Ventas',
        title: 'Nueva Plantilla 4 (Conversión, Cartera y Baja Rotación por Local)',
        detail:
          'Suma tasa de conversión real y monto perdido por No Ventas, ticket promedio, mix Salón vs Empresas, antigüedad de Cuenta Corriente y lista de productos sin venta o de baja rotación por local.',
      },
      {
        area: 'RRHH & Sucursales',
        title: 'Claves de sucursal sincronizadas con horarios diarios',
        detail:
          'Los empleados individuales quedan como Rotativo por defecto y las cuentas Suc. muestran automáticamente quiénes tienen turno hoy según RRHH.',
      },
      {
        area: 'Gestión / CRM',
        title: 'Columnas Kanban centradas y encabezados alineados',
        detail:
          'Visitas Comerciales, Seguimiento Empresas y Tareas ajustan sus columnas de forma pareja al ancho del tablero con encabezados uniformes.',
      },
    ],
  },
  {
    version: '6.05',
    date: '05/12/2026',
    title: 'Control de Cotizaciones, Liq_Colaborador y Retiros Confirmados',
    summary:
      'Refuerzo de controles comerciales y financieros antes de emitir presupuestos, liquidación automatizada de comisiones y trazabilidad de entregas de efectivo.',
    highlights: [
      {
        area: 'Precios & Cotizaciones',
        title: 'Aprobación obligatoria de Administradores / Encargados',
        detail:
          'Cada cotización creada pasa primero a revisión gerencial mostrando acuerdos, descuentos y márgenes antes de habilitar el envío a clientes o a Gestión / CRM.',
      },
      {
        area: 'Módulo Venta',
        title: 'Planilla Liq_Colaborador sincronizada',
        detail:
          'Integración directa con ventas sin IVA, facturas de Cuenta Corriente, cálculo de rentabilidad, amortización en USD e historial de pagos registrados.',
      },
      {
        area: 'Retiros de Caja',
        title: 'Entrega con notificación y confirmación del receptor',
        detail:
          'El equipo tilda los retiros entregados con fecha automática y el Administrador o Encargado receptor recibe una alerta en el Hub para confirmar la recepción.',
      },
    ],
  },
  {
    version: '6.04',
    date: '01/12/2026',
    title: 'Sincronización Lista ↔ Base Producto, Permisos Fijos y Visitas',
    summary:
      'Mejoras operativas en carga de productos, administración de accesos y depuración del historial comercial.',
    highlights: [
      {
        area: 'Precios & Ventas',
        title: 'Sincronización Lista de Precios ↔ Base Producto',
        detail:
          'Los productos cargados o actualizados en Lista de Precios se reflejan automáticamente en Base Producto del Módulo Venta.',
      },
      {
        area: 'Permisos & Roles',
        title: 'Fila de encabezados fija y búsqueda',
        detail:
          'La matriz de permisos mantiene fijos los títulos al desplazarse y permite filtrar usuarios rápidamente.',
      },
      {
        area: 'Visitas Comerciales',
        title: 'Eliminación en Historial y lectura de gráficos',
        detail:
          'Se habilitó eliminar visitas archivadas en caso de error y se optimizó el formato de montos largos en todos los gráficos.',
      },
    ],
  },
];

export const LAST_SEEN_VERSION_STORAGE_KEY = 'pampero_last_seen_version_v1';

function parseVersionParts(raw?: string): number[] {
  const clean = String(raw || '').replace(/^v/i, '').trim();
  const matches = clean.match(/\d+/g);
  if (!matches || matches.length === 0) return [0, 0];
  return matches.map((n) => Number.parseInt(n, 10) || 0);
}

/**
 * Compara dos números de versión tipo "6.16" vs "6.09" vs "7.01".
 * Devuelve > 0 si `a` es más nueva que `b`, < 0 si es más vieja, 0 si son iguales.
 */
export function compareReleaseVersions(a?: string, b?: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

/**
 * Devuelve los borradores de novedades que todavía NO fueron publicados ni descartados por Joaquín.
 */
export function getPendingReleaseDrafts(
  drafts: SystemReleaseDraft[] = PENDING_SYSTEM_RELEASE_DRAFTS,
  customReleases: SystemReleaseNote[] = []
): SystemReleaseDraft[] {
  const handledDraftIds = new Set(
    (customReleases || [])
      .map((r) => String(r.draftId || '').trim())
      .filter(Boolean)
  );
  return (drafts || []).filter((d) => !handledDraftIds.has(d.draftId));
}

/**
 * Combina las actualizaciones publicadas manualmente (Firestore) con el historial base.
 * - Excluye borradores descartados (`dismissed: true`).
 * - Prioriza las actualizaciones publicadas por Joaquín arriba de todo según fecha de publicación (`createdAt`),
 *   de modo que aunque elija cualquier numeración propia (ej. 3.5, 7.1, 10.2), siempre queda como Versión Actual.
 */
export function mergeSystemReleases(
  customReleases: SystemReleaseNote[] = [],
  staticReleases: SystemReleaseNote[] = SYSTEM_CHANGELOG
): SystemReleaseNote[] {
  const publishedCustom = (customReleases || []).filter(
    (rel) => !rel.dismissed && Boolean(String(rel.version || '').trim())
  );

  const customVersionKeys = new Set(
    publishedCustom.map((rel) => String(rel.version || '').trim().toLowerCase())
  );

  const sortedCustom = [...publishedCustom]
    .map((rel) => ({ ...rel, isCustom: true }))
    .sort((a, b) => {
      const ca = String(a.createdAt || '');
      const cb = String(b.createdAt || '');
      if (ca && cb && ca !== cb) return cb.localeCompare(ca);
      if (ca && !cb) return -1;
      if (!ca && cb) return 1;
      return compareReleaseVersions(b.version, a.version);
    });

  const dedupedCustom: SystemReleaseNote[] = [];
  const seenCustom = new Set<string>();
  for (const rel of sortedCustom) {
    const key = String(rel.version || '').trim().toLowerCase();
    if (!key || seenCustom.has(key)) continue;
    seenCustom.add(key);
    dedupedCustom.push(rel);
  }

  const remainingStatic = (staticReleases || [])
    .filter((rel) => {
      const key = String(rel.version || '').trim().toLowerCase();
      return Boolean(key) && !customVersionKeys.has(key);
    })
    .sort((a, b) => compareReleaseVersions(b.version, a.version));

  return [...dedupedCustom, ...remainingStatic];
}

/**
 * Sugiere la siguiente versión correlativa a partir de la versión activa más reciente,
 * respetando si usaba 1 o 2 dígitos después del punto (ej: 6.10 -> 6.11, 3.5 -> 3.6, 7.09 -> 7.10).
 */
export function suggestNextReleaseVersion(releases: SystemReleaseNote[] = SYSTEM_CHANGELOG): string {
  const list = releases.length > 0 ? releases : SYSTEM_CHANGELOG;
  const top = list[0];
  const raw = String(top?.version || CURRENT_APP_VERSION).trim();
  const match = raw.match(/^(v?)(\d+)\.(\d+)$/i);
  if (match) {
    const prefix = match[1] || '';
    const major = match[2];
    const minorStr = match[3];
    const nextMinor = (Number.parseInt(minorStr, 10) || 0) + 1;
    const padLen = minorStr.length >= 2 ? minorStr.length : 1;
    return `${prefix}${major}.${String(nextMinor).padStart(padLen, '0')}`;
  }
  const parts = parseVersionParts(raw);
  const major = parts[0] || 6;
  const minor = (parts[1] ?? 0) + 1;
  return `${major}.${String(minor).padStart(2, '0')}`;
}

export function formatTodayReleaseDate(now: Date = new Date()): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function hasUnseenSystemUpdate(latestVersion: string = CURRENT_APP_VERSION): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(LAST_SEEN_VERSION_STORAGE_KEY) !== latestVersion;
  } catch {
    return false;
  }
}

export function markSystemUpdateAsSeen(latestVersion: string = CURRENT_APP_VERSION): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_SEEN_VERSION_STORAGE_KEY, latestVersion);
  } catch {}
}
