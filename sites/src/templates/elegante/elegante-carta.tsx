import type { PublicCategory } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import type { SitePageProps } from "../site-page-props";
import { EleganteCartaList } from "./elegante-carta-list";
import { EleganteShell } from "./elegante-shell";

/** Plantilla «elegante», carta: categorías con sus platos y filtro de alérgenos. */
export function EleganteCarta(props: SitePageProps & { carta: PublicCategory[] }) {
  const t = messagesFor(props.locale);
  return (
    <EleganteShell {...props} path="/carta" current="carta">
      <main className="carta">
        <h1>{t.sections.carta}</h1>
        {props.carta.length === 0 ? (
          <p className="carta-empty">{t.carta.empty}</p>
        ) : (
          <EleganteCartaList carta={props.carta} locale={props.locale} />
        )}
      </main>
    </EleganteShell>
  );
}
