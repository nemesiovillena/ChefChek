import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  CreatePortionCounterDto,
  LinkPortionDishDto,
  UpdatePortionCounterDto,
} from "../dto/portion-counter.dto";
import { roundPortions, thresholdState } from "../util/portion-fifo.util";
import {
  PortionLedgerService,
  activeLabelWhere,
} from "./portion-ledger.service";
import {
  counterLoadSource,
  PortionSettingsService,
} from "./portion-settings.service";

/** Faltantes (vendido sin etiquetar) que se muestran para revisar. */
const SHORTFALL_WINDOW_MS = 7 * 86_400_000;
const HISTORY_LIMIT = 100;

/**
 * Alta y consulta de contadores de raciones. Las variaciones de raciones van
 * siempre por PortionLedgerService.
 */
@Injectable()
export class PortionCounterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: PortionLedgerService,
    private readonly settings: PortionSettingsService,
  ) {}

  /** Pantalla «Raciones»: contadores con su disponible y lo que hay que revisar. */
  async overview(tenantId: string) {
    const counters = await this.prisma.portionCounter.findMany({
      where: { tenantId },
      include: { dishes: { orderBy: { createdAt: "asc" } } },
      orderBy: { name: "asc" },
    });
    const ids = counters.map((c) => c.id);
    const settings = await this.settings.get(tenantId);

    const [
      labelSums,
      expiredLabels,
      shortfalls,
      lastSale,
      dishNames,
      recentLabels,
      warehouses,
    ] = await Promise.all([
      this.prisma.foodLabel.groupBy({
        by: ["portionCounterId"],
        where: {
          portionCounterId: { in: ids },
          voidedAt: null,
          retiredAt: null,
        },
        _sum: { portionsRemaining: true },
        _count: { _all: true },
      }),
      this.expiredLabelsWithPortions(tenantId),
      this.prisma.portionMovement.findMany({
        where: {
          tenantId,
          shortfall: true,
          createdAt: { gte: new Date(Date.now() - SHORTFALL_WINDOW_MS) },
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          counterId: true,
          quantity: true,
          createdAt: true,
        },
      }),
      this.prisma.cuinerSaleLine.findFirst({
        where: { tenantId, status: { not: "HISTORICO" } },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
      this.dishNames(
        tenantId,
        counters.flatMap((c) => c.dishes),
      ),
      this.prisma.foodLabel.findMany({
        where: {
          portionCounterId: { in: ids },
          voidedAt: null,
          retiredAt: null,
          createdAt: {
            gte: new Date(Date.now() - settings.doubleLoadHours * 3_600_000),
          },
        },
        orderBy: { createdAt: "desc" },
        select: {
          portionCounterId: true,
          portions: true,
          createdAt: true,
        },
      }),
      this.prisma.warehouse.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
    ]);

    const sumByCounter = new Map(
      labelSums.map((s) => [
        s.portionCounterId,
        { sum: s._sum.portionsRemaining ?? 0, count: s._count._all },
      ]),
    );

    const items = counters.map((c) => {
      const labels = sumByCounter.get(c.id) ?? { sum: 0, count: 0 };
      const available = roundPortions(c.unlabeledPortions + labels.sum);
      const recent = recentLabels.filter((l) => l.portionCounterId === c.id);
      return {
        id: c.id,
        name: c.name,
        recipeId: c.recipeId,
        productId: c.productId,
        minPortions: c.minPortions,
        category: c.category,
        storageWarehouseId: c.storageWarehouseId,
        unlabeledPortions: c.unlabeledPortions,
        active: c.active,
        available,
        activeLabels: labels.count,
        // Para no sumar a mano lo que una etiqueta reciente ya ha sumado.
        recentLabelLoad: recent.length
          ? {
              quantity: roundPortions(
                recent.reduce((sum, l) => sum + (l.portions ?? 0), 0),
              ),
              at: recent[0].createdAt,
            }
          : null,
        state: c.active ? thresholdState(available, c.minPortions) : "ok",
        // Lo que marca el Contador de platos de Cuiner y si no cuadra.
        cuinerAvailable: c.cuinerAvailable,
        cuinerMismatch: c.active && c.cuinerMismatchNotifiedAt !== null,
        // TPV = se carga en Cuiner; ChefChek no deja recontar ni ajustar.
        loadSource: counterLoadSource(settings, c.dishes),
        dishes: c.dishes.map((d) => ({
          id: d.id,
          tipo: d.tipo,
          producto: d.producto,
          portionsPerSale: d.portionsPerSale,
          perPiece: d.perPiece,
          name: dishNames.get(`${d.tipo}|${d.producto}`) ?? null,
        })),
      };
    });

    const nameById = new Map(counters.map((c) => [c.id, c.name]));
    const checked = counters
      .map((c) => c.cuinerCheckedAt?.getTime() ?? 0)
      .reduce((a, b) => Math.max(a, b), 0);
    return {
      counters: items,
      // Para elegir dónde se guarda cada plato hecho sin permiso de almacén.
      warehouses,
      expiredLabels,
      shortfalls: shortfalls.map((s) => ({
        ...s,
        quantity: -s.quantity,
        counterName: nameById.get(s.counterId) ?? "—",
      })),
      salesReceivedUntil: lastSale?.createdAt ?? null,
      // Última comparación con el Contador de platos de Cuiner (enlace en vivo).
      cuinerCheckedAt: checked ? new Date(checked) : null,
    };
  }

  /** Detalle: etiquetas activas (en orden FIFO) e historial de movimientos. */
  async detail(tenantId: string, counterId: string) {
    const counter = await this.findOrThrow(tenantId, counterId);
    const [labels, movements, available] = await Promise.all([
      this.prisma.foodLabel.findMany({
        where: { ...activeLabelWhere(counterId), tenantId },
        orderBy: [{ preparedAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          lotNumber: true,
          itemName: true,
          preparedAt: true,
          useByDate: true,
          frozenUseByDate: true,
          portions: true,
          portionsRemaining: true,
          createdByName: true,
        },
      }),
      this.prisma.portionMovement.findMany({
        where: { tenantId, counterId },
        orderBy: { createdAt: "desc" },
        take: HISTORY_LIMIT,
      }),
      this.ledger.available(this.prisma, counterId),
    ]);
    return { id: counter.id, name: counter.name, available, labels, movements };
  }

  async create(tenantId: string, dto: CreatePortionCounterDto) {
    const source = await this.resolveSource(tenantId, dto);
    try {
      return await this.prisma.portionCounter.create({
        data: {
          tenantId,
          // Siempre el del artículo/receta: un trigger lo mantiene al día si se renombra.
          name: source.name,
          recipeId: source.recipeId,
          productId: source.productId,
          minPortions: dto.minPortions ?? 0,
          // Propuesta editable en la ficha: la del artículo; las recetas, «Platos».
          category: source.category,
        },
      });
    } catch (err) {
      throw this.duplicateSourceError(err, source.name);
    }
  }

  async update(
    tenantId: string,
    counterId: string,
    dto: UpdatePortionCounterDto,
  ) {
    const counter = await this.findOrThrow(tenantId, counterId);
    // Cambiar receta/artículo: el contador sigue siendo el mismo (historial,
    // platos de Cuiner, mínimo y categoría); solo cambia qué etiquetas suman.
    // Las etiquetas ya emitidas siguen en él con sus raciones.
    const source =
      dto.recipeId !== undefined || dto.productId !== undefined
        ? await this.resolveSource(tenantId, dto)
        : null;
    const recipeId = source ? source.recipeId : counter.recipeId;
    if (dto.storageWarehouseId) {
      if (!recipeId) {
        throw new BadRequestException(
          "El sitio de un artículo se elige en Almacenes → Dónde se guarda.",
        );
      }
      await this.assertWarehouse(tenantId, dto.storageWarehouseId);
    }
    let updated;
    try {
      updated = await this.prisma.portionCounter.update({
        where: { id: counterId },
        data: {
          ...(dto.minPortions !== undefined
            ? { minPortions: dto.minPortions }
            : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
          ...(dto.category !== undefined
            ? { category: dto.category.trim() || null }
            : {}),
          ...(dto.storageWarehouseId !== undefined
            ? { storageWarehouseId: dto.storageWarehouseId || null }
            : {}),
          ...(source
            ? {
                name: source.name,
                recipeId: source.recipeId,
                productId: source.productId,
                // El sitio era el del plato hecho: un artículo tiene el suyo.
                ...(source.recipeId ? {} : { storageWarehouseId: null }),
              }
            : {}),
        },
      });
    } catch (err) {
      throw this.duplicateSourceError(err, source?.name ?? "");
    }
    // Cambiar el mínimo puede hacer cruzar el umbral.
    await this.ledger.refreshAlerts(tenantId, [counterId]);
    return updated;
  }

  private async assertWarehouse(tenantId: string, id: string) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id, tenantId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (!warehouse) {
      throw new NotFoundException("El almacén no existe o no está activo");
    }
  }

  /** Receta o artículo (exactamente uno) del tenant al que se une un contador. */
  private async resolveSource(
    tenantId: string,
    dto: { recipeId?: string; productId?: string },
  ) {
    if (Boolean(dto.recipeId) === Boolean(dto.productId)) {
      throw new BadRequestException(
        "Elige una receta o un artículo (uno de los dos).",
      );
    }
    if (dto.recipeId) {
      const recipe = await this.prisma.recipe.findFirst({
        where: { id: dto.recipeId, tenantId },
        select: { name: true },
      });
      if (!recipe) {
        throw new NotFoundException("Receta no encontrada");
      }
      return {
        name: recipe.name,
        recipeId: dto.recipeId,
        productId: null,
        category: "Platos",
      };
    }
    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId },
      select: { name: true, category: { select: { name: true } } },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    return {
      name: product.name,
      recipeId: null,
      productId: dto.productId!,
      category: product.category?.name ?? null,
    };
  }

  /** Solo puede haber un contador por receta y por artículo. */
  private duplicateSourceError(err: unknown, name: string) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return new ConflictException(`«${name}» ya tiene contador.`);
    }
    return err;
  }

  /**
   * Borra un contador mal creado. Sus movimientos y platos enlazados se van con
   * él (cascade); las etiquetas no se tocan, solo dejan de sumar a este
   * contador. Para quitarlo de la vista sin perder nada está «Desactivar».
   */
  async remove(tenantId: string, counterId: string) {
    await this.findOrThrow(tenantId, counterId);
    await this.prisma.$transaction([
      // food_labels.portionCounterId no tiene FK: hay que soltarlas a mano.
      this.prisma.foodLabel.updateMany({
        where: { tenantId, portionCounterId: counterId },
        data: {
          portionCounterId: null,
          portionsRemaining: null,
          portionsExpiryAckAt: null,
        },
      }),
      this.prisma.portionCounter.delete({ where: { id: counterId } }),
    ]);
    return { removed: true };
  }

  async linkDish(tenantId: string, counterId: string, dto: LinkPortionDishDto) {
    await this.findOrThrow(tenantId, counterId);
    const existing = await this.prisma.portionCounterDish.findUnique({
      where: {
        tenantId_tipo_producto: {
          tenantId,
          tipo: dto.tipo,
          producto: dto.producto,
        },
      },
      include: { counter: { select: { name: true } } },
    });
    if (existing) {
      throw new ConflictException(
        `Ese plato ya gasta raciones de «${existing.counter.name}».`,
      );
    }
    const hadPlato = await this.prisma.portionCounterDish.count({
      where: { tenantId, counterId, tipo: "P" },
    });
    const dish = await this.prisma.portionCounterDish.create({
      data: {
        tenantId,
        counterId,
        tipo: dto.tipo,
        producto: dto.producto,
        portionsPerSale: dto.portionsPerSale ?? 1,
        perPiece: dto.perPiece ?? false,
      },
    });
    if (dto.tipo === "P" && !hadPlato) {
      // Primer plato enlazado: en la próxima pasada ChefChek toma lo que ya
      // marque el Contador de platos de Cuiner (ver PortionCuinerSyncService).
      await this.prisma.portionCounter.update({
        where: { id: counterId },
        data: {
          cuinerCheckedAt: null,
          cuinerAvailable: null,
          cuinerMismatchNotifiedAt: null,
        },
      });
    }
    return dish;
  }

  async unlinkDish(tenantId: string, counterId: string, dishId: string) {
    const { count } = await this.prisma.portionCounterDish.deleteMany({
      where: { id: dishId, counterId, tenantId },
    });
    if (!count) {
      throw new NotFoundException("Plato no enlazado");
    }
    return { removed: true };
  }

  /** «Siguen disponibles»: oculta el aviso de caducidad de esa etiqueta. */
  async acknowledgeExpired(tenantId: string, labelId: string) {
    const { count } = await this.prisma.foodLabel.updateMany({
      where: { id: labelId, tenantId, portionCounterId: { not: null } },
      data: { portionsExpiryAckAt: new Date() },
    });
    if (!count) {
      throw new NotFoundException("Etiqueta no encontrada");
    }
    return { acknowledged: true };
  }

  /** Platos de Cuiner para el buscador (platos y menús, no modificadores). */
  searchCuinerDishes(tenantId: string, q: string) {
    const term = q.trim();
    return this.prisma.cuinerDish.findMany({
      where: {
        tenantId,
        tipo: { in: ["P", "M"] },
        ...(term
          ? {
              OR: [
                { nombre: { contains: term, mode: "insensitive" } },
                { producto: { startsWith: term } },
              ],
            }
          : {}),
      },
      orderBy: { nombre: "asc" },
      take: 30,
      select: { tipo: true, producto: true, nombre: true, familia: true },
    });
  }

  private async findOrThrow(tenantId: string, counterId: string) {
    const counter = await this.prisma.portionCounter.findFirst({
      where: { id: counterId, tenantId },
    });
    if (!counter) {
      throw new NotFoundException("Contador no encontrado");
    }
    return counter;
  }

  /**
   * Etiquetas caducadas que aún tienen raciones y nadie ha confirmado. La
   * caducidad no descuenta: solo pregunta «¿siguen disponibles?».
   */
  private async expiredLabelsWithPortions(tenantId: string) {
    const now = new Date();
    const labels = await this.prisma.foodLabel.findMany({
      where: {
        tenantId,
        portionCounterId: { not: null },
        portionsRemaining: { gt: 0 },
        voidedAt: null,
        retiredAt: null,
        portionsExpiryAckAt: null,
        OR: [
          { frozenUseByDate: { lt: now } },
          { frozenUseByDate: null, useByDate: { lt: now } },
        ],
      },
      orderBy: { useByDate: "asc" },
      select: {
        id: true,
        itemName: true,
        lotNumber: true,
        useByDate: true,
        frozenUseByDate: true,
        portionsRemaining: true,
        portionCounterId: true,
      },
    });
    return labels;
  }

  private async dishNames(
    tenantId: string,
    dishes: { tipo: string; producto: string }[],
  ) {
    if (!dishes.length) {
      return new Map<string, string>();
    }
    const rows = await this.prisma.cuinerDish.findMany({
      where: {
        tenantId,
        OR: dishes.map((d) => ({ tipo: d.tipo, producto: d.producto })),
      },
      select: { tipo: true, producto: true, nombre: true },
    });
    return new Map(rows.map((r) => [`${r.tipo}|${r.producto}`, r.nombre]));
  }
}
