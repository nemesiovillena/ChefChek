-- Almacén predeterminado («General») por tenant y fin del stock «sin almacén».
--
-- Hasta ahora todo lo que no indicaba almacén (albaranes, Cuiner, movimientos
-- manuales) iba a filas de stock con "warehouseId" NULL. Postgres no considera
-- iguales dos NULL, así que @@unique([productId, warehouseId]) no impedía
-- varias filas «sin almacén» para el mismo artículo.
--
-- Pasos:
--   1. Columna isDefault + índice único parcial (uno vivo por tenant).
--   2. Cada tenant recibe su predeterminado: se reutiliza un almacén ya llamado
--      «General» o se crea uno.
--   3. Copia de seguridad de las filas de stock que se van a tocar en
--      stock_warehouse_backups.
--   4. Fusión de filas que acabarían en el mismo (artículo, almacén): se suman
--      cantidad y reserva, se toma el mayor mínimo/máximo/reposición.
--   5. Stock, movimientos, lotes y albaranes con almacén NULL pasan al
--      predeterminado de su tenant (es donde estaba ese stock de hecho).
--
-- El total de stock por artículo no cambia. Para deshacer la fusión:
--   restaurar desde stock_warehouse_backups (cada fila con su id original).

-- 1. Columna e índice
ALTER TABLE "warehouses" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "warehouses_tenantId_default_key"
  ON "warehouses"("tenantId")
  WHERE "isDefault" AND "deletedAt" IS NULL;

-- 2. Predeterminado por tenant: primero un «General» ya existente...
UPDATE "warehouses" w
SET "isDefault" = true, "updatedAt" = CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON ("tenantId") "id"
  FROM "warehouses"
  WHERE "deletedAt" IS NULL AND lower(btrim("name")) = 'general'
  ORDER BY "tenantId", "createdAt", "id"
) g
WHERE w."id" = g."id";

-- ... y si no hay, se crea.
INSERT INTO "warehouses" ("id", "tenantId", "name", "isActive", "isDefault", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, t."id", 'General', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "tenants" t
WHERE NOT EXISTS (
  SELECT 1 FROM "warehouses" w
  WHERE w."tenantId" = t."id" AND w."isDefault" AND w."deletedAt" IS NULL
);

-- 3. Almacén destino de cada fila de stock y fila que se conserva por grupo
CREATE TEMP TABLE "_stock_target" AS
SELECT s."id",
       s."productId",
       COALESCE(s."warehouseId", d."id") AS "target",
       (s."warehouseId" IS NOT NULL) AS "atTarget"
FROM "stocks" s
JOIN "warehouses" d
  ON d."tenantId" = s."tenantId" AND d."isDefault" AND d."deletedAt" IS NULL;

CREATE TEMP TABLE "_stock_group" AS
SELECT "productId", "target", COUNT(*) AS "rows"
FROM "_stock_target"
GROUP BY "productId", "target";

CREATE TEMP TABLE "_stock_keep" AS
SELECT DISTINCT ON ("productId", "target") "productId", "target", "id" AS "keepId"
FROM "_stock_target"
ORDER BY "productId", "target", "atTarget" DESC, "id";

CREATE TABLE "stock_warehouse_backups" (
    "stockId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "warehouseId" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "reservedStock" DOUBLE PRECISION NOT NULL,
    "minimumStock" DOUBLE PRECISION NOT NULL,
    "maximumStock" DOUBLE PRECISION,
    "reorderLevel" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "backedUpAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_warehouse_backups_pkey" PRIMARY KEY ("stockId")
);

-- Se copian las filas sin almacén y todas las de un grupo que se va a fusionar.
INSERT INTO "stock_warehouse_backups"
  ("stockId", "tenantId", "productId", "warehouseId", "quantity", "reservedStock",
   "minimumStock", "maximumStock", "reorderLevel", "notes")
SELECT s."id", s."tenantId", s."productId", s."warehouseId", s."quantity", s."reservedStock",
       s."minimumStock", s."maximumStock", s."reorderLevel", s."notes"
FROM "stocks" s
JOIN "_stock_target" t ON t."id" = s."id"
JOIN "_stock_group" g ON g."productId" = t."productId" AND g."target" = t."target"
WHERE s."warehouseId" IS NULL OR g."rows" > 1;

-- 4. Fusión: la fila conservada recibe la suma del grupo...
UPDATE "stocks" k
SET "quantity" = agg."quantity",
    "reservedStock" = agg."reservedStock",
    "minimumStock" = agg."minimumStock",
    "maximumStock" = agg."maximumStock",
    "reorderLevel" = agg."reorderLevel",
    "notes" = agg."notes",
    "lastUpdated" = agg."lastUpdated"
FROM (
  SELECT kp."keepId",
         SUM(s."quantity") AS "quantity",
         SUM(s."reservedStock") AS "reservedStock",
         MAX(s."minimumStock") AS "minimumStock",
         MAX(s."maximumStock") AS "maximumStock",
         MAX(s."reorderLevel") AS "reorderLevel",
         string_agg(DISTINCT s."notes", ' | ') AS "notes",
         MAX(s."lastUpdated") AS "lastUpdated"
  FROM "_stock_target" t
  JOIN "stocks" s ON s."id" = t."id"
  JOIN "_stock_keep" kp ON kp."productId" = t."productId" AND kp."target" = t."target"
  GROUP BY kp."keepId"
  HAVING COUNT(*) > 1
) agg
WHERE k."id" = agg."keepId";

-- ... y el resto del grupo se elimina (queda en stock_warehouse_backups).
DELETE FROM "stocks" s
USING "_stock_target" t, "_stock_keep" kp
WHERE s."id" = t."id"
  AND kp."productId" = t."productId"
  AND kp."target" = t."target"
  AND s."id" <> kp."keepId";

-- 5. Asignar el predeterminado donde no había almacén
UPDATE "stocks" s
SET "warehouseId" = t."target"
FROM "_stock_target" t
WHERE s."id" = t."id" AND s."warehouseId" IS NULL;

UPDATE "stock_movements" m
SET "warehouseId" = d."id"
FROM "products" p, "warehouses" d
WHERE m."warehouseId" IS NULL
  AND p."id" = m."productId"
  AND d."tenantId" = p."tenantId" AND d."isDefault" AND d."deletedAt" IS NULL;

UPDATE "lots" l
SET "warehouseId" = d."id"
FROM "warehouses" d
WHERE l."warehouseId" IS NULL
  AND d."tenantId" = l."tenantId" AND d."isDefault" AND d."deletedAt" IS NULL;

UPDATE "albaranes" a
SET "warehouseId" = d."id"
FROM "warehouses" d
WHERE a."warehouseId" IS NULL
  AND d."tenantId" = a."tenantId" AND d."isDefault" AND d."deletedAt" IS NULL;

DROP TABLE "_stock_keep";
DROP TABLE "_stock_group";
DROP TABLE "_stock_target";
