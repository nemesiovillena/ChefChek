-- Artículo sin sitio decidido: no sigue al almacén de su categoría.
ALTER TABLE "products" ADD COLUMN "storageUndecided" BOOLEAN NOT NULL DEFAULT false;
