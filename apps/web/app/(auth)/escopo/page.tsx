"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type ScopeRow = {
  org_id: string;
  environment_id: string;
  role: string;
  org_name?: string;
  env_name?: string;
  env_slug?: string;
};

/**
 * Seletor de escopo pós-login quando N>1 pares (B-005).
 * Lista apenas os pares do usuário autenticado — GET /api/session/scope.
 */
export default function SeletorEscopoPage() {
  const router = useRouter();
  const [scopes, setScopes] = useState<ScopeRow[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const r = await fetch("/api/session/scope", {
        headers: { Accept: "application/json", "X-NetOps-Client": "browser" },
      });
      if (cancelled) return;
      if (r.status === 401) {
        router.replace("/login");
        return;
      }
      if (!r.ok) {
        setErro("Não foi possível carregar os escopos.");
        setScopes([]);
        return;
      }
      const body = (await r.json()) as { scopes?: ScopeRow[] };
      const lista = body.scopes ?? [];
      if (lista.length === 0) {
        router.replace("/sem-escopo");
        return;
      }
      if (lista.length === 1) {
        const unico = lista[0]!;
        const put = await fetch("/api/session/scope", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            org_id: unico.org_id,
            environment_id: unico.environment_id,
          }),
        });
        if (put.ok) router.replace("/painel");
        else setErro("Não foi possível ativar o escopo.");
        return;
      }
      setScopes(lista);
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  function escolher(s: ScopeRow) {
    startTransition(() => {
      void (async () => {
        setErro(null);
        const put = await fetch("/api/session/scope", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            org_id: s.org_id,
            environment_id: s.environment_id,
          }),
        });
        if (!put.ok) {
          setErro("Não foi possível ativar o escopo escolhido.");
          return;
        }
        router.replace("/painel");
      })();
    });
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6 text-[var(--netops-text)]">
      <h1 className="text-lg font-medium">Escolher escopo</h1>
      <p className="text-sm text-[var(--netops-muted)]">
        Há mais de um par organização e ambiente autorizado. Escolha com qual
        trabalhar — a plataforma não escolhe por você.
      </p>
      {erro ? (
        <p className="font-mono text-sm text-red-400" role="alert">
          {erro}
        </p>
      ) : null}
      {scopes === null ? (
        <p className="text-sm text-[var(--netops-muted)]">Carregando…</p>
      ) : (
        <ul className="space-y-2">
          {scopes.map((s) => (
            <li key={`${s.org_id}:${s.environment_id}`}>
              <button
                type="button"
                disabled={pending}
                onClick={() => escolher(s)}
                className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-card)] px-4 py-3 text-left text-sm hover:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50"
              >
                <span className="block font-medium text-[var(--netops-text)]">
                  {s.org_name ?? "Organização"} · {s.env_name ?? s.env_slug ?? "Ambiente"}
                </span>
                <span className="mt-1 block text-xs text-[var(--netops-muted)]">perfil: {s.role}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
