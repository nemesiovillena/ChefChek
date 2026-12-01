import { Injectable } from "@nestjs/common";
import * as webPush from "web-push";
import { PushMessage } from "../utils/personal-alerts.util";
import { isAllowedPushEndpoint } from "../utils/push-endpoint.util";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * SENT: el servicio push lo aceptó (no prueba que llegara al móvil).
 * GONE: el dispositivo ya no existe para el servicio push.
 * RETRY: rechazo temporal; seguro que no se entregó.
 * FAILED: rechazo definitivo.
 * UNKNOWN: sin respuesta; pudo llegar, así que no se repite.
 */
export type PushResult =
  | { status: "SENT" | "GONE" | "FAILED" | "UNKNOWN" }
  | { status: "RETRY"; retryAfterSeconds: number | null };

/** Un aviso que no se puede entregar en este tiempo ya no sirve. */
const TTL_SECONDS = 30 * 60;
const TIMEOUT_MS = 10_000;

/** Envío por web push. Sin claves VAPID queda sin configurar; el resto de la app no se ve afectado. */
@Injectable()
export class PushSenderService {
  /** Clave pública que necesita el navegador; null = sin configurar. */
  get publicKey(): string | null {
    return this.vapid()?.publicKey ?? null;
  }

  /** Interruptor de los avisos automáticos. La prueba manual no depende de él. */
  get alertsEnabled(): boolean {
    return (
      process.env.PUSH_ALERTS_ENABLED === "true" && this.publicKey !== null
    );
  }

  async send(target: PushTarget, message: PushMessage): Promise<PushResult> {
    const vapidDetails = this.vapid();
    if (!vapidDetails || !isAllowedPushEndpoint(target.endpoint)) {
      return { status: "FAILED" };
    }
    try {
      await webPush.sendNotification(
        {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        JSON.stringify(message),
        {
          vapidDetails,
          TTL: TTL_SECONDS,
          urgency: "high",
          timeout: TIMEOUT_MS,
        },
      );
      return { status: "SENT" };
    } catch (error) {
      return classifyPushError(error);
    }
  }

  private vapid() {
    const {
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_PRIVATE_KEY: privateKey,
      VAPID_SUBJECT: subject,
    } = process.env;
    return publicKey && privateKey && subject
      ? { publicKey, privateKey, subject }
      : null;
  }
}

export function classifyPushError(error: unknown): PushResult {
  const { statusCode, headers } = (error ?? {}) as {
    statusCode?: number;
    headers?: Record<string, string>;
  };
  if (statusCode === undefined) {
    return { status: "UNKNOWN" };
  }
  if (statusCode === 404 || statusCode === 410) {
    return { status: "GONE" };
  }
  if (statusCode === 429 || statusCode >= 500) {
    const seconds = Number(headers?.["retry-after"]);
    return {
      status: "RETRY",
      retryAfterSeconds:
        Number.isFinite(seconds) && seconds > 0 ? seconds : null,
    };
  }
  return { status: "FAILED" };
}
