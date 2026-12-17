# Proyecto de Optimización Visual, Tarea Rápida Global y Editor Visual en Vivo

Este proyecto rediseña y ordena todo el sistema interno de **Pampero Gran Mendoza** (Gestión, Ventas, Precios, Costos, RRHH, Tableros, Contactos, Administración y Hub) manteniendo intacta la estética industrial Pampero, reduciendo la sobrecarga de botones mediante menús desplegables y barras limpias, incorporando un acceso rápido universal para crear tareas desde la barra lateral izquierda, y llevando la personalización a fondo con un **Modo Edición Visual en Vivo** para mover bloques, editar textos, ocultar elementos y cambiar colores directamente sobre la pantalla.

---

## Revisión del Usuario y Decisiones Clave

> [!IMPORTANT]
> A continuación se resumen las definiciones confirmadas en la entrevista inicial y los criterios recomendados antes de pasar a la implementación. Si querés ajustar cualquier detalle, podés indicarlo antes de aprobar el plan.

- **Alcance confirmado**: Todo el sistema interno (Gestión, Ventas, Precios/Cotizador, Costos, RRHH, Tableros, Contactos, Panel de Administración y Hub Central).
- **Botón rápido de Nueva Tarea confirmado**: Visible en la barra lateral izquierda de **todos los módulos internos** (tanto expandida como colapsada) y abre una **ventana rápida superpuesta** para cargar una tarea sin salir ni perder el trabajo de la pantalla actual.
- **Estilo visual confirmado**: Conservar la **estética Pampero actual** (carbón `#18231C`, dorado Pampero `#FDB813`, hueso cálido `#FAF8F5`, geometría limpia y bordes definidos), bajando drásticamente la cantidad de cajas apiladas y agrupando botones secundarios en menús desplegables profesionales.
- **Profundidad del Editor Visual confirmada**: Personalización total en 4 ejes integrados — **edición visual en vivo haciendo clic en pantalla**, **mover y reordenar bloques/secciones/menús**, **cambiar colores por módulo y por elemento**, y **editar textos, títulos y visibilidad de botones o bloques**.
- **Criterio de seguridad recomendado (por defecto)**: El Modo Edición Visual estará habilitado únicamente para **Administradores** y guardará los cambios en tiempo real sincronizados con Firebase para todos los locales, con botón de **Deshacer** y **Restaurar diseño oficial Pampero** en cualquier momento.

---

## 1. Visión General y Concepto Central

- **Qué resuelve**: Hoy las pantallas internas acumulan varias cajas apiladas una arriba de la otra (cabecera superior, banner de título, caja de sub-pestañas, panel de control con scroll horizontal de responsables y barra de filtros), lo que consume casi la mitad de la altura útil y genera fatiga visual por exceso de botones. Además, para cargar una tarea rápida hay que abandonar el módulo actual e ir hasta Gestión, y varias zonas del sistema aún tienen colores, textos u orden fijos que no pueden personalizarse.
- **Para quién está diseñado**: Administradores, encargados y vendedores de todas las sucursales de Pampero Gran Mendoza que operan a diario entre Ventas, Cotizador, Gestión, RRHH y Costos.
- **Beneficio principal**:
  1. **Captura sin fricción**: Crear una tarea en 5 segundos desde cualquier pantalla con un solo clic en el ícono `+` de la barra lateral.
  2. **Claridad ejecutiva**: Hasta un 45% más de espacio útil para tableros, tablas y calendarios agrupando acciones secundarias en menús ordenados.
  3. **Control visual absoluto**: Cualquier administrador puede activar el lápiz de edición en la pantalla que esté mirando, tocar cualquier bloque/barra/botón y cambiar su color, texto, orden o visibilidad en vivo sin adivinar formularios ocultos.

---

## 2. Experiencia de Usuario y Diseño Visual

### A. Botón Rápido Global de Tareas (Barra Lateral Izquierda)

En todos los módulos internos, la barra lateral izquierda incorpora un acceso dedicado de **Tarea Rápida** con un ícono claro (`+` sobre ícono de tarea en dorado Pampero) que permanece accesible tanto con la barra desplegada como cuando la barra está oculta (aparece junto al botón `Menú` en la esquina superior izquierda).

```
BARRA LATERAL DESPLEGADA                  BARRA LATERAL COLAPSADA
┌────────────────────────────┐            ┌──────────────────────────────────────┐
│ [P] VENTAS      [+Tarea][◧]│            │ [◧ Menú] [+Tarea]  VENTAS / Cierres  │
├────────────────────────────┤            └──────────────────────────────────────┘
│ [+ Nueva Tarea Rápida    ] │                       │
├────────────────────────────┤                       ▼ (Al hacer clic)
│ CARGA DIARIA               │            ┌──────────────────────────────────────┐
│  • Carga Público           │            │ ⚡ NUEVA TAREA RÁPIDA            [✕] │
│  • Carga Empresas          │            │ Título · Plantilla · Local · Prior.  │
│ ...                        │            │ Responsables · Fecha límite · Nota   │
│                            │            │       [Cancelar]  [Guardar Tarea]    │
│ GESTIÓN > 3. Tareas      ▾ │            └──────────────────────────────────────┘
│    ├─ Tablero Activo  (54) │               ↳ Guarda en tiempo real en Gestión
│    └─ Historial       (31) │                 sin salir de la pantalla actual
└────────────────────────────┘
```

### B. Limpieza Visual: Antes vs. Después en Tareas y Módulos Internos

Aplicamos las reglas de diseño para sistemas empresariales de alta densidad: **superficies de una sola elevación** (sin tarjetas anidadas dentro de tarjetas), **barra superior despejada** (migas de pan a la izquierda, 1 acción principal y utilidades agrupadas a la derecha) y **cifras tabulares alineadas** (`tabular-nums`) para métricas y contadores.

```
ANTES (4 cajas apiladas + scroll horizontal de botones)
┌────────────────────────────────────────────────────────────────────┐
│ [Menú] 3. TAREAS     [Chat] [Notif 24] [Centro Tableros] [Volver] │
├────────────────────────────────────────────────────────────────────┤
│ TAREAS DEL EQUIPO [CONTROLADOR] + texto largo...   [+ NUEVA TAREA] │
├────────────────────────────────────────────────────────────────────┤
│ [TABLERO ACTIVO (54)] [HISTORIAL (31)]  texto explicativo...       │
├────────────────────────────────────────────────────────────────────┤
│ PANEL DE CONTROL... [Activas] [Comp] [Avance] [Prog] [Vencidas]    │
│ POR RESPONSABLE: [Todos][Romina 17/26][Luz 8/17][Guada 5/17] ◄═══► │
└────────────────────────────────────────────────────────────────────┘

DESPUÉS (Estética Pampero · Menús agrupados · 1 sola barra de comando)
┌────────────────────────────────────────────────────────────────────┐
│ [Menú][+Tarea] 3. TAREAS   [💬][🔔24][Accesos ▾][✏ Editar][Hub]   │
├────────────────────────────────────────────────────────────────────┤
│ [Tablero (54) | Historial (31)]   Activas 85 · Ok 31 · 50% · ⚠ 19 │
│                                                                    │
│ [🔍 Buscar...] [👤 Responsable: Todos ▾] [⚙ Filtros ▾] [Acciones ▾]│
│                                                  [+ Nueva Tarea]   │
├────────────────────────────────────────────────────────────────────┤
│              TABLERO KANBAN / HISTORIAL EN CARPETAS                │
│                  (+45% más espacio vertical libre)                 │
└────────────────────────────────────────────────────────────────────┘
```

#### Cómo se replica esta limpieza en todo el sistema interno:
1. **Cabecera Superior Unificada en los 8 Módulos**:
   - Izquierda: Botón de menú lateral + botón compacto de **Tarea Rápida** (cuando el menú está colapsado) + ruta clara (`Módulo > Sección`).
   - Derecha: Íconos limpios con contador para Chat y Notificaciones, menú desplegable **"Accesos ▾"** (Centro de Tableros, cambio rápido de módulo, Volver al Hub) y botón **"Editar Visual"** (solo admins). Se eliminan las filas dobles de botones en pantallas medianas.
2. **Gestión (`Tareas`, `Visitas`, `Seguimientos`, `Calendario`, `Pedidos Proveedor`)**:
   - **Sub-menús desplegables en la barra lateral**: Al seleccionar `3. Tareas` (y de igual forma en `Visitas` y `Seguimientos`), la barra lateral despliega directamente `Tablero Activo` e `Historial`, además de ofrecer un conmutador compacto en la barra de comando.
   - **Filtro de Responsable Inteligente**: El listado largo con barra de desplazamiento horizontal (`POR RESPONSABLE: Romina | Luz | Guadalupe...`) se reemplaza por un **selector desplegable con buscador** que muestra el resumen de cada persona (`17/26 · 69% · 6 venc.`) dentro del menú y aplica el filtro en un clic.
   - **KPIs en una línea limpia**: Las métricas (`Activas`, `Completadas`, `% Avance`, `Programadas`, `Vencidas`) pasan a una franja compacta y clicable (tocar `Vencidas` o `Programadas` filtra directo) sin caja extra ni párrafos de ayuda repetitivos.
   - **Menú `Acciones ▾`**: Exportar Excel, Importar, Configuración de Tablero y vistas rápidas quedan agrupados ordenadamente.
3. **Ventas, Precios/Cotizador, Costos, RRHH, Contactos y Tableros**:
   - Cada módulo mantiene su paleta y personalidad Pampero, pero unifica sus cabeceras y barras de herramientas para agrupar botones secundarios (importación, exportación, limpieza, plantillas, configuración de columnas, reglas) dentro de menús desplegables (`Acciones ▾`, `Filtros ▾`, `Vista ▾`), dejando siempre **1 único botón primario visible** para la tarea principal de esa pantalla.
4. **Hub Central de Trabajo**:
   - Cabecera más limpia con alertas agrupadas, tarjetas con mayor aire visual y soporte directo para arrastrar, reordenar, ocultar o recolorear cada tarjeta desde el Modo Edición Visual.

### C. Identidad Visual y Tema (Fiel a Pampero)

- **Dirección Estética**: Industrial-ejecutiva Pampero — alto contraste, bordes precisos de `1px`, radio sutil (`rounded-xs`), jerarquía tipográfica clara y cero ruido decorativo.
- **Paleta Base (editable a fondo por módulo y por elemento)**:
  - Fondo de trabajo (`--background`): Hueso cálido `#F5F2EC` / `#FAF8F5`
  - Superficies (`--card`): Blanco puro `#FFFFFF` con borde `#DCD4C9`
  - Primario de marca (`--primary`): Carbón bosque Pampero `#18231C`
  - Acento de marca (`--accent`): Dorado Pampero `#FDB813` (reservado para acción primaria, foco activo e ícono de Tarea Rápida)
  - Estados semánticos: Verde `#16A34A` (OK / completado), Ámbar `#D97706` (aviso / pendiente), Rojo `#DC2626` (vencido / bloqueado)
- **Tipografía y Números**: Familia configurada (`Montserrat` / `Bebas Neue` para títulos de sección) con `tabular-nums` estricto en contadores, precios, porcentajes, vencimientos y saldos.
- **Retroalimentación Interactiva**: Menús desplegables con cierre automático al hacer clic afuera o presionar `Esc`, estados vacíos con botón de acción directa, toasts confirmatorios al crear una tarea rápida (con botón opcional *"Ver en Tareas"*) y vista previa instantánea a 60fps en el Editor Visual.

---

## 3. Decisiones Clave de Producto y Compromisos

- **Decisión 1: Modo Edición Visual Directo en Pantalla + Sincronización con Admin**
  - *Enfoque elegido*: Construir una capa global de **Modo Edición Visual** activable desde cualquier pantalla interna, donde cada barra, menú, bloque de contenido, tarjeta y botón está registrado como un elemento editable (clic para inspeccionar, flechas/arrastre para mover, selector de color propio, texto inline y botón de ocultar/mostrar).
  - *Por qué*: El editor actual dentro del Panel de Administración requiere salir de la pantalla, buscar entre 19 secciones y adivinar qué campo cambia qué elemento — y además muchos módulos aún ignoran esos colores porque están fijos en el código. Editar directo sobre la pantalla real elimina toda fricción y asegura que **100% de lo visible responda al editor**.
  - *Alternativa descartada*: Seguir agregando campos a un formulario gigante en el panel de administración, lo cual hace cada vez más difícil encontrar dónde cambiar un color o mover un bloque.

- **Decisión 2: Eliminar Colores y Estructuras Hardcodeadas mediante Tokens por Elemento**
  - *Enfoque elegido*: Conectar los 8 módulos internos y el Hub a un motor unificado de apariencia que soporta herencia en cascada: **Tema Global → Tema del Módulo → Personalización del Elemento puntual** (fondo, texto, borde, acento, orden y visibilidad).
  - *Por qué*: Si cambiás el color de una barra o tarjeta específica (por ejemplo, la barra superior de Ventas o el botón de Nueva Tarea), ese cambio prevalece limpiamente sin romper el resto del sistema; y si querés volver atrás, podés resetear solo ese elemento o el módulo completo.
  - *Alternativa descartada*: Variables CSS globales únicamente, que no permiten personalizar botones, tarjetas o bloques específicos de una pantalla.

- **Decisión 3: Modal de Tarea Rápida Conectado a las Mismas Reglas de Negocio**
  - *Enfoque elegido*: El modal global de Tarea Rápida reutiliza exactamente las mismas reglas de sucursales, colaboradores reales, plantillas preestablecidas, etiquetas, validación de operador de sucursal y permisos de visibilidad que el tablero principal de Tareas.
  - *Por qué*: Garantiza que una tarea cargada rápido desde Ventas o Cotizador aparezca al instante en Gestión, en el Calendario y en las notificaciones con total consistencia y sin duplicar lógica.
  - *Alternativa descartada*: Un formulario simplificado desconectado que creara tareas incompletas sin sucursal ni responsable válido.

- **Decisión 4: Agrupación en Menús sin Ocultar Funciones Críticas**
  - *Enfoque elegido*: Mantener visibles de forma directa solo el **acción principal** (`+ Nueva Tarea`, `+ Nueva Cotización`, etc.), el **buscador**, el **filtro principal** y las métricas clave; agrupar acciones secundarias y filtros avanzados en menús desplegables bien rotulados con contador de filtros activos.
  - *Por qué*: Respeta la estética Pampero y la velocidad operativa del equipo, evitando que la limpieza visual agregue clics innecesarios en las acciones que se usan 50 veces al día.

---

## 4. Arquitectura Técnica y Estrategia de Datos *(Referencia Técnica)*

### Diagrama de Arquitectura del Sistema

```
┌────────────────────────────────────────────────────────────────────────────┐
│                     CAPA GLOBAL DE LA APLICACIÓN                           │
│  ┌────────────────────────┐ ┌──────────────────────┐ ┌──────────────────┐ │
│  │ Motor de Tema & Orden  │ │ Editor Visual en Vivo│ │ Modal Global de  │ │
│  │ (Cascada: Global ->    │ │ (Inspector flotante, │ │ Tarea Rápida     │ │
│  │  Módulo -> Elemento)   │ │  Drag/Orden, Ocultos)│ │ (Reusa reglas OK)│ │
│  └───────────┬────────────┘ └──────────┬───────────┘ └────────┬─────────┘ │
└──────────────┼─────────────────────────┼──────────────────────┼───────────┘
               │                         │                      │
               ▼ (Sincroniza Firestore)  ▼ (Resalta & Edita)    ▼ (Guarda en CRM)
┌────────────────────────────────────────────────────────────────────────────┐
│                   MARCO UNIFICADO DE MÓDULOS INTERNOS                      │
│  ┌──────────────────────┐  ┌────────────────────────────────────────────┐ │
│  │ BARRA LATERAL COMÚN  │  │ CABECERA LIMPIA + BARRA DE COMANDO ÚNICA   │ │
│  │ • Logo y Módulo      │  │ • [Menú] [+Tarea] Ruta / Título            │ │
│  │ • Botón [+ Tarea]    │  │ • [Chat] [Notif] [Accesos ▾] [✏ Editar]    │ │
│  │ • Grupos y Sub-menús │  ├────────────────────────────────────────────┤ │
│  │   (Reordenables/Edit)│  │ BLOQUES DE CONTENIDO (Reordenables)        │ │
│  │ • Usuario + Hub      │  │ • Bloque 1: KPIs / Conmutador de Vista     │ │
│  └──────────────────────┘  │ • Bloque 2: Buscador + Menús de Filtros    │ │
│                            │ • Bloque 3: Tablero / Grilla / Calendario  │ │
│                            └────────────────────────────────────────────┘ │
│  Módulos cubiertos: Hub · Gestión · Ventas · Precios · Costos · RRHH ·    │
│                     Tableros · Contactos · Panel de Administración        │
└────────────────────────────────────────────────────────────────────────────┘
```

### Modelo de Datos y Estado

1. **Configuración Extendida de Apariencia y Diseño (persistida en Firebase Firestore)**:
   - **Temas por Módulo**: Colores independientes garantizados para todos los módulos (incluyendo Ventas, Precios/Cotizador, Gestión, RRHH, Costos, Tableros, Contactos, Admin y Hub — cubriendo fondo, barra lateral, cabecera, tarjetas, bordes, acento y botones).
   - **Personalizaciones por Elemento (`uiElementOverrides`)**: Diccionario indexado por identificador único de cada zona editable (por ejemplo: `crm.tasks.toolbar`, `sales.header`, `sidebar.quickTaskBtn`, `hub.card.ventas`), guardando opcionalmente:
     - `bgColor`, `textColor`, `borderColor`, `accentColor`
     - `label` / `subtitle` (texto personalizado)
     - `hidden` (booleano para ocultar/mostrar elementos no críticos)
   - **Orden de Bloques y Navegación (`layoutBlockOrder` + `navItemOrder` + `hiddenNavItems`)**: Listas ordenadas por módulo para reordenar tanto ítems/grupos de la barra lateral como bloques internos de cada pantalla (por ejemplo, mover los KPIs debajo de los filtros, o cambiar el orden de las tarjetas del Hub y de las secciones internas).
   - **Historial de Sesión (Deshacer / Rehacer)**: Pila local en memoria mientras el Modo Edición está activo para revertir cambios paso a paso antes o después de guardar.

2. **Estado Global de Tarea Rápida**:
   - Estado centralizado accesible desde cualquier módulo interno que abre el modal superpuesto pre-cargando la sucursal activa, el colaborador/operador validado y el contexto del módulo desde el cual se disparó (opcionalmente sugerido en la descripción).

### Mapeo de Interacciones y Transiciones de Estado

- **Flujo 1 — Crear Tarea Rápida desde cualquier módulo**:
  - Clic en botón `+` de la barra lateral (expandida o colapsada) → abre modal superpuesto sin desmontar la vista actual → validación de operador de sucursal si corresponde → selección opcional de plantilla, responsables, sucursal(es), prioridad, etiquetas y fecha límite → `Guardar` persiste en Firebase, actualiza contadores en vivo y muestra aviso con opción de ir a Tareas o seguir trabajando en la pantalla actual.
- **Flujo 2 — Navegación y Filtrado Limpio en Tareas (y módulos internos)**:
  - Sub-menú bajo `3. Tareas` en barra lateral (`Tablero Activo` / `Historial`) sincronizado con el conmutador compacto de la barra superior.
  - Clic en `Responsable ▾` despliega menú con búsqueda interna y métricas resumidas por colaborador; al elegir uno, aplica el filtro y muestra un chip removible en la barra sin scroll horizontal.
  - Clic en métricas (`Vencidas`, `Programadas`) activa/desactiva el filtro correspondiente con indicador visual claro.
  - Clic en `Acciones ▾` o `Accesos ▾` despliega acciones secundarias y cierra con clic externo o tecla `Esc`.
- **Flujo 3 — Modo Edición Visual en Vivo ("Ir a fondo")**:
  - Clic en `Editar Visual` (solo Admin) → activa modo edición con barra superior flotante (`Guardado automático / Deshacer / Elementos ocultos / Restaurar / Salir`).
  - Clic en cualquier bloque, cabecera, barra lateral, tarjeta o botón resaltado → abre el **Inspector Lateral Flotante** con 4 pestañas compactas:
    1. **Colores**: Fondo, texto, borde, acento + contraste automático + paleta rápida Pampero + reset puntual.
    2. **Posición y Orden**: Botones `Subir / Bajar` y arrastre directo para mover bloques de pantalla, ítems del menú lateral y tarjetas del Hub.
    3. **Textos**: Edición instantánea de título, subtítulo o etiqueta del botón con reflejo en tiempo real.
    4. **Visibilidad**: Mostrar/ocultar el elemento con lista centralizada de *"Elementos Ocultos"* para reactivar cualquier bloque cuando se desee.

### Hoja de Ruta de Ejecución (Fases Ordenadas)

1. **Fase 1 — Base Compartida: Tarea Rápida Global + Barra Lateral y Cabecera Unificadas**:
   - Crear el modal global de Tarea Rápida y el botón rápido en las barras laterales (expandidas y colapsadas) de los 8 módulos + Hub.
   - Estandarizar la cabecera superior con menú `Accesos ▾` y botones limpios en todos los módulos internos.
2. **Fase 2 — Rediseño Profesional de Tareas y Gestión**:
   - Transformar `3. Tareas` en la nueva experiencia de barra única: sub-menú `Tablero Activo / Historial`, KPIs inline clicables y selector desplegable de Responsables con búsqueda y métricas.
   - Extender la misma limpieza y agrupación de botones en menús a `Visitas`, `Seguimientos`, `Calendario`, `Pedidos Proveedor` y `Tablero General`.
3. **Fase 3 — Limpieza Visual en el Resto del Sistema Interno**:
   - Aplicar barras de comando limpias, agrupación en menús (`Acciones ▾`, `Filtros ▾`) y eliminación de cajas redundantes en **Ventas**, **Precios/Cotizador**, **Costos**, **RRHH**, **Contactos**, **Tableros**, **Admin** y **Hub**.
4. **Fase 4 — Editor Visual en Vivo "A Fondo" (Colores, Orden, Textos y Visibilidad)**:
   - Eliminar estilos hardcodeados en módulos internos para que todos lean la cascada de tema y overrides por elemento.
   - Implementar la capa interactiva de **Modo Edición Visual en Vivo** (clic directo en pantalla, inspector flotante, mover/reordenar bloques y menús con arrastre y flechas, edición de textos y control de visibilidad con restauración segura).
5. **Fase 5 — Verificación Integral**:
   - Pruebas unitarias de las reglas de cascada de tema, reordenamiento, visibilidad y creación de tarea rápida, compilación limpia y verificación visual en navegador real en los módulos clave.
