import { Injectable, Logger } from "@nestjs/common";

/**
 * Avisa a la app pública (`sites/`) de que la web de unos dominios ha
 * cambiado, para que regenere sus páginas. Si no está configurada o falla,
 * solo se registra: la web se actualiza igualmente al caducar su caché.
 */
@Injectable()
export class SitesRevalidationService {
  private readonly logger = new Logger(SitesRevalidationService.name);

  async revalidateHosts(hosts: string[]): Promise<void> {
    const url = process.env.SITES_REVALIDATE_URL;
    const secret = process.env.SITES_REVALIDATE_SECRET;
    if (!url || !secret || hosts.length === 0) {
      return;
    }
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-revalidate-secret": secret,
        },
        body: JSON.stringify({ hosts }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        this.logger.warn(
          `Revalidación de ${hosts.join(", ")}: HTTP ${response.status}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Revalidación de ${hosts.join(", ")} fallida: ${(error as Error).message}`,
      );
    }
  }
}
