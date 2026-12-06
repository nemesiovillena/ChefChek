/** Textos fijos de las plantillas, por idioma. El español es la base. */
export interface SiteMessages {
  sections: Record<string, string>;
  languages: string;
  preview: string;
  rights: string;
}

const MESSAGES: Record<string, SiteMessages> = {
  es: {
    sections: { carta: "Carta", menus: "Menús", galeria: "Galería", espacios: "Espacios", experiencias: "Experiencias", reservas: "Reservas", contacto: "Contacto", resenas: "Reseñas" },
    languages: "Idiomas",
    preview: "Vista previa: esta web todavía no está publicada",
    rights: "Todos los derechos reservados",
  },
  en: {
    sections: { carta: "Menu", menus: "Set menus", galeria: "Gallery", espacios: "Spaces", experiencias: "Experiences", reservas: "Book a table", contacto: "Contact", resenas: "Reviews" },
    languages: "Languages",
    preview: "Preview: this website is not published yet",
    rights: "All rights reserved",
  },
  fr: {
    sections: { carta: "Carte", menus: "Menus", galeria: "Galerie", espacios: "Espaces", experiencias: "Expériences", reservas: "Réserver", contacto: "Contact", resenas: "Avis" },
    languages: "Langues",
    preview: "Aperçu : ce site n'est pas encore publié",
    rights: "Tous droits réservés",
  },
  de: {
    sections: { carta: "Speisekarte", menus: "Menüs", galeria: "Galerie", espacios: "Räume", experiencias: "Erlebnisse", reservas: "Reservieren", contacto: "Kontakt", resenas: "Bewertungen" },
    languages: "Sprachen",
    preview: "Vorschau: Diese Website ist noch nicht veröffentlicht",
    rights: "Alle Rechte vorbehalten",
  },
  ca: {
    sections: { carta: "Carta", menus: "Menús", galeria: "Galeria", espacios: "Espais", experiencias: "Experiències", reservas: "Reserves", contacto: "Contacte", resenas: "Ressenyes" },
    languages: "Idiomes",
    preview: "Previsualització: aquest web encara no està publicat",
    rights: "Tots els drets reservats",
  },
};

export const LANGUAGE_NAMES: Record<string, string> = {
  es: "Español",
  en: "English",
  fr: "Français",
  de: "Deutsch",
  ca: "Català",
};

export function messagesFor(locale: string): SiteMessages {
  return MESSAGES[locale] ?? MESSAGES.es;
}
