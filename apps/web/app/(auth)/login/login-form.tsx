"use client";

import { useId, useState, type FormEvent } from "react";
import { LOGIN_ERRO_GENERICO } from "@/lib/auth/login-ui-messages.js";
import { isAllowedPostLoginHref } from "@/lib/auth/post-login.js";

/**
 * Formulário de login com submit interceptado (fetch same-origin).
 *
 * Sucesso browser: API devolve 303 + Location → navegamos para o destino.
 * Falha (401/429/500): permanecemos em `/login` com mensagem genérica única
 * (SR-010) — não espelhamos códigos da API na UI.
 *
 * A rota programática (JSON + X-NetOps-Client: api → 204) permanece intacta.
 */
export function LoginForm() {
  const erroId = useId();
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErro(null);
    setPendente(true);

    const form = event.currentTarget;
    const dados = new FormData(form);
    const campo = (nome: string): string => {
      const v = dados.get(nome);
      return typeof v === "string" ? v : "";
    };
    const login = campo("login");
    const password = campo("password");

    void (async () => {
      try {
        // urlencoded + X-NetOps-Client: browser → 303 no sucesso (D1).
        // redirect:follow: no Chromium, redirect:manual vira opaqueredirect (status 0)
        // e some Location — seguir o redirect e navegar para res.url.
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "text/html, application/json",
            "X-NetOps-Client": "browser",
          },
          body: new URLSearchParams({ login, password }),
          credentials: "same-origin",
          redirect: "follow",
        });

        const origem = window.location.origin;
        if (res.redirected && res.ok && isAllowedPostLoginHref(res.url, origem)) {
          window.location.assign(res.url);
          return;
        }

        if (res.status === 303) {
          const destino = res.headers.get("Location");
          if (destino && isAllowedPostLoginHref(destino, origem)) {
            window.location.assign(destino);
            return;
          }
        }

        if (res.status === 401 || res.status === 429 || res.status === 500 || !res.ok) {
          setErro(LOGIN_ERRO_GENERICO);
          return;
        }

        setErro(LOGIN_ERRO_GENERICO);
      } catch {
        setErro(LOGIN_ERRO_GENERICO);
      } finally {
        setPendente(false);
      }
    })();
  }

  return (
    <form
      method="post"
      action="/api/auth/login"
      onSubmit={onSubmit}
      className="w-full max-w-md space-y-5 rounded-xl border border-[var(--netops-border)] bg-[var(--netops-card)] p-8 shadow-sm"
      noValidate
      data-testid="login-form"
    >
      <div className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
          Acesso seguro
        </p>
        <h2 className="text-xl font-semibold tracking-tight text-[var(--netops-text)]">
          Entrar
        </h2>
        <p className="text-sm text-[var(--netops-muted)]">
          Acesso restrito a operadores autorizados.
        </p>
      </div>

      <label className="block text-sm text-[var(--netops-muted)]">
        Identificador
        <input
          name="login"
          required
          autoComplete="username"
          disabled={pendente}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? erroId : undefined}
          className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60"
        />
      </label>
      <label className="block text-sm text-[var(--netops-muted)]">
        Segredo de acesso
        <input
          name="password"
          type="password"
          required
          autoComplete="current-password"
          disabled={pendente}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${erroId} senha-ajuda` : "senha-ajuda"}
          className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60"
        />
        <span id="senha-ajuda" className="mt-1 block text-xs text-[var(--netops-muted)]">
          Nunca recuperável. Perdeu? peça redefinição ao Administrador.
        </span>
      </label>

      {/* SR-010: role=alert só com erro — evita colidir com o announcer do Next. */}
      {erro ? (
        <div
          id={erroId}
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
          data-testid="login-erro"
          className="min-h-[1.25rem] text-sm text-red-500"
        >
          {erro}
        </div>
      ) : (
        <div id={erroId} data-testid="login-erro" className="min-h-[1.25rem]" aria-live="polite" />
      )}

      <button
        type="submit"
        disabled={pendente}
        className="w-full rounded-md bg-[var(--netops-accent-strong)] py-2.5 font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60"
      >
        {pendente ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
