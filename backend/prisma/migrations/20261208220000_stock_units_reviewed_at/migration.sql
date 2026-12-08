-- Cuándo se confirmó que el stock está en la unidad de referencia del artículo
ALTER TABLE "stocks" ADD COLUMN "unitsReviewedAt" TIMESTAMP(3);
