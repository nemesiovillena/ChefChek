'use client';

import { useState } from 'react';
import { MessagesSquare, X } from 'lucide-react';
import { AssistantChatPanel } from './assistant-chat-panel';

/**
 * Asistente flotante, montado una vez en dashboard/layout.tsx (que lo oculta
 * en la propia pantalla del asistente). Va por encima de la barra inferior
 * del móvil (h-16, z-40) y en estilo secundario: no compite con la acción
 * principal de cada pantalla.
 */
export function AssistantFloatingWidget() {
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();

  return (
    <>
      {open && (
        <div className="viewport-anchored fixed bottom-36 right-4 z-40 flex h-[28rem] max-h-[70vh] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-high)] shadow-2xl md:bottom-24">
          <div className="flex items-center justify-between border-b border-[var(--outline-variant)] px-4 py-3">
            <div className="flex items-center gap-2">
              <MessagesSquare aria-hidden className="h-5 w-5 text-on-surface-variant" />
              <span className="text-sm font-semibold text-on-surface">Asistente ChefChek</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar asistente"
              className="flex h-11 w-11 items-center justify-center rounded-md text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface"
            >
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>
          <AssistantChatPanel
            conversationId={conversationId}
            onConversationIdChange={setConversationId}
            compact
          />
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Cerrar asistente ChefChek' : 'Abrir asistente ChefChek'}
        aria-expanded={open}
        className="viewport-anchored fixed bottom-20 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-outline-variant bg-surface-container-high text-on-surface shadow-lg transition-colors hover:bg-surface-container-highest md:bottom-6"
      >
        {open ? <X aria-hidden className="h-5 w-5" /> : <MessagesSquare aria-hidden className="h-5 w-5" />}
      </button>
    </>
  );
}
