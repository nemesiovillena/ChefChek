import { Plus_Jakarta_Sans } from "next/font/google";

/**
 * Letra de las webs públicas: Plus Jakarta Sans, la de warynessy.com. next/font
 * la descarga al compilar y la sirve desde la propia web, sin pedir nada a
 * Google desde el navegador del visitante.
 */
export const siteFont = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-site",
});
