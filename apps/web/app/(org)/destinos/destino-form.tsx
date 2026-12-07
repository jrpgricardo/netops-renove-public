"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

const ERRO_GENERICO =
  "Não foi possível cadastrar o destino. Verifique o host e tente novamente.";

/**
 * Cadastro de destino autorizado (camada tenant ADR-0020).
 * Preferência Fase B: kind=host (host exato).
 */
export function DestinoCreateForm() {
  const router = useRouter();
  const erroId = useId();
  const [value, setValue] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErro(null);
    setOk(null);
    setPendente(true);
    const host = value.trim();

    void (async () => {
      try {
        const res = await fetch("/api/authorized-destinations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-NetOps-Client": "browser",
          },
          credentials: "same-origin",
          body: JSON.stringify({ kind: "host", value: host, priority: 100 }),
        });

        if (res.status === 201) {
          setOk("Destino autorizado cadastrado no escopo ativo.");
          setValue("");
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
      data-testid="destino-create-form"
    >
      <h2 className="text-base font-medium">Autorizar host</h2>
      <p className="text-xs text-[var(--netops-muted)]">
        Host ou IP exato (kind=host) no ambiente ativo. Sem curinga e sem faixa ampla nesta tela —
        use a API só se a política exigir prefix/domain.
      </p>

      <label className="block text-sm text-[var(--netops-muted)]">
        Host de gerência
        <input
          name="host"
          required
          maxLength={512}
          value={value}
          disabled={pendente}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="hostname ou endereço"
          aria-describedby={erro ? erroId : undefined}
          className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 font-mono text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none disabled:opacity-60"
        />
      </label>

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
        {pendente ? "Gravando…" : "Autorizar no ambiente"}
      </button>
    </form>
  );
}
