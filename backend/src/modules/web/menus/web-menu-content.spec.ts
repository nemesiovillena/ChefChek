import { sanitizeTranslations } from "../carta/web-carta-translations";
import {
  MENU_FIELDS,
  hasVisibleText,
  menuIsCurrent,
  menuSlug,
  sanitizeMenuHtml,
  uniqueSlug,
} from "./web-menu-content";

describe("contenido de los menús de la web", () => {
  it("deja solo formato de texto en la descripción", () => {
    const dirty =
      '<h1 style="color:red">Entrantes</h1><p onclick="x()">Jamón <strong>ibérico</strong></p>' +
      '<script>alert(1)</script><img src="x" onerror="y"><a href="javascript:z">enlace</a><ul><li>Uno</li></ul>';
    expect(sanitizeMenuHtml(dirty)).toBe(
      "<h2>Entrantes</h2><p>Jamón <strong>ibérico</strong></p>enlace<ul><li>Uno</li></ul>",
    );
  });

  it("el editor vacío no cuenta como descripción", () => {
    expect(hasVisibleText("<p></p><p><br></p>")).toBe(false);
    expect(hasVisibleText("<p>Postre</p>")).toBe(true);
    expect(hasVisibleText(null)).toBe(false);
  });

  it("crea direcciones legibles y sin repetir", () => {
    expect(menuSlug("  Menú Degustación ")).toBe("menu-degustacion");
    expect(menuSlug("¡¡!!")).toBe("menu");
    expect(
      uniqueSlug("menu-del-dia", new Set(["menu-del-dia", "menu-del-dia-2"])),
    ).toBe("menu-del-dia-3");
    expect(uniqueSlug("menu-rojo", new Set())).toBe("menu-rojo");
  });

  it("un menú sale hasta su último día incluido", () => {
    const today = new Date("2026-12-07T10:00:00Z");
    expect(menuIsCurrent(null, today)).toBe(true);
    expect(menuIsCurrent(new Date("2026-12-07"), today)).toBe(true);
    expect(menuIsCurrent(new Date("2026-12-06"), today)).toBe(false);
  });

  it("una descripción traducida vacía no tapa la del idioma principal", () => {
    const out = sanitizeTranslations(
      {
        en: { name: "Tasting", descriptionHtml: "<p></p>" },
        fr: { descriptionHtml: "<p>Bon <script>x</script></p>" },
      },
      ["en", "fr"],
      MENU_FIELDS,
    );
    expect(out).toEqual({
      en: { name: "Tasting" },
      fr: { descriptionHtml: "<p>Bon </p>" },
    });
  });
});
