'use client';

import { useRef, useState } from 'react';
import { Flashlight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useMountEffect } from '@/hooks/use-mount-effect';
import { createBarcodeReader } from '@/lib/barcode-reader';

type CameraStatus = 'starting' | 'scanning' | 'unavailable';

/** Cada cuánto se mira el vídeo: suficiente para leer al momento sin calentar el móvil. */
const SCAN_EVERY_MS = 250;

const fieldClass =
  'min-h-[44px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-base';

function cameraErrorText(err: unknown) {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador.';
  if (name === 'NotFoundError') return 'Este dispositivo no tiene cámara.';
  if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador no deja usar la cámara.';
  return 'No se pudo abrir la cámara.';
}

/**
 * Vídeo de la cámara trasera y lectura continua. Vive dentro del diálogo para
 * que el vídeo exista ya al montarse; al cerrar se apaga la cámara.
 */
function CameraView({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [status, setStatus] = useState<CameraStatus>('starting');
  const [problem, setProblem] = useState('');
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useMountEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stream: MediaStream | null = null;

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
        setTorchAvailable(!!caps.torch);
        const reader = await createBarcodeReader();
        if (stopped) return;
        setStatus('scanning');
        const tick = async () => {
          if (stopped) return;
          try {
            if (video.readyState >= 2) {
              const found = (await reader.detect(video)).find((r) => r.rawValue.trim());
              if (found && !stopped) {
                stopped = true;
                navigator.vibrate?.(60);
                onCode(found.rawValue.trim());
                return;
              }
            }
          } catch {
            // Un fotograma que no se puede leer no detiene la lectura.
          }
          timer = setTimeout(tick, SCAN_EVERY_MS);
        };
        tick();
      } catch (err) {
        if (stopped) return;
        setProblem(cameraErrorText(err));
        setStatus('unavailable');
      }
    };
    start();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  });

  const toggleTorch = async () => {
    const next = !torchOn;
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      setTorchAvailable(false);
    }
  };

  if (status === 'unavailable') {
    return (
      <p role="alert" className="rounded-lg border border-[var(--outline-variant)] p-3 text-sm">
        {problem}
      </p>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg bg-black">
      <video ref={videoRef} muted playsInline className="aspect-[4/3] w-full object-cover" aria-label="Cámara" />
      {/* Recuadro para centrar el código: el lector mira toda la imagen, esto solo orienta. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-[12%] top-1/2 h-1/3 -translate-y-1/2 rounded-md border-2 border-white/80" />
      {status === 'starting' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white">
          <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> Abriendo la cámara…
        </div>
      )}
      {torchAvailable && (
        <button
          type="button"
          onClick={toggleTorch}
          aria-pressed={torchOn}
          className="absolute bottom-2 right-2 flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg bg-black/60 px-3 text-sm text-white hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          <Flashlight aria-hidden className="h-4 w-4" />
          {torchOn ? 'Apagar luz' : 'Luz'}
        </button>
      )}
    </div>
  );
}

interface Props {
  title: string;
  description: string;
  onCode: (code: string) => void;
  onClose: () => void;
}

/**
 * Leer el código de barras del envase con la cámara del móvil. Si la cámara
 * no está disponible o el código no se lee (poca luz, etiqueta arrugada), se
 * puede escribir a mano.
 */
export function BarcodeScannerDialog({ title, description, onCode, onClose }: Props) {
  const [manual, setManual] = useState('');
  const manualCode = manual.trim();

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      {/* Al abrir con el dedo no se enfoca el campo: sacaría el teclado encima de la cámara. */}
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" initialFocus={(type) => type !== 'touch'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <CameraView onCode={onCode} />
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode) onCode(manualCode);
            }}
          >
            <label className="block text-sm font-medium" htmlFor="barcode-manual">
              O escribe el número que hay debajo de las barras
            </label>
            <div className="flex gap-2">
              <input
                id="barcode-manual"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                className={fieldClass}
              />
              <Button type="submit" disabled={!manualCode} className="min-h-[44px]">
                Buscar
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
