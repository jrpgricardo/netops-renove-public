"use client";

import { useState } from "react";

/** Logout via POST (API 204) + redirect client-side para /login. */
export function LogoutButton({ className }: { className?: string }) {
  const [pendente, setPendente] = useState(false);

  async function onClick() {
    if (pendente) return;
    setPendente(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    } catch {
      /* ainda assim redireciona — cookie pode já estar inválido */
    }
    window.location.assign("/login");
  }

  return (
    <button
      type="button"
      onClick={() => void onClick()}
      disabled={pendente}
      className={className}
      data-testid="shell-logout"
    >
      {pendente ? "Saindo…" : "Sair"}
    </button>
  );
}
