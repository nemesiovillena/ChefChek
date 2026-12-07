/**
 * Module Registry
 *
 * Centralized definition of all available modules with their metadata.
 * Used by ModulesService to provide module information and validate operations.
 */

export interface ModuleDefinition {
  /** Technical identifier (used in config keys: `modules.{id}.enabled`) */
  id: string;
  /** Display name shown in UI */
  name: string;
  /** User-friendly description */
  description: string;
  /** Module IDs that must be active for this module to work */
  dependencies: string[];
  /** If true, this module cannot be disabled */
  alwaysActive: boolean;
  /** Default activation state for new tenants */
  defaultEnabled: boolean;
}

/**
 * All available modules in the application.
 * Core module is always active and cannot be disabled.
 */
export const MODULE_REGISTRY: ModuleDefinition[] = [
  {
    id: "core",
    name: "Core",
    description:
      "Funcionalidad base: autenticación, tenants y características fundamentales",
    dependencies: [],
    alwaysActive: true,
    defaultEnabled: true,
  },
  {
    id: "articulos",
    name: "Artículos",
    description: "Catálogo de productos y gestión de artículos",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "categories",
    name: "Categorías",
    description: "Gestión de categorías jerárquicas para productos",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "recipes",
    name: "Recetas",
    description: "Gestión de recetas y fichas técnicas",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "menus",
    name: "Menús",
    description: "Planificación y gestión de menús",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "escandallos",
    name: "Escandallos",
    description: "Cálculo de costes de recetas y escandallos",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "almacenes",
    name: "Almacenes",
    description: "Gestión de almacenes e inventario",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "production",
    name: "Producción",
    description: "Planificación y ejecución de producción",
    dependencies: ["almacenes"],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "sala",
    name: "Empleados",
    // Empleados y puestos no se pueden apagar: toda cuenta pasa por aquí.
    description: "Personas, cuentas y puestos del restaurante",
    dependencies: [],
    alwaysActive: true,
    defaultEnabled: true,
  },
  {
    id: "sala-notificaciones",
    name: "Notificaciones de Sala",
    description:
      "Reservas, menús y encargos que sala comunica a cocina (tablero Kanban)",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "seguridad",
    name: "Seguridad",
    description: "Control de alérgenos, APPCC y seguridad alimentaria",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "appcc",
    name: "APPCC",
    description: "Sistema de Análisis de Peligros y Puntos de Control Crítico",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "allergens",
    name: "Alérgenos",
    description: "Gestión de información de alérgenos",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "digital-menu",
    name: "Menú Digital",
    description: "Menús digitales y códigos QR",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "albaranes",
    name: "Albaranes",
    description: "Gestión de albaranes de proveedores",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "compras",
    name: "Compras",
    description:
      "Pedidos y compras a proveedores: listas, envío, precios y analítica",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "proveedores",
    name: "Proveedores",
    description:
      "Gestión de proveedores: datos fiscales, contacto, condiciones y productos asociados",
    dependencies: ["articulos"],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "conocimiento",
    name: "Conocimiento",
    description: "Base de conocimiento y documentación",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "qr",
    name: "Códigos QR",
    description: "Generación y gestión de códigos QR",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "technical-sheets",
    name: "Fichas Técnicas",
    description: "Gestión de fichas técnicas",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "asistente-ia",
    name: "Asistente IA",
    description:
      "Chefchek: consultas en lenguaje natural sobre precios, compras, recetas y stock",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "etiquetado",
    name: "Etiquetado",
    description:
      "Etiquetas de cocina con trazabilidad para platos elaborados y artículos manipulados",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "raciones",
    name: "Contador de platos",
    description:
      "Raciones disponibles de cada plato: suben al etiquetar, bajan con las ventas de Cuiner y avisan cuando quedan pocas",
    dependencies: ["etiquetado"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "sicted",
    name: "SICTED",
    description:
      "Sistema de calidad turística: planes de higiene y mantenimiento, registros digitales inalterables y pack de auditoría",
    dependencies: ["proveedores"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "check-in",
    name: "Check-In",
    description:
      "Control horario: fichaje de empleados, registro de jornada e informes para la Inspección de Trabajo",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "turnos",
    name: "Turnos y ausencias",
    description:
      "Vacaciones, permisos y bajas del equipo, saldos anuales y festivos",
    dependencies: ["check-in"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "rrhh",
    name: "Portal del empleado",
    description:
      "Mi espacio: cada persona consulta sus fichajes, turnos y ausencias, y pide cambios de sus datos",
    dependencies: ["check-in"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "cuiner",
    name: "Cuiner",
    description:
      "Conector con el TPV y la gestión de Cuiner: envío de albaranes y ventas para descontar stock",
    dependencies: ["albaranes"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "gestion",
    name: "Gestión",
    description:
      "Ventas, caja y rentabilidad: panel, informes y exportación a PDF, Excel y CSV con las ventas de Cuiner",
    dependencies: ["cuiner"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "captura-recetas",
    name: "Captura de recetas",
    description:
      "Importa recetas desde una web, texto o foto con IA y las deja en revisión antes de pasarlas a Recetas",
    dependencies: ["recipes"],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "correo",
    name: "Correo del restaurante",
    description:
      "Buzón del restaurante: leer y enviar correo desde ChefChek (gerencia y las personas autorizadas)",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: false,
  },
  {
    id: "notas",
    name: "Notas",
    description:
      "Notas del equipo para no olvidar nada: congelador, recordatorios, avisos…",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: true,
  },
  {
    id: "web",
    name: "Web del restaurante",
    description:
      "Web pública del restaurante (carta, menús, galería, reservas) gestionada desde ChefChek",
    dependencies: [],
    alwaysActive: false,
    defaultEnabled: false,
  },
];

/**
 * Find a module by ID.
 */
export function findModule(id: string): ModuleDefinition | undefined {
  return MODULE_REGISTRY.find((m) => m.id === id);
}

/**
 * Get modules that depend on the given module ID.
 */
export function getDependentModules(moduleId: string): ModuleDefinition[] {
  return MODULE_REGISTRY.filter((m) => m.dependencies.includes(moduleId));
}
