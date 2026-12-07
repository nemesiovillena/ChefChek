import type { ReactNode } from "react";
import "@/templates/elegante/elegante.css";

/** Cada web es su propio documento, con el idioma de la página. */
export default async function SiteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <html lang={locale}>
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
