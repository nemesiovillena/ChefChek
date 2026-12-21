-- El precio pactado de cada oferta pasa a ir por unidad de referencia
-- (€/l, €/kg, €/ud) en vez de por formato (€/caja): sigue valiendo si cambia
-- el tamaño de la caja y se lee igual que el precio de los escandallos.
--
-- Solo cambian las ofertas cuyo formato no es 1 (unitSize <> 1). Algunos
-- pactos ya se escribieron por unidad de referencia (aceite jet: 2,25 €/l
-- en una caja de 15 l), así que de los dos candidatos (el pacto tal cual o
-- el pacto ÷ unitSize) se queda el más cercano al precio por unidad de
-- referencia de hoy (purchasePrice ÷ unitSize). Sin precio con el que
-- comparar, se divide.
--
-- Antes de cambiar nada se copia cada pacto en agreed_price_ref_backups,
-- para poder deshacerlo:
--   UPDATE product_supplier_offers o SET "agreedPrice" = b."agreedPrice"
--   FROM agreed_price_ref_backups b WHERE b."offerId" = o.id;

CREATE TABLE "agreed_price_ref_backups" (
    "offerId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "agreedPrice" DOUBLE PRECISION NOT NULL,
    "unitSize" DOUBLE PRECISION NOT NULL,
    "purchasePrice" DOUBLE PRECISION,
    "backedUpAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agreed_price_ref_backups_pkey" PRIMARY KEY ("offerId")
);

INSERT INTO "agreed_price_ref_backups" ("offerId", "tenantId", "agreedPrice", "unitSize", "purchasePrice")
SELECT "id", "tenantId", "agreedPrice", "unitSize", "purchasePrice"
FROM "product_supplier_offers"
WHERE "agreedPrice" > 0 AND "unitSize" > 0 AND "unitSize" <> 1;

UPDATE "product_supplier_offers" o
SET "agreedPrice" = round((b."agreedPrice" / b."unitSize")::numeric, 4)::double precision
FROM "agreed_price_ref_backups" b
WHERE b."offerId" = o."id"
  AND (
    b."purchasePrice" IS NULL
    OR b."purchasePrice" <= 0
    OR abs(ln((b."agreedPrice" / b."unitSize") / (b."purchasePrice" / b."unitSize")))
       < abs(ln(b."agreedPrice" / (b."purchasePrice" / b."unitSize")))
  );

-- Desviaciones ya registradas de esas mismas ofertas: pactado y recibido
-- pasan a la misma base (el % no cambia), para que el panel no mezcle €/caja
-- con €/l. Copia previa en price_deviation_ref_backups:
--   UPDATE price_deviations d SET "agreedPrice" = b."agreedPrice",
--     "receivedPrice" = b."receivedPrice"
--   FROM price_deviation_ref_backups b WHERE b."deviationId" = d.id;

CREATE TABLE "price_deviation_ref_backups" (
    "deviationId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "agreedPrice" DOUBLE PRECISION NOT NULL,
    "receivedPrice" DOUBLE PRECISION NOT NULL,
    "unitSize" DOUBLE PRECISION NOT NULL,
    "backedUpAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_deviation_ref_backups_pkey" PRIMARY KEY ("deviationId")
);

INSERT INTO "price_deviation_ref_backups" ("deviationId", "tenantId", "agreedPrice", "receivedPrice", "unitSize")
SELECT d."id", d."tenantId", d."agreedPrice", d."receivedPrice", b."unitSize"
FROM "price_deviations" d
JOIN "agreed_price_ref_backups" b ON b."offerId" = d."offerId"
JOIN "product_supplier_offers" o ON o."id" = b."offerId"
WHERE o."agreedPrice" <> b."agreedPrice";

UPDATE "price_deviations" d
SET "agreedPrice" = round((pb."agreedPrice" / pb."unitSize")::numeric, 4)::double precision,
    "receivedPrice" = round((pb."receivedPrice" / pb."unitSize")::numeric, 4)::double precision
FROM "price_deviation_ref_backups" pb
WHERE pb."deviationId" = d."id";
