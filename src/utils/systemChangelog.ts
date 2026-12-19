export interface SystemReleaseItem {
  area: string;
  title: string;
  detail: string;
}

export interface SystemReleaseNote {
  id?: string;
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: SystemReleaseItem[];
  isCustom?: boolean;
  createdAt?: string;
  createdBy?: string;
}

// Convención de versiones Pampero:
// Primer número = cantidad de módulos principales (6 → 7 cuando se suma un módulo nuevo)
// Dos dígitos después del punto = número de actualización (ej: 6.10 → 6.11 → 6.16)
export const CURRENT_APP_VERSION = '6.16';
export const CURRENT_RELEASE_DATE = '19/12/2026';

export const SYSTEM_CHANGELOG: SystemReleaseNote[] = [
  {
    version: '6.16',
    date: '19/12/2026',
    title: 'Actualizaciones en Vivo (Carga Manual) & Buscador con Lupita en Panel de Control',
    summary:
      'El sistema de actualizaciones ahora se sincroniza en tiempo real con Firestore permitiendo cargar, editar o borrar notas de versión manualmente, y el Panel de Control incorpora un buscador minimalista por palabras clave en la barra lateral.',
    highlights: [
      {
        area: 'Actualizaciones & Novedades',
        title: 'Carga manual de actualizaciones en tiempo real para Administradores',
        detail:
          'Desde "Ver qué trae esta actualización" en el Hub (o buscando "actualizaciones" en el Panel de Control), los administradores pueden publicar nuevas versiones manualmente con puntos detallados; todas las sucursales reciben al instante el aviso "NUEVO".',
      },
      {
        area: 'Panel de Control',
        title: 'Lupita buscadora simple por palabras clave en la barra lateral',
        detail:
          'Tocando la lupita en el encabezado de la barra lateral (o presionando Ctrl+K) podés buscar cualquier sección por nombre o palabra clave (ej. "retiros", "caja chica", "herradura", "2FA", "base general", "actualizaciones") y saltar directo con Enter.',
      },
    ],
  },
  {
    version: '6.15',
    date: '19/12/2026',
    title: 'Permisos Sincronizados, No Ventas → Ciudad & Chat con Imágenes y Visto',
    summary:
      'Auditoría y sincronización completa de permisos desde Panel de Control (sumando Centro de Tableros, Contactos y control libre de Base General), normalización de No Ventas sin local hacia Ciudad y mejoras en el Chat Interno.',
    highlights: [
      {
        area: 'Permisos & Roles',
        title: 'Control total de Centro de Tableros, Contactos y Base General desde Panel de Control',
        detail:
          'Se agregaron columnas dedicadas para Centro de Tableros (con selección sección por sección) y Contactos, se habilitó prender o apagar Base General por sucursal manteniendo el modo solo lectura, y se sincronizaron todos los permisos al iniciar sesión.',
      },
      {
        area: 'Base No Ventas',
        title: 'Eliminación definitiva de "Sin local" (asignado a Pampero Ciudad)',
        detail:
          'Todos los registros existentes, nuevos o importados sin sucursal se asignan automáticamente a Pampero Ciudad de Mendoza en tablas, filtros y tableros.',
      },
      {
        area: 'Chat Interno',
        title: 'Sin cuentas fantasma, envío de imágenes y confirmación real de "Visto"',
        detail:
          'Se ocultaron las cuentas genéricas de sucursal (Ventas Ciudad, Ventas Maipú, etc.), se sumó adjuntar o pegar imágenes (Ctrl+V) con vista ampliada y doble tilde celeste de "Visto" real.',
      },
    ],
  },
  {
    version: '6.14',
    date: '18/12/2026',
    title: 'Alta Rápida de Proveedores (+) en Facturas y Registro de Costos',
    summary:
      'Se agregó el botón "+" para crear proveedores sobre la marcha tanto al cargar facturas de proveedores como al registrar nuevos costos directos o gastos.',
    highlights: [
      {
        area: 'Costos & Finanzas',
        title: 'Botón "+" con guía rápida para dar de alta proveedores sin salir del formulario',
        detail:
          'Al cargar una factura o imputar un costo a proveedor podés crear un proveedor nuevo con el botón "+", guardándolo automáticamente en Contactos y seleccionándolo al instante.',
      },
    ],
  },
  {
    version: '6.13',
    date: '17/12/2026',
    title: 'Auditoría Completa en Todos los Módulos & Usuarios En Línea',
    summary:
      'El Registro de Auditoría ahora centraliza modificaciones de todos los módulos y muestra en tiempo real qué administradores, encargados, sucursales y colaboradores están conectados.',
    highlights: [
      {
        area: 'Auditoría & Control',
        title: 'Monitor de usuarios conectados en vivo y cobertura total de cambios',
        detail:
          'Desde Panel de Control → Registro de Auditoría podés ver quién está en línea en este momento (y en qué pantalla) junto con el historial unificado de acciones de Ventas, Costos, Precios, Gestión, RRHH y Contactos.',
      },
    ],
  },
  {
    version: '6.12',
    date: '16/12/2026',
    title: 'Guías Rápidas (?) por Módulo, Tarea Rápida Mejorada & Barra Lateral Unificada',
    summary:
      'Cada módulo sumó su botón de ayuda interactiva "?" explicando funciones y botones, se corrigió el encuadre y autoasignación de Tarea Rápida y se unificó el cierre con "X" en todas las barras laterales.',
    highlights: [
      {
        area: 'Ayuda Contextual (?)',
        title: 'Tutorial rápido paso a paso disponible en cada módulo del sistema',
        detail:
          'Tocando el signo "?" en la barra superior de cualquier área se abre una guía visual que resalta cada sección, explica para qué sirve cada botón y a qué módulos conecta.',
      },
      {
        area: 'Interfaz & Tareas',
        title: 'Botones de Tarea Rápida reencuadrados, autoasignación y "X" unificada',
        detail:
          'Ahora podés asignarte tareas a vos mismo desde Tarea Rápida sin desbordes en los botones de prioridad, y todas las barras laterales se ocultan con el mismo ícono "X".',
      },
    ],
  },
  {
    version: '6.11',
    date: '14/12/2026',
    title: 'Retiros Automáticos por Fondo Fijo de Caja & Cobros de Cuenta Corriente',
    summary:
      'Se automatizó el cálculo del retiro de efectivo según el fondo fijo configurado por sucursal en Panel de Control y se perfeccionó la liquidación de cobros hacia Base General y la detección real de duplicados.',
    highlights: [
      {
        area: 'Retiros & Caja Chica',
        title: 'Cálculo automático del retiro según el saldo fijo definido por local',
        detail:
          'Desde Panel de Control → Caja Chica & Costos configurás cuánta plata debe quedar siempre en cada caja; al cerrar, el sistema calcula el retiro automáticamente manteniendo el tilde de entrega al Admin o Encargado.',
      },
      {
        area: 'Módulo Venta',
        title: 'Liquidación de cobros a Base General y detección precisa de cierres duplicados',
        detail:
          'Se corrigió el traspaso de facturas liquidadas a Base General y se ajustó el detector de duplicados para marcar únicamente cargas realmente repetidas.',
      },
    ],
  },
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
 * Combina las actualizaciones cargadas manualmente (Firestore) con las incluidas en el código,
 * priorizando la versión manual si comparten número de versión y ordenando de la más reciente a la más antigua.
 */
export function mergeSystemReleases(
  customReleases: SystemReleaseNote[] = [],
  staticReleases: SystemReleaseNote[] = SYSTEM_CHANGELOG
): SystemReleaseNote[] {
  const byVersion = new Map<string, SystemReleaseNote>();

  (staticReleases || []).forEach((rel) => {
    const key = String(rel.version || '').trim().toLowerCase();
    if (!key) return;
    byVersion.set(key, rel);
  });

  (customReleases || []).forEach((rel) => {
    const key = String(rel.version || '').trim().toLowerCase();
    if (!key) return;
    byVersion.set(key, { ...rel, isCustom: true });
  });

  return Array.from(byVersion.values()).sort((a, b) => {
    const cmp = compareReleaseVersions(b.version, a.version);
    if (cmp !== 0) return cmp;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

/**
 * Sugiere la siguiente versión correlativa respetando la convención de 2 dígitos (ej: 6.16 -> 6.17).
 */
export function suggestNextReleaseVersion(releases: SystemReleaseNote[] = SYSTEM_CHANGELOG): string {
  const merged = releases.length > 0 ? releases : SYSTEM_CHANGELOG;
  const top = [...merged].sort((a, b) => compareReleaseVersions(b.version, a.version))[0];
  const parts = parseVersionParts(top?.version || CURRENT_APP_VERSION);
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
