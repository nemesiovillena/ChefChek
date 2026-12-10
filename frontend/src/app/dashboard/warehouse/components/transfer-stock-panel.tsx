'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Loader2 } from 'lucide-react';
import apiClient from '@/lib/api-client';
import { resolveErrorMessage } from '@/hooks/use-api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import ProductCombobox, { type ComboboxProduct } from '@/app/dashboard/recipes/components/product-combobox';
import type { TransferStockData, WarehouseResponse } from '@/hooks/use-warehouse';
import type { StockState } from '@/lib/stock-state';
import StockStateChoice from './stock-state-choice';
import { formatQuantity } from '@/lib/utils';

interface TransferStockPanelProps {
  warehouses: WarehouseResponse[];
  onTransfer: (data: TransferStockData) => Promise<unknown>;
  isTransferring: boolean;
  onClose: () => void;
}

interface StockRow {
  warehouseId: string | null;
  quantity: number;
  reservedStock: number;
  state?: StockState;
}

const formatQty = formatQuantity;

/**
 * Traspaso de un artículo entre dos almacenes (p. ej. General → Barra). Muestra
 * lo disponible del artículo en cada almacén para elegir el origen; el backend
 * rechaza el traspaso si el origen no tiene suficiente. Si el artículo puede
 * guardarse limpio, se elige si se traspasa lo sucio o lo limpio.
 */
export default function TransferStockPanel({
  warehouses,
  onTransfer,
  isTransferring,
  onClose,
}: TransferStockPanelProps) {
  const [product, setProduct] = useState<ComboboxProduct | null>(null);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('');
  const [reason, setReason] = useState('');
  const [state, setState] = useState<StockState>('RAW');
  const [error, setError] = useState<string | null>(null);

  const { data: stockRows = [] } = useQuery({
    queryKey: ['warehouse-product-stock', product?.id],
    queryFn: async () => {
      const response = await apiClient.get<StockRow[]>(
        `/v1/almacenes/stock/consulta?productId=${encodeURIComponent(product!.id)}`,
      );
      return response.data;
    },
    enabled: !!product,
  });

  const available = (warehouseId: string) => {
    const row = stockRows.find((s) => s.warehouseId === warehouseId && (s.state ?? 'RAW') === state);
    return row ? row.quantity - row.reservedStock : 0;
  };
  const nameOf = (id: string) => warehouses.find((w) => w.id === id)?.name ?? '';
  const activeWarehouses = warehouses.filter((w) => w.isActive);
  const qty = parseFloat(quantity.replace(',', '.'));
  const canSubmit = !!product && !!fromId && !!toId && fromId !== toId && qty > 0 && !!unit.trim();

  const handleSubmit = async () => {
    if (!product || !canSubmit) return;
    setError(null);
    try {
      await onTransfer({
        productId: product.id,
        fromWarehouseId: fromId,
        toWarehouseId: toId,
        quantity: qty,
        unit: unit.trim(),
        reason: reason.trim() || undefined,
        ...(product.storedClean ? { state } : {}),
      });
      onClose();
    } catch (err) {
      setError(resolveErrorMessage(err, 'No se pudo hacer el traspaso'));
    }
  };

  const warehouseSelect = (value: string, onChange: (v: string) => void, exclude: string, showStock: boolean) => (
    <Select value={value} onValueChange={(v) => onChange(v ?? '')}>
      <SelectTrigger className="w-full text-base sm:text-sm">
        <SelectValue placeholder="Elegir almacén">{(v: string) => nameOf(v) || 'Elegir almacén'}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {activeWarehouses
          .filter((w) => w.id !== exclude)
          .map((w) => (
            <SelectItem key={w.id} value={w.id}>
              {w.name}
              {showStock && product ? ` · ${formatQty(available(w.id))} disp.` : ''}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );

  return (
    <Card className="p-6">
      <CardHeader>
        <CardTitle>Traspasar entre almacenes</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label>Artículo</Label>
          <ProductCombobox
            value={product?.id || ''}
            label={product?.name}
            onSelect={(p) => {
              setProduct(p);
              setState('RAW');
              if (!unit && p.referenceUnit) setUnit(p.referenceUnit);
            }}
          />
        </div>
        {product?.storedClean && <StockStateChoice value={state} onChange={setState} />}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div>
            <Label>Desde</Label>
            {warehouseSelect(fromId, setFromId, toId, true)}
          </div>
          <ArrowRight className="hidden sm:block h-5 w-5 mb-2 text-text-muted" />
          <div>
            <Label>Hacia</Label>
            {warehouseSelect(toId, setToId, fromId, false)}
          </div>
        </div>
        {product && fromId && (
          <p className="text-sm text-text-muted">
            Disponible{product.storedClean ? (state === 'CLEAN' ? ' limpio' : ' sucio') : ''} en {nameOf(fromId)}:{' '}
            <span className="font-medium text-foreground">{formatQty(available(fromId))}</span>
          </p>
        )}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label>Cantidad</Label>
            <Input
              type="number"
              step="any"
              min="0"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="text-base sm:text-sm"
            />
          </div>
          <div>
            <Label>Unidad</Label>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="ud, kg, l..." className="text-base sm:text-sm" />
          </div>
        </div>
        <div>
          <Label>Motivo (opcional)</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reponer barra para el servicio" className="text-base sm:text-sm" />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={onClose} variant="outline">
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || isTransferring}>
            {isTransferring ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Traspasar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
