import { FoodLabelZplService } from "./food-label-zpl.service";
import { computeZplLayout } from "../util/food-label-zpl-layout.util";
import { zplSpec } from "../constants/zpl-presets";
import type { FoodLabelForPrint } from "../types/food-label-for-print.type";

function makeLabel(
  overrides: Partial<FoodLabelForPrint> = {},
): FoodLabelForPrint {
  const now = new Date("2026-08-31T10:00:00.000Z");
  return {
    id: "fl1",
    tenantId: "t1",
    labelType: "ELABORATED",
    recipeId: "r1",
    productId: null,
    itemName: "Crema catalana",
    lotNumber: "CREM-170926-01",
    sourceLotId: null,
    productionOrderId: null,
    preparedAt: now,
    manufacturerExpiryDate: null,
    useByDate: new Date("2026-09-05T21:59:59.000Z"),
    frozenAt: null,
    frozenUseByDate: null,
    storageCondition: "REFRIGERATED",
    storageTempMin: 0,
    storageTempMax: 4,
    shelfLifeDaysApplied: 5,
    quantity: 2,
    quantityUnit: "kg",
    portions: 8,
    allergens: [1, 7],
    notes: null,
    createdByUserId: "u1",
    createdByName: "Ana López",
    reprintCount: 0,
    qrToken: "tok-abc123",
    voidedAt: null,
    voidReason: null,
    createdAt: now,
    updatedAt: now,
    ingredientLots: [
      {
        id: "il1",
        foodLabelId: "fl1",
        productId: "p1",
        productName: "Huevos",
        lotId: null,
        lotNumber: "1672086",
        quantityUsed: 1.5,
        unit: "l",
      },
    ],
    sourceLot: null,
    ...overrides,
  } as FoodLabelForPrint;
}

describe("FoodLabelZplService", () => {
  const service = new FoodLabelZplService();
  const spec60x40 = zplSpec(60, 40, 203);
  const spec57x32 = zplSpec(57, 32, 203);
  const spec57x51 = zplSpec(57, 51, 203);

  it("sizes the label from mm to dots at the profile's dpi (60x40mm @203dpi)", () => {
    const zpl = service.generate(makeLabel(), spec60x40, 1);
    expect(zpl).toContain("^XA");
    expect(zpl).toContain("^CI28");
    expect(zpl).toContain("^PW480");
    expect(zpl).toContain("^LL328");
    expect(zpl.trim().endsWith("^XZ")).toBe(true);
  });

  it("encodes copies via ^PQ, omitting it for a single copy", () => {
    const single = service.generate(makeLabel(), spec60x40, 1);
    expect(single).not.toContain("^PQ");

    const triple = service.generate(makeLabel(), spec60x40, 3);
    expect(triple).toContain("^PQ3");
  });

  it("embeds a dynamic QR pointing at the label's own qrToken", () => {
    const zpl = service.generate(
      makeLabel({ qrToken: "tok-xyz" }),
      spec60x40,
      1,
    );
    expect(zpl).toContain("^BQN,2,");
    expect(zpl).toContain("/e/tok-xyz");
  });

  it("double-prints bold fields (lote, consumir, alérgenos) for the fake-bold trick", () => {
    const zpl = service.generate(makeLabel(), spec60x40, 1);
    const loteOccurrences = zpl.split("LOTE CREM-170926-01").length - 1;
    expect(loteOccurrences).toBe(2);
    const consumirOccurrences = zpl.split("Consumir: 05/09/26").length - 1;
    expect(consumirOccurrences).toBe(2);
  });

  it("prints non-bold fields only once", () => {
    const zpl = service.generate(makeLabel(), spec60x40, 1);
    const prepOccurrences = zpl.split("Elab.: 31/08/26, 12:00").length - 1;
    expect(prepOccurrences).toBe(1);
  });

  it("prints allergen names in text and lowercase ingredients with lot", () => {
    const zpl = service.generate(makeLabel(), spec60x40, 1);
    expect(zpl).toContain("Gluten");
    expect(zpl).toContain("Leche");
    expect(zpl).toContain("huevos");
    expect(zpl).toContain("L:1672086");
  });

  it("frozen label merges freeze date and temps into one line", () => {
    const zpl = service.generate(
      makeLabel({
        frozenAt: new Date("2026-08-31T10:00:00.000Z"),
        frozenUseByDate: new Date("2026-11-29T11:00:00.000Z"),
        useByDate: new Date("2026-11-29T11:00:00.000Z"),
        storageCondition: "FROZEN",
        storageTempMin: -18,
        storageTempMax: -12,
      }),
      spec60x40,
      1,
    );
    expect(zpl).toContain("congelado");
    expect(zpl).toContain("31/08/26");
    expect(zpl).not.toContain("CONGELADO");
  });

  it("HANDLED without a lot prints 'LOTE compra <fecha>' and the supplier", () => {
    const zpl = service.generate(
      makeLabel({
        labelType: "HANDLED",
        recipeId: null,
        productId: "p2",
        itemName: "Rodaballo de Makro",
        lotNumber: "RODA-C020926",
        sourceLotId: null,
        supplierName: "Makro",
        purchaseDate: new Date("2026-09-02T00:00:00.000Z"),
        ingredientLots: [],
        sourceLot: null,
      }),
      spec60x40,
      1,
    );
    expect(zpl).toContain("compra 02/09/26");
    expect(zpl).not.toContain("RODA-C020926");
    expect(zpl).toContain("Prov.: Makro");
  });

  it("sizes the compact 57x32mm label @203dpi to 456 dots wide and a 264-dot step", () => {
    const zpl = service.generate(makeLabel(), spec57x32, 1);
    expect(zpl).toContain("^PW456");
    expect(zpl).toContain("^LL264");
  });

  it("prints in continuous mode so the printer never hunts for the gap", () => {
    const zpl = service.generate(makeLabel(), spec57x32, 1);
    expect(zpl).toContain("^MNN");
    expect(zpl).not.toMatch(/\^MN[^N]/);
  });

  it("compact 57x32 label drops the QR and prints the ingredients instead", () => {
    const zpl = service.generate(makeLabel(), spec57x32, 1);
    expect(zpl).not.toContain("^BQ");
    expect(zpl).not.toContain("/e/");
    expect(zpl).toContain("Ingr.:");
    expect(zpl).toContain("huevos");
  });

  it("cuts ingredients that don't fit with '...' instead of piling them on the last line", () => {
    const manyLots = Array.from({ length: 12 }, (_, i) => ({
      id: `il${i}`,
      foodLabelId: "fl1",
      productId: `p${i}`,
      productName: `Ingrediente número ${i}`,
      lotId: null,
      lotNumber: `105041115${i}`,
      quantityUsed: 1,
      unit: "kg",
    }));
    for (const spec of [spec60x40, spec57x32]) {
      const zpl = service.generate(
        makeLabel({ ingredientLots: manyLots }),
        spec,
        1,
      );
      const line = zpl.split("\n").find((l) => l.includes("Ingr.:")) ?? "";
      const text = line.slice(line.indexOf("^FD") + 3, line.lastIndexOf("^FS"));
      expect(text.endsWith("...")).toBe(true);
      expect(text).not.toContain("número 11");
      // Corta en una palabra completa, sin dejar coma ni paréntesis colgando.
      expect(text).not.toMatch(/[,(]\.\.\.$/);
    }
  });

  it("leaves ingredients that fit untouched (no '...')", () => {
    const zpl = service.generate(makeLabel(), spec60x40, 1);
    expect(zpl).toContain("Ingr.: huevos (L:1672086)^FS");
  });

  it("standard 60x40 label prints both the QR and the ingredients", () => {
    const zpl = service.generate(makeLabel(), spec60x40, 1);
    expect(zpl).toContain("^BQN,2,");
    expect(zpl).toContain("Ingr.:");
  });

  it("voided compact label still prints ANULADA without a QR", () => {
    const zpl = service.generate(
      makeLabel({ voidedAt: new Date("2026-09-01T10:00:00.000Z") }),
      spec57x32,
      1,
    );
    expect(zpl).toContain("ANULADA");
    expect(zpl).not.toContain("^BQ");
  });

  it("strips ZPL control characters (^ ~) from free text", () => {
    const zpl = service.generate(
      makeLabel({ itemName: "Salsa ^rara~ especial" }),
      spec60x40,
      1,
    );
    expect(zpl).not.toContain("^rara~");
    expect(zpl).toContain("Salsa rara especial");
  });

  it("derives the QR module count from the real encoded content, not a fixed guess", () => {
    const withShortToken = service.generate(
      makeLabel({ qrToken: "a" }),
      spec60x40,
      1,
    );
    const withLongToken = service.generate(
      makeLabel({ qrToken: "a".repeat(120) }),
      spec60x40,
      1,
    );
    const magOf = (zpl: string) => zpl.match(/\^BQN,2,(\d+)/)?.[1];
    // Más contenido codificado -> versión de QR mayor -> más módulos -> a
    // igualdad de tamaño físico objetivo, menor magnificación por módulo.
    expect(Number(magOf(withLongToken))).toBeLessThan(
      Number(magOf(withShortToken)),
    );
  });

  describe("computeZplLayout (plantilla de calibración)", () => {
    it("exposes named, tunable X/Y/size per field for 60x40mm @203dpi", () => {
      const layout = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      expect(layout.widthDots).toBe(480);
      expect(layout.heightDots).toBe(320);
      expect(layout.qr?.modules).toBe(33);
      // Todo campo declara su propia posición/tamaño — nada implícito.
      for (const field of [
        layout.product,
        layout.lot,
        layout.prep,
        layout.consume,
        layout.conservation,
        layout.allergens,
        layout.ingredients,
        layout.responsable,
      ]) {
        expect(field.x).toBeGreaterThanOrEqual(0);
        expect(field.y).toBeGreaterThanOrEqual(0);
        expect(field.widthDots).toBeGreaterThan(0);
        expect(field.fontHeightDots).toBeGreaterThan(0);
      }
      // El QR cabe dentro del lienzo.
      const qr = layout.qr;
      if (!qr) {
        throw new Error("expected a QR on a standard label");
      }
      expect(qr.x + qr.magnification * qr.modules).toBeLessThanOrEqual(
        layout.widthDots,
      );
    });

    it("compact 57x32 has no QR and text spans the full content width", () => {
      const layout = computeZplLayout(spec57x32, {
        qrModules: 0,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      expect(layout.widthDots).toBe(456);
      expect(layout.heightDots).toBe(256);
      expect(layout.qr).toBeNull();
      const fullWidth = layout.widthDots - layout.padDots * 2;
      expect(layout.product.widthDots).toBe(fullWidth);
      expect(layout.lot.widthDots).toBe(fullWidth);
    });

    it("standard 60x40 keeps text narrower than the full width beside the QR", () => {
      const layout = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      const fullWidth = layout.widthDots - layout.padDots * 2;
      expect(layout.product.widthDots).toBeLessThan(fullWidth);
    });

    // Regresión de solape: la pila de campos (hasta `ingredients.y`) debe
    // terminar antes de la línea del responsable en TODOS los casos.
    it.each([
      ["60x40", spec60x40, 33],
      ["57x32", spec57x32, 0],
      ["57x51", spec57x51, 33],
    ])(
      "%s: the field stack never runs into the responsable line",
      (_name, spec, qrModules) => {
        for (const hasHandledExtra of [false, true]) {
          for (const hasAllergens of [false, true]) {
            const layout = computeZplLayout(spec, {
              qrModules,
              hasHandledExtra,
              hasAllergens,
            });
            expect(layout.ingredients.y).toBeLessThanOrEqual(
              layout.responsable.y,
            );
          }
        }
      },
    );

    it("57x51 is a standard label: QR beside the text and plenty of ingredient lines", () => {
      const layout = computeZplLayout(spec57x51, {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      expect(layout.widthDots).toBe(456);
      expect(layout.heightDots).toBe(408);
      const qr = layout.qr;
      if (!qr) {
        throw new Error("expected a QR on a standard label");
      }
      expect(qr.x + qr.magnification * qr.modules).toBeLessThanOrEqual(
        layout.widthDots,
      );
      expect(layout.ingredients.maxLines).toBeGreaterThanOrEqual(4);
    });

    it("always leaves ingredient lines: 1 on 57x32 and 3 on 60x40 (worst case: long name and 2 allergen lines)", () => {
      const compact = computeZplLayout(spec57x32, {
        qrModules: 0,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      const standard = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      expect(compact.ingredients.maxLines).toBeGreaterThanOrEqual(1);
      expect(standard.ingredients.maxLines).toBeGreaterThanOrEqual(3);
    });

    it("57x32 with a one-line name and short allergens fits 3 ingredient lines", () => {
      const layout = computeZplLayout(spec57x32, {
        qrModules: 0,
        hasHandledExtra: false,
        hasAllergens: true,
        allergens: "Alérgenos: Sulfitos",
        productName: "Paletilla de cabrito asada al horno.",
      });
      expect(layout.allergens.maxLines).toBe(1);
      expect(layout.ingredients.maxLines).toBeGreaterThanOrEqual(3);
    });

    it("57x32 keeps more room top and bottom than the 2.5 mm of the 60x40", () => {
      const compact = computeZplLayout(spec57x32, {
        qrModules: 0,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      const standard = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      expect(compact.padYDots).toBeGreaterThan(standard.padYDots);
      expect(compact.product.y).toBe(compact.padYDots);
      expect(
        compact.responsable.y + compact.responsable.fontHeightDots,
      ).toBeLessThanOrEqual(compact.heightDots - compact.padYDots);
    });

    it("reserves the second allergen line only when the allergens need it", () => {
      const base = {
        qrModules: 0,
        hasHandledExtra: false,
        hasAllergens: true,
        productName: "Flan",
        ingredients: "Ingr.: " + "huevos (L:1672086), ".repeat(20),
      };
      const short = computeZplLayout(spec57x32, {
        ...base,
        allergens: "Alérgenos: Huevos",
      });
      const long = computeZplLayout(spec57x32, {
        ...base,
        allergens:
          "Alérgenos: Huevos, Leche, Gluten, Frutos de cáscara, Soja, Sulfitos, Mostaza, Sésamo",
      });
      expect(short.allergens.maxLines).toBe(1);
      expect(long.allergens.maxLines).toBe(2);
      expect(short.ingredients.y).toBeLessThan(long.ingredients.y);
    });

    it("60x40 prints the main lines at a readable size (>= 2.5 mm)", () => {
      const layout = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: true,
        hasAllergens: false,
      });
      const minDots = 20; // 2.5 mm @203dpi
      for (const field of [
        layout.product,
        layout.lot,
        layout.prep,
        layout.consume,
        layout.conservation,
      ]) {
        expect(field.fontHeightDots).toBeGreaterThanOrEqual(minDots);
      }
    });

    it("puts the responsable right after the last line when there are no ingredients", () => {
      const base = {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: false,
      };
      const anchored = computeZplLayout(spec60x40, base);
      const layout = computeZplLayout(spec60x40, {
        ...base,
        productName: "Llata",
        ingredients: null,
      });
      expect(layout.ingredients.maxLines).toBe(0);
      expect(layout.responsable.y).toBe(layout.ingredients.y);
      expect(layout.responsable.y).toBeLessThan(anchored.responsable.y);
    });

    it("reserves the second product line only for long names", () => {
      const base = {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: false,
      };
      const short = computeZplLayout(spec60x40, {
        ...base,
        productName: "Llata",
      });
      const long = computeZplLayout(spec60x40, {
        ...base,
        productName: "Crema de calabaza asada con jengibre y leche de coco",
      });
      expect(short.lot.y).toBeLessThan(long.lot.y);
    });

    it("places the responsable after the estimated ingredient lines, never past the foot", () => {
      const base = {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
        productName: "Llata",
      };
      const anchored = computeZplLayout(spec60x40, base);
      const few = computeZplLayout(spec60x40, {
        ...base,
        ingredients: "sal (L-1)",
      });
      expect(few.ingredients.maxLines).toBe(1);
      expect(few.responsable.y).toBeGreaterThan(few.ingredients.y);
      expect(few.responsable.y).toBeLessThan(anchored.responsable.y);
      const many = computeZplLayout(spec60x40, {
        ...base,
        ingredients: "ingrediente con lote (L-123456), ".repeat(20),
      });
      expect(many.ingredients.maxLines).toBe(anchored.ingredients.maxLines);
      expect(many.responsable.y).toBe(anchored.responsable.y);
    });

    it("moves allergens up to fill the gap when there's no HANDLED extra line", () => {
      const withExtra = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: true,
        hasAllergens: true,
      });
      const withoutExtra = computeZplLayout(spec60x40, {
        qrModules: 33,
        hasHandledExtra: false,
        hasAllergens: true,
      });
      expect(withoutExtra.allergens.y).toBeLessThan(withExtra.allergens.y);
    });
  });
});
