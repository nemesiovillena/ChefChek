'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth.context';
import { useWarehouse } from '@/hooks/use-warehouse';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import SectionTabs from '@/components/shared/section-tabs';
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
  ChevronRight,
  AlertTriangle,
  Loader2,
  Star,
  Pencil,
  ArrowLeftRight,
  ClipboardList,
  Scale,
  MapPin,
} from 'lucide-react';
import InventoryTab from './components/inventory-tab';
import StockUnitReviewTab from './components/stock-unit-review-tab';
import { useStockUnitReviewCount } from '@/hooks/use-stock-unit-review';
import EditWarehouseDialog from './components/edit-warehouse-dialog';
import StoragePlacesTab from './components/storage-places-tab';
import WarehouseArticles from './components/warehouse-articles';
import TransferStockPanel from './components/transfer-stock-panel';
import StockStateChoice from './components/stock-state-choice';
import type { StockState } from '@/lib/stock-state';
import { formatQuantity, formatShortDate } from '@/lib/utils';

type MovementType = 'ENTRANCE' | 'EXIT' | 'ADJUSTMENT';

const TAB_IDS = ['almacenes', 'movimientos', 'inventarios', 'revisar', 'sitios'] as const;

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
    updateWarehouse,
    isUpdating,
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
  // Con un solo almacén la pestaña Almacenes es casi una tarjeta vacía: sin
  // pestaña en la URL se abre directamente en Movimientos.
  const defaultStep = warehouses.length === 1 ? TAB_IDS.indexOf('movimientos') : 0;
  const currentStep = tabIndex === -1 ? defaultStep : tabIndex;
  const setCurrentStep = (index: number) =>
    router.replace(`/dashboard/warehouse?tab=${TAB_IDS[index]}`, { scroll: false });
  const [isCreateWarehouseModalOpen, setIsCreateWarehouseModalOpen] = useState(false);
  const [editingWarehouseId, setEditingWarehouseId] = useState<string | null>(null);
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

  // El almacén abierto va en la URL: «atrás» en el móvil vuelve a la lista.
  const openWarehouse = warehouses.find((w) => w.id === searchParams.get('almacen'));

  const editingWarehouse = warehouses.find((w) => w.id === editingWarehouseId);

  const steps = [
    { title: 'Almacenes', icon: Warehouse },
    { title: 'Movimientos', icon: Package },
    { title: 'Inventarios', icon: ClipboardList },
    { title: 'Revisar unidades', icon: Scale },
    { title: 'Dónde se guarda', icon: MapPin },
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
        if (openWarehouse) {
          return <WarehouseArticles warehouse={openWarehouse} onBack={() => setCurrentStep(0)} />;
        }
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-text-strong">Almacenes</h2>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => refetch()}>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Actualizar
                </Button>
                <Button onClick={() => setIsCreateWarehouseModalOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Nuevo almacén
                </Button>
              </div>
            </div>

            {isCreateWarehouseModalOpen && (
              <Card className="p-6">
                <CardHeader>
                  <CardTitle>Crear nuevo almacén</CardTitle>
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
                      Crear almacén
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
                        Crear el primer almacén
                      </Button>
                    </Card>
                  ) : (
                    warehouses.map((warehouse) => (
                      <Card key={warehouse.id} className="relative p-6 hover:bg-surface-subtle">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-4">
                            <div
                              className={`w-12 h-12 rounded-lg flex items-center justify-center ${
                                warehouse.isActive
                                  ? 'bg-success/10 text-success'
                                  : 'bg-surface-subtle text-text-muted'
                              }`}
                            >
                              <Warehouse className="h-6 w-6" />
                            </div>
                            <div className="flex-1">
                              <div className="flex flex-wrap items-center gap-2 mb-2">
                                <h3 className="text-lg font-semibold">
                                  {/* El enlace cubre la tarjeta; los botones quedan por encima. */}
                                  <Link
                                    href={`/dashboard/warehouse?tab=almacenes&almacen=${warehouse.id}`}
                                    className="after:absolute after:inset-0 hover:underline"
                                  >
                                    {warehouse.name}
                                  </Link>
                                </h3>
                                {warehouse.isDefault && (
                                  <Badge variant="outline" className="gap-1">
                                    <Star className="h-3 w-3" />
                                    Predeterminado
                                  </Badge>
                                )}
                                {warehouse.sellFirst && <Badge variant="outline">Se vende primero de aquí</Badge>}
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
                              <p aria-hidden="true" className="mt-2 flex items-center gap-1 text-sm font-medium text-primary">
                                Ver artículos
                                <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                              </p>
                            </div>
                          </div>
                          <div className="relative z-10 flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:h-11"
                              onClick={() => setEditingWarehouseId(warehouse.id)}
                              aria-label={`Editar ${warehouse.name}`}
                            >
                              <Pencil className="h-4 w-4 mr-2" />
                              Editar
                            </Button>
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
                        </div>
                      </Card>
                    ))
                  )}
                </div>
              </ScrollArea>
            )}

            {editingWarehouse && (
              <EditWarehouseDialog
                key={editingWarehouse.id}
                warehouse={editingWarehouse}
                onSave={updateWarehouse}
                isSaving={isUpdating}
                onClose={() => setEditingWarehouseId(null)}
              />
            )}
          </div>
        );

      case 1:
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-text-strong">Movimientos de stock</h2>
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
                  Nuevo movimiento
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
                  <CardTitle>Registrar movimiento de stock</CardTitle>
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
                    <Label>Tipo de movimiento</Label>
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
                      Registrar movimiento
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
                      <TableHead className="max-md:hidden">Fecha</TableHead>
                      <TableHead className="max-md:hidden">Almacén</TableHead>
                      <TableHead>Producto</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Cantidad</TableHead>
                      <TableHead className="max-md:hidden">Razón</TableHead>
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
                          <TableCell className="max-md:hidden">
                            {new Date(movement.createdAt).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </TableCell>
                          <TableCell className="max-md:hidden">
                            {movement.warehouse?.name || 'Sin almacén específico'}
                          </TableCell>
                          <TableCell className="max-md:max-w-44">
                            <span className="block max-md:truncate">{movement.product?.name || 'Desconocido'}</span>
                            {/* En el móvil la fecha va bajo el producto: no caben las 6 columnas. */}
                            <span className="block text-xs text-text-muted md:hidden">
                              {new Date(movement.createdAt).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={movement.type === 'ENTRANCE' ? 'default' : 'destructive'}
                              className={
                                movement.type === 'ENTRANCE'
                                  ? 'bg-success/10 text-success'
                                  : movement.type === 'EXIT'
                                    ? 'bg-error/10 text-error'
                                    : 'bg-warning/10 text-warning'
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
                            {formatQuantity(Number(movement.quantity))} {movement.unit}
                            {movement.state === 'CLEAN' && <span className="text-text-muted"> · limpio</span>}
                          </TableCell>
                          <TableCell className="max-md:hidden">
                            {/* El servidor añade el id interno del albarán entre paréntesis: no dice nada a quien lo lee. */}
                            {movement.reason?.replace(/\s*\([a-z0-9]{20,}\)/g, '') || '—'}
                          </TableCell>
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
        // Al llegar por enlace hay que esperar a los almacenes para preseleccionar el suyo.
        if (isLoading) {
          return <Loader2 aria-hidden className="mx-auto my-12 h-8 w-8 animate-spin text-muted-foreground" />;
        }
        return (
          <InventoryTab
            warehouses={warehouses}
            countWarehouseId={openWarehouse?.id}
            countProductId={searchParams.get('articulo')}
          />
        );

      case 3:
        return <StockUnitReviewTab />;

      case 4:
        return <StoragePlacesTab warehouses={warehouses} />;

      default:
        return null;
    }
  };

  return (
    <PageContainer>
      <PageHeader title="Almacenes e inventario" subtitle="Almacenes, movimientos y traspasos de stock, e inventarios." className="mb-6" />

      <SectionTabs
        label="Secciones de almacenes"
        tabs={steps.map((step, index) => ({
          id: TAB_IDS[index],
          label: step.title,
          icon: step.icon,
          count: index === 3 ? pendingUnitReview : undefined,
        }))}
        active={TAB_IDS[currentStep]}
        onChange={(id) => setCurrentStep(TAB_IDS.indexOf(id))}
      />

      <div>{renderStepContent()}</div>
    </PageContainer>
  );
}
