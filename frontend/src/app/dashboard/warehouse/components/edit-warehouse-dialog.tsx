'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resolveErrorMessage } from '@/hooks/use-api';
import type { UpdateWarehouseData, WarehouseResponse } from '@/hooks/use-warehouse';

interface EditWarehouseDialogProps {
  warehouse: WarehouseResponse;
  onSave: (data: UpdateWarehouseData) => Promise<unknown>;
  isSaving: boolean;
  onClose: () => void;
}

/** Cambia el nombre y la ubicación de un almacén; su stock no se toca. */
export default function EditWarehouseDialog({ warehouse, onSave, isSaving, onClose }: EditWarehouseDialogProps) {
  const [name, setName] = useState(warehouse.name);
  const [location, setLocation] = useState(warehouse.location ?? '');
  const [error, setError] = useState<string | null>(null);

  // El backend exige al menos 2 letras en el nombre.
  const canSave = name.trim().length >= 2 && !isSaving;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setError(null);
    try {
      await onSave({ id: warehouse.id, name: name.trim(), location: location.trim() });
      onClose();
    } catch (err) {
      setError(resolveErrorMessage(err, 'No se pudo guardar el almacén'));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Editar almacén</DialogTitle>
            <DialogDescription>Su stock, sus baldas y sus movimientos no cambian.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="edit-warehouse-name">Nombre</Label>
            <Input
              id="edit-warehouse-name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              className="h-11 text-base sm:text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-warehouse-location">Ubicación (opcional)</Label>
            <Input
              id="edit-warehouse-location"
              value={location}
              maxLength={500}
              onChange={(e) => setLocation(e.target.value)}
              className="h-11 text-base sm:text-sm"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={isSaving}>
              Cancelar
            </Button>
            <Button type="submit" className="h-11" disabled={!canSave}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar cambios
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
