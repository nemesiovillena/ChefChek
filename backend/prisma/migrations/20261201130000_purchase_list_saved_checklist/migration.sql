-- Checklist guardado y pendiente de pedir: columnas opcionales, sin tocar datos.
-- AlterTable
ALTER TABLE "purchase_lists" ADD COLUMN "draftSavedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "purchase_list_items" ADD COLUMN "draftQuantity" DOUBLE PRECISION;
