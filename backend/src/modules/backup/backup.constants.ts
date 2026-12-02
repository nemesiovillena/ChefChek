/**
 * Constantes del módulo de copias de seguridad.
 *
 * El backup es genérico sobre las tablas físicas de `public` (descubiertas en
 * runtime por {@link BackupIntrospectionService}), pero el **scoping por tenant**
 * necesita reglas explícitas: las tablas hijas (sin columna `tenantId`) se filtran
 * a través de su padre tenant-rooted, y la tabla join implícita de Prisma
 * (`_SprintToTeamMember`) tiene un tratamiento especial. Sin estas reglas, un
 * backup por tenant perdería filas hijas o la asociación Sprint↔TeamMember.
 */

/** Versión del formato de copia. Bump manual ante un cambio incompatible del
 *  schema; la restauración rechaza copias con versión superior a la actual. */
export const BACKUP_SCHEMA_VERSION = 1;

/** Tiempo tras el que un job en marcha se da por interrumpido. */
export const STALE_AFTER_MS = 10 * 60 * 1000;

/**
 * Opciones de las transacciones de copia y restauración. El timeout por defecto
 * de Prisma (5 s) no alcanza; debe quedar por debajo de STALE_AFTER_MS para que
 * un job nunca figure como interrumpido mientras aún puede confirmar cambios.
 */
export const BACKUP_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: STALE_AFTER_MS - 60_000,
};

/** Tablas NUNCA respaldadas (transitorias o auto-referencia). */
export const EXCLUDED_TABLES = new Set<string>([
  "sessions", // sesiones de auth: transitorias, contienen tokens
  "backups", // auto-referencia: el historial de copias no se respalda a sí mismo
  "push_subscriptions", // direcciones de envío de avisos a cada dispositivo
  "push_deliveries", // control de avisos ya enviados: transitorio
  "_prisma_migrations", // metadatos de migraciones de Prisma
  // Destinos y clave de las copias del propio restaurante: restaurar una copia
  // antigua no debe revivir una conexión desconectada ni cambiar la clave.
  "backup_encryption_keys",
  "backup_destinations",
  "backup_destination_uploads",
]);

/**
 * Tablas que no van en la copia pero cuyas filas dependen de tablas que sí se
 * restauran (usuarios, restaurantes). Restaurar las conserva: se apartan antes
 * de vaciar y se reponen al final, salvo las que apunten a un registro que la
 * copia ya no tiene (p. ej. la sesión de un usuario que no existía entonces).
 */
export const PRESERVED_ON_RESTORE_TABLES = new Set<string>([
  "sessions",
  "push_subscriptions",
  "push_deliveries",
  "backup_encryption_keys",
  "backup_destinations",
  "backup_destination_uploads",
]);

/**
 * Tablas de catálogo/raíz que SÓLO aparecen en copias GLOBALES (SUPERADMIN):
 *  - `tenants`: la identidad del tenant; borrarla en un restore por tenant
 *    cascadería todos sus datos y rompería la sesión activa.
 *  - `allergens`: catálogo global compartido (UE 1169/2011), idéntico en todos.
 */
export const GLOBAL_ONLY_TABLES = new Set<string>(["tenants", "allergens"]);

/**
 * Prefijos de tablas de evidencia inalterable (SICTED, motor de checklist
 * compartido con un futuro APPCC): append-only, protegidas por un trigger
 * forbid_mutation en Postgres (ver migracion immutability_guard). Un restore
 * normal NUNCA las toca por defecto - restaurar un backup antiguo no debe
 * pisar evidencia generada despues de esa copia. Incluirlas exige que el
 * caller pase includeEvidenceTables: true explicitamente (ver
 * BackupRestoreService.run).
 */
export const EVIDENCE_TABLE_PREFIXES = ["checklist_", "sicted_"];

/**
 * Tablas de evidencia inalterable que no comparten prefijo con el resto de su
 * módulo (Check-In mezcla tablas normales y de evidencia bajo "check_in_").
 */
export const EVIDENCE_TABLES = new Set<string>([
  "time_punches", // fichajes: registro de jornada (art. 34.9 ET)
  "check_in_legal_acks", // acuses de textos legales de Check-In
  "time_punch_adjustments", // correcciones de fichajes
  "time_punch_adjustment_decisions",
  "timesheets", // hojas de horas aprobadas
  "timesheet_acks",
  "employee_document_acks", // acuses de lectura de documentos laborales
]);

/** True si `table` pertenece al motor de evidencia inalterable. */
export function isEvidenceTable(table: string): boolean {
  return (
    EVIDENCE_TABLES.has(table) ||
    EVIDENCE_TABLE_PREFIXES.some((prefix) => table.startsWith(prefix))
  );
}

/**
 * Reglas de scope para tablas hijas (sin `tenantId`): cada entrada es una CADENA
 * de saltos (child → ... → tabla con `tenantId`). El builder anida subqueries
 * `IN (SELECT id FROM "<parent>" WHERE "<nextCol>" IN (...))` hasta la tabla
 * tenant-rooted. Esto es necesario porque algunas hijas cuelgan de otra hija
 * (p. ej. menu_section_items → menu_sections → menus, y menu_sections tampoco
 * tiene tenantId). Las tablas con `tenantId` se scopean automáticamente.
 */
export const CHILD_SCOPE_RULES: Record<
  string,
  { parent: string; col: string }[]
> = {
  purchase_formats: [{ parent: "products", col: "productId" }],
  nutritional_info: [{ parent: "products", col: "productId" }],
  recipe_ingredients: [{ parent: "recipes", col: "recipeId" }],
  recipe_sub_recipes: [{ parent: "recipes", col: "parentRecipeId" }],
  recipe_translations: [{ parent: "recipes", col: "recipeId" }],
  recipe_categories: [{ parent: "recipes", col: "recipeId" }],
  stock_movements: [{ parent: "products", col: "productId" }],
  temperature_measurements: [
    { parent: "temperature_controls", col: "controlId" },
  ],
  cleaning_tasks: [{ parent: "cleaning_plans", col: "planId" }],
  // progress_trackings cuelga de production_orders (no de work_batches): su FK es
  // orderId -> ProductionOrder.id, y production_orders ya es tenant-rooted.
  progress_trackings: [{ parent: "production_orders", col: "orderId" }],
  mise_en_place_items: [{ parent: "mise_en_place_sheets", col: "sheetId" }],
  inventory_items: [{ parent: "inventories", col: "inventoryId" }],
  knowledge_versions: [{ parent: "knowledge_articles", col: "articleId" }],
  knowledge_article_tags: [{ parent: "knowledge_articles", col: "articleId" }],
  menu_translations: [{ parent: "menus", col: "menuId" }],
  menu_analytics: [{ parent: "menus", col: "menuId" }],
  menu_sections: [{ parent: "menus", col: "menuId" }],
  // menu_sections no tiene tenantId -> encadenar hasta menus.
  menu_section_items: [
    { parent: "menu_sections", col: "sectionId" },
    { parent: "menus", col: "menuId" },
  ],
  menu_items: [{ parent: "menus", col: "menuId" }],
  // menu_scans -> digital_menu_configs (tenant-rooted).
  menu_scans: [{ parent: "digital_menu_configs", col: "digitalMenuId" }],
  extracted_products: [{ parent: "documents", col: "documentId" }],
  albaran_lines: [{ parent: "albaranes", col: "albaranId" }],
  notifications: [{ parent: "tasks", col: "taskId" }],
  // Módulo Producción (reconstruido): hijos de production_orders (tenant-rooted).
  milestones: [{ parent: "production_orders", col: "orderId" }],
  // Módulo Compras: hijos directos de padres tenant-rooted.
  purchase_order_lines: [{ parent: "purchase_orders", col: "orderId" }],
  purchase_order_events: [{ parent: "purchase_orders", col: "orderId" }],
  purchase_list_items: [{ parent: "purchase_lists", col: "listId" }],
  catalog_import_lines: [{ parent: "catalog_imports", col: "catalogImportId" }],
  recipe_capture_ingredients: [{ parent: "recipe_captures", col: "captureId" }],
  // Trazabilidad: qué lotes de ingredientes lleva cada etiqueta de elaboración.
  food_label_ingredient_lots: [{ parent: "food_labels", col: "foodLabelId" }],
  assistant_messages: [
    { parent: "assistant_conversations", col: "conversationId" },
  ],
};

/**
 * Tabla join implícita (m-n) de Prisma Sprint↔TeamMember. Columnas `A`(→sprints)
 * y `B`(→team_members). Se scopea por el lado Sprint (tenant-rooted). Caso
 * especial porque no hay modelo Prisma ni `tenantId`.
 */
export const IMPLICIT_JOIN_TABLES: Record<
  string,
  { scopeCol: string; parent: string }
> = {
  _SprintToTeamMember: { scopeCol: "A", parent: "sprints" },
};

/**
 * Directorio local (relativo a `process.cwd()`) donde se escriben los .json
 * cuando Bunny NO está configurado (solo dev). Ya NO se sirve de forma estática.
 */
export const BACKUP_DIR = "uploads/backups";

/** Prefijo de las keys en la Storage Zone privada de backups de Bunny. */
export const BACKUP_STORAGE_PREFIX = "backups";
