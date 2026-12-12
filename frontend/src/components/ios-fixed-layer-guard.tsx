'use client';

import { useEffect } from 'react';

const SETTLE_MS = 250;
const NON_TEXT_INPUTS = ['button', 'checkbox', 'file', 'radio', 'range', 'reset', 'submit'];

/** Con un campo de texto enfocado el teclado está abierto y el desplazamiento es legítimo. */
function isTyping(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.includes(el.type);
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

/**
 * iOS puede dejar los elementos `position: fixed` desplazados hacia arriba tras
 * cerrar el teclado, volver de la cámara o reanudar la app: el menú inferior
 * queda en mitad de la pantalla y la cabecera, fuera de ella.
 *
 * Cuando todo está quieto se hace un scroll de 1 px de ida y vuelta para que
 * WebKit recoloque la capa fija. Si aun así `visualViewport.offsetTop` no
 * vuelve a 0, se publica en `--viewport-drift` y la clase `viewport-anchored`
 * (globals.css) lo compensa.
 */
export function IosFixedLayerGuard() {
  useEffect(() => {
    const viewport = window.visualViewport;
    // Solo WebKit de iOS/iPadOS reconoce esta propiedad.
    if (!viewport || !CSS.supports('-webkit-touch-callout', 'none')) return;

    const root = document.documentElement;
    let timer = 0;
    let touching = false;

    const updateDrift = () => {
      // Con zoom de pellizco offsetTop es el desplazamiento del propio usuario.
      const zoomed = Math.abs(viewport.scale - 1) > 0.01;
      const drift = zoomed || isTyping() ? 0 : Math.round(viewport.offsetTop);
      if (drift > 0) root.style.setProperty('--viewport-drift', `${drift}px`);
      else root.style.removeProperty('--viewport-drift');
    };

    const resync = () => {
      // Sin corrección pendiente: el scroll de 1 px no debe volver a programarla.
      if (!touching) timer = 0;
      if (touching || isTyping() || document.hidden) return;
      const { scrollX, scrollY } = window;
      window.scrollTo({ left: scrollX, top: scrollY > 0 ? scrollY - 1 : 1, behavior: 'instant' });
      requestAnimationFrame(() => {
        window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
        requestAnimationFrame(updateDrift);
      });
    };

    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(resync, SETTLE_MS);
    };
    // Un scroll en marcha aplaza la corrección para no cortar la inercia.
    const onScroll = () => {
      if (root.style.getPropertyValue('--viewport-drift')) updateDrift();
      if (timer) schedule();
    };
    const onTouchStart = () => {
      touching = true;
    };
    const onTouchEnd = (e: TouchEvent) => {
      touching = e.touches.length > 0;
      if (timer) schedule();
    };

    const events = new AbortController();
    const options = { signal: events.signal, passive: true };
    document.addEventListener('focusin', updateDrift, options);
    document.addEventListener('focusout', schedule, options);
    document.addEventListener('change', schedule, options);
    document.addEventListener('visibilitychange', schedule, options);
    document.addEventListener('touchstart', onTouchStart, options);
    document.addEventListener('touchend', onTouchEnd, options);
    document.addEventListener('touchcancel', onTouchEnd, options);
    window.addEventListener('pageshow', schedule, options);
    window.addEventListener('scroll', onScroll, options);
    viewport.addEventListener('resize', schedule, options);
    viewport.addEventListener('scroll', onScroll, options);
    // El alto de la página también cambia al aparecer o desaparecer bloques.
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);

    return () => {
      events.abort();
      observer.disconnect();
      window.clearTimeout(timer);
      root.style.removeProperty('--viewport-drift');
    };
  }, []);

  return null;
}
