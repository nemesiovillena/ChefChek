import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../common/services/prisma.service";
import { CuinerStockService } from "./cuiner-stock.service";

/** Tope de tandas por pasada: 100.000 líneas de venta. */
const MAX_BATCHES = 20;

/**
 * Descuenta del stock las ventas de Cuiner sin que nadie pulse «Aplicar
 * ventas», en los locales que lo tienen activado: después de cada servicio.
 * Un fallo en un local no para a los demás; sus ventas siguen pendientes y se
 * reintentan en la siguiente pasada.
 */
@Injectable()
export class CuinerSalesSchedulerService {
  private readonly logger = new Logger(CuinerSalesSchedulerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: CuinerStockService,
  ) {}

  @Cron("30 5,18 * * *", { timeZone: "Europe/Madrid" })
  async applyPendingSales(): Promise<void> {
    const configs = await this.prisma.cuinerConfig.findMany({
      where: { autoApplySales: true },
      select: { tenantId: true },
    });
    for (const { tenantId } of configs) {
      try {
        // Los platos enlazados desde la última vez también descuentan.
        await this.stock.requeueUnmapped(tenantId);
        for (let batch = 0; batch < MAX_BATCHES; batch++) {
          const { applied, unmapped, ignored } =
            await this.stock.apply(tenantId);
          if (applied + unmapped + ignored === 0) {
            break;
          }
        }
      } catch (error) {
        this.logger.warn(
          `Ventas sin descontar en el tenant ${tenantId}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }
}
