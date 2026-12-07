"use client";

import { useState, type FormEvent } from "react";
import type { PublicMenuCard } from "@/lib/chefchek-public-api";
import { messagesFor } from "@/messages";
import { EleganteMenuCard } from "./elegante-menu-card";

/**
 * Grupo de menús con contraseña: pide la contraseña y, si es buena, pinta
 * sus menús. No se guarda nada en el navegador: al volver se pide otra vez.
 */
export function EleganteMenuGroupUnlock({
  groupId,
  locale,
  linkQuery,
  preview,
}: {
  groupId: string;
  locale: string;
  linkQuery: string;
  preview?: string;
}) {
  const t = messagesFor(locale).menus;
  const [password, setPassword] = useState("");
  const [menus, setMenus] = useState<PublicMenuCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputId = `menu-group-${groupId}`;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/menu-groups/${encodeURIComponent(groupId)}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, preview }),
      });
      if (response.ok) {
        setMenus(((await response.json()) as { menus: PublicMenuCard[] }).menus);
      } else {
        setError(response.status === 401 ? t.wrongPassword : response.status === 429 ? t.tooMany : t.unlockError);
      }
    } catch {
      setError(t.unlockError);
    } finally {
      setPending(false);
    }
  }

  if (menus) {
    return menus.length === 0 ? (
      <p className="carta-empty">{t.noMenus}</p>
    ) : (
      <ul className="menu-cards">
        {menus.map((m) => (
          <EleganteMenuCard key={m.slug} menu={m} locale={locale} linkQuery={linkQuery} />
        ))}
      </ul>
    );
  }

  return (
    <form className="menu-unlock" onSubmit={handleSubmit}>
      <p>{t.lockedHint}</p>
      <label htmlFor={inputId}>{t.password}</label>
      <div className="menu-unlock-row">
        <input
          id={inputId}
          type="password"
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          maxLength={100}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
        />
        <button type="submit" disabled={pending || !password}>
          {t.unlock}
        </button>
      </div>
      {error && (
        <p id={`${inputId}-error`} role="alert" className="menu-unlock-error">
          {error}
        </p>
      )}
    </form>
  );
}
