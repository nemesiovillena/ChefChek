'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth.context';
import { useWarehouse } from '@/hooks/use-warehouse';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import ProductCombobox, {
  type ComboboxProduct,
} from '@/app/dashboard/recipes/components/product-combobox';
import {
  Warehouse,
  Package,
  ArrowDown,
  ArrowUp,
  Plus,
  RefreshCw,
  CheckCircle,
  AlertTriangle,
  Loader2,
  Star,
  ArrowLeftRight,
  ClipboardList,
  Scale,
} from 'lucide-react';
import InventoryTab from './components/inventory-tab';
import StockUnitReviewTab from './components/stock-unit-review-tab';
import { useStockUnitReviewCount } from '@/hooks/use-stock-unit-review';
import TransferStockPanel from './components/transfer-stock-panel';
import StockStateChoice from './components/stock-state-choice';
import type { StockState } from '@/lib/stock-state';
import { formatShortDate } from '@/lib/utils';

type MovementType = 'ENTRANCE' | 'EXIT' | 'ADJUSTMENT';

const TAB_IDS = ['almacenes', 'movimientos', 'inventarios', 'revisar'] as const;

export const dynamic = 'force-dynamic';
export default function WarehousePage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const {
    warehouses,
    stockMovements,
    isLoading,
    error,
    refetch,
    createWarehouse,
    createStockMovement,
    setDefaultWarehouse,
    isSettingDefault,
    transferStock,
    isTransferring,
    isCreating,
  } = useWarehouse();

  // Pestaña en la URL (?tab=…) para poder enlazarla y que sobreviva a recargar.
  const searchParams = useSearchParams();
  const { data: pendingUnitReview = 0 } = useStockUnitReviewCount();
  const tabIndex = TAB_IDS.indexOf(searchParams.get('tab') as (typeof TAB_IDS)[number]);
  const currentStep = tabIndex === -1 ? 0 : tabIndex;
  const setCurrentStep = (index: number) =>
    router.replace(`/dashboard/warehouse?tab=${TAB_IDS[index]}`, { scroll: false });
  const [isCreateWarehouseModalOpen, setIsCreateWarehouseModalOpen] = useState(false);
  const [isMovementModalOpen, setIsMovementModalOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [newWarehouseName, setNewWarehouseName] = useState('');
  const [newWarehouseLocation, setNewWarehouseLocation] = useState('');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<ComboboxProduct | null>(null);
  const [movementType, setMovementType] = useState<MovementType>('ENTRANCE');
  const [movementQuantity, setMovementQuantity] = useState('');
  const [movementUnit, setMovementUnit] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [movementState, setMovementState] = useState<StockState>('RAW');

  // Auth redirect
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  // Prevent isLoading if not authenticated
  if (authLoading || !isAuthenticated) {
    return null;
  }

  const steps = [
    { title: 'Almacenes', icon: Warehouse },
    { title: 'Movimientos', icon: Package },
    { title: 'Inventarios', icon: ClipboardList },
    { title: 'Revisar', icon: Scale },
  ];

  const handleCreateWarehouse = async () => {
    if (!newWarehouseName.trim()) return;

    try {
      await createWarehouse({
        name: newWarehouseName,
        location: newWarehouseLocation || undefined,
      });
      setIsCreateWarehouseModalOpen(false);
      setNewWarehouseName('');
      setNewWarehouseLocation('');
      refetch();
    } catch (error) {
      console.error('Error creating warehouse:', error);
    }
  };

  const handleCreateStockMovement = async () => {
    if (!selectedProduct || !movementQuantity.trim() || !movementUnit.trim()) return;

    try {
      await createStockMovement({
        warehouseId: selectedWarehouseId || undefined,
        productId: selectedProduct.id,
        type: movementType,
        quantity: parseFloat(movementQuantity),
        unit: movementUnit,
        reason: movementReason || undefined,
        ...(selectedProduct.storedClean ? { state: movementState } : {}),
      });
      setIsMovementModalOpen(false);
      setSelectedWarehouseId('');
      setSelectedProduct(null);
      setMovementType('ENTRANCE');
      setMovementQuantity('');
      setMovementUnit('');
      setMovementReason('');
      setMovementState('RAW');
      refetch();
    } catch (error) {
      console.error('Error creating stock movement:', error);
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-bold">Gestión de Almacenes</h2>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => refetch()}>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Actualizar
                </Button>
                <Button onClick={() => setIsCreateWarehouseModalOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Nuevo Almacén
                </Button>
              </div>
            </div>

            {isCreateWarehouseModalOpen && (
              <Card className="p-6">
                <CardHeader>
                  <CardTitle>Crear Nuevo Almacén</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label>Nombre</Label>
                    <Input
                      value={newWarehouseName}
                      onChange={(e) => setNewWarehouseName(e.target.value)}
                      placeholder="Nombre del almacén"
                    />
                  </div>
                  <div>
                    <Label>Ubicación (opcional)</Label>
                    <Input
                      value={newWarehouseLocation}
                      onChange={(e) => setNewWarehouseLocation(e.target.value)}
                      placeholder="Ej. Cocina, Cámara frigorífica..."
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={() => setIsCreateWarehouseModalOpen(false)} variant="outline">
                      Cancelar
                    </Button>
                    <Button onClick={handleCreateWarehouse} disabled={isCreating}>
                      {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Crear Almacén
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : error ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>
                  No se pudieron cargar los almacenes. Por favor intenta nuevamente.
                </AlertDescription>
              </Alert>
            ) : (
              <ScrollArea className="h-[calc(100vh-350px)]">
                <div className="grid gap-4">
                  {warehouses.length === 0 ? (
                    <Card className="p-12 flex flex-col items-center justify-center">
                      <Warehouse className="h-16 w-16 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold mb-2">Sin almacenes</h3>
                      <p className="text-sm text-muted-foreground text-center mb-4">
                        Crea tu primer almacén para empezar a gestionar el inventario
                      </p>
                      <Button onClick={() => setIsCreateWarehouseModalOpen(true)}>
                        <Plus className="mr-2 h-4 w-4" />
                        Crear Primer Almacén
                      </Button>
                    </Card>
                  ) : (
                    warehouses.map((warehouse) => (
                      <Card key={warehouse.id} className="p-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-4">
                            <div
                              className={`w-12 h-12 rounded-lg flex items-center justify-center ${
                                warehouse.isActive
                                  ? 'bg-green-500/10 text-green-500'
                                  : 'bg-gray-500/10 text-text-muted'
                              }`}
                            >
                              <Warehouse className="h-6 w-6" />
                            </div>
                            <div className="flex-1">
                              <div className="flex flex-wrap items-center gap-2 mb-2">
                                <h3 className="text-lg font-semibold">{warehouse.name}</h3>
                                {warehouse.isDefault && (
                                  <Badge variant="outline" className="gap-1">
                                    <Star className="h-3 w-3" />
                                    Predeterminado
                                  </Badge>
                                )}
                                <Badge variant={warehouse.isActive ? 'default' : 'secondary'}>
                                  {warehouse.isActive ? 'Activo' : 'Inactivo'}
                                </Badge>
                                {warehouse.location && (
                                  <Badge variant="outline">{warehouse.location}</Badge>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                                <div className="flex items-center gap-2">
                                  <CheckCircle className="h-4 w-4" />
                                  <span>
                                    {warehouse.productsWithStock === 1
                                      ? '1 artículo con stock'
                                      : `${warehouse.productsWithStock} artículos con stock`}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <CheckCircle className="h-4 w-4" />
                                  <span>Creado: {formatShortDate(warehouse.createdAt)}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                          {!warehouse.isDefault && warehouse.isActive && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isSettingDefault}
                              onClick={() =>
                                setDefaultWarehouse(warehouse.id).catch((err) =>
                                  console.error('Error setting default warehouse:', err),
                                )
                              }
                              title="Recibirá los albaranes y movimientos que no indiquen almacén"
                            >
                              <Star className="h-4 w-4 mr-2" />
                              Hacer predeterminado
                            </Button>
                          )}
                        </div>
                      </Card>
                    ))
                  )}
                </div>
              </ScrollArea>
            )}
          </div>
        );

      case 1:
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-bold">Movimientos de Stock</h2>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => refetch()}>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Actualizar
                </Button>
                {warehouses.length > 1 && (
                  <Button variant="outline" onClick={() => setIsTransferOpen(true)}>
                    <ArrowLeftRight className="mr-2 h-4 w-4" />
                    Traspasar
                  </Button>
                )}
                <Button onClick={() => setIsMovementModalOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Nuevo Movimiento
                </Button>
              </div>
            </div>

            {isTransferOpen && (
              <TransferStockPanel
                warehouses={warehouses}
                onTransfer={transferStock}
                isTransferring={isTransferring}
                onClose={() => setIsTransferOpen(false)}
              />
            )}

            {isMovementModalOpen && (
              <Card className="p-6">
                <CardHeader>
                  <CardTitle>Registrar Movimiento de Stock</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label>Producto</Label>
                    <ProductCombobox
                      value={selectedProduct?.id || ''}
                      label={selectedProduct?.name}
                      onSelect={(product) => {
                        setSelectedProduct(product);
                        setMovementState('RAW');
                        if (!movementUnit && product.referenceUnit) {
                          setMovementUnit(product.referenceUnit);
                        }
                      }}
                    />
                  </div>
                  {selectedProduct?.storedClean && (
                    <StockStateChoice value={movementState} onChange={setMovementState} />
                  )}
                  <div>
                    <Label>Almacén</Label>
                    <Select
                      value={selectedWarehouseId || '__none__'}
                      onValueChange={(value) => setSelectedWarehouseId(!value || value === '__none__' ? '' : value)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Almacén predeterminado" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Almacén predeterminado</SelectItem>
                        {warehouses.map((warehouse) => (
                          <SelectItem key={warehouse.id} value={warehouse.id}>
                            {warehouse.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Tipo de Movimiento</Label>
                    <Select value={movementType} onValueChange={(value) => setMovementType(value as MovementType)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ENTRANCE">
                          <div className="flex items-center gap-2">
                            <ArrowDown className="h-4 w-4" />
                            Entrada
                          </div>
                        </SelectItem>
                        <SelectItem value="EXIT">
                          <div className="flex items-center gap-2">
                            <ArrowUp className="h-4 w-4" />
                            Salida
                          </div>
                        </SelectItem>
                        <SelectItem value="ADJUSTMENT">
                          <div className="flex items-center gap-2">
                            <Package className="h-4 w-4" />
                            Ajuste
                          </div>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label>Cantidad</Label>
                      <Input
                        value={movementQuantity}
                        onChange={(e) => setMovementQuantity(e.target.value)}
                        type="number"
                        placeholder="Cantidad"
                      />
                    </div>
                    <div>
                      <Label>Unidad</Label>
                      <Input
                        value={movementUnit}
                        onChange={(e) => setMovementUnit(e.target.value)}
                        placeholder="ud, kg, l..."
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Razón (opcional)</Label>
                    <Input
                      value={movementReason}
                      onChange={(e) => setMovementReason(e.target.value)}
                      placeholder="Razón del movimiento"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={() => setIsMovementModalOpen(false)} variant="outline">
                      Cancelar
                    </Button>
                    <Button onClick={handleCreateStockMovement} disabled={isCreating}>
                      {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Registrar Movimiento
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : error ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>
                  No se pudieron cargar los movimientos de stock. Por favor intenta nuevamente.
                </AlertDescription>
              </Alert>
            ) : (
              <ScrollArea className="h-[calc(100vh-350px)]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Almacén</TableHead>
                      <TableHead>Producto</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Cantidad</TableHead>
                      <TableHead>Razón</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stockMovements.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-12">
                          <div className="flex flex-col items-center justify-center">
                            <Package className="h-12 w-12 text-muted-foreground mb-4" />
                            <p className="text-muted-foreground">Sin movimientos de stock</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      stockMovements.map((movement) => (
                        <TableRow key={movement.id}>
                          <TableCell>
                            {new Date(movement.createdAt).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </TableCell>
                          <TableCell>
                            {movement.warehouse?.name || 'Sin almacén específico'}
                          </TableCell>
                          <TableCell>
                            {movement.product?.name || 'Desconocido'}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={movement.type === 'ENTRANCE' ? 'default' : 'destructive'}
                              className={
                                movement.type === 'ENTRANCE'
                                  ? 'bg-green-500'
                                  : movement.type === 'EXIT'
                                    ? 'bg-red-500'
                                    : 'bg-amber-500'
                              }
                            >
                              {movement.type === 'ENTRANCE' ? (
                                <>
                                  <ArrowDown className="mr-1 h-3 w-3" />
                                  Entrada
                                </>
                              ) : movement.type === 'EXIT' ? (
                                <>
                                  <ArrowUp className="mr-1 h-3 w-3" />
                                  Salida
                                </>
                              ) : (
                                <>
                                  <Package className="mr-1 h-3 w-3" />
                                  Ajuste
                                </>
                              )}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {movement.quantity} {movement.unit}
                            {movement.state === 'CLEAN' && <span className="text-text-muted"> · limpio</span>}
                          </TableCell>
                          <TableCell>{movement.reason || '-'}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </div>
        );

      case 2:
        return <InventoryTab warehouses={warehouses} />;

      case 3:
        return <StockUnitReviewTab />;

      default:
        return null;
    }
  };

  return (
    <div className="container mx-auto p-6">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Almacenes e inventario</h1>
        <p className="text-muted-foreground mt-1">
          Almacenes, movimientos y traspasos de stock, e inventarios
        </p>
      </div>

      <div role="tablist" aria-label="Secciones" className="mb-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line-soft">
        {steps.map((step, index) => {
          const active = currentStep === index;
          return (
            <button
              key={step.title}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCurrentStep(index)}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 sm:px-4 py-3 text-sm font-medium transition-colors ${
                active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-muted hover:border-line hover:text-text-default'
              }`}
            >
              {/* Sin icono en móvil: así caben las pestañas. */}
              <step.icon className="hidden sm:block h-4 w-4" />
              {step.title}
              {index === 3 && pendingUnitReview > 0 && (
                <span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning">
                  {pendingUnitReview}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div>{renderStepContent()}</div>
    </div>
  );
}