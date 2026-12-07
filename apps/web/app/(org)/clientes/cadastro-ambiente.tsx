"use client";

import { useState } from "react";

const KINDS = [
  { value: "producao", label: "Produção" },
  { value: "homologacao", label: "Homologação" },
  { value: "laboratorio", label: "Laboratório" },
  { value: "outro", label: "Outro" },
] as const;

/** Cadastro de ambiente na organização ativa. A API audita e recusa slug inválido sem ecoar o valor. */
export function CadastroAmbiente() {
  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("outro");
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setMensagem(null);
    try {
      const res = await fetch("/api/environments", {
        method: "POST",
        headers: { "content-type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ name: nome, slug, kind }),
      });
      if (res.status === 201) {
        setNome("");
        setSlug("");
        setMensagem("Ambiente cadastrado. Troque o escopo para passar a trabalhar nele.");
        return;
      }
      if (res.status === 403) {
        setMensagem("Seu perfil não pode cadastrar ambiente.");
        return;
      }
      setMensagem("Não foi possível cadastrar. Confira nome, slug e se ele já existe.");
    } catch {
      setMensagem("Não foi possível cadastrar.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} className="netops-card space-y-3" data-testid="cadastro-ambiente">
      <h2 className="text-sm font-medium">Cadastrar ambiente</h2>
      <p className="text-sm text-[var(--netops-muted)]">
        O ambiente entra na organização deste login. Não cria outra organização.
      </p>
      <label className="block text-sm">
        Nome
        <input
          required
          minLength={2}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        Slug
        <input
          required
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]"
          className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 font-mono"
        />
      </label>
      <label className="block text-sm">
        Tipo
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as (typeof KINDS)[number]["value"])}
          className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2"
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="netops-btn-primary" disabled={ocupado}>
        {ocupado ? "Cadastrando…" : "Cadastrar ambiente"}
      </button>
      {mensagem ? <p className="text-sm">{mensagem}</p> : null}
    </form>
  );
}
