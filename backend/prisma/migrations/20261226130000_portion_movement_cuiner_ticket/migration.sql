-- Ticket de Cuiner cuyo sobrante de pedidos se devolvió (una sola vez por contador).
ALTER TABLE "portion_movements" ADD COLUMN "cuinerTicketId" INTEGER;
