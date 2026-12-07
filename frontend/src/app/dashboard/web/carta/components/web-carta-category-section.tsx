'use client';

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { WebDish } from '@/hooks/use-web-carta';
import { WebCartaDishRow } from './web-carta-dish-row';
import { cardCls, hintCls } from './web-carta-styles';

/** Una categoría del listado con sus platos, ordenables arrastrando. */
export function WebCartaCategorySection({
  title,
  dishes,
  sortable,
  onReorder,
  onOpen,
  onToggleVisible,
}: {
  title: string;
  dishes: WebDish[];
  sortable: boolean;
  onReorder: (ids: string[]) => void;
  onOpen: (dish: WebDish) => void;
  onToggleVisible: (dish: WebDish, visible: boolean) => void;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = dishes.map((d) => d.id);
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };

  return (
    <section className={`${cardCls} overflow-hidden`} aria-label={title}>
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <span className={hintCls}>
          {dishes.length} {dishes.length === 1 ? 'plato' : 'platos'}
          {sortable && dishes.length > 1 ? ' · arrastra para ordenar' : ''}
        </span>
      </div>
      <div className="hidden grid-cols-[28px_56px_minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_88px] gap-4 border-t border-[var(--outline-variant)] px-4 py-2 text-xs uppercase tracking-wide text-[var(--on-surface-variant)] md:grid">
        <span />
        <span>Foto</span>
        <span>En la web · en el TPV</span>
        <span>Precio</span>
        <span>Alérgenos</span>
        <span>En la web</span>
      </div>
      {dishes.length === 0 ? (
        <p className={`border-t border-[var(--outline-variant)] px-4 py-3 ${hintCls}`}>Sin platos.</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ul>
              {dishes.map((dish) => (
                <WebCartaDishRow
                  key={dish.id}
                  dish={dish}
                  sortable={sortable}
                  onOpen={() => onOpen(dish)}
                  onToggleVisible={(visible) => onToggleVisible(dish, visible)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </section>
  );
}
