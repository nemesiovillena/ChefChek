import { Injectable, Logger } from "@nestjs/common";

/**
 * Avisa a la app pública (`sites/`) de que los datos de un restaurante han
 * cambiado, para que regenere sus páginas. Si no está configurada o falla,
 * solo se registra: la web se actualiza igualmente al caducar su caché.
 */
@Injectable()
export class SitesRevalidationService {
  private readonly logger = new Logger(SitesRevalidationService.name);

  async revalidateTenant(tenantSlug: string): Promise<void> {
    const url = process.env.SITES_REVALIDATE_URL;
    const secret = process.env.SITES_REVALIDATE_SECRET;
    if (!url || !secret) {
      return;
    }
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-revalidate-secret": secret,
        },
        body: JSON.stringify({ tenant: tenantSlug }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        this.logger.warn(
          `Revalidación de ${tenantSlug}: HTTP ${response.status}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Revalidación de ${tenantSlug} fallida: ${(error as Error).message}`,
      );
    }
  }
}
