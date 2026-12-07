/** Textos fijos de las plantillas, por idioma. El español es la base. */
export interface SiteMessages {
  sections: Record<string, string>;
  languages: string;
  preview: string;
  rights: string;
  carta: {
    filterTitle: string;
    filterHint: string;
    clear: string;
    unknownHidden: string;
    noMatches: string;
    empty: string;
    allergens: string;
    noAllergens: string;
    perKg: string;
    askPrice: string;
  };
  menus: {
    empty: string;
    from: string;
    until: string;
    days: string;
    schedule: string;
    viewMenu: string;
    viewPdf: string;
    back: string;
    lockedHint: string;
    password: string;
    unlock: string;
    wrongPassword: string;
    tooMany: string;
    unlockError: string;
    noMenus: string;
  };
  /** Nombres de los 14 alérgenos, en el orden de sus IDs (1 = gluten). */
  allergenNames: string[];
}

const MESSAGES: Record<string, SiteMessages> = {
  es: {
    sections: { carta: "Carta", menus: "Menús", galeria: "Galería", espacios: "Espacios", experiencias: "Experiencias", reservas: "Reservas", contacto: "Contacto", resenas: "Reseñas" },
    languages: "Idiomas",
    preview: "Vista previa: esta web todavía no está publicada",
    rights: "Todos los derechos reservados",
    carta: { filterTitle: "Sin estos alérgenos", filterHint: "Marca lo que no puedes tomar y ocultamos los platos que lo llevan.", clear: "Quitar filtro", unknownHidden: "Ocultamos también los platos cuyos alérgenos no están confirmados: pregunta al personal.", noMatches: "Ningún plato de esta carta cumple el filtro.", empty: "La carta estará disponible muy pronto.", allergens: "Alérgenos", noAllergens: "Sin alérgenos", perKg: "/kg", askPrice: "Según mercado" },
    menus: { empty: "Pronto publicaremos nuestros menús.", from: "Desde el", until: "Hasta el", days: "Días", schedule: "Horario", viewMenu: "Ver menú", viewPdf: "Descargar en PDF", back: "Todos los menús", lockedHint: "Escribe la contraseña que te hemos dado para ver estos menús.", password: "Contraseña", unlock: "Ver menús", wrongPassword: "La contraseña no es correcta.", tooMany: "Demasiados intentos. Prueba dentro de unos minutos.", unlockError: "No se han podido cargar los menús. Inténtalo de nuevo.", noMenus: "No hay menús disponibles ahora mismo." },
    allergenNames: ["Gluten", "Crustáceos", "Huevos", "Pescado", "Cacahuetes", "Soja", "Lácteos", "Apio", "Mostaza", "Sésamo", "Sulfitos", "Altramuces", "Moluscos", "Frutos de cáscara"],
  },
  en: {
    sections: { carta: "Menu", menus: "Set menus", galeria: "Gallery", espacios: "Spaces", experiencias: "Experiences", reservas: "Book a table", contacto: "Contact", resenas: "Reviews" },
    languages: "Languages",
    preview: "Preview: this website is not published yet",
    rights: "All rights reserved",
    carta: { filterTitle: "Without these allergens", filterHint: "Tick what you can't eat and we'll hide the dishes that contain it.", clear: "Clear filter", unknownHidden: "Dishes whose allergens are not confirmed are hidden too: please ask our staff.", noMatches: "No dish on this menu matches the filter.", empty: "Our menu will be available very soon.", allergens: "Allergens", noAllergens: "No allergens", perKg: "/kg", askPrice: "Market price" },
    menus: { empty: "Our set menus will be published soon.", from: "From", until: "Until", days: "Days", schedule: "Hours", viewMenu: "See menu", viewPdf: "Download PDF", back: "All set menus", lockedHint: "Enter the password we gave you to see these menus.", password: "Password", unlock: "See menus", wrongPassword: "The password is not correct.", tooMany: "Too many attempts. Please try again in a few minutes.", unlockError: "The menus could not be loaded. Please try again.", noMenus: "No menus are available right now." },
    allergenNames: ["Gluten", "Crustaceans", "Eggs", "Fish", "Peanuts", "Soy", "Milk", "Celery", "Mustard", "Sesame", "Sulphites", "Lupin", "Molluscs", "Tree nuts"],
  },
  fr: {
    sections: { carta: "Carte", menus: "Menus", galeria: "Galerie", espacios: "Espaces", experiencias: "Expériences", reservas: "Réserver", contacto: "Contact", resenas: "Avis" },
    languages: "Langues",
    preview: "Aperçu : ce site n'est pas encore publié",
    rights: "Tous droits réservés",
    carta: { filterTitle: "Sans ces allergènes", filterHint: "Cochez ce que vous ne pouvez pas manger et nous masquons les plats qui en contiennent.", clear: "Effacer le filtre", unknownHidden: "Les plats dont les allergènes ne sont pas confirmés sont aussi masqués : demandez à notre équipe.", noMatches: "Aucun plat de cette carte ne correspond au filtre.", empty: "Notre carte sera bientôt disponible.", allergens: "Allergènes", noAllergens: "Sans allergènes", perKg: "/kg", askPrice: "Selon le marché" },
    menus: { empty: "Nos menus seront bientôt publiés.", from: "À partir du", until: "Jusqu'au", days: "Jours", schedule: "Horaires", viewMenu: "Voir le menu", viewPdf: "Télécharger le PDF", back: "Tous les menus", lockedHint: "Saisissez le mot de passe que nous vous avons donné pour voir ces menus.", password: "Mot de passe", unlock: "Voir les menus", wrongPassword: "Le mot de passe est incorrect.", tooMany: "Trop de tentatives. Réessayez dans quelques minutes.", unlockError: "Impossible de charger les menus. Réessayez.", noMenus: "Aucun menu disponible pour le moment." },
    allergenNames: ["Gluten", "Crustacés", "Œufs", "Poisson", "Arachides", "Soja", "Lait", "Céleri", "Moutarde", "Sésame", "Sulfites", "Lupin", "Mollusques", "Fruits à coque"],
  },
  de: {
    sections: { carta: "Speisekarte", menus: "Menüs", galeria: "Galerie", espacios: "Räume", experiencias: "Erlebnisse", reservas: "Reservieren", contacto: "Kontakt", resenas: "Bewertungen" },
    languages: "Sprachen",
    preview: "Vorschau: Diese Website ist noch nicht veröffentlicht",
    rights: "Alle Rechte vorbehalten",
    carta: { filterTitle: "Ohne diese Allergene", filterHint: "Kreuzen Sie an, was Sie nicht essen dürfen, und wir blenden die Gerichte damit aus.", clear: "Filter löschen", unknownHidden: "Gerichte mit unbestätigten Allergenen werden ebenfalls ausgeblendet: Bitte fragen Sie unser Personal.", noMatches: "Kein Gericht dieser Karte passt zum Filter.", empty: "Unsere Speisekarte ist bald verfügbar.", allergens: "Allergene", noAllergens: "Ohne Allergene", perKg: "/kg", askPrice: "Tagespreis" },
    menus: { empty: "Unsere Menüs werden bald veröffentlicht.", from: "Ab", until: "Bis", days: "Tage", schedule: "Uhrzeit", viewMenu: "Menü ansehen", viewPdf: "Als PDF herunterladen", back: "Alle Menüs", lockedHint: "Geben Sie das Passwort ein, das wir Ihnen gegeben haben, um diese Menüs zu sehen.", password: "Passwort", unlock: "Menüs ansehen", wrongPassword: "Das Passwort ist nicht korrekt.", tooMany: "Zu viele Versuche. Bitte versuchen Sie es in einigen Minuten erneut.", unlockError: "Die Menüs konnten nicht geladen werden. Bitte erneut versuchen.", noMenus: "Derzeit sind keine Menüs verfügbar." },
    allergenNames: ["Gluten", "Krebstiere", "Eier", "Fisch", "Erdnüsse", "Soja", "Milch", "Sellerie", "Senf", "Sesam", "Sulfite", "Lupinen", "Weichtiere", "Schalenfrüchte"],
  },
  ca: {
    sections: { carta: "Carta", menus: "Menús", galeria: "Galeria", espacios: "Espais", experiencias: "Experiències", reservas: "Reserves", contacto: "Contacte", resenas: "Ressenyes" },
    languages: "Idiomes",
    preview: "Previsualització: aquest web encara no està publicat",
    rights: "Tots els drets reservats",
    carta: { filterTitle: "Sense aquests al·lèrgens", filterHint: "Marca el que no pots menjar i amaguem els plats que en porten.", clear: "Treure el filtre", unknownHidden: "També amaguem els plats amb al·lèrgens no confirmats: pregunta al personal.", noMatches: "Cap plat d'aquesta carta compleix el filtre.", empty: "La carta estarà disponible molt aviat.", allergens: "Al·lèrgens", noAllergens: "Sense al·lèrgens", perKg: "/kg", askPrice: "Segons mercat" },
    menus: { empty: "Aviat publicarem els nostres menús.", from: "Des del", until: "Fins al", days: "Dies", schedule: "Horari", viewMenu: "Veure el menú", viewPdf: "Descarregar en PDF", back: "Tots els menús", lockedHint: "Escriu la contrasenya que t'hem donat per veure aquests menús.", password: "Contrasenya", unlock: "Veure menús", wrongPassword: "La contrasenya no és correcta.", tooMany: "Massa intents. Torna-ho a provar d'aquí a uns minuts.", unlockError: "No s'han pogut carregar els menús. Torna-ho a provar.", noMenus: "Ara mateix no hi ha menús disponibles." },
    allergenNames: ["Gluten", "Crustacis", "Ous", "Peix", "Cacauets", "Soja", "Làctics", "Api", "Mostassa", "Sèsam", "Sulfits", "Tramussos", "Mol·luscs", "Fruits de closca"],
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
