/**
 * Comprobación de la Zebra justo antes de imprimir.
 *
 * En cocina la impresora se enciende cuando hace falta una etiqueta, con el PC
 * y ChefChek ya en marcha. Un vigilante del PC reinicia Browser Print al
 * detectar la Zebra, y durante ~30 s no contesta. Si se imprime en ese rato, o
 * con la impresora sin papel o con la medida de etiqueta perdida, la etiqueta
 * no sale y nadie sabe por qué. Aquí se espera a que esté lista y, si tiene un
 * problema que solo arregla una persona, se explica qué hacer sin mandar nada.
 *
 * No se calibra: cada etiqueta va en modo continuo con su medida (ver
 * food-label-zpl.service.ts en el backend), porque la Zebra de cocina no
 * detecta bien ni la marca ni el hueco de los rollos y sacaba etiquetas en
 * blanco. Cambiar de rollo solo pide elegir el formato en Ajustes.
 */
import {
  readZebraStatus,
  type ZebraDevice,
  type ZebraHostStatus,
} from './zebra-browser-print';
import { PrintTrace, traceErrorMessage } from './zebra-print-trace';

/** Margen para que Browser Print termine de reiniciarse tras encender la Zebra. */
const READY_TIMEOUT_MS = 45_000;
const RETRY_MS = 2_000;
/**
 * Tras un fallo de conexión USB caducada, reintentar enseguida puede tumbar
 * Browser Print: se deja tiempo a que el vigilante lo reinicie.
 */
const STALE_RETRY_MS = 6_000;
const STALE_USB_PATTERN = /error writing to port|connection closed|perdió la conexión/i;

/** Problema de la impresora que no se arregla esperando: hay que tocarla. */
export class ZebraPrinterProblemError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZebraPrinterProblemError';
  }
}

/** Largo (en puntos) que pide el ZPL de la etiqueta (`^LL`), o null si no lo lleva. */
export function zplLabelLengthDots(zpl: string): number | null {
  const match = /\^LL(\d+)/.exec(zpl);
  return match ? parseInt(match[1], 10) : null;
}

/** Qué le pasa a la impresora, en palabras de cocina; null si puede imprimir. */
export function printerProblem(status: ZebraHostStatus): string | null {
  if (status.headOpen) {
    return 'La tapa de la impresora está abierta: ciérrala hasta oír el clic y vuelve a imprimir.';
  }
  if (status.paperOut) {
    return 'La impresora no detecta etiquetas (luz roja): abre la tapa, coloca bien el rollo, ciérrala hasta el clic, pulsa una vez el botón de avance y vuelve a imprimir.';
  }
  if (status.paused) {
    return 'La impresora está en pausa (luz verde parpadeando): pulsa una vez el botón de avance y vuelve a imprimir.';
  }
  return null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isStaleUsbError = (e: unknown) => e instanceof Error && STALE_USB_PATTERN.test(e.message);

/**
 * Devuelve la impresora cuando está lista para imprimir. Mientras Browser Print
 * no conteste o la Zebra no aparezca, reintenta (avisando una vez con
 * `onWaiting`) hasta ~45 s; si la impresora contesta con un problema, lo lanza
 * enseguida como `ZebraPrinterProblemError`.
 */
export async function waitForReadyZebra(
  resolveDevice: () => Promise<ZebraDevice>,
  opts: { onWaiting?: () => void; trace?: PrintTrace },
): Promise<ZebraDevice> {
  const trace = opts.trace;
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let notified = false;
  for (;;) {
    let lastError: unknown;
    try {
      const device = await resolveDevice();
      if (trace) trace.deviceUid = device.uid;
      trace?.add('device', { uid: device.uid, connection: device.connection });
      let status: ZebraHostStatus;
      try {
        status = await readZebraStatus(device);
        trace?.add('status', { ...status });
      } catch (e) {
        trace?.add('status-error', { message: traceErrorMessage(e) });
        // Conexión USB caducada: se espera a que el vigilante reinicie Browser
        // Print. Si solo es que no contesta a la consulta, se imprime como
        // siempre: la comprobación no debe impedir imprimir.
        if (isStaleUsbError(e)) throw e;
        return device;
      }
      const problem = printerProblem(status);
      if (problem) throw new ZebraPrinterProblemError(problem);
      return device;
    } catch (e) {
      if (e instanceof ZebraPrinterProblemError) {
        trace?.add('problem', { message: e.message });
        throw e;
      }
      lastError = e;
      trace?.add('not-ready', { message: traceErrorMessage(e) });
    }
    if (Date.now() >= deadline) {
      throw lastError instanceof Error ? lastError : new Error('La impresora no está lista.');
    }
    if (!notified) {
      notified = true;
      opts.onWaiting?.();
    }
    await sleep(isStaleUsbError(lastError) ? STALE_RETRY_MS : RETRY_MS);
  }
}

/**
 * Momentos (ms desde el envío) en que se vuelve a preguntar a la impresora.
 * Si se acaba el rollo o se descoloca al imprimir, la impresora acaba sin
 * papel o en pausa: eso se ve en estos segundos.
 */
const AFTER_PRINT_CHECKS_MS = [4_000, 9_000, 15_000];

export const BLANK_LABELS_MESSAGE =
  'La impresora se ha parado al imprimir: se ha acabado el rollo o se ha descolocado. Abre la tapa, centra el rollo ajustando las guías a su ancho, ciérrala hasta oír el clic, corta la tira justo por el hueco entre dos etiquetas, pulsa una vez el botón de avance y vuelve a imprimir.';

/**
 * Vigila la impresora unos segundos después de mandar la etiqueta. Devuelve
 * qué ha pasado si se ha parado (sin papel, en pausa o tapa abierta), o null
 * si sigue bien. No lanza nunca: si no contesta, solo lo anota.
 */
export async function checkAfterPrint(device: ZebraDevice, trace: PrintTrace): Promise<string | null> {
  let waited = 0;
  for (const at of AFTER_PRINT_CHECKS_MS) {
    await sleep(at - waited);
    waited = at;
    try {
      const status = await readZebraStatus(device);
      trace.add('after-status', { ...status });
      if (status.headOpen) return printerProblem(status);
      if (status.paperOut || status.paused) return BLANK_LABELS_MESSAGE;
    } catch (e) {
      trace.add('after-status-error', { message: traceErrorMessage(e) });
    }
  }
  return null;
}
