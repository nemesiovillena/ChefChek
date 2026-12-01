import { Prisma } from "@prisma/client";
import {
  CHILD_SCOPE_RULES,
  EXCLUDED_TABLES,
  GLOBAL_ONLY_TABLES,
  IMPLICIT_JOIN_TABLES,
} from "./backup.constants";

/**
 * Una tabla sin `tenantId` y sin regla se omite de la copia del restaurante y
 * sus datos se pierden al restaurar. Si este test falla al crear un modelo,
 * añade su regla en CHILD_SCOPE_RULES (no lo excluyas sin más).
 */
describe("Cobertura de la copia por restaurante", () => {
  const models = Prisma.dmmf.datamodel.models;
  const tableOf = (m: (typeof models)[number]) => m.dbName ?? m.name;
  const columnsOf = (m: (typeof models)[number]) =>
    m.fields.filter((f) => f.kind !== "object").map((f) => f.dbName ?? f.name);
  const columnsByTable = new Map(models.map((m) => [tableOf(m), columnsOf(m)]));

  it("incluye todas las tablas sin tenantId", () => {
    const uncovered = models
      .filter((m) => !columnsOf(m).includes("tenantId"))
      .map(tableOf)
      .filter(
        (t) =>
          !EXCLUDED_TABLES.has(t) &&
          !GLOBAL_ONLY_TABLES.has(t) &&
          !CHILD_SCOPE_RULES[t],
      );
    expect(uncovered).toEqual([]);
  });

  it.each(Object.entries(CHILD_SCOPE_RULES))(
    "la regla de %s usa columnas reales y llega a una tabla con tenantId",
    (table, hops) => {
      let current = table;
      for (const { parent, col } of hops) {
        expect(columnsByTable.get(current)).toContain(col);
        current = parent;
      }
      expect(columnsByTable.get(current)).toContain("tenantId");
    },
  );

  it("incluye todas las tablas intermedias creadas por Prisma", () => {
    // Relación muchos-a-muchos implícita: ambos lados son listas.
    const implicit = new Set<string>();
    for (const model of models) {
      for (const field of model.fields) {
        if (!field.relationName || !field.isList) {
          continue;
        }
        const other = models
          .find((m) => m.name === field.type)
          ?.fields.find(
            (f) =>
              f.relationName === field.relationName &&
              (field.type !== model.name || f.name !== field.name),
          );
        if (other?.isList) {
          implicit.add(`_${field.relationName}`);
        }
      }
    }
    expect([...implicit].sort()).toEqual(
      Object.keys(IMPLICIT_JOIN_TABLES).sort(),
    );
  });
});
