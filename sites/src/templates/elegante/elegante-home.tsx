import type { SitePageProps } from "../site-page-props";
import { EleganteShell } from "./elegante-shell";

/** Plantilla «elegante», página de inicio: de momento, el nombre del restaurante. */
export function EleganteHome(props: SitePageProps) {
  return (
    <EleganteShell {...props} path="">
      <main className="hero">
        <h1>{props.site.restaurantName}</h1>
      </main>
    </EleganteShell>
  );
}
