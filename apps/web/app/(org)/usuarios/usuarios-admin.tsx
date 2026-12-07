"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Row = {
  id: string;
  login: string;
  role: string;
  env_slug: string;
  environment_id: string;
  status: string;
};

const ROLES = ["admin_plataforma", "admin_tenant", "operador", "leitor", "aprovador"] as const;

export function UsuariosAdmin({
  rows,
  environmentId,
  podeCriar,
  podeMembership,
}: {
  rows: Row[];
  environmentId: string;
  podeCriar: boolean;
  podeMembership: boolean;
}) {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<(typeof ROLES)[number]>("leitor");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [memberUserId, setMemberUserId] = useState("");
  const [memberRole, setMemberRole] = useState<(typeof ROLES)[number] | "">("operador");

  async function criar() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch("/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ login, password, role }),
      });
      const j = (await r.json()) as { erro?: string; error?: string };
      if (!r.ok) {
        setErro(j.erro ?? j.error ?? "falha_ao_criar");
        return;
      }
      setLogin("");
      setPassword("");
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }

  async function atribuir() {
    if (!memberUserId || !memberRole) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/users/${memberUserId}/membership`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          environmentId,
          role: memberRole,
          unitRestriction: [],
        }),
      });
      const j = (await r.json()) as { erro?: string; error?: string };
      if (!r.ok) {
        setErro(j.erro ?? j.error ?? "falha_membership");
        return;
      }
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="usuarios-admin">
      {erro ? (
        <p className="text-sm text-[var(--netops-danger)]" role="alert">
          {erro}
        </p>
      ) : null}

      {podeCriar ? (
        <section className="netops-card space-y-3" aria-labelledby="criar-user">
          <h2 id="criar-user" className="text-sm font-medium">
            Criar usuário
          </h2>
          <p className="text-xs text-[var(--netops-muted)]">
            O segredo nunca é exibido depois — só na criação.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-[var(--netops-muted)]">
              Login
              <input
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
                autoComplete="off"
              />
            </label>
            <label className="text-xs text-[var(--netops-muted)]">
              Segredo inicial
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
                autoComplete="new-password"
              />
            </label>
            <label className="text-xs text-[var(--netops-muted)]">
              Perfil (ambiente ativo)
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as (typeof ROLES)[number])}
                className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={ocupado || login.trim().length < 3 || !password}
            onClick={() => void criar()}
            className="netops-btn-primary"
          >
            Criar
          </button>
        </section>
      ) : null}

      {podeMembership ? (
        <section className="netops-card space-y-3" aria-labelledby="member-titulo">
          <h2 id="member-titulo" className="text-sm font-medium">
            Atribuir perfil no ambiente ativo
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-[var(--netops-muted)]">
              Usuário
              <select
                value={memberUserId}
                onChange={(e) => setMemberUserId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
              >
                <option value="">—</option>
                {[...new Map(rows.map((r) => [r.id, r.login])).entries()].map(([id, login]) => (
                  <option key={id} value={id}>
                    {login}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-[var(--netops-muted)]">
              Perfil
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as (typeof ROLES)[number])}
                className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={ocupado || !memberUserId || !memberRole}
            onClick={() => void atribuir()}
            className="netops-btn-primary"
          >
            Atribuir
          </button>
        </section>
      ) : null}

      <div className="netops-card overflow-x-auto">
        <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
          <thead>
            <tr className="bg-[var(--netops-bg)] text-left">
              <th className="border border-[var(--netops-border)] px-3 py-2">Login</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Perfil</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Ambiente</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.id}-${r.env_slug}`}>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{r.login}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2">{r.role}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{r.env_slug}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2">
                  [{r.status === "ativo" ? "ATIVO" : "DESATIVADO"}] {r.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
