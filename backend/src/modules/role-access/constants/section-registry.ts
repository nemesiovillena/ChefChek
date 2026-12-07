/**
 * Section Registry
 *
 * Defines the "sections" (apartados) whose visibility can be restricted per
 * role (USER / VIEWER) per tenant. This is a layer ON TOP of the per-tenant
 * module system (MODULE_REGISTRY): a section bound to a disabled module is
 * hidden for everyone; the role-access config can only remove additional
 * access for USER/VIEWER, never grant it.
 *
 * Sub-capabilities (keys with a `parent`) refine a parent section, e.g.
 * `recipes.cost` gates cost visibility inside Recetas.
 *
 * The source of truth for module ids is MODULE_REGISTRY
 * (backend/src/modules/modules/constants/registry.ts).
 */

export interface SectionDefinition {
  /** Config key fragment: `roleAccess.{ROLE}.{key}`. */
  key: string;
  /** Human label for the settings screen. */
  label: string;
  /** MODULE_REGISTRY id when the section is backed by a module. */
  moduleId?: string;
  /** Parent section key for sub-capabilities. */
  parent?: string;
  /**
   * Default when no explicit config row exists. `true` for every section the
   * role/position config can restrict (that config only subtracts access).
   * `false` only for per-person grants (`perUserOnly`).
   */
  defaultAllowed: boolean;
  /**
   * Permiso que solo se concede por persona (`userAccess.{userId}.{key}`): no
   * sale en los permisos por rol ni por puesto, y el puesto no lo quita.
   */
  perUserOnly?: boolean;
}

export const SECTION_REGISTRY: SectionDefinition[] = [
  // ── Cocina ──────────────────────────────────────────────────────────────
  {
    key: "recipes",
    label: "Recetas",
    moduleId: "recipes",
    defaultAllowed: true,
  },
  {
    key: "recipes.cost",
    label: "Ver coste",
    parent: "recipes",
    defaultAllowed: true,
  },
  {
    key: "recipes.ficha",
    label: "Ver ficha técnica",
    parent: "recipes",
    defaultAllowed: true,
  },
  {
    key: "recipes.edit",
    label: "Editar recetas",
    parent: "recipes",
    defaultAllowed: true,
  },
  {
    key: "recipes.drinks",
    label: "Ver recetas de bebida",
    parent: "recipes",
    defaultAllowed: true,
  },
  {
    key: "captura-recetas",
    label: "Captura de recetas",
    moduleId: "captura-recetas",
    defaultAllowed: true,
  },
  {
    key: "production",
    label: "Producción",
    moduleId: "production",
    defaultAllowed: true,
  },
  {
    key: "production.tasks",
    label: "Ver tareas de preparación",
    parent: "production",
    defaultAllowed: true,
  },
  {
    key: "technical-sheets",
    label: "Fichas técnicas",
    moduleId: "technical-sheets",
    defaultAllowed: true,
  },
  {
    key: "sala-notificaciones",
    label: "Notificaciones de Sala",
    moduleId: "sala-notificaciones",
    defaultAllowed: true,
  },

  // ── Almacén ─────────────────────────────────────────────────────────────
  {
    key: "compras",
    label: "Compras",
    moduleId: "compras",
    defaultAllowed: true,
  },
  {
    // Para quien hace pedidos sin ver el resto de Compras (catálogos, precios
    // pactados, analítica, locales). Se activa en la ficha de la persona.
    key: "compras-pedidos",
    label: "Pedidos, listas y programaciones",
    moduleId: "compras",
    defaultAllowed: false,
    perUserOnly: true,
  },
  {
    key: "albaranes",
    label: "Albaranes",
    moduleId: "albaranes",
    defaultAllowed: true,
  },
  {
    key: "articulos",
    label: "Artículos",
    moduleId: "articulos",
    defaultAllowed: true,
  },
  {
    key: "proveedores",
    label: "Proveedores",
    moduleId: "proveedores",
    defaultAllowed: true,
  },
  {
    key: "almacenes",
    label: "Almacenes e inventario",
    moduleId: "almacenes",
    defaultAllowed: true,
  },
  {
    key: "escandallos",
    label: "Escandallos",
    moduleId: "escandallos",
    defaultAllowed: true,
  },
  {
    key: "historico-precios",
    label: "Histórico de precios",
    defaultAllowed: true,
  },

  // ── APPCC ───────────────────────────────────────────────────────────────
  { key: "appcc", label: "APPCC", moduleId: "appcc", defaultAllowed: true },
  {
    key: "allergens",
    label: "Alérgenos",
    moduleId: "allergens",
    defaultAllowed: true,
  },
  {
    key: "etiquetado",
    label: "Etiquetado",
    moduleId: "etiquetado",
    defaultAllowed: true,
  },
  {
    key: "etiquetado.emit",
    label: "Emitir etiquetas",
    parent: "etiquetado",
    defaultAllowed: true,
  },
  {
    key: "raciones",
    label: "Contador de platos",
    moduleId: "raciones",
    defaultAllowed: true,
  },
  {
    key: "raciones.manage",
    label: "Gestionar contadores, ajustes y recuento",
    parent: "raciones",
    defaultAllowed: true,
  },

  // ── Calidad ─────────────────────────────────────────────────────────────
  // Módulo separado de APPCC (activación independiente); el motor de
  // checklist que ambos comparten vive en el módulo interno `checklists`,
  // que no tiene sección propia (ver backend/src/modules/checklists).
  { key: "sicted", label: "SICTED", moduleId: "sicted", defaultAllowed: true },
  {
    key: "check-in",
    label: "Check-In",
    moduleId: "check-in",
    defaultAllowed: true,
  },
  {
    key: "turnos",
    label: "Turnos y ausencias",
    moduleId: "turnos",
    defaultAllowed: true,
  },
  {
    key: "rrhh",
    label: "Portal del empleado",
    moduleId: "rrhh",
    defaultAllowed: true,
  },

  // ── Contenido ───────────────────────────────────────────────────────────
  { key: "menus", label: "Menús", moduleId: "menus", defaultAllowed: true },
  {
    key: "digital-menu",
    label: "Menú digital",
    moduleId: "digital-menu",
    defaultAllowed: true,
  },
  {
    key: "conocimiento",
    label: "Wiki",
    moduleId: "conocimiento",
    defaultAllowed: true,
  },

  // ── Herramientas ────────────────────────────────────────────────────────
  {
    key: "asistente-ia",
    label: "Asistente IA",
    moduleId: "asistente-ia",
    defaultAllowed: true,
  },
  { key: "notas", label: "Notas", moduleId: "notas", defaultAllowed: true },
  { key: "sprint", label: "Sprint", defaultAllowed: true },
  { key: "papelera", label: "Papelera", defaultAllowed: true },
  { key: "backups", label: "Copias de seguridad", defaultAllowed: true },

  // ── Gestión ─────────────────────────────────────────────────────────────
  {
    // Ver el buzón del restaurante. Gerencia lo ve siempre; el resto
    // solo si se marca en su ficha. SUPERADMIN nunca (CorreoAccessGuard).
    key: "correo",
    label: "Correo del restaurante",
    moduleId: "correo",
    defaultAllowed: false,
    perUserOnly: true,
  },
  {
    // Redactar, responder y reenviar desde el buzón. Aparte de verlo: se
    // puede leer sin poder escribir en nombre del restaurante.
    key: "correo.enviar",
    label: "Enviar correo del restaurante",
    moduleId: "correo",
    defaultAllowed: false,
    perUserOnly: true,
  },
];

/** Roles whose access is configurable. ADMIN and above always see everything. */
export const ROLE_ACCESS_ROLES = ["USER", "VIEWER"] as const;
export type RoleAccessRole = (typeof ROLE_ACCESS_ROLES)[number];

/**
 * Roles que heredan el mapa de secciones de otro rol, con algunas secciones
 * siempre visibles. USER_CUINER = lo que el tenant configure para USER + todo
 * Almacén salvo Escandallos (cada sección, si su módulo está activo), para que
 * gestione el almacén entero. Cuiner no es una sección: lo controla su módulo
 * y sus @Roles.
 *
 * `exclusive`: no hereda nada del rol base; solo ve `alwaysAllowed` (más lo
 * que se conceda por persona). GESTION (oficina) = Albaranes, Artículos
 * (los albaranes crean y enlazan artículos), Proveedores, Compras (solo
 * consulta, ver ReadOnlyRolesGuard), Personal y el asistente IA. Gestión no
 * es una sección: lo controlan su módulo y sus @Roles.
 */
export const DERIVED_SECTION_ROLES: Record<
  string,
  { base: RoleAccessRole; alwaysAllowed: string[]; exclusive?: boolean }
> = {
  USER_CUINER: {
    base: "USER",
    alwaysAllowed: [
      "compras",
      "albaranes",
      "articulos",
      "proveedores",
      "almacenes",
      "historico-precios",
    ],
  },
  GESTION: {
    base: "USER",
    exclusive: true,
    alwaysAllowed: [
      "albaranes",
      "articulos",
      "proveedores",
      "compras",
      "compras-pedidos",
      "check-in",
      "turnos",
      "rrhh",
      // Preguntas de ventas y gestión al asistente (decisión del usuario).
      "asistente-ia",
    ],
  },
};

/** Roles that bypass all section gating. */
export const SECTION_BYPASS_ROLES = ["SUPERADMIN", "OWNER", "ADMIN"];

export const SECTION_KEYS: ReadonlySet<string> = new Set(
  SECTION_REGISTRY.map((s) => s.key),
);

/** Secciones que el rol y el puesto pueden configurar (todas menos las por persona). */
export const CONFIGURABLE_SECTION_KEYS: ReadonlySet<string> = new Set(
  SECTION_REGISTRY.filter((s) => !s.perUserOnly).map((s) => s.key),
);

/** Secciones que se conceden por persona. */
export const PER_USER_SECTION_KEYS: ReadonlySet<string> = new Set(
  SECTION_REGISTRY.filter((s) => s.perUserOnly).map((s) => s.key),
);

export function findSection(key: string): SectionDefinition | undefined {
  return SECTION_REGISTRY.find((s) => s.key === key);
}

export function isRoleAccessRole(role: string): role is RoleAccessRole {
  return (ROLE_ACCESS_ROLES as readonly string[]).includes(role);
}
