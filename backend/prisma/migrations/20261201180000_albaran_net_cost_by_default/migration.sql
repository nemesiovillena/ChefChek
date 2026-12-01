-- El coste usa por defecto el neto del papel en las líneas con descuento. Antes
-- había que marcarlo en cada albarán y, si se olvidaba, la tarifa pasaba a ser
-- el coste. Sigue siendo desmarcable por albarán.
ALTER TABLE "albaranes" ALTER COLUMN "applyDiscountToCost" SET DEFAULT true;

-- Solo los albaranes sin confirmar. En los confirmados el valor dice con qué
-- precio se asentó el coste y no se toca.
UPDATE "albaranes"
SET "applyDiscountToCost" = true
WHERE "status" IN ('PENDIENTE', 'REVISADO')
  AND "applyDiscountToCost" = false;
