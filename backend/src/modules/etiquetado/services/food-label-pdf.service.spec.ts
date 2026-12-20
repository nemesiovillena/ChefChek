import PDFDocument from "pdfkit";
import { FoodLabelForPdf, FoodLabelPdfService } from "./food-label-pdf.service";
import { A4_BUILTIN_PRESETS, LabelSpec } from "../constants/label-presets";

/**
 * Texto que el servicio escribe en la etiqueta, en orden y concatenado. Se
 * recoge de las llamadas a text(): con la fuente embebida el PDF guarda
 * glifos, no letras, y no se puede leer el texto del fichero.
 */
let textSpy: jest.SpyInstance;
beforeEach(() => {
  textSpy = jest.spyOn(PDFDocument.prototype, "text");
});
afterEach(() => textSpy.mockRestore());
const printedText = () =>
  textSpy.mock.calls.map((call) => String(call[0] ?? "")).join("");

const a4 = (id: "a4-70x37" | "a4-63x38"): LabelSpec => {
  const { name: _n, ...spec } = A4_BUILTIN_PRESETS[id];
  return spec;
};

function makeLabel(overrides: Partial<FoodLabelForPdf> = {}): FoodLabelForPdf {
  const now = new Date("2026-08-31T10:00:00.000Z");
  return {
    id: "fl1",
    tenantId: "t1",
    labelType: "ELABORATED",
    recipeId: "r1",
    productId: null,
    itemName: "Jarrete de ternera estofado a baja temperatura",
    lotNumber: "JARR-310826-01",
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
        productName: "Jarrete de ternera",
        lotId: null,
        lotNumber: "L-4471",
        quantityUsed: 1.5,
        unit: "kg",
      },
    ],
    sourceLot: null,
    ...overrides,
  } as FoodLabelForPdf;
}

describe("FoodLabelPdfService", () => {
  const service = new FoodLabelPdfService();

  it("produces a valid PDF for an A4 sheet", async () => {
    const buf = await service.generate(makeLabel(), a4("a4-70x37"), 1);
    expect(buf.length).toBeGreaterThan(0);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("lays 24 copies onto a single A4 page (3x8 grid)", async () => {
    const buf = await service.generate(makeLabel(), a4("a4-70x37"), 24);
    const pages = buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? [];
    expect(pages.length).toBe(1);
  });

  it("prints allergen names in text, one bold Consumir, lowercase ingredients with lot", async () => {
    await service.generate(makeLabel(), a4("a4-70x37"), 1);
    const text = printedText();
    expect(text).toContain("Gluten");
    expect(text).toContain("Leche");
    expect(text).toContain("Consumir:");
    expect(text).not.toContain("Consumo pref.");
    // Ingrediente en minúsculas (el nombre propio del producto no lo es)
    // y su nº de lote
    expect(text).toContain("jarrete");
    expect(text).toContain("L:L-4471");
  });

  it("frozen label merges freeze date and temps into one line", async () => {
    await service.generate(
      makeLabel({
        frozenAt: new Date("2026-08-31T10:00:00.000Z"),
        frozenUseByDate: new Date("2026-11-29T11:00:00.000Z"),
        useByDate: new Date("2026-11-29T11:00:00.000Z"),
        storageCondition: "FROZEN",
        storageTempMin: -18,
        storageTempMax: -12,
      }),
      a4("a4-70x37"),
      1,
    );
    const text = printedText();
    expect(text).toContain("congelado");
    expect(text).toContain("31/08/26");
    // La palabra CONGELADO (línea de conservación) ya no se imprime
    expect(text).not.toContain("CONGELADO");
  });

  it("HANDLED without a lot: prints 'LOTE compra <fecha>' and the supplier", async () => {
    await service.generate(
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
      a4("a4-70x37"),
      1,
    );
    const text = printedText();
    expect(text).toContain("compra 02/09/26");
    expect(text).not.toContain("RODA-C020926");
    expect(text).toContain("Prov.: Makro");
  });

  it("renders a HANDLED label with supplier + manufacturer expiry", async () => {
    const buf = await service.generate(
      makeLabel({
        labelType: "HANDLED",
        recipeId: null,
        productId: "p9",
        itemName: "Lubina",
        lotNumber: "MAKRO-8842",
        manufacturerExpiryDate: new Date("2026-09-10T00:00:00.000Z"),
        ingredientLots: [],
        sourceLot: { lotNumber: "MAKRO-8842", supplier: { name: "Makro" } },
      }),
      a4("a4-63x38"),
      2,
    );
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
