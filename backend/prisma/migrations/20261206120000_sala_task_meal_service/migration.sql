-- Servicio de la notificación de sala (MEDIODIA | NOCHE). Nullable: las
-- notificaciones existentes no lo tienen.
ALTER TABLE "sala_tasks" ADD COLUMN "mealService" TEXT;
