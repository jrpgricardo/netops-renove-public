"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AUTH_METHODS, METHODS, type AuthMethod } from "@/lib/vault/methods.js";

const ERRO_GENERICO = "Não foi possível cadastrar a credencial. Verifique os dados e tente novamente.";

/**
 * Formulário de criação de credencial (escrita única).
 * Segredos nunca são ecoados em tela, log ou mensagem de erro.
 * `https_basic`: username + password (RouterOS REST).
 */
export function CredencialCreateForm() {
  const router = useRouter();
  const erroId = useId();
  const [alias, setAlias] = useState("");
  const [authMethod, setAuthMethod] = useState<AuthMethod>("https_basic");
  const [secret, setSecret] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);

  const isBasic = authMethod === "https_basic";

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErro(null);
    setOk(null);
    setPendente(true);

    const aliasEnvio = alias.trim();
    const body = isBasic
      ? {
          alias: aliasEnvio,
          authMethod,
          username: username.trim(),
          password,
        }
      : {
          alias: aliasEnvio,
          authMethod,
          secret,
        };

    setSecret("");
    setPassword("");

    void (async () => {
      try {
        const res = await fetch("/api/credentials", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-NetOps-Client": "browser",
          },
          credentials: "same-origin",
          body: JSON.stringify(body),
        });

        if (res.status === 201) {
          const resp = (await res.json()) as { alias?: string };
          setOk(`Credencial “${resp.alias ?? aliasEnvio}” cadastrada. O segredo não é recuperável.`);
          setAlias("");
          setUsername("");
          router.refresh();
          return;
        }

        setErro(ERRO_GENERICO);
      } catch {
        setErro(ERRO_GENERICO);
      } finally {
        setPendente(false);
      }
    })();
  }

  return (
    <form
      onSubmit={onSubmit}
      className="netops-card max-w-lg space-y-3"
      autoComplete="off"
      data-testid="credencial-create-form"
    >
      <h2 className="text-base font-medium">Cadastrar credencial</h2>
      <p className="text-xs text-[var(--netops-muted)]">
        O valor é gravado uma vez no cofre e nunca reexibido (SR-007, SR-008). Para RouterOS REST
        somente leitura, use HTTPS Basic Auth (usuário e senha de console RO).
      </p>

      <label className="block text-sm text-[var(--netops-muted)]">
        Apelido
        <input
          name="alias"
          required
          minLength={2}
          maxLength={64}
          value={alias}
          disabled={pendente}
          onChange={(e) => setAlias(e.target.value)}
          autoComplete="off"
          className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 font-mono text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none disabled:opacity-60"
        />
      </label>

      <label className="block text-sm text-[var(--netops-muted)]">
        Tipo de autenticação
        <select
          name="authMethod"
          value={authMethod}
          disabled={pendente}
          onChange={(e) => setAuthMethod(e.target.value as AuthMethod)}
          className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none disabled:opacity-60"
        >
          {AUTH_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHODS[m].label}
            </option>
          ))}
        </select>
      </label>

      {isBasic ? (
        <>
          <label className="block text-sm text-[var(--netops-muted)]">
            Usuário (console RouterOS)
            <input
              name="username"
              required
              maxLength={128}
              value={username}
              disabled={pendente}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 font-mono text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none disabled:opacity-60"
            />
          </label>
          <label className="block text-sm text-[var(--netops-muted)]">
            Senha (uma única vez)
            <input
              name="password"
              type="password"
              required
              value={password}
              disabled={pendente}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              aria-describedby={erro ? erroId : undefined}
              className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none disabled:opacity-60"
            />
          </label>
        </>
      ) : (
        <label className="block text-sm text-[var(--netops-muted)]">
          Segredo (uma única vez)
          <input
            name="secret"
            type="password"
            required
            value={secret}
            disabled={pendente}
            onChange={(e) => setSecret(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
            aria-describedby={erro ? erroId : undefined}
            className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none disabled:opacity-60"
          />
        </label>
      )}

      {erro ? (
        <div id={erroId} role="alert" aria-live="assertive" className="text-sm text-red-400">
          {erro}
        </div>
      ) : null}
      {ok ? (
        <div role="status" aria-live="polite" className="text-sm text-[var(--netops-accent-soft)]">
          {ok}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={pendente}
        className="rounded bg-[var(--netops-accent-strong)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60"
      >
        {pendente ? "Gravando…" : "Cadastrar no cofre"}
      </button>
    </form>
  );
}
