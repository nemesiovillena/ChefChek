import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { RoleAccessService } from "../role-access/role-access.service";
import { RecipesService } from "../recipes/recipes.service";
import {
  calculateProductCostPerUnit,
  calculateSubRecipeCost,
  formatUnitSymbol,
} from "../../common/utils/product-costing.util";
import {
  CreateTemplateDto,
  UpdateTemplateDto,
  GenerateSheetDto,
  GenerateBatchDto,
} from "./dto/technical-sheets.dto";
import { PDF_FONT, createPdfDocument } from "../../common/pdf/pdf-document";
import * as fs from "fs";
import * as path from "path";
import { euAllergenName } from "../../common/constants/eu-allergens";

@Injectable()
export class TechnicalSheetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roleAccess: RoleAccessService,
    private readonly recipesService: RecipesService,
  ) {}

  /**
   * Pone en cada sub-receta su coste de hoy (precios actuales, bajando por
   * las suyas) en vez del guardado, para que la ficha cueste igual que
   * «Costo» en Recetas.
   */
  private async applyLiveSubRecipeCosts(
    tenantId: string,
    recipes: any[],
  ): Promise<void> {
    const subs = recipes.flatMap((r) => r.subRecipes ?? []);
    if (subs.length === 0) {
      return;
    }
    const live = await this.recipesService.liveCosts(
      tenantId,
      subs.map((sub: any) => sub.subRecipeId),
    );
    for (const sub of subs) {
      const cost = live.get(sub.subRecipeId);
      if (cost && sub.subRecipe) {
        sub.subRecipe.totalCost = cost.totalCost;
        sub.subRecipe.totalCostPerUnit = cost.totalCostPerUnit;
      }
    }
  }

  /**
   * Enforces the Recetas sub-capabilities on PDF generation. `recipeCardOnly`
   * (the "imprimir receta" flow) is always allowed once the request reaches
   * here — it carries no cost/allergen data. A full ficha requires
   * `recipes.ficha`; embedding costs additionally requires `recipes.cost`.
   */
  private async assertPdfOptionsAllowed(
    tenantId: string,
    role: string | undefined,
    dto: GenerateSheetDto | GenerateBatchDto,
    userId?: string,
  ): Promise<void> {
    if ((dto as GenerateSheetDto).recipeCardOnly) {
      return;
    }

    const [canFicha, canCost] = await Promise.all([
      this.roleAccess.isSectionAllowed(tenantId, role, "recipes.ficha", userId),
      this.roleAccess.isSectionAllowed(tenantId, role, "recipes.cost", userId),
    ]);

    if (!canFicha) {
      throw new ForbiddenException({
        error: "SECTION_HIDDEN",
        section: "recipes.ficha",
        message: "Section 'recipes.ficha' is not available for your role",
      });
    }
    if ((dto as GenerateSheetDto).includeCosts && !canCost) {
      throw new ForbiddenException({
        error: "SECTION_HIDDEN",
        section: "recipes.cost",
        message: "Section 'recipes.cost' is not available for your role",
      });
    }
  }

  async createTemplate(
    tenantId: string,
    userId: string,
    dto: CreateTemplateDto,
  ): Promise<any> {
    const template = await this.prisma.technicalSheetTemplate.create({
      data: {
        tenantId,
        name: dto.name,
        type: dto.type,
        description: dto.description,
        layout: dto.layout || this.getDefaultLayout(),
        fields: dto.fields || this.getDefaultFields(),
        styles: dto.styles || (this.getDefaultStyles() as any),
        createdBy: userId,
      } as any,
    });

    return {
      success: true,
      data: template,
    };
  }

  async getTemplates(tenantId: string): Promise<any[]> {
    return await this.prisma.technicalSheetTemplate.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });
  }

  async getTemplate(tenantId: string, templateId: string): Promise<any> {
    const template = await this.prisma.technicalSheetTemplate.findFirst({
      where: { id: templateId, tenantId },
    });

    if (!template) {
      throw new NotFoundException("Template not found");
    }

    return template;
  }

  async updateTemplate(
    tenantId: string,
    templateId: string,
    dto: UpdateTemplateDto,
  ): Promise<any> {
    const existing = await this.prisma.technicalSheetTemplate.findFirst({
      where: { id: templateId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException("Template not found");
    }

    const template = await this.prisma.technicalSheetTemplate.update({
      where: { id: templateId },
      data: {
        ...(dto.name && { name: dto.name }),
        ...(dto.description && { description: dto.description }),
        ...(dto.layout && { layout: dto.layout }),
        ...(dto.fields && { fields: dto.fields }),
        ...(dto.styles && { styles: dto.styles as any }),
      } as any,
    });

    return {
      success: true,
      data: template,
    };
  }

  async deleteTemplate(tenantId: string, templateId: string): Promise<any> {
    const existing = await this.prisma.technicalSheetTemplate.findFirst({
      where: { id: templateId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException("Template not found");
    }

    await this.prisma.technicalSheetTemplate.delete({
      where: { id: templateId },
    });

    return {
      success: true,
      message: "Template deleted successfully",
    };
  }

  async generateTechnicalSheet(
    tenantId: string,
    userId: string,
    dto: GenerateSheetDto,
    role?: string,
  ): Promise<Buffer> {
    await this.assertPdfOptionsAllowed(tenantId, role, dto, userId);

    const recipe = await this.prisma.recipe.findFirst({
      where: { id: dto.recipeId, tenantId },
      include: {
        ingredients: {
          include: { product: true },
        },
        subRecipes: {
          include: {
            subRecipe: {
              include: {
                ingredients: {
                  include: { product: true },
                },
              },
            },
          },
        },
        translations: true,
      },
    });

    if (!recipe) {
      throw new NotFoundException("Recipe not found");
    }

    const template = dto.templateId
      ? await this.prisma.technicalSheetTemplate.findFirst({
          where: { id: dto.templateId, tenantId },
        })
      : await this.getOrCreateDefaultTemplate(tenantId, userId);

    if (!template) {
      throw new NotFoundException("Template not found");
    }

    await this.applyLiveSubRecipeCosts(tenantId, [recipe]);
    const pdfBuffer = await this.generatePDF(recipe, template, dto);

    const document = await this.prisma.document.create({
      data: {
        tenantId,
        name: `Ficha Técnica - ${recipe.name}`,
        type: "TECHNICAL_SHEET",
        category: "RECIPES",
        recipeId: recipe.id,
        templateId: template.id,
        version: 1,
        createdBy: userId,
        fileSize: pdfBuffer.length,
        fileFormat: "PDF",
        url: `/documents/${this.generateDocumentId()}`,
      },
    });

    return pdfBuffer;
  }

  async generateBatch(
    tenantId: string,
    userId: string,
    dto: GenerateBatchDto,
    role?: string,
  ): Promise<Buffer> {
    await this.assertPdfOptionsAllowed(tenantId, role, dto, userId);

    const recipes = await this.prisma.recipe.findMany({
      where: {
        id: { in: dto.recipeIds },
        tenantId,
      },
      include: {
        ingredients: {
          include: { product: true },
        },
        subRecipes: {
          include: {
            subRecipe: {
              include: {
                ingredients: {
                  include: { product: true },
                },
              },
            },
          },
        },
        translations: true,
      },
    });

    if (recipes.length === 0) {
      throw new NotFoundException("No recipes found");
    }
    await this.applyLiveSubRecipeCosts(tenantId, recipes);

    const template = await this.prisma.technicalSheetTemplate.findFirst({
      where: { id: dto.templateId, tenantId },
    });

    if (!template) {
      throw new NotFoundException("Template not found");
    }

    if (dto.mergeIntoOne) {
      return await this.generateMergedPDF(recipes, template, dto);
    } else {
      const zipBuffers = [];
      for (const recipe of recipes) {
        const sheet = await this.generatePDF(recipe, template, dto as any);
        zipBuffers.push(sheet);
      }
      return zipBuffers[0];
    }
  }

  async getDocuments(tenantId: string, filters?: any): Promise<any[]> {
    const where: any = { tenantId };

    if (filters?.type) {
      where.type = filters.type;
    }

    if (filters?.category) {
      where.category = filters.category;
    }

    if (filters?.recipeId) {
      where.recipeId = filters.recipeId;
    }

    return await this.prisma.document.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
  }

  async getDocument(tenantId: string, documentId: string): Promise<any> {
    const document = await this.prisma.document.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!document) {
      throw new NotFoundException("Document not found");
    }

    return document;
  }

  async deleteDocument(tenantId: string, documentId: string): Promise<any> {
    const existing = await this.prisma.document.findFirst({
      where: { id: documentId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException("Document not found");
    }

    await this.prisma.document.delete({
      where: { id: documentId },
    });

    return {
      success: true,
      message: "Document deleted successfully",
    };
  }

  private async generatePDF(
    recipe: any,
    template: any,
    options: GenerateSheetDto,
  ): Promise<Buffer> {
    const doc = createPdfDocument({
      size: options.format === "LETTER" ? [612, 792] : [595.28, 841.89],
      margins: { top: 36, bottom: 36, left: 40, right: 40 },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));

    const styles = template.styles || this.getDefaultStyles();
    // Los templates seed pueden traer layout vacío ({}); sin este fallback
    // ninguna sección sería visible y el PDF saldría en blanco.
    // "Receta" (recipeCardOnly) ignora el layout del template: solo header +
    // ingredientes + elaboración, para imprimir en cocina sin costes/alérgenos.
    const layout = options.recipeCardOnly
      ? this.getRecipeCardLayout()
      : template.layout?.header
        ? template.layout
        : this.getDefaultLayout();
    const effectiveOptions = options.recipeCardOnly
      ? { ...options, includeCosts: false, includeAllergens: false }
      : options;

    if (layout.header.visible) {
      this.generateHeader(
        doc,
        recipe,
        template,
        styles,
        options.recipeCardOnly,
      );
    }

    if (layout.generalInfo.visible) {
      this.generateGeneralInfo(doc, recipe, template, styles);
    }

    if (layout.ingredients.visible) {
      this.generateIngredients(doc, recipe, template, styles, effectiveOptions);
    }

    if (layout.preparation.visible) {
      this.generatePreparation(doc, recipe, template, styles);
    }

    if (layout.nutrition.visible) {
      const nutrition = this.getRecipeNutrition(recipe);
      if (nutrition) {
        this.generateNutrition(doc, nutrition, styles);
      }
    }

    if (layout.footer.visible) {
      this.generateFooter(doc, template, styles, effectiveOptions);
    }

    doc.end();

    await new Promise((resolve) => doc.on("end", resolve));

    return Buffer.concat(chunks);
  }

  // Piso de legibilidad: el interlineado se puede apretar para compactar la
  // ficha, pero el cuerpo de texto nunca baja de 12px.
  private static readonly MIN_BODY_FONT_SIZE = 12;
  private static readonly COMPACT_LINE_GAP = 0.4;

  private bodyFontSize(styles: any): number {
    return Math.max(
      styles?.fontSize || 12,
      TechnicalSheetsService.MIN_BODY_FONT_SIZE,
    );
  }

  private generateHeader(
    doc: any,
    recipe: any,
    template: any,
    styles: any,
    recipeCardOnly?: boolean,
  ): void {
    doc.fontSize(styles.headerFontSize || 18).font(PDF_FONT.bold);
    doc.text(recipeCardOnly ? "RECETA" : "FICHA TÉCNICA", { align: "center" });
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

    doc.fontSize(20).font(PDF_FONT.bold);
    doc.text(recipe.name, { align: "center" });
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

    // La ficha completa muestra las notas como campo de Información General
    // (izquierda, con su etiqueta); solo la "Receta" de cocina, que no tiene
    // esa sección, las mantiene aquí bajo el título.
    if (recipeCardOnly && recipe.description) {
      doc.fontSize(this.bodyFontSize(styles)).font(PDF_FONT.regular);
      doc.text(recipe.description, { align: "center" });
      doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
    }
  }

  private generateGeneralInfo(
    doc: any,
    recipe: any,
    template: any,
    styles: any,
  ): void {
    doc.fontSize(16).font(PDF_FONT.bold);
    doc.text("INFORMACIÓN GENERAL");
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

    doc.fontSize(this.bodyFontSize(styles)).font(PDF_FONT.regular);

    // Código: solo si la receta tiene uno asignado; no hay valor "N/A" que mostrar.
    const info: Array<[string, string | number]> = [];
    if (recipe.code) {
      info.push([`Código:`, recipe.code]);
    }
    info.push([`Porciones:`, recipe.portions ?? 1]);
    // Rendimiento (peso total elaborado): normalmente ya viene calculado
    // (totalYieldWeight = portions × portionSize), pero se recalcula como
    // respaldo por si llega una receta con el ancla sin fijar.
    const yieldWeight =
      recipe.totalYieldWeight ??
      (recipe.portions && recipe.portionSize
        ? recipe.portions * recipe.portionSize
        : null);
    if (yieldWeight) {
      info.push([`Rendimiento:`, `${yieldWeight}g`]);
    }
    // Tiempos: solo si la receta los tiene guardados; sin dato real no se
    // inventa un valor por defecto.
    if (recipe.preparationTimeMinutes) {
      info.push([
        `Tiempo preparación:`,
        `${recipe.preparationTimeMinutes} min`,
      ]);
    }
    if (recipe.cookingTimeMinutes) {
      info.push([`Tiempo cocción:`, `${recipe.cookingTimeMinutes} min`]);
    }
    // Notas: mismo campo que "description" en el formulario de la receta.
    // Va al final porque suele ser el valor más largo y puede envolver a
    // varias líneas; el resto de campos son de una sola línea.
    if (recipe.description) {
      info.push([`Notas:`, recipe.description]);
    }

    // Lista en dos columnas alineadas: etiqueta en negrita, valor en normal.
    const labelWidth = 150;
    const left = doc.page.margins.left;
    info.forEach(([label, value]) => {
      const y = doc.y;
      doc.font(PDF_FONT.bold).text(String(label), left, y, {
        width: labelWidth,
      });
      doc.font(PDF_FONT.regular).text(String(value), left + labelWidth, y);
      doc.moveDown(0.3);
    });

    doc.x = left;
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
  }

  private generateIngredients(
    doc: any,
    recipe: any,
    template: any,
    styles: any,
    options: GenerateSheetDto,
  ): void {
    doc.fontSize(16).font(PDF_FONT.bold);
    doc.text("INGREDIENTES");
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

    doc.fontSize(this.bodyFontSize(styles)).font(PDF_FONT.regular);

    let totalCost = 0;
    let index = 0;

    recipe.ingredients.forEach((ingredient) => {
      // Mismo precio rector que el escandallo de recetas: precio de
      // referencia del artículo corregido por mermas, según unidad usada.
      const cost =
        ingredient.quantity *
        calculateProductCostPerUnit(ingredient.product, ingredient.unit);
      totalCost += cost;

      // Minúscula uniforme: el catálogo de artículos mezcla mayúsculas y
      // minúsculas según cómo se dieron de alta; en la ficha debe verse
      // homogéneo. Solo visual — el nombre real del artículo no se toca.
      const productName = ingredient.product.name.toLowerCase();
      const label = ingredient.note
        ? `${productName} (${ingredient.note})`
        : productName;
      doc.text(
        `${index + 1}. ${label} - ${ingredient.quantity} ${formatUnitSymbol(ingredient.unit || "g")}`,
        { continued: options.includeCosts },
      );

      if (options.includeCosts) {
        doc.text(` (Costo: ${this.formatEuro(cost)})`, { align: "right" });
      }

      doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

      if (options.includeAllergens && ingredient.product.allergens) {
        const allergenIds: number[] = ingredient.product.allergens;
        const allergenNames = allergenIds.map((id) => this.getAllergenName(id));
        if (allergenNames.length > 0) {
          doc.text(`   Alérgenos: ${allergenNames.join(", ")}`);
          this.drawAllergenIcons(doc, allergenIds);
          doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
        }
      }
      index += 1;
    });

    // Sub-recetas: una línea por subreceta, sin expandir sus ingredientes —
    // las cantidades de la subreceta son las de su rendimiento total, no las
    // de la porción usada aquí, y escalarlas solo es posible cuando hay peso.
    // Sus alérgenos (manuales ∪ los de sus productos) sí se declaran, igual
    // que en el detalle de la receta.
    (recipe.subRecipes || []).forEach((sub: any) => {
      const subData = sub.subRecipe;
      if (!subData) {
        return;
      }
      const cost = calculateSubRecipeCost(sub.quantity, sub.unit, subData);
      totalCost += cost;

      const label = `${subData.name.toLowerCase()} (subreceta${sub.note ? `: ${sub.note}` : ""})`;
      doc.text(
        `${index + 1}. ${label} - ${sub.quantity} ${formatUnitSymbol(sub.unit || "g")}`,
        { continued: options.includeCosts },
      );

      if (options.includeCosts) {
        doc.text(` (Costo: ${this.formatEuro(cost)})`, { align: "right" });
      }

      doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

      if (options.includeAllergens) {
        const allergenIds = Array.from(
          new Set<number>([
            ...((subData.allergens || []) as number[]),
            ...((subData.ingredients || []).flatMap((ing: any) =>
              ing.product?.allergens ? ing.product.allergens : [],
            ) as number[]),
          ]),
        );
        if (allergenIds.length > 0) {
          const allergenNames = allergenIds.map((id) =>
            this.getAllergenName(id),
          );
          doc.text(`   Alérgenos: ${allergenNames.join(", ")}`);
          this.drawAllergenIcons(doc, allergenIds);
          doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
        }
      }
      index += 1;
    });

    if (options.includeCosts) {
      doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
      doc.font(PDF_FONT.bold);
      doc.text(`Costo Total: ${this.formatEuro(totalCost)}`);
      doc.font(PDF_FONT.regular);
    }

    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
  }

  private generatePreparation(
    doc: any,
    recipe: any,
    template: any,
    styles: any,
  ): void {
    doc.fontSize(16).font(PDF_FONT.bold);
    doc.text("ELABORACIÓN");
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

    doc.fontSize(this.bodyFontSize(styles)).font(PDF_FONT.regular);

    const steps = this.parsePreparationSteps(recipe.elaboration);
    steps.forEach((step, index) => {
      doc.text(`${index + 1}. ${step.text}`);
      doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
      if (step.equipment) {
        doc.text(`   Utensilios: ${step.equipment}`);
        doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
      }
      if (step.time) {
        doc.text(`   Tiempo: ${step.time}`);
        doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
      }
      if (step.temperature) {
        doc.text(`   Temperatura: ${step.temperature}`);
        doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
      }
    });

    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
  }

  // Nutrición real o estimada a partir de los ingredientes; null si no hay
  // ningún dato (todo a 0), para que la sección no se dibuje sin contenido.
  private getRecipeNutrition(recipe: any): {
    calories: number;
    proteins: number;
    carbs: number;
    fats: number;
    fiber: number;
  } | null {
    const nutrition =
      recipe.nutrition || this.calculateEstimatedNutrition(recipe);
    const hasData = Object.values(nutrition).some((value) => Number(value) > 0);
    return hasData ? nutrition : null;
  }

  private generateNutrition(
    doc: any,
    nutrition: {
      calories: number;
      proteins: number;
      carbs: number;
      fats: number;
      fiber: number;
    },
    styles: any,
  ): void {
    doc.fontSize(16).font(PDF_FONT.bold);
    doc.text("INFORMACIÓN NUTRICIONAL (Estimada)");
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);

    doc.fontSize(this.bodyFontSize(styles)).font(PDF_FONT.regular);

    const info = [
      [`Energía:`, `${nutrition.calories || 0} kcal`],
      [`Proteínas:`, `${nutrition.proteins || 0}g`],
      [`Carbohidratos:`, `${nutrition.carbs || 0}g`],
      [`Grasas:`, `${nutrition.fats || 0}g`],
      [`Fibra:`, `${nutrition.fiber || 0}g`],
    ];

    // Mismo formato de lista compacta que Información General
    const labelWidth = 150;
    const left = doc.page.margins.left;
    info.forEach(([label, value]) => {
      const y = doc.y;
      doc.font(PDF_FONT.bold).text(String(label), left, y, {
        width: labelWidth,
      });
      doc.font(PDF_FONT.regular).text(String(value), left + labelWidth, y);
      doc.moveDown(0.3);
    });

    doc.x = left;
    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
  }

  private generateFooter(
    doc: any,
    template: any,
    styles: any,
    options: GenerateSheetDto,
  ): void {
    doc
      .fontSize(TechnicalSheetsService.MIN_BODY_FONT_SIZE)
      .font(PDF_FONT.regular);

    if (options.branding?.companyName) {
      doc.text(options.branding.companyName, { align: "center" });
    }

    if (options.branding?.address) {
      doc.text(options.branding.address, { align: "center" });
    }

    if (options.branding?.contact) {
      doc.text(options.branding.contact, { align: "center" });
    }

    doc.moveDown(TechnicalSheetsService.COMPACT_LINE_GAP);
    doc.text(`Generado: ${new Date().toLocaleDateString("es-ES")}`, {
      align: "center",
    });

    if (options.watermark) {
      doc.fontSize(60).opacity(0.1);
      doc.text(options.watermark, 50, 400, { angle: -45 });
    }
  }

  private async generateMergedPDF(
    recipes: any[],
    template: any,
    options: GenerateBatchDto,
  ): Promise<Buffer> {
    // Simplified implementation - return first sheet only
    for (const recipe of recipes) {
      return await this.generatePDF(recipe, template, options as any);
    }
    return Buffer.from([]);
  }

  // Primer template activo del tenant; si no existe ninguno, crea el
  // estándar con las secciones por defecto para no obligar al frontend
  // a gestionar plantillas antes de poder generar una ficha.
  private async getOrCreateDefaultTemplate(
    tenantId: string,
    userId: string,
  ): Promise<any> {
    const existing = await this.prisma.technicalSheetTemplate.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (existing) {
      return existing;
    }

    return this.prisma.technicalSheetTemplate.create({
      data: {
        tenantId,
        name: "Ficha técnica estándar",
        type: "STANDARD",
        layout: this.getDefaultLayout(),
        fields: this.getDefaultFields(),
        styles: this.getDefaultStyles() as any,
        createdBy: userId,
      } as any,
    });
  }

  private getDefaultLayout() {
    return {
      header: { visible: true, order: 1 },
      generalInfo: { visible: true, order: 2 },
      ingredients: { visible: true, order: 3 },
      preparation: { visible: true, order: 4 },
      nutrition: { visible: true, order: 5 },
      footer: { visible: true, order: 6 },
    };
  }

  // "Receta": solo nombre+descripción, ingredientes y elaboración (con
  // utensilios/tiempo/temperatura) — sin código/porciones/rendimiento,
  // costes, alérgenos ni nutrición.
  private getRecipeCardLayout() {
    return {
      header: { visible: true, order: 1 },
      generalInfo: { visible: false, order: 2 },
      ingredients: { visible: true, order: 3 },
      preparation: { visible: true, order: 4 },
      nutrition: { visible: false, order: 5 },
      footer: { visible: true, order: 6 },
    };
  }

  private getDefaultFields() {
    return [
      { id: "name", name: "Nombre", type: "TEXT", required: true },
      { id: "code", name: "Código", type: "TEXT", required: false },
      { id: "yield", name: "Porciones", type: "TEXT", required: false },
      { id: "ingredients", name: "Ingredientes", type: "LIST", required: true },
      { id: "preparation", name: "Elaboración", type: "LIST", required: true },
    ];
  }

  private getDefaultStyles() {
    return {
      primaryColor: "#1f2937",
      secondaryColor: "#6b7280",
      fontFamily: PDF_FONT.regular,
      fontSize: 12,
      headerFontSize: 18,
      lineWidth: 1,
    };
  }

  // Recipe.elaboration es JSON {"steps":[{description,equipment,time,temperature}]}
  // (ElaborationStepEditor). Se tolera texto plano legacy separado por saltos de línea.
  private parsePreparationSteps(elaboration: string): Array<{
    text: string;
    time?: string;
    temperature?: string;
    equipment?: string;
  }> {
    if (!elaboration) {
      return [{ text: "No hay pasos de elaboración especificados" }];
    }

    try {
      const parsed = JSON.parse(elaboration);
      if (Array.isArray(parsed?.steps)) {
        const steps = parsed.steps
          .filter((s: any) => s?.description)
          .map((s: any) => ({
            text: String(s.description),
            time: s.time ? String(s.time) : undefined,
            temperature: s.temperature ? String(s.temperature) : undefined,
            equipment: s.equipment ? String(s.equipment) : undefined,
          }));
        if (steps.length > 0) {
          return steps;
        }
        return [{ text: "No hay pasos de elaboración especificados" }];
      }
    } catch {
      // No es JSON: texto plano legacy
    }

    const steps = elaboration.split("\n").filter((step) => step.trim());
    if (steps.length === 0) {
      return [{ text: "No hay pasos de elaboración especificados" }];
    }
    return steps.map((step) => ({ text: step }));
  }

  private calculateEstimatedNutrition(recipe: any): any {
    let calories = 0;
    let proteins = 0;
    let carbs = 0;
    let fats = 0;
    let fiber = 0;

    recipe.ingredients.forEach((ingredient) => {
      const quantityInGrams = ingredient.quantity || 0;
      const factor = quantityInGrams / 100;

      calories += (ingredient.product.calories || 0) * factor;
      proteins += (ingredient.product.proteins || 0) * factor;
      carbs += (ingredient.product.carbs || 0) * factor;
      fats += (ingredient.product.fats || 0) * factor;
      fiber += (ingredient.product.fiber || 0) * factor;
    });

    return {
      calories: Math.round(calories),
      proteins: Math.round(proteins * 10) / 10,
      carbs: Math.round(carbs * 10) / 10,
      fats: Math.round(fats * 10) / 10,
      fiber: Math.round(fiber * 10) / 10,
    };
  }

  // Pictogramas oficiales UE-1169 en PNG (pdfkit no soporta webp). Las claves
  // son los ids del catálogo BD, igual que en getAllergenName: el orden NO es
  // el canónico UE (10=Sésamo, 11=Sulfitos, 14=Frutos de Cáscara).
  private static readonly ALLERGEN_ICON_FILES: Record<number, string> = {
    1: "gluten-derivados.png",
    2: "crustaceos.png",
    3: "huevos.png",
    4: "pescados.png",
    5: "cacahuetes.png",
    6: "soja.png",
    7: "lacteos.png",
    8: "apio.png",
    9: "mostaza.png",
    10: "granos-sesamo.png",
    11: "dioxido-azufre-sulfitos.png",
    12: "altramuces.png",
    13: "moluscos.png",
    14: "cascaras-frutos-secos.png",
  };

  private getAllergenIconPath(allergenId: number): string | null {
    const file = TechnicalSheetsService.ALLERGEN_ICON_FILES[allergenId];
    if (!file) {
      return null;
    }
    // __dirname funciona en dev (src) y en producción porque nest-cli.json
    // copia assets/ a dist con la misma estructura de módulos.
    const iconPath = path.join(__dirname, "assets", "allergens", file);
    return fs.existsSync(iconPath) ? iconPath : null;
  }

  // Fila de pictogramas bajo la línea de texto de alérgenos. Los nombres en
  // texto se mantienen siempre: UE-1169 exige declaración escrita y el
  // pictograma solo es refuerzo visual.
  private drawAllergenIcons(doc: any, allergenIds: number[]): void {
    // ~8 mm impresos, tamaño habitual de pictograma en cartas de alérgenos
    const size = 22;
    const gap = 6;
    const iconPaths = allergenIds
      .map((id) => this.getAllergenIconPath(id))
      .filter((p): p is string => p !== null);
    if (iconPaths.length === 0) {
      return;
    }

    if (doc.y + size > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
    const y = doc.y;
    let x = doc.page.margins.left + 15;
    for (const iconPath of iconPaths) {
      doc.image(iconPath, x, y, { width: size, height: size });
      x += size + gap;
    }
    doc.x = doc.page.margins.left;
    doc.y = y + size + 4;
  }

  private getAllergenName(allergenId: number): string {
    return euAllergenName(allergenId);
  }

  // Formato monetario español: coma decimal y símbolo detrás ("12,34 €")
  private formatEuro(value: number): string {
    return `${value.toFixed(2).replace(".", ",")} €`;
  }

  private generateDocumentId(): string {
    return `DOC-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}
