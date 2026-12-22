-- Recuento por piezas: cuántas se contaron y cuánto pesaba cada una (g o ml).
ALTER TABLE "inventory_count_entries" ADD COLUMN "pieces" DOUBLE PRECISION;
ALTER TABLE "inventory_count_entries" ADD COLUMN "pieceWeight" DOUBLE PRECISION;
