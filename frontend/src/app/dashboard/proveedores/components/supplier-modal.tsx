'use client';

import { SupplierForm } from '@/app/dashboard/articulos/components/supplier-form';
import { X } from 'lucide-react';
import type { Supplier } from '@/hooks/use-suppliers';
import type { CreateSupplierDto, UpdateSupplierDto } from '@/hooks/use-supplier-mutations';

interface SupplierModalProps {
  isOpen: boolean;
  onClose: () => void;
  supplier?: Supplier | null;
  initialName?: string;
  onSubmit: (data: CreateSupplierDto | UpdateSupplierDto) => Promise<void>;
  isSubmitting: boolean;
}

/** Centered dialog matching the app's other entity modals (Artículos, Usuarios), replacing the previous side sheet. */
export default function SupplierModal({ isOpen, onClose, supplier, initialName, onSubmit, isSubmitting }: SupplierModalProps) {
  if (!isOpen) return null;
  // Keyed remount resets form state when switching between create/edit targets.
  return (
    <SupplierModalForm
      key={supplier?.id ?? initialName ?? 'new'}
      supplier={supplier}
      initialName={initialName}
      onClose={onClose}
      onSubmit={onSubmit}
      isSubmitting={isSubmitting}
    />
  );
}

interface SupplierModalFormProps {
  supplier?: Supplier | null;
  initialName?: string;
  onClose: () => void;
  onSubmit: (data: CreateSupplierDto | UpdateSupplierDto) => Promise<void>;
  isSubmitting: boolean;
}

function SupplierModalForm({ supplier, initialName, onClose, onSubmit, isSubmitting }: SupplierModalFormProps) {
  return (
    <div className="fixed inset-0 bg-black/55 overflow-y-auto z-50 flex items-start justify-center p-4">
      <div className="relative top-8 mx-auto p-6 border w-full max-w-2xl shadow-xl rounded-lg bg-surface-raised border-line-soft mb-8">
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-xl font-semibold text-text-strong">
            {supplier ? `Editar: ${supplier.name}` : 'Nuevo proveedor'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-default">
            <X className="h-6 w-6" />
          </button>
        </div>

        <SupplierForm
          supplier={supplier}
          initialName={initialName}
          onSubmit={onSubmit}
          onCancel={onClose}
          isSubmitting={isSubmitting}
        />
      </div>
    </div>
  );
}
