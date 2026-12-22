---
phase: 3
title: "Escanear el código de barras del envase para buscar el artículo"
status: completed
priority: P2
dependencies: [1, 2]
---

# Phase 3: Escanear el código de barras del envase para buscar el artículo

## Overview
Botón «Escanear» con la cámara del móvil dentro del inventario y en el buscador de artículos. Lee el código de barras del envase (EAN) y abre el artículo. No hacen falta etiquetas: el código ya viene impreso en la lata, la botella o la caja.

## Requirements
- **En el inventario:** escanear → abre directamente el diálogo de cantidad de ese artículo (fase 2). Si el artículo no estaba en la lista (a 0 en el sistema), se añade.
- **En Artículos:** escanear → abre la ficha del artículo.
- **Código no encontrado:** «Este código no está en ningún artículo. ¿De cuál es?» → buscador → se guarda en el artículo. Así los códigos se van rellenando solos.
- **Varios artículos con el mismo código:** elegir de una lista.
- Lee también QR. Si algún día se imprimen etiquetas (fase 6), sirven en el mismo botón.
- Funciona en iPhone (Safari) y Android (Chrome). Pide permiso de cámara una vez. La app ya va por HTTPS.

## Architecture
- **Dependencia nueva (aprobada 21/12):** Safari de iPhone no trae lector de códigos. Opción recomendada: paquete `barcode-detector` (usa la API nativa donde existe y, si no, zxing-wasm), que se carga solo al pulsar «Escanear». Alternativa: `@zxing/browser`. Comparar tamaño y mantenimiento al implementar.
- Búsqueda: el campo `Product.barcode` ya existe y está indexado (`schema.prisma:232, :285`), y el buscador ya mira `barcode` (`products.service.ts:462`). Falta búsqueda **exacta** por código: `GET /v1/products/by-barcode/:code` (tenant, sin borrados).
- Asignar código: `PATCH` del artículo existente con `barcode`.

```
[Escanear] → cámara → código
  → by-barcode → 1 artículo → (inventario) diálogo de cantidad / (artículos) ficha
              → varios → elegir
              → ninguno → «¿De qué artículo es?» → guardar barcode → seguir
```

## Related Code Files
- Create: `frontend/src/components/shared/barcode-scanner-dialog.tsx` (carga diferida de la librería)
- Modify: `frontend/package.json` (dependencia, con `bun add`)
- Modify: `backend/src/modules/products/products.controller.ts` + `products.service.ts` (búsqueda exacta)
- Modify: `frontend/src/app/dashboard/warehouse/components/inventory-count.tsx` (botón Escanear)
- Modify: `frontend/src/app/dashboard/articulos/page.tsx` (botón Escanear)

## Implementation Steps
1. Elegir librería y medir lo que añade a la página (carga diferida).
2. Diálogo de cámara: vista previa, recuadro, linterna si el móvil la tiene, «Escribir código» como alternativa.
3. Endpoint de búsqueda exacta + spec (tenant, borrados, varios resultados).
4. Integrar en inventario y artículos.
5. Flujo «¿de qué artículo es?».
6. Probar en iPhone y Android reales, con luz de cámara frigorífica.

## Success Criteria
- [ ] Escanear una lata con EAN guardado abre su diálogo de cantidad en el inventario.
- [ ] Código desconocido → se asigna a un artículo y el siguiente escaneo ya lo encuentra.
- [ ] Funciona en iPhone y Android.
- [ ] La librería no se descarga hasta pulsar «Escanear».

## Risk Assessment
- **Caja y unidad tienen códigos distintos.** Decidido (21/12): solo se guarda el código del artículo. Escanear la caja no lo encontrará; se escanea una unidad o se busca por nombre.
- Fresco sin código (verdura, pescado) → se busca por nombre como siempre.
- Poca luz o etiqueta arrugada → «Escribir código» y linterna.
