import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { LotNumberService } from "./lot-number.service";
import {
  ConservationInput,
  ResolvedConservation,
  computeUseByDate,
  isSameMadridDay,
  resolveConservation,
} from "../util/shelf-life.util";
import {
  RetiredDisposition,
  StorageCondition,
} from "../constants/storage-condition.constant";
import { deriveLotPrefix } from "../util/lot-prefix.util";
import { CreateFoodLabelDto } from "../dto/create-food-label.dto";
import { UpdateFoodLabelDto } from "../dto/update-food-label.dto";
import { FreezeFoodLabelDto } from "../dto/freeze-food-label.dto";
import { ListFoodLabelsDto } from "../dto/list-food-labels.dto";
import { EtiquetadoConfigService } from "./etiquetado-config.service";
import { PortionLedgerService } from "../../raciones/services/portion-ledger.service";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MS_PER_DAY = 86_400_000;

export type ExpiryStatus = "ok" | "expiring_soon" | "expired";

interface SessionUser {
  id: string;
  name?: string | null;
  /** Cuenta del ordenador de cocina: el responsable se elige; si es personal, firma ella. */
  isSharedAccount?: boolean;
}

const FOOD_LABEL_INCLUDE = {
  ingredientLots: true,
  recipe: { select: { id: true, name: true } },
  product: { select: { id: true, name: true } },
  sourceLot: {
    select: {
      id: true,
      lotNumber: true,
      receivedAt: true,
      expiryDate: true,
      supplier: { select: { name: true } },
    },
  },
} satisfies Prisma.FoodLabelInclude;

@Injectable()
export class FoodLabelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lotNumberService: LotNumberService,
    private readonly etiquetadoConfig: EtiquetadoConfigService,
    private readonly portionLedger: PortionLedgerService,
  ) {}

  /**
   * `daysUntilExpiry`/`expiryStatus` son campos derivados, calculados en cada
   * lectura contra el umbral vigente del tenant (no se persisten) — así no
   * quedan desincronizados si el umbral cambia en Settings.
   */
  private computeExpiryFields(
    label: {
      useByDate: Date;
      frozenUseByDate: Date | null;
      voidedAt: Date | null;
      retiredAt: Date | null;
    },
    warningDays: number,
  ): { daysUntilExpiry: number | null; expiryStatus: ExpiryStatus | null } {
    // Anulada o retirada (ya gastada/tirada): la caducidad deja de importar.
    if (label.voidedAt || label.retiredAt) {
      return { daysUntilExpiry: null, expiryStatus: null };
    }
    const effectiveExpiry = label.frozenUseByDate ?? label.useByDate;
    const daysUntilExpiry = Math.floor(
      (effectiveExpiry.getTime() - Date.now()) / MS_PER_DAY,
    );
    const expiryStatus: ExpiryStatus =
      daysUntilExpiry < 0
        ? "expired"
        : daysUntilExpiry <= warningDays
          ? "expiring_soon"
          : "ok";
    return { daysUntilExpiry, expiryStatus };
  }

  private withExpiry<
    T extends {
      useByDate: Date;
      frozenUseByDate: Date | null;
      voidedAt: Date | null;
      retiredAt: Date | null;
    },
  >(label: T, warningDays: number) {
    return { ...label, ...this.computeExpiryFields(label, warningDays) };
  }

  async create(tenantId: string, user: SessionUser, dto: CreateFoodLabelDto) {
    const label = await this.createLabel(tenantId, user, dto);
    await this.portionLedger.recordLabelIn(
      tenantId,
      label,
      user,
      dto.portionsAlreadyCounted,
    );
    const warningDays =
      await this.etiquetadoConfig.getExpiryWarningDays(tenantId);
    return this.withExpiry(label, warningDays);
  }

  private async createLabel(
    tenantId: string,
    user: SessionUser,
    dto: CreateFoodLabelDto,
  ) {
    const preparedAt = dto.preparedAt ? new Date(dto.preparedAt) : new Date();

    const base =
      dto.labelType === "HANDLED"
        ? await this.loadProductContext(tenantId, dto.productId)
        : dto.recipeId
          ? await this.loadRecipeContext(tenantId, dto.recipeId)
          : this.freeDishContext(dto);

    const freeze = Boolean(dto.freeze);
    const frozenAt = freeze
      ? dto.frozenAt
        ? new Date(dto.frozenAt)
        : new Date()
      : null;

    const { conservation, frozenUseByDate, useByDate } = this.resolveLabelDates(
      {
        base: base.conservation,
        override: {
          storageCondition: dto.storageCondition ?? null,
          storageTempMin: dto.storageTempMin ?? null,
          storageTempMax: dto.storageTempMax ?? null,
          shelfLifeDays: dto.shelfLifeDays ?? null,
          shelfLifeFrozenDays: dto.shelfLifeFrozenDays ?? null,
        },
        preparedAt,
        freeze,
        frozenAt,
        explicitUseByDate: dto.useByDate,
      },
    );

    const sourceLot = await this.resolveSourceLot(
      tenantId,
      dto.labelType,
      dto.sourceLotId,
      base.productId,
    );
    const purchase = await this.resolvePurchaseLine(
      tenantId,
      dto.labelType,
      dto.sourcePurchaseLineId,
      base.productId,
    );

    const manufacturerExpiryDate = dto.manufacturerExpiryDate
      ? new Date(dto.manufacturerExpiryDate)
      : (sourceLot?.expiryDate ?? null);

    // HANDLED: nº de lote del proveedor (del Lot, o escrito a mano). Si no hay
    // (típico de Makro), la etiqueta se ancla en la fecha de compra.
    const supplierLotNumber =
      dto.labelType === "HANDLED"
        ? (sourceLot?.lotNumber ?? dto.lotNumber ?? "").trim()
        : "";
    const purchaseDate = supplierLotNumber
      ? null
      : (purchase?.date ?? sourceLot?.receivedAt ?? null);
    const supplierName =
      dto.labelType === "HANDLED"
        ? (sourceLot?.supplier?.name ??
          purchase?.supplierName ??
          base.supplierName ??
          null)
        : null;

    const ingredientLotRows =
      dto.labelType === "ELABORATED"
        ? await this.buildIngredientLotRows(tenantId, dto)
        : [];

    // Una cuenta personal (móvil) firma sus etiquetas con su nombre; solo la
    // compartida del ordenador de cocina elige responsable.
    const responsibleName =
      user.isSharedAccount === false
        ? user.name?.trim() || "—"
        : await this.resolveResponsibleName(tenantId, user, {
            responsibleUserId: dto.responsibleUserId,
            responsibleName: dto.responsibleName,
          });

    // Contador de raciones: si la receta/artículo lo tiene, las raciones son
    // obligatorias y la etiqueta entra con todas ellas disponibles.
    const portionCounterId = await this.portionLedger.counterForNewLabel(
      tenantId,
      {
        recipeId: dto.labelType === "ELABORATED" ? base.entityId : null,
        productId: dto.labelType === "HANDLED" ? base.entityId : null,
      },
      dto.portions,
    );

    const commonData: Omit<Prisma.FoodLabelUncheckedCreateInput, "lotNumber"> =
      {
        tenantId,
        labelType: dto.labelType,
        recipeId: dto.labelType === "ELABORATED" ? base.entityId : null,
        productId: dto.labelType === "HANDLED" ? base.entityId : null,
        itemName: base.name,
        sourceLotId: sourceLot?.id ?? null,
        supplierName,
        purchaseDate,
        productionOrderId: dto.productionOrderId ?? null,
        preparedAt,
        manufacturerExpiryDate,
        useByDate,
        frozenAt,
        frozenUseByDate,
        storageCondition: conservation.storageCondition as StorageCondition,
        storageTempMin: conservation.storageTempMin,
        storageTempMax: conservation.storageTempMax,
        shelfLifeDaysApplied: conservation.shelfLifeDays,
        quantity: dto.quantity ?? null,
        quantityUnit: dto.quantityUnit ?? null,
        portions: dto.portions ?? null,
        portionCounterId,
        portionsRemaining: portionCounterId ? (dto.portions ?? null) : null,
        allergens: base.allergens,
        notes: dto.notes ?? null,
        createdByUserId: user.id,
        createdByName: responsibleName,
        ingredientLots: ingredientLotRows.length
          ? { create: ingredientLotRows }
          : undefined,
      };

    if (dto.labelType === "HANDLED") {
      if (supplierLotNumber) {
        return this.createHandledWithSupplierLot(
          commonData,
          tenantId,
          supplierLotNumber,
        );
      }
      if (!purchaseDate) {
        throw new BadRequestException(
          "Falta el lote: elige un lote de proveedor, la compra de la que sale el artículo, o escribe el nº de lote.",
        );
      }
      return this.createHandledWithoutLot(commonData, base.name, purchaseDate);
    }

    // ELABORATED: nº de lote autogenerado con reintento ante colisión.
    for (
      let attempt = 0;
      attempt <= this.lotNumberService.maxRetries;
      attempt++
    ) {
      const lotNumber = await this.lotNumberService.generateElaboratedLot(
        tenantId,
        base.name,
        preparedAt,
        attempt,
      );
      try {
        return await this.prisma.foodLabel.create({
          data: { ...commonData, lotNumber },
          include: FOOD_LABEL_INCLUDE,
        });
      } catch (err) {
        const isDupLot =
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002";
        if (isDupLot && attempt < this.lotNumberService.maxRetries) {
          continue;
        }
        if (isDupLot) {
          break; // agotados los reintentos → ConflictException abajo
        }
        throw err;
      }
    }
    throw new ConflictException(
      "No se pudo asignar un nº de lote libre; reinténtalo.",
    );
  }

  /**
   * HANDLED con lote de proveedor. Hay proveedores que repiten el mismo nº de
   * lote en cada entrega (p.ej. Romeu), así que si ese lote ya tiene etiqueta
   * la nueva sale como `LOTE-2`, `LOTE-3`…: el sufijo indica que el lote se
   * repite y mantiene `@@unique([tenantId, lotNumber])`.
   */
  private async createHandledWithSupplierLot(
    commonData: Omit<Prisma.FoodLabelUncheckedCreateInput, "lotNumber">,
    tenantId: string,
    supplierLotNumber: string,
  ) {
    const isDupLot = (err: unknown) =>
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002";
    const createWith = (lotNumber: string) =>
      this.prisma.foodLabel.create({
        data: { ...commonData, lotNumber },
        include: FOOD_LABEL_INCLUDE,
      });

    try {
      return await createWith(supplierLotNumber);
    } catch (err) {
      if (!isDupLot(err)) {
        throw err;
      }
    }

    // Siguiente sufijo libre a partir de los ya usados (incluidas anuladas).
    const used = await this.prisma.foodLabel.findMany({
      where: { tenantId, lotNumber: { startsWith: `${supplierLotNumber}-` } },
      select: { lotNumber: true },
    });
    const maxSuffix = used.reduce((max, { lotNumber }) => {
      const tail = lotNumber.slice(supplierLotNumber.length + 1);
      return /^\d+$/.test(tail) ? Math.max(max, Number(tail)) : max;
    }, 1);

    const maxRetries = this.lotNumberService.maxRetries;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await createWith(
          `${supplierLotNumber}-${maxSuffix + 1 + attempt}`,
        );
      } catch (err) {
        if (!isDupLot(err)) {
          throw err;
        }
      }
    }
    throw new ConflictException(
      `No se pudo asignar un nº de etiqueta libre para el lote "${supplierLotNumber}"; reinténtalo.`,
    );
  }

  /**
   * HANDLED sin lote: identificador interno único `PREFIJO-C<DDMMAA>[-N]` (no
   * se imprime; la etiqueta muestra "compra <fecha>"). Reintenta ante colisión
   * con la restricción `@@unique([tenantId, lotNumber])`.
   */
  private async createHandledWithoutLot(
    commonData: Omit<Prisma.FoodLabelUncheckedCreateInput, "lotNumber">,
    productName: string,
    purchaseDate: Date,
  ) {
    const stem = `${deriveLotPrefix(productName)}-C${this.lotNumberService.formatDatePart(
      purchaseDate,
    )}`;
    const maxRetries = this.lotNumberService.maxRetries;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const lotNumber = attempt === 0 ? stem : `${stem}-${attempt + 1}`;
      try {
        return await this.prisma.foodLabel.create({
          data: { ...commonData, lotNumber },
          include: FOOD_LABEL_INCLUDE,
        });
      } catch (err) {
        const isDupLot =
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002";
        if (isDupLot && attempt < maxRetries) {
          continue;
        }
        if (isDupLot) {
          break;
        }
        throw err;
      }
    }
    throw new ConflictException(
      "No se pudo asignar un identificador de etiqueta; reinténtalo.",
    );
  }

  async list(tenantId: string, query: ListFoodLabelsDto) {
    const page = query.page ?? 1;
    const pageSize = Math.min(
      query.pageSize ?? DEFAULT_PAGE_SIZE,
      MAX_PAGE_SIZE,
    );

    const where: Prisma.FoodLabelWhereInput = {
      tenantId,
      ...(query.labelType ? { labelType: query.labelType } : {}),
      ...(query.recipeId ? { recipeId: query.recipeId } : {}),
      ...(query.productId ? { productId: query.productId } : {}),
      ...(query.lotNumber
        ? { lotNumber: { contains: query.lotNumber, mode: "insensitive" } }
        : {}),
      ...(query.from || query.to
        ? {
            preparedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(query.includeVoided ? {} : { voidedAt: null }),
      ...(query.retirement === "active" ||
      query.expiringWithinDays !== undefined
        ? { retiredAt: null }
        : query.retirement === "retired"
          ? { retiredAt: { not: null } }
          : {}),
      ...(query.expiringWithinDays !== undefined
        ? {
            OR: [
              {
                frozenUseByDate: {
                  not: null,
                  lte: new Date(
                    Date.now() + query.expiringWithinDays * MS_PER_DAY,
                  ),
                },
              },
              {
                frozenUseByDate: null,
                useByDate: {
                  lte: new Date(
                    Date.now() + query.expiringWithinDays * MS_PER_DAY,
                  ),
                },
              },
            ],
          }
        : {}),
    };

    // `useByDate` se usa tal cual para ordenar "próxima caducidad primero";
    // no distingue congeladas (frozenUseByDate). Prisma no soporta ORDER BY
    // COALESCE sin SQL crudo — aproximación aceptada conscientemente para el
    // listado paginado (las congeladas son minoría y su vida útil suele ser
    // mucho más larga). El filtro `expiringWithinDays` y el `nearest` del
    // dashboard sí usan la fecha efectiva exacta (comparan ambos candidatos).
    const sortBy = query.sortBy ?? "preparedAt";
    const dir: Prisma.SortOrder =
      query.sortOrder ?? (sortBy === "preparedAt" ? "desc" : "asc");
    const primary: Prisma.FoodLabelOrderByWithRelationInput[] =
      sortBy === "status"
        ? [
            // Ascendente: activas (sin retirar) primero; descendente, al revés.
            {
              retiredAt: { sort: dir, nulls: dir === "asc" ? "first" : "last" },
            },
            { useByDate: dir },
          ]
        : [{ [sortBy]: dir }];
    // `id` desempata para que la paginación no repita ni salte filas.
    const orderBy = [...primary, { id: "asc" as const }];

    const [data, total] = await this.prisma.$transaction([
      this.prisma.foodLabel.findMany({
        where,
        include: FOOD_LABEL_INCLUDE,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.foodLabel.count({ where }),
    ]);

    const warningDays =
      await this.etiquetadoConfig.getExpiryWarningDays(tenantId);

    return {
      data: data.map((label) => this.withExpiry(label, warningDays)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getById(tenantId: string, id: string) {
    const label = await this.prisma.foodLabel.findFirst({
      where: { id, tenantId },
      include: FOOD_LABEL_INCLUDE,
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    const warningDays =
      await this.etiquetadoConfig.getExpiryWarningDays(tenantId);
    return this.withExpiry(label, warningDays);
  }

  /** Sin tenant: el `qrToken` es la credencial. Usado por la ficha pública. */
  async getByQrToken(qrToken: string) {
    const label = await this.prisma.foodLabel.findUnique({
      where: { qrToken },
      include: FOOD_LABEL_INCLUDE,
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    return label;
  }

  async void(
    tenantId: string,
    id: string,
    reason: string | undefined,
    user?: SessionUser,
  ) {
    const label = await this.prisma.foodLabel.findFirst({
      where: { id, tenantId },
      select: { id: true, voidedAt: true },
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    if (label.voidedAt) {
      throw new ConflictException("La etiqueta ya está anulada");
    }
    const { updated, counterIds } = await this.prisma.$transaction(
      async (tx) => {
        // Primero salen las raciones, así la etiqueta devuelta ya va a 0.
        const counterIds = await this.portionLedger.releaseLabels(
          tx,
          tenantId,
          [id],
          "VOID",
          user ?? { id: "system" },
        );
        const updated = await tx.foodLabel.update({
          where: { id },
          data: { voidedAt: new Date(), voidReason: reason?.trim() || null },
          include: FOOD_LABEL_INCLUDE,
        });
        return { updated, counterIds };
      },
    );
    await this.portionLedger.refreshAlerts(tenantId, counterIds);
    return updated;
  }

  /**
   * Marca etiquetas como retiradas (producto consumido o desechado). No borra
   * nada: los campos `retired*` son el propio registro APPCC/SICTED de qué se
   * hizo con el producto, quién y cuándo. Solo afecta a etiquetas activas (ni
   * anuladas ni ya retiradas) del tenant; el resto se ignora sin error para
   * que la selección múltiple no falle por una fila obsoleta.
   */
  async retire(
    tenantId: string,
    user: SessionUser,
    ids: string[],
    disposition: RetiredDisposition,
  ) {
    const { count, counterIds } = await this.prisma.$transaction(async (tx) => {
      // Solo las que se retiran ahora: sus raciones salen del contador.
      const active = await tx.foodLabel.findMany({
        where: { tenantId, id: { in: ids }, voidedAt: null, retiredAt: null },
        select: { id: true },
      });
      const activeIds = active.map((l) => l.id);
      const { count } = await tx.foodLabel.updateMany({
        where: {
          tenantId,
          id: { in: activeIds },
          voidedAt: null,
          retiredAt: null,
        },
        data: {
          retiredAt: new Date(),
          retiredDisposition: disposition,
          retiredByUserId: user.id,
          retiredByName: user.name?.trim() || "—",
        },
      });
      const counterIds = await this.portionLedger.releaseLabels(
        tx,
        tenantId,
        activeIds,
        "RETIRE",
        user,
      );
      return { count, counterIds };
    });
    await this.portionLedger.refreshAlerts(tenantId, counterIds);
    return { retired: count };
  }

  /**
   * Deshace una retirada hecha por error, solo el mismo día. La retirada
   * deshecha queda anotada en `editLog` para que el registro no se pierda.
   */
  async unretire(tenantId: string, user: SessionUser, id: string) {
    const label = await this.prisma.foodLabel.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        retiredAt: true,
        retiredDisposition: true,
        retiredByName: true,
        editLog: true,
      },
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    if (!label.retiredAt) {
      throw new ConflictException("La etiqueta no está retirada");
    }
    if (!isSameMadridDay(label.retiredAt, new Date())) {
      throw new ConflictException(
        "Solo se puede deshacer una retirada el mismo día en que se hizo.",
      );
    }
    const priorLog = Array.isArray(label.editLog)
      ? (label.editLog as unknown[])
      : [];
    const entry = {
      at: new Date().toISOString(),
      by: user.name?.trim() || "—",
      changes: {
        retired: {
          from: {
            at: label.retiredAt.toISOString(),
            disposition: label.retiredDisposition,
            by: label.retiredByName,
          },
          to: null,
        },
      },
    };
    const { updated, counterId } = await this.prisma.$transaction(
      async (tx) => {
        const counterId = await this.portionLedger.restoreLabel(
          tx,
          tenantId,
          id,
          user,
        );
        const updated = await tx.foodLabel.update({
          where: { id },
          data: {
            retiredAt: null,
            retiredDisposition: null,
            retiredByUserId: null,
            retiredByName: null,
            editLog: [...priorLog, entry] as Prisma.InputJsonValue,
          },
          include: FOOD_LABEL_INCLUDE,
        });
        return { updated, counterId };
      },
    );
    if (counterId) {
      await this.portionLedger.refreshAlerts(tenantId, [counterId]);
    }
    const warningDays =
      await this.etiquetadoConfig.getExpiryWarningDays(tenantId);
    return this.withExpiry(updated, warningDays);
  }

  /**
   * Corrige una etiqueta el mismo día (errores de conservación, fecha,
   * cantidad…), reimpresa o no. Recalcula el consumo preferente y deja
   * traza en `editLog`. Rechaza si está anulada o no es de hoy.
   */
  async update(
    tenantId: string,
    user: SessionUser,
    id: string,
    dto: UpdateFoodLabelDto,
  ) {
    const updated = await this.updateLabel(tenantId, user, id, dto);
    const warningDays =
      await this.etiquetadoConfig.getExpiryWarningDays(tenantId);
    return this.withExpiry(updated, warningDays);
  }

  private async updateLabel(
    tenantId: string,
    user: SessionUser,
    id: string,
    dto: UpdateFoodLabelDto,
  ) {
    const label = await this.prisma.foodLabel.findFirst({
      where: { id, tenantId },
      include: FOOD_LABEL_INCLUDE,
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    this.assertEditable(label);

    const base = await this.loadBaseConservation(tenantId, label);

    const preparedAt = dto.preparedAt
      ? new Date(dto.preparedAt)
      : label.preparedAt;

    // freeze: lo que diga el dto; si no viene, se mantiene el estado actual.
    const freeze =
      dto.freeze !== undefined ? dto.freeze : label.frozenAt !== null;
    const frozenAt = freeze
      ? dto.frozenAt
        ? new Date(dto.frozenAt)
        : (label.frozenAt ?? new Date())
      : null;

    const { conservation, frozenUseByDate, useByDate } = this.resolveLabelDates(
      {
        base,
        override: {
          storageCondition:
            dto.storageCondition ??
            (label.storageCondition as StorageCondition),
          storageTempMin:
            dto.storageTempMin !== undefined
              ? dto.storageTempMin
              : label.storageTempMin,
          storageTempMax:
            dto.storageTempMax !== undefined
              ? dto.storageTempMax
              : label.storageTempMax,
          shelfLifeDays:
            dto.shelfLifeDays !== undefined
              ? dto.shelfLifeDays
              : label.shelfLifeDaysApplied,
          shelfLifeFrozenDays: dto.shelfLifeFrozenDays ?? null,
        },
        preparedAt,
        freeze,
        frozenAt,
        explicitUseByDate: dto.useByDate,
      },
    );

    const manufacturerExpiryDate =
      dto.manufacturerExpiryDate !== undefined
        ? dto.manufacturerExpiryDate
          ? new Date(dto.manufacturerExpiryDate)
          : null
        : label.manufacturerExpiryDate;

    // El responsable solo se recalcula si se manda uno de los dos campos;
    // si no, se conserva el snapshot original (no lo pisa el que corrige).
    const createdByName =
      dto.responsibleUserId || dto.responsibleName
        ? await this.resolveResponsibleName(tenantId, user, {
            responsibleUserId: dto.responsibleUserId,
            responsibleName: dto.responsibleName,
          })
        : label.createdByName;

    const next = {
      preparedAt,
      manufacturerExpiryDate,
      useByDate,
      frozenAt,
      frozenUseByDate,
      storageCondition: conservation.storageCondition as StorageCondition,
      storageTempMin: conservation.storageTempMin,
      storageTempMax: conservation.storageTempMax,
      shelfLifeDaysApplied: conservation.shelfLifeDays,
      quantity: dto.quantity !== undefined ? dto.quantity : label.quantity,
      quantityUnit:
        dto.quantityUnit !== undefined
          ? dto.quantityUnit?.trim() || null
          : label.quantityUnit,
      portions: dto.portions !== undefined ? dto.portions : label.portions,
      notes: dto.notes !== undefined ? dto.notes?.trim() || null : label.notes,
      createdByName,
    };

    const changes = this.diffLabel(label, next);
    if (!Object.keys(changes).length) {
      return label;
    }

    const priorLog = Array.isArray(label.editLog)
      ? (label.editLog as unknown[])
      : [];
    const entry = {
      at: new Date().toISOString(),
      by: user.name?.trim() || "—",
      changes,
    };

    const { updated, counterId } = await this.prisma.$transaction(
      async (tx) => {
        // Raciones corregidas: el contador se mueve por la diferencia.
        const counterId =
          "portions" in changes
            ? await this.portionLedger.onLabelPortionsEdited(
                tx,
                tenantId,
                label,
                next.portions,
                user,
              )
            : null;
        const updated = await tx.foodLabel.update({
          where: { id },
          data: {
            ...next,
            editedAt: new Date(),
            editedByUserId: user.id,
            editedByName: user.name?.trim() || "—",
            editCount: { increment: 1 },
            editLog: [...priorLog, entry] as Prisma.InputJsonValue,
          },
          include: FOOD_LABEL_INCLUDE,
        });
        return { updated, counterId };
      },
    );
    if (counterId) {
      await this.portionLedger.refreshAlerts(tenantId, [counterId]);
    }
    return updated;
  }

  /**
   * Congela una etiqueta ya emitida (p. ej. una elaboración que pasa al
   * congelador días después). A diferencia de `update`, no exige que sea del
   * mismo día: conserva el lote, pasa la conservación a congelado, recalcula
   * el consumo preferente desde la fecha de congelación y deja traza en
   * `editLog`. Rechaza si en la fecha de congelación ya había caducado.
   */
  async freeze(
    tenantId: string,
    user: SessionUser,
    id: string,
    dto: FreezeFoodLabelDto,
  ) {
    const label = await this.prisma.foodLabel.findFirst({
      where: { id, tenantId },
      include: FOOD_LABEL_INCLUDE,
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    if (label.voidedAt) {
      throw new ConflictException(
        "La etiqueta está anulada: crea una nueva en su lugar.",
      );
    }
    if (label.retiredAt) {
      throw new ConflictException(
        "La etiqueta está retirada: deshaz la retirada antes de congelarla.",
      );
    }
    if (label.frozenAt) {
      throw new ConflictException("La etiqueta ya está congelada.");
    }

    const frozenAt = dto.frozenAt ? new Date(dto.frozenAt) : new Date();
    if (frozenAt.getTime() > Date.now()) {
      throw new BadRequestException(
        "La fecha de congelación no puede ser futura.",
      );
    }
    // Se compara por día natural en Madrid, igual que se calcula la caducidad.
    const madridDay = (d: Date) => computeUseByDate(d, 0).getTime();
    if (madridDay(frozenAt) < madridDay(label.preparedAt)) {
      throw new BadRequestException(
        "La fecha de congelación no puede ser anterior a la elaboración.",
      );
    }
    if (madridDay(frozenAt) > madridDay(label.useByDate)) {
      throw new ConflictException(
        "El producto ya había caducado en la fecha de congelación: no se puede congelar. Márcalo como desechado.",
      );
    }

    const base = await this.loadBaseConservation(tenantId, label);
    const shelfLifeFrozenDays =
      dto.shelfLifeFrozenDays ?? base.shelfLifeFrozenDays ?? null;
    if (shelfLifeFrozenDays === null) {
      throw new BadRequestException(
        "Indica los días de vida útil de congelado.",
      );
    }
    const frozenUseByDate = computeUseByDate(frozenAt, shelfLifeFrozenDays);

    // Las temperaturas de refrigerado dejan de aplicar.
    const next = {
      frozenAt,
      frozenUseByDate,
      useByDate: frozenUseByDate,
      storageCondition: "FROZEN" as StorageCondition,
      storageTempMin: null,
      storageTempMax: null,
    };
    const priorLog = Array.isArray(label.editLog)
      ? (label.editLog as unknown[])
      : [];
    const entry = {
      at: new Date().toISOString(),
      by: user.name?.trim() || "—",
      changes: this.diffLabel(label, next),
    };

    const updated = await this.prisma.foodLabel.update({
      where: { id },
      data: {
        ...next,
        editedAt: new Date(),
        editedByUserId: user.id,
        editedByName: user.name?.trim() || "—",
        editCount: { increment: 1 },
        editLog: [...priorLog, entry] as Prisma.InputJsonValue,
      },
      include: FOOD_LABEL_INCLUDE,
    });
    const warningDays =
      await this.etiquetadoConfig.getExpiryWarningDays(tenantId);
    return this.withExpiry(updated, warningDays);
  }

  async markReprinted(tenantId: string, id: string) {
    const label = await this.prisma.foodLabel.findFirst({
      where: { id, tenantId },
      select: { id: true },
    });
    if (!label) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    return this.prisma.foodLabel.update({
      where: { id },
      data: { reprintCount: { increment: 1 } },
    });
  }

  /**
   * Usuarios activos del tenant para elegir "quién lo prepara" al emitir o
   * corregir una etiqueta. Sin depender del módulo Sala (Usuarios): esta
   * lista es propia de Etiquetado.
   */
  /** Personas que pueden figurar como responsable: excluye las cuentas compartidas. */
  async listResponsibleCandidates(tenantId: string) {
    return this.prisma.user.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
        isSharedAccount: false,
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }

  /**
   * Nombre del responsable real de la elaboración/manipulación: si se elige
   * de la lista de Usuarios, se resuelve su nombre actual (evita que el
   * cliente falsee el nombre de otra persona); si es texto libre ("Otro"),
   * se usa tal cual; si no se manda nada, se conserva el comportamiento
   * histórico (nombre de quien tiene la sesión abierta).
   */
  private async resolveResponsibleName(
    tenantId: string,
    user: SessionUser,
    input: { responsibleUserId?: string; responsibleName?: string },
  ): Promise<string> {
    if (input.responsibleUserId) {
      const staff = await this.prisma.user.findFirst({
        where: { id: input.responsibleUserId, tenantId },
        select: { name: true },
      });
      if (!staff) {
        throw new BadRequestException("El responsable seleccionado no existe");
      }
      return staff.name.trim();
    }
    if (input.responsibleName?.trim()) {
      return input.responsibleName.trim();
    }
    return user.name?.trim() || "—";
  }

  // ── helpers ────────────────────────────────────────────────────────────

  /**
   * Fecha de consumo preferente de la etiqueta. Si se congela, manda la
   * fecha límite de congelado (la vida útil en refrigerado no aplica); si
   * no, la vida útil normal contada desde la elaboración/manipulación.
   */
  private resolveUseByDate(input: {
    explicit: string | undefined;
    preparedAt: Date;
    shelfLifeDays: number | null;
    frozenUseByDate: Date | null;
    freeze: boolean;
  }): Date {
    if (input.explicit) {
      return new Date(input.explicit);
    }
    if (input.freeze) {
      if (input.frozenUseByDate) {
        return input.frozenUseByDate;
      }
      throw new BadRequestException(
        "Falta el consumo preferente: indica los días de vida útil de congelado.",
      );
    }
    if (input.shelfLifeDays !== null) {
      return computeUseByDate(input.preparedAt, input.shelfLifeDays);
    }
    throw new BadRequestException(
      "Falta el consumo preferente: configura los días de vida útil en la receta/artículo o indica la fecha en la etiqueta.",
    );
  }

  /**
   * Resuelve conservación efectiva + fechas de consumo (congelado y final) a
   * partir de la config base de la entidad y los overrides de la etiqueta.
   * Compartido por `create()` y `update()` para que ambos calculen igual.
   */
  private resolveLabelDates(input: {
    base: ConservationInput;
    override: ConservationInput;
    preparedAt: Date;
    freeze: boolean;
    frozenAt: Date | null;
    explicitUseByDate: string | undefined;
  }): {
    conservation: ResolvedConservation;
    frozenUseByDate: Date | null;
    useByDate: Date;
  } {
    const conservation = resolveConservation(input.base, input.override);
    if (!conservation.storageCondition) {
      throw new BadRequestException(
        "Falta la condición de conservación: configúrala en la receta/artículo o indícala en la etiqueta.",
      );
    }
    // Congelado: el consumo preferente ES la fecha límite de congelado (la
    // vida útil en refrigerado ya no aplica). Sin congelar: vida útil normal.
    const frozenUseByDate =
      input.frozenAt && conservation.shelfLifeFrozenDays !== null
        ? computeUseByDate(input.frozenAt, conservation.shelfLifeFrozenDays)
        : null;
    const useByDate = this.resolveUseByDate({
      explicit: input.explicitUseByDate,
      preparedAt: input.preparedAt,
      shelfLifeDays: conservation.shelfLifeDays,
      frozenUseByDate,
      freeze: input.freeze,
    });
    return { conservation, frozenUseByDate, useByDate };
  }

  private assertEditable(label: {
    voidedAt: Date | null;
    retiredAt: Date | null;
    createdAt: Date;
  }): void {
    if (label.voidedAt) {
      throw new ConflictException(
        "La etiqueta está anulada: crea una nueva en su lugar.",
      );
    }
    if (label.retiredAt) {
      throw new ConflictException(
        "La etiqueta está retirada: deshaz la retirada antes de corregirla.",
      );
    }
    if (!isSameMadridDay(label.createdAt, new Date())) {
      throw new ConflictException(
        "Solo se puede corregir una etiqueta el mismo día en que se creó. Anúlala y crea una nueva.",
      );
    }
  }

  /**
   * Config de conservación base para recalcular al editar: la viva de la
   * receta/artículo; si la entidad ya no existe, el snapshot de la etiqueta
   * (sin `shelfLifeFrozenDays`, que el override del dto debe aportar).
   */
  private async loadBaseConservation(
    tenantId: string,
    label: {
      labelType: string;
      recipeId: string | null;
      productId: string | null;
      storageCondition: string;
      storageTempMin: number | null;
      storageTempMax: number | null;
      shelfLifeDaysApplied: number | null;
    },
  ): Promise<ConservationInput> {
    try {
      const ctx =
        label.labelType === "ELABORATED"
          ? await this.loadRecipeContext(tenantId, label.recipeId ?? undefined)
          : await this.loadProductContext(
              tenantId,
              label.productId ?? undefined,
            );
      return ctx.conservation;
    } catch {
      return {
        storageCondition: label.storageCondition as StorageCondition | null,
        storageTempMin: label.storageTempMin,
        storageTempMax: label.storageTempMax,
        shelfLifeDays: label.shelfLifeDaysApplied,
        shelfLifeFrozenDays: null,
      };
    }
  }

  /** Campos que cambian entre el estado actual y el nuevo, como { from, to }. */
  private diffLabel(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ): Record<string, { from: unknown; to: unknown }> {
    const norm = (v: unknown): unknown =>
      v instanceof Date ? v.toISOString() : v;
    const out: Record<string, { from: unknown; to: unknown }> = {};
    for (const field of Object.keys(after)) {
      const b = norm(before[field]);
      const a = norm(after[field]);
      if (b !== a) {
        out[field] = { from: b, to: a };
      }
    }
    return out;
  }

  private async loadRecipeContext(tenantId: string, recipeId?: string) {
    if (!recipeId) {
      throw new BadRequestException(
        "Falta recipeId para una etiqueta de plato elaborado",
      );
    }
    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        allergens: true,
        shelfLifeDays: true,
        shelfLifeFrozenDays: true,
        storageCondition: true,
        storageTempMin: true,
        storageTempMax: true,
      },
    });
    if (!recipe) {
      throw new NotFoundException("Receta no encontrada");
    }
    return {
      entityId: recipe.id,
      productId: null as string | null,
      name: recipe.name,
      allergens: recipe.allergens ?? [],
      supplierName: null as string | null,
      conservation: {
        storageCondition: recipe.storageCondition as StorageCondition | null,
        storageTempMin: recipe.storageTempMin,
        storageTempMax: recipe.storageTempMax,
        shelfLifeDays: recipe.shelfLifeDays,
        shelfLifeFrozenDays: recipe.shelfLifeFrozenDays,
      },
    };
  }

  /**
   * Plato elaborado que no existe como receta (p.ej. un arroz del día): el
   * nombre y los alérgenos los declara el cocinero y la conservación sale
   * entera del formulario. Se guarda como ELABORATED con `recipeId` null.
   */
  private freeDishContext(dto: CreateFoodLabelDto) {
    const name = dto.itemName?.trim();
    if (!name) {
      throw new BadRequestException(
        "Indica la receta o escribe el nombre del plato",
      );
    }
    return {
      entityId: null as string | null,
      productId: null as string | null,
      name,
      allergens: [...new Set(dto.allergens ?? [])].sort((a, b) => a - b),
      supplierName: null as string | null,
      conservation: {
        storageCondition: null as StorageCondition | null,
        storageTempMin: null as number | null,
        storageTempMax: null as number | null,
        shelfLifeDays: null as number | null,
        shelfLifeFrozenDays: null as number | null,
      },
    };
  }

  private async loadProductContext(tenantId: string, productId?: string) {
    if (!productId) {
      throw new BadRequestException(
        "Falta productId para una etiqueta de artículo manipulado",
      );
    }
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        allergens: true,
        secondaryShelfLifeDays: true,
        shelfLifeFrozenDays: true,
        storageCondition: true,
        storageTempMin: true,
        storageTempMax: true,
        supplier: { select: { name: true } },
      },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    return {
      entityId: product.id,
      productId: product.id as string | null,
      name: product.name,
      allergens: product.allergens ?? [],
      supplierName: product.supplier?.name ?? null,
      conservation: {
        storageCondition: product.storageCondition as StorageCondition | null,
        storageTempMin: product.storageTempMin,
        storageTempMax: product.storageTempMax,
        shelfLifeDays: product.secondaryShelfLifeDays,
        shelfLifeFrozenDays: product.shelfLifeFrozenDays,
      },
    };
  }

  private async resolveSourceLot(
    tenantId: string,
    labelType: string,
    sourceLotId: string | undefined,
    productId: string | null,
  ) {
    if (labelType !== "HANDLED" || !sourceLotId) {
      return null;
    }
    const lot = await this.prisma.lot.findFirst({
      where: { id: sourceLotId, tenantId },
      select: {
        id: true,
        lotNumber: true,
        expiryDate: true,
        productId: true,
        receivedAt: true,
        supplier: { select: { name: true } },
      },
    });
    if (!lot) {
      throw new NotFoundException("Lote de proveedor no encontrado");
    }
    if (productId && lot.productId !== productId) {
      throw new BadRequestException(
        "El lote seleccionado no pertenece a ese artículo",
      );
    }
    return lot;
  }

  /**
   * HANDLED sin lote: valida la línea de compra elegida y devuelve fecha +
   * proveedor para anclar la trazabilidad de la etiqueta.
   */
  private async resolvePurchaseLine(
    tenantId: string,
    labelType: string,
    lineId: string | undefined,
    productId: string | null,
  ): Promise<{ date: Date; supplierName: string | null } | null> {
    if (labelType !== "HANDLED" || !lineId) {
      return null;
    }
    const line = await this.prisma.albaranLine.findFirst({
      where: { id: lineId, albaran: { tenantId, deletedAt: null } },
      select: {
        matchedProductId: true,
        albaran: {
          select: { date: true, supplier: { select: { name: true } } },
        },
      },
    });
    if (!line) {
      throw new NotFoundException("Compra no encontrada");
    }
    if (productId && line.matchedProductId !== productId) {
      throw new BadRequestException(
        "La compra seleccionada no es de ese artículo",
      );
    }
    return {
      date: line.albaran.date,
      supplierName: line.albaran.supplier?.name ?? null,
    };
  }

  private async buildIngredientLotRows(
    tenantId: string,
    dto: CreateFoodLabelDto,
  ): Promise<
    Prisma.FoodLabelIngredientLotUncheckedCreateWithoutFoodLabelInput[]
  > {
    const rows = dto.ingredientLots ?? [];
    if (!rows.length) {
      return [];
    }

    const lotIds = rows
      .map((r) => r.lotId)
      .filter((v): v is string => Boolean(v));
    const validLots = lotIds.length
      ? await this.prisma.lot.findMany({
          where: { id: { in: lotIds }, tenantId },
          select: { id: true, productId: true },
        })
      : [];
    const lotById = new Map(validLots.map((l) => [l.id, l]));

    return rows.map((r) => {
      if (r.lotId && !lotById.has(r.lotId)) {
        throw new BadRequestException(
          `Lote de ingrediente no encontrado: ${r.lotId}`,
        );
      }
      if (r.lotId && r.productId) {
        const lot = lotById.get(r.lotId);
        if (lot && lot.productId !== r.productId) {
          throw new BadRequestException(
            `El lote ${r.lotId} no pertenece al ingrediente indicado`,
          );
        }
      }
      return {
        productName: r.productName,
        lotNumber: r.lotNumber ?? "",
        quantityUsed: r.quantityUsed ?? null,
        unit: r.unit ?? null,
        productId: r.productId ?? null,
        lotId: r.lotId ?? null,
      };
    });
  }
}
