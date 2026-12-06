import { MessageSquareText, TriangleAlert } from 'lucide-react';
import type { SalaTask } from '@/hooks/use-sala-tasks';

/**
 * Alergias y observaciones a la vista en la tarjeta, sin abrir la
 * notificación. Alergias en color de aviso; cada una, como mucho, 2 líneas
 * (el texto completo queda en el title y en el modal).
 */
export function SalaTaskNotes({ task }: { task: SalaTask }) {
  const allergies = task.allergies?.trim();
  const observations = task.observations?.trim();
  if (!allergies && !observations) return null;

  return (
    <div className="mt-stack-xs space-y-0.5">
      {allergies && (
        <p className="font-label-sm text-label-sm text-error flex items-start gap-1" title={allergies}>
          <TriangleAlert aria-hidden className="h-[14px] w-[14px] shrink-0 mt-px" />
          <span className="line-clamp-2 break-words">
            <span className="font-bold">Alergias:</span> {allergies}
          </span>
        </p>
      )}
      {observations && (
        <p className="font-label-sm text-label-sm text-on-surface-variant flex items-start gap-1" title={observations}>
          <MessageSquareText aria-hidden className="h-[14px] w-[14px] shrink-0 mt-px" />
          <span className="line-clamp-2 break-words">
            <span className="font-bold">Observaciones:</span> {observations}
          </span>
        </p>
      )}
    </div>
  );
}
