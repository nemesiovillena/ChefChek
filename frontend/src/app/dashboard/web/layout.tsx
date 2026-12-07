import type { ReactNode } from 'react';
import { WebSectionTabs } from './web-section-tabs';

/** Sección Web del panel: carta, limpieza del TPV y configuración de la web. */
export default function WebLayout({ children }: { children: ReactNode }) {
  return (
    <div className="px-margin-mobile md:px-margin-desktop mx-auto max-w-container-max-width pb-28 pt-8">
      <WebSectionTabs />
      {children}
    </div>
  );
}
