'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BarcodeScannerDialog } from '@/components/shared/barcode-scanner-dialog';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import apiClient from '@/lib/api-client';
import ProductCombobox, { type ComboboxProduct } from '@/app/dashboard/recipes/components/product-combobox';

interface ScannedProduct {
  id: string;
  name: string;
  referenceUnit: string | null;
  purchaseFormat: string | null;
  unitSize: number | null;
  storedClean: boolean;
  wastePercentage: number | null;
}

const toCombobox = (p: ScannedProduct): ComboboxProduct => ({
  id: p.id,
  name: p.name,
  referenceUnit: p.referenceUnit ?? undefined,
  purchaseFormat: p.purchaseFormat ?? undefined,
  unitSize: p.unitSize ?? undefined,
  storedClean: p.storedClean,
  wastePercentage: p.wastePercentage ?? undefined,
});

type Step =
  | { kind: 'scan' }
  | { kind: 'looking'; code: string }
  | { kind: 'choose'; code: string; products: ScannedProduct[] }
  | { kind: 'unknown'; code: string };

/**
 * Escanear en el inventario: lee el código del envase y abre el recuento de
 * su artículo. Si el código no está en ningún artículo, se pregunta de cuál
 * es y se guarda, para que la próxima vez lo encuentre solo.
 */
export function InventoryScanFlow({
  onProduct,
  onClose,
}: {
  onProduct: (product: ComboboxProduct) => void;
  onClose: () => void;
}) {
  const addNotification = useNotification();
  const [step, setStep] = useState<Step>({ kind: 'scan' });
  const [saving, setSaving] = useState(false);

  const lookUp = async (code: string) => {
    setStep({ kind: 'looking', code });
    try {
      const { data } = await apiClient.get<ScannedProduct[]>(
        `/v1/almacenes/codigo/${encodeURIComponent(code)}`,
      );
      if (data.length === 1) onProduct(toCombobox(data[0]));
      else if (data.length > 1) setStep({ kind: 'choose', code, products: data });
      else setStep({ kind: 'unknown', code });
    } catch (err) {
      addNotification({ type: 'error', title: 'No se pudo buscar el código', message: resolveErrorMessage(err, '') });
      setStep({ kind: 'scan' });
    }
  };

  const assign = async (code: string, product: ComboboxProduct) => {
    setSaving(true);
    try {
      await apiClient.put(`/v1/almacenes/articulos/${product.id}/codigo`, { barcode: code });
      addNotification({
        type: 'success',
        title: 'Código guardado',
        message: `La próxima vez que escanees ${code} saldrá ${product.name}.`,
      });
      onProduct(product);
    } catch (err) {
      addNotification({ type: 'error', title: 'No se guardó el código', message: resolveErrorMessage(err, '') });
    } finally {
      setSaving(false);
    }
  };

  if (step.kind === 'scan') {
    return (
      <BarcodeScannerDialog
        title="Escanear artículo"
        description="Apunta al código de barras de una unidad (lata, botella, paquete)."
        onCode={lookUp}
        onClose={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {step.kind === 'looking' && (
          <>
            <DialogHeader>
              <DialogTitle>Buscando {step.code}</DialogTitle>
              <DialogDescription>Un momento.</DialogDescription>
            </DialogHeader>
            <div className="flex justify-center py-6">
              <Loader2 aria-hidden className="h-6 w-6 animate-spin" />
            </div>
          </>
        )}

        {step.kind === 'choose' && (
          <>
            <DialogHeader>
              <DialogTitle>¿Cuál de estos?</DialogTitle>
              <DialogDescription>El código {step.code} está en {step.products.length} artículos.</DialogDescription>
            </DialogHeader>
            <ul className="space-y-2">
              {step.products.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onProduct(toCombobox(p))}
                    className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg border border-[var(--outline-variant)] px-3 py-2 text-left hover:bg-[var(--surface-container-high)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {step.kind === 'unknown' && (
          <>
            <DialogHeader>
              <DialogTitle>Código nuevo</DialogTitle>
              <DialogDescription>
                El código {step.code} no está en ningún artículo. ¿De cuál es? Se guarda para la próxima vez.
              </DialogDescription>
            </DialogHeader>
            <div className={saving ? 'pointer-events-none opacity-60' : undefined}>
              <ProductCombobox value="" onSelect={(p) => assign(step.code, p)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep({ kind: 'scan' })} className="min-h-[44px]">
                Escanear otro
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
