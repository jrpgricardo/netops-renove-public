"use client";

import { FormEvent, createElement, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  codigoErroApi,
  itensChecklistSc134Ui,
  mensagemErroPrecheckAutomacao,
  mensagemRecusaAcao,
  textoBannerSc134Inativo,
} from "@/lib/automacao/erros-ui.js";
import { isRouterOsVlanPlaybookSlug } from "@/lib/automacao/routeros-playbook-slugs.js";
import { BatfishPlanoPainel } from "./batfish-plano-painel.js";

type Status =
  | "rascunho" | "aguardando_aprovacao" | "requer_revisao" | "aprovado" | "reprovado"
  | "expirado" | "cancelado" | "em_execucao" | "executado" | "executado_parcial"
  | "falhou" | "pos_checagem_falhou" | "cancelado_execucao";
type Plano = {
  id: string;
  status: Status;
  intent_text?: string;
  plan_structured?: { target?: string; steps?: string[]; parameters?: Record<string, unknown>; impact_summary?: string };
  impact_summary?: Record<string, unknown> | null;
  conflicts?: { code?: string; codigo?: string; severity?: string; message?: string; description?: string }[];
  has_blocking_conflicts?: boolean;
  created_by?: string;
  /** ADR-0039 C — somente leitura; nunca no body de create. */
  sod_policy?: "lab_rbac" | "strict";
  awareness_confirmed_at?: string | null;
  expires_at?: string | null;
  created_at?: string;
};
type Device = { id: string; name: string };
type Janela = { id: string; starts_at: string; ends_at: string; justification: string };
export type IntencaoRollbackUi = {
  status: string;
  created_at: string;
  updated_at: string;
  execution_id: string;
  compensation_execution_id: string | null;
  correlation_id: string;
  diagnostico: string;
};
type Execucao = {
  id: string;
  status: string;
  plan_id: string;
  created_at?: string;
  compensates_execution_id?: string | null;
  awx_job_id?: string | null;
  rollback_intent?: IntencaoRollbackUi | null;
};

export type ExecucaoLista = {
  id: string;
  plan_id: string;
  created_at: string;
  status: string;
  compensates_execution_id?: string | null;
};

export const CONSULTA_EXECUCAO_ERRO = "Não foi possível consultar a execução.";

/** A consulta já devolve a ida mais recente na primeira linha. O cliente não reordena nem pula compensação. */
export function desfechoConsulta(args: {
  pedidoPlanoId: string;
  planoAtualId: string;
  listaOk: boolean;
  items: readonly ExecucaoLista[];
  detalheOk: boolean;
  detalhe: Execucao | null;
}): "ignorar" | { tipo: "vazia" } | { tipo: "erro" } | { tipo: "pronta"; execucao: Execucao } {
  if (args.pedidoPlanoId !== args.planoAtualId) return "ignorar";
  if (!args.listaOk) return { tipo: "erro" };
  const primeira = args.items[0];
  if (!primeira) return { tipo: "vazia" };
  if (primeira.plan_id !== args.pedidoPlanoId || primeira.compensates_execution_id) return { tipo: "erro" };
  if (!args.detalheOk || !args.detalhe || args.detalhe.id !== primeira.id || args.detalhe.plan_id !== args.pedidoPlanoId || args.detalhe.compensates_execution_id) {
    return { tipo: "erro" };
  }
  return { tipo: "pronta", execucao: args.detalhe };
}

export function PainelIntencaoRollback({ intent }: { intent: IntencaoRollbackUi }) {
  return createElement(
    "section",
    { "data-testid": "rollback-intent", className: "space-y-1 text-sm text-[var(--netops-muted)]" },
    createElement("p", null, intent.diagnostico),
    createElement("p", null, `Estado da intenção: ${intent.status}`),
    createElement("p", null, `Execução de origem: ${intent.execution_id}`),
    createElement("p", null, `Compensação: ${intent.compensation_execution_id ?? "não indicada"}`),
    createElement("p", null, `Correlação: ${intent.correlation_id}`),
    createElement("p", null, `Criada em: ${intent.created_at}`),
    createElement("p", null, `Atualizada em: ${intent.updated_at}`),
  );
}
type CatalogPlaybook = {
  id: string;
  slug: string;
  command_class: string;
  platforms: string[];
  homologation_status: string;
};

export const statusLabel: Record<Status, string> = {
  rascunho: "Rascunho",
  aguardando_aprovacao: "Aguardando aprovação",
  requer_revisao: "Requer revisão",
  aprovado: "Aprovado",
  reprovado: "Reprovado",
  expirado: "Expirado",
  cancelado: "Cancelado",
  em_execucao: "Em execução",
  executado: "Executado",
  executado_parcial: "Executado parcial",
  falhou: "Falhou",
  pos_checagem_falhou: "Pós-checagem falhou",
  cancelado_execucao: "Execução cancelada",
};
export const statusStyle: Record<Status, string> = {
  rascunho: "border-[var(--netops-border)] text-[var(--netops-muted)]",
  aguardando_aprovacao: "border-amber-700 text-amber-800 dark:border-amber-600 dark:text-amber-300",
  requer_revisao: "border-orange-700 text-orange-800 dark:border-orange-600 dark:text-orange-300",
  aprovado: "border-[var(--netops-accent)] text-[var(--netops-accent-soft)]",
  reprovado: "border-red-700 text-red-800 dark:text-red-300",
  expirado: "border-[var(--netops-border)] text-[var(--netops-muted)]",
  cancelado: "border-[var(--netops-border)] text-[var(--netops-muted)]",
  em_execucao: "border-sky-700 text-sky-800 dark:border-sky-600 dark:text-sky-300",
  executado: "border-[var(--netops-accent-soft)] text-[var(--netops-accent-soft)]",
  executado_parcial: "border-amber-600 text-amber-800 dark:border-amber-500 dark:text-amber-200",
  falhou: "border-red-700 text-red-800 dark:border-red-600 dark:text-red-300",
  pos_checagem_falhou: "border-red-700 text-red-800 dark:border-red-600 dark:text-red-300",
  cancelado_execucao: "border-[var(--netops-border)] text-[var(--netops-muted)]",
};
export function asPlano(value: unknown): Plano {
  if (!value || typeof value !== "object") throw new Error("Resposta inválida.");
  return value as Plano;
}
export function asPlanos(value: unknown): Plano[] {
  if (Array.isArray(value)) return value as Plano[];
  if (value && typeof value === "object" && "items" in value && Array.isArray(value.items)) return value.items as Plano[];
  throw new Error("Resposta inválida.");
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      data-testid="automacao-status"
      className={`inline-flex rounded border px-2 py-1 text-xs font-medium ${statusStyle[status] ?? "border-[var(--netops-border)] text-[var(--netops-muted)]"}`}
    >
      {statusLabel[status] ?? status}
    </span>
  );
}

function Erro({ message }: { message: string | null }) {
  return message ? (
    <p
      role="alert"
      className="border border-red-800 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200"
    >
      {message}
    </p>
  ) : null;
}

function PainelSc134Operacional({ contexto }: { contexto: "preview" | "executar" }) {
  const titulo =
    contexto === "preview"
      ? "SC-134-R é leitura. SC-134 é escrita com sessão própria."
      : "SC-134 (escrita) — sessão própria ainda não autorizada.";
  return (
    <div
      role="status"
      data-testid="sc134-operacional-banner"
      className="space-y-2 border border-amber-800/80 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/25 dark:text-amber-100"
    >
      <p className="font-medium">{titulo}</p>
      <p className="text-xs text-amber-800/90 dark:text-amber-200/90">{textoBannerSc134Inativo()}</p>
      <ul className="list-disc space-y-1 pl-5 text-xs text-amber-800/80 dark:text-amber-200/80">
        {itensChecklistSc134Ui().map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="text-xs text-[var(--netops-muted)]">
        A leitura SC-134-R não libera WRITE, firewall nem outras operações. A escrita SC-134
        exige sessão de escrita própria e autorizada. Não altere firewall nem cadastre WRITE por esta tela.
      </p>
    </div>
  );
}

function bridgeVlanSummary(parameters: Record<string, unknown> | undefined): string | null {
  if (!parameters || typeof parameters.vlan_id !== "number" || typeof parameters.bridge !== "string") {
    return null;
  }
  const tagged = Array.isArray(parameters.tagged) ? parameters.tagged.join(",") : "";
  const untagged = Array.isArray(parameters.untagged) ? parameters.untagged.join(",") : "";
  const name = typeof parameters.name === "string" ? parameters.name : "";
  const state = typeof parameters.state === "string" ? parameters.state : "";
  return [
    `bridge=${parameters.bridge}`,
    `vlan_id=${parameters.vlan_id}`,
    state ? `state=${state}` : null,
    name ? `name=${name}` : null,
    tagged ? `tagged=${tagged}` : null,
    untagged ? `untagged=${untagged}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function textoSodPolicy(valor: string | null | undefined): string {
  if (valor === "lab_rbac") return "Política de laboratório: autorização por papéis.";
  if (valor === "strict") return "Política estrita de segregação de funções.";
  return "Política não informada";
}

export function TextoSodPolicy({ valor }: { valor?: string | null | undefined }) {
  return createElement(
    "p",
    { "data-testid": "sod-policy", className: "text-xs text-[var(--netops-muted)]" },
    textoSodPolicy(valor),
  );
}

function Preview({ plano }: { plano: Plano }) {
  const steps = plano.plan_structured?.steps ?? [];
  const impact = plano.plan_structured?.impact_summary;
  const vlanLine = bridgeVlanSummary(plano.plan_structured?.parameters);
  return (
    <section
      id="preview"
      aria-labelledby="preview-heading"
      className="netops-card space-y-3"
      data-testid="painel-preview"
    >
      <h2 id="preview-heading" className="text-base font-medium">Preview operacional</h2>
      <p className="text-sm text-[var(--netops-muted)]">{impact ?? "A proposta será validada antes de qualquer execução."}</p>
      <TextoSodPolicy valor={plano.sod_policy} />
      {vlanLine ? (
        <>
          <p data-testid="bridge-vlan-params" className="text-sm text-[var(--netops-text)]">
            Parâmetros bridge-vlan: {vlanLine}
          </p>
          <PainelSc134Operacional contexto="preview" />
        </>
      ) : null}
      {steps.length > 0 && (
        <ol className="list-decimal space-y-2 pl-5 text-sm text-[var(--netops-muted)]">
          {steps.map((step, i) => <li key={`${i}-${step}`}>{step}</li>)}
        </ol>
      )}
      {plano.conflicts?.length ? (
        <div className="border-l-2 border-amber-600 pl-3 text-sm text-amber-900 dark:text-amber-200">
          <h3 className="font-medium">Pontos de atenção</h3>
          <ul className="mt-1 list-disc pl-5">{plano.conflicts.map((c, i) => {
            const code = c.codigo ?? c.code;
            const texto = c.message ?? c.description
              ?? (code ? mensagemErroPrecheckAutomacao(code) : "A proposta requer revisão.");
            return (
              <li key={`${code ?? "conflito"}-${i}`}>
                {code ? `${code}: ` : ""}{texto}
              </li>
            );
          })}</ul>
        </div>
      ) : null}
      <p className="text-xs text-[var(--netops-muted)]">A configuração interna e credenciais não são exibidas nesta tela.</p>
    </section>
  );
}

function PlanoActions({
  plano, onChange, podeAprovar, podeExecutar,
}: {
  plano: Plano; onChange: () => void; podeAprovar: boolean; podeExecutar: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const emCurso = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [playbookId, setPlaybookId] = useState("");
  const [playbooks, setPlaybooks] = useState<CatalogPlaybook[]>([]);
  const [playbooksLoaded, setPlaybooksLoaded] = useState(false);
  const [windowId, setWindowId] = useState("");
  const [janelas, setJanelas] = useState<Janela[]>([]);
  const [execucao, setExecucao] = useState<Execucao | null>(null);
  const [consultaErro, setConsultaErro] = useState<string | null>(null);
  const planoAtual = useRef(plano.id);
  planoAtual.current = plano.id;
  const hasWarning = (plano.conflicts ?? []).some((c) => c.severity === "warning");
  const hasError = (plano.conflicts ?? []).some((c) => c.severity === "error");
  const needsAwareness = hasWarning && !hasError && !plano.awareness_confirmed_at;
  const canSubmit =
    plano.status === "rascunho" &&
    !hasError &&
    (!hasWarning || Boolean(plano.awareness_confirmed_at));

  const playbookSelecionado = useMemo(
    () => playbooks.find((pb) => pb.id === playbookId) ?? null,
    [playbooks, playbookId],
  );
  const mostrarPainelSc134 =
    playbookSelecionado != null && isRouterOsVlanPlaybookSlug(playbookSelecionado.slug);

  useEffect(() => {
    const pedido = plano.id;
    let ativo = true;
    setConsultaErro(null);
    setExecucao(null);
    void (async () => {
      const lista = await fetch(
        `/api/automacao/execucoes?page=1&plan_id=${encodeURIComponent(pedido)}&papel=ida`,
        { cache: "no-store" },
      );
      if (!ativo || planoAtual.current !== pedido) return;
      if (!lista.ok) {
        setConsultaErro(CONSULTA_EXECUCAO_ERRO);
        setExecucao(null);
        return;
      }
      const corpo = await lista.json() as { items?: ExecucaoLista[] };
      const items = corpo.items ?? [];
      const primeira = items[0];
      if (!ativo || planoAtual.current !== pedido) return;
      if (!primeira) {
        setExecucao(null);
        setConsultaErro(null);
        return;
      }
      const detalheRes = await fetch(`/api/automacao/execucoes/${primeira.id}`, { cache: "no-store" });
      if (!ativo || planoAtual.current !== pedido) return;
      const detalhe = detalheRes.ok
        ? await detalheRes.json() as Execucao
        : null;
      const desfecho = desfechoConsulta({
        pedidoPlanoId: pedido,
        planoAtualId: planoAtual.current,
        listaOk: true,
        items,
        detalheOk: detalheRes.ok,
        detalhe,
      });
      if (!ativo || desfecho === "ignorar") return;
      if (desfecho.tipo === "erro") {
        setConsultaErro(CONSULTA_EXECUCAO_ERRO);
        setExecucao(null);
        return;
      }
      if (desfecho.tipo === "vazia") {
        setConsultaErro(null);
        setExecucao(null);
        return;
      }
      setConsultaErro(null);
      setExecucao(desfecho.execucao);
    })();
    return () => {
      ativo = false;
    };
  }, [plano.id]);

  useEffect(() => {
    const id = execucao?.id;
    if (!id || execucao.rollback_intent) return;
    let ativo = true;
    void (async () => {
      const r = await fetch(`/api/automacao/execucoes/${id}`, { cache: "no-store" });
      if (!ativo) return;
      if (!r.ok) {
        setConsultaErro(CONSULTA_EXECUCAO_ERRO);
        return;
      }
      const body = await r.json() as { rollback_intent?: IntencaoRollbackUi | null };
      const intent = body.rollback_intent;
      if (!ativo || !intent) return;
      setConsultaErro(null);
      setExecucao((atual) => (
        atual && atual.id === id ? { ...atual, rollback_intent: intent } : atual
      ));
    })();
    return () => {
      ativo = false;
    };
  }, [execucao?.id, execucao?.rollback_intent]);

  useEffect(() => {
    if (plano.status !== "aprovado" && plano.status !== "em_execucao") return;
    void (async () => {
      const r = await fetch("/api/automacao/janelas", { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json() as { items?: Janela[] };
      setJanelas(data.items ?? []);
    })();
  }, [plano.status]);

  useEffect(() => {
    if (plano.status !== "aprovado") return;
    void (async () => {
      const r = await fetch(
        "/api/automacao/catalogo/playbooks?homologation_status=homologado&active=true",
        { cache: "no-store" },
      );
      setPlaybooksLoaded(true);
      if (!r.ok) {
        setPlaybooks([]);
        return;
      }
      const data = await r.json() as { items?: CatalogPlaybook[] };
      setPlaybooks(data.items ?? []);
    })();
  }, [plano.status]);

  async function action(path: string, body?: object) {
    if (emCurso.current) return;
    emCurso.current = true;
    setBusy(true); setNotice(null);
    try {
      const response = await fetch(`/api/automacao/planos/${plano.id}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({})) as { code?: string; error?: string };
        throw new Error(mensagemRecusaAcao(err));
      }
      if (path === "executar") {
        const created = await response.json() as Execucao;
        setExecucao(created);
      }
      onChange();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Ocorreu um erro."); }
    finally {
      emCurso.current = false;
      setBusy(false);
    }
  }

  async function cancelarExecucao() {
    if (!execucao?.id) return;
    setBusy(true); setNotice(null);
    try {
      const r = await fetch(`/api/automacao/execucoes/${execucao.id}/cancelar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Cancelamento pela UI" }),
      });
      if (!r.ok) throw new Error("Não foi possível cancelar a execução.");
      onChange();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao cancelar.");
    } finally { setBusy(false); }
  }

  async function dispararRollback() {
    if (!execucao?.id) return;
    setBusy(true); setNotice(null);
    try {
      const r = await fetch(`/api/automacao/execucoes/${execucao.id}/rollback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      if (!r.ok) {
        const data = (await r.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
          message?: string;
        };
        const codigo = codigoErroApi(data);
        throw new Error(
          (codigo ? mensagemErroPrecheckAutomacao(codigo) : null)
          || data.message
          || "Não foi possível disparar o rollback.",
        );
      }
      const created = (await r.json()) as Execucao;
      setExecucao(created);
      onChange();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao disparar rollback.");
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <Erro message={notice} />
      {consultaErro ? (
        <p role="alert" data-testid="consulta-execucao-erro" className="border border-red-800 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-100">
          {consultaErro}
        </p>
      ) : null}
      {(plano.has_blocking_conflicts || hasError) ? (
        <div role="status" data-testid="banner-conflito" className="border border-red-700 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-100">
          Submissão bloqueada. Há conflitos impeditivos — resolva-os antes de submeter ou aprovar.
        </div>
      ) : null}
      <section
        id="aprovacao"
        aria-labelledby="aprovacao-heading"
        className="netops-card space-y-3"
        data-testid="painel-aprovacao"
      >
        <h2 id="aprovacao-heading" className="text-base font-medium">Aprovação</h2>
      {plano.status === "rascunho" && needsAwareness ? (
        <div className="border border-amber-700 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
          <p><strong>Atenção:</strong> confirme que você revisou o impacto e entende que a aprovação ainda é necessária.</p>
          <button disabled={busy} onClick={() => { void action("confirmar_ciencia"); }} className="mt-3 rounded bg-amber-700 px-3 py-2 font-medium text-white hover:bg-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:opacity-50">Confirmar ciência</button>
        </div>
      ) : null}
      {canSubmit ? <button disabled={busy} onClick={() => { void action("submeter"); }} className="rounded bg-[var(--netops-accent-strong)] px-3 py-2 font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50">Submeter para aprovação</button> : null}
      {(plano.status === "rascunho" || plano.status === "requer_revisao") ? <button disabled={busy} onClick={() => { void action("cancelar"); }} className="ml-2 rounded border border-[var(--netops-border)] px-3 py-2 text-sm hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50">Cancelar plano</button> : null}
      {plano.status === "aguardando_aprovacao" && podeAprovar ? (
        <div className="space-y-2 border border-[var(--netops-border)] p-3">
          <label htmlFor="justificativa" className="block text-sm font-medium">Justificativa da decisão</label>
          <textarea id="justificativa" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} rows={3} className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]" placeholder="Explique a decisão para a trilha de auditoria." />
          <div className="flex gap-2">
            <button disabled={busy || justificativa.trim().length < 5} onClick={() => { void action("aprovar", { justificativa }); }} className="rounded bg-[var(--netops-accent-strong)] px-3 py-2 font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50">Aprovar plano</button>
            <button disabled={busy || justificativa.trim().length < 5} onClick={() => { void action("reprovar", { justificativa }); }} className="rounded border border-red-700 px-3 py-2 font-medium text-red-800 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-300 disabled:opacity-50 dark:text-red-200 dark:hover:bg-red-950/40">Reprovar plano</button>
          </div>
          <TextoSodPolicy valor={plano.sod_policy} />
        </div>
      ) : null}
      {plano.status !== "rascunho" &&
      plano.status !== "requer_revisao" &&
      plano.status !== "aguardando_aprovacao" ? (
        <p className="text-sm text-[var(--netops-muted)]">
          Nenhuma ação de aprovação pendente neste estado.
        </p>
      ) : null}
      </section>
      <section
        id="execucao"
        aria-labelledby="execucao-heading"
        className="netops-card space-y-3"
        data-testid="painel-execucao"
      >
        <h2 id="execucao-heading" className="text-base font-medium">Execução</h2>
      {plano.status === "aprovado" && podeExecutar ? (
        <div className="space-y-2 border border-sky-900 p-3" data-testid="executar-panel">
          <h3 className="text-sm font-medium">Executar plano</h3>
          <p className="text-xs text-[var(--netops-muted)]">Sem exposição de tokens AWX ou segredos. Pré-checagem e janela são validados no servidor.</p>
          <label htmlFor="playbook_id" className="block text-sm font-medium">Playbook homologado</label>
          <select
            id="playbook_id"
            data-testid="playbook-select"
            value={playbookId}
            onChange={(e) => setPlaybookId(e.target.value)}
            className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm"
          >
            <option value="">
              {playbooksLoaded && playbooks.length === 0
                ? "Nenhum playbook homologado disponível"
                : "Selecione um playbook do catálogo"}
            </option>
            {playbooks.map((pb) => (
              <option key={pb.id} value={pb.id}>
                {pb.slug} — {pb.command_class} [{(pb.platforms ?? []).join(", ")}]
              </option>
            ))}
          </select>
          {mostrarPainelSc134 ? <PainelSc134Operacional contexto="executar" /> : null}
          <label htmlFor="window_id" className="block text-sm font-medium">Janela de mudança</label>
          <select id="window_id" value={windowId} onChange={(e) => setWindowId(e.target.value)} className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm">
            <option value="">Usar janela ativa automaticamente</option>
            {janelas.map((j) => (
              <option key={j.id} value={j.id}>{new Date(j.starts_at).toLocaleString()} — {j.justification.slice(0, 40)}</option>
            ))}
          </select>
          <button
            disabled={busy || playbookId.trim().length < 10}
            onClick={() => { void action("executar", { playbook_id: playbookId.trim(), window_id: windowId || null }); }}
            className="rounded bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-300 disabled:opacity-50"
          >
            Executar
          </button>
        </div>
      ) : null}
      {(plano.status === "em_execucao" || execucao) && podeExecutar ? (
        <button disabled={busy} onClick={() => { void cancelarExecucao(); }} className="rounded border border-amber-700 px-3 py-2 text-sm text-amber-900 hover:bg-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:opacity-50 dark:text-amber-100 dark:hover:bg-amber-950/30">
          Cancelar execução
        </button>
      ) : null}
      {execucao?.status === "pos_checagem_falhou" && podeExecutar ? (
        <button
          disabled={busy}
          onClick={() => { void dispararRollback(); }}
          data-testid="rollback-button"
          className="ml-2 rounded border border-rose-700 bg-rose-950/30 px-3 py-2 text-sm text-rose-100 hover:bg-rose-950/50 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:opacity-50"
        >
          Disparar rollback
        </button>
      ) : null}
      {execucao ? (
        <p className="text-sm text-[var(--netops-muted)]" data-testid="execucao-status">
          Execução {execucao.id}: <strong>{execucao.status === "sucesso_parcial" ? "Sucesso parcial" : execucao.status}</strong>
          {execucao.status === "sucesso_parcial" ? " (não é sucesso completo)" : null}
        </p>
      ) : null}
      {execucao?.rollback_intent ? <PainelIntencaoRollback intent={execucao.rollback_intent} /> : null}
      {plano.status !== "aprovado" &&
      plano.status !== "em_execucao" &&
      !execucao ? (
        <p className="text-sm text-[var(--netops-muted)]">
          A execução só fica disponível após aprovação do plano.
        </p>
      ) : null}
      </section>
    </div>
  );
}

export function PlanoDetalhe({
  id, podeAprovar, podeExecutar, currentUserId, podeBatfishValidar = false,
}: {
  id: string; podeAprovar: boolean; podeExecutar: boolean; currentUserId: string;
  /** B-046 · `batfish.validate` — formulário de disparo no painel. */
  podeBatfishValidar?: boolean;
}) {
  const [plano, setPlano] = useState<Plano | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setLoading(true); setError(null);
    try { const r = await fetch(`/api/automacao/planos/${id}`, { cache: "no-store" }); if (!r.ok) throw new Error("Plano não encontrado."); setPlano(asPlano(await r.json() as unknown)); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível carregar o plano."); } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [id]);
  if (loading) return <p role="status" className="text-sm text-[var(--netops-muted)]">Carregando plano…</p>;
  if (error || !plano) return <Erro message={error ?? "Plano não encontrado."} />;
  // ADR-0039 C: UI espelha servidor — mesmo ator só sob lab_rbac (+ RBAC na página).
  const mesmoAtorPermitido = plano.sod_policy === "lab_rbac";
  const podeExec = podeExecutar && (mesmoAtorPermitido || plano.created_by !== currentUserId);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href="/automacao" className="netops-link text-sm">← Voltar para automação</Link>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Plano de automação</h1>
          <StatusBadge status={plano.status} />
        </div>
        {plano.intent_text ? <p className="text-sm text-[var(--netops-muted)]">{plano.intent_text}</p> : <p className="text-sm text-[var(--netops-muted)]">Intenção omitida para este perfil.</p>}
      </header>
      <nav aria-label="Seções do plano" className="flex flex-wrap gap-2 border-b border-[var(--netops-border)] pb-2">
        {[
          { href: "#preview", label: "Preview" },
          { href: "#batfish", label: "Batfish" },
          { href: "#aprovacao", label: "Aprovação" },
          { href: "#execucao", label: "Execução" },
        ].map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="rounded px-3 py-1.5 text-sm text-[var(--netops-accent-soft)] hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          >
            {item.label}
          </a>
        ))}
      </nav>
      <Preview plano={plano} />
      <BatfishPlanoPainel planId={plano.id} podeValidar={podeBatfishValidar} />
      <PlanoActions
        plano={plano}
        onChange={() => { void load(); }}
        podeAprovar={podeAprovar && (mesmoAtorPermitido || plano.created_by !== currentUserId)}
        podeExecutar={podeExec}
      />
      {plano.status === "requer_revisao" ? (
        <button
          onClick={() =>
            window.location.assign(
              `/automacao?intencao=${encodeURIComponent(plano.intent_text ?? "")}`,
            )
          }
          className="rounded border border-[var(--netops-border)] px-3 py-2 text-sm text-[var(--netops-accent-soft)] hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
        >
          Regenerar como novo plano
        </button>
      ) : null}
    </div>
  );
}

export function PlanosLista({ devices }: { devices: Device[] }) {
  const searchParams = useSearchParams();
  const [plans, setPlans] = useState<Plano[]>([]);
  const [intent, setIntent] = useState(() => searchParams.get("intencao") ?? "");
  const [deviceId, setDeviceId] = useState(() => {
    const fromQuery = searchParams.get("dispositivo");
    if (fromQuery && devices.some((d) => d.id === fromQuery)) return fromQuery;
    return devices[0]?.id ?? "";
  });
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = async () => { setLoading(true); try { const r = await fetch("/api/automacao/planos", { cache: "no-store" }); if (!r.ok) throw new Error("Não foi possível carregar os planos."); const data: unknown = await r.json(); setPlans(asPlanos(data)); } catch (e) { setError(e instanceof Error ? e.message : "Erro ao carregar."); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, []);
  const sortedPlans = useMemo(() => plans, [plans]);
  async function create(e: FormEvent) {
    e.preventDefault(); setCreating(true); setError(null); setNotice(null);
    try { const r = await fetch("/api/automacao/planos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ intencao: intent, dispositivo_id: deviceId }) }); if (!r.ok) throw new Error("Não foi possível criar o plano."); const created = asPlano(await r.json() as unknown); setIntent(""); setNotice("Plano criado. Revise o preview antes de submeter."); await load(); if (created.id) window.location.assign(`/automacao/${created.id}`); }
    catch (e) { setError(e instanceof Error ? e.message : "Erro ao criar plano."); } finally { setCreating(false); }
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">Automação governada</h1>
        <p className="max-w-2xl text-sm text-[var(--netops-muted)]">
          Fale o que precisa no equipamento — VLAN, política de firewall, checagem. A plataforma monta
          um plano revisável. Outra pessoa aprova. Só então o playbook do catálogo aplica. O Copiloto
          não executa escrita.
        </p>
      </header>
      <Erro message={error} />
      {notice ? (
        <p
          role="status"
          className="border border-[var(--netops-border)] bg-[var(--netops-card)] px-3 py-2 text-sm text-[var(--netops-accent-soft)]"
        >
          {notice}
        </p>
      ) : null}
      <form onSubmit={(e) => { void create(e); }} className="netops-card space-y-3">
        <h2 className="font-medium">Criar plano</h2>
        <label htmlFor="intencao" className="block text-sm font-medium">Intenção operacional</label>
        <textarea
          id="intencao"
          required
          minLength={10}
          maxLength={2000}
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          rows={4}
          className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          placeholder="Ex.: Crie a VLAN 40 para o financeiro no switch de Campinas."
        />
        <p className="text-sm text-[var(--netops-muted)]">
          No piloto de escrita: VLAN em Cisco IOS-XE e política de firewall em FortiOS. Pedido fora do
          catálogo vira plano para revisão — não sobe sozinho.
        </p>
        <label htmlFor="dispositivo" className="block text-sm font-medium">Dispositivo alvo</label>
        {devices.length ? (
          <select
            id="dispositivo"
            required
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        ) : (
          <p className="text-sm text-[var(--netops-warn)]">
            Nenhum dispositivo disponível no escopo ativo.{" "}
            <a href="/dispositivos" className="netops-link">
              Cadastrar em Dispositivos
            </a>
          </p>
        )}
        <button
          type="submit"
          disabled={creating || !deviceId}
          className="rounded bg-[var(--netops-accent-strong)] px-3 py-2 font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50"
        >
          {creating ? "Criando…" : "Criar plano"}
        </button>
      </form>
      <section aria-labelledby="planos-heading" className="netops-card space-y-3">
        <h2 id="planos-heading" className="font-medium">Planos recentes</h2>
        {loading ? (
          <p role="status" className="text-sm text-[var(--netops-muted)]">Carregando planos…</p>
        ) : sortedPlans.length === 0 ? (
          <p className="border border-dashed border-[var(--netops-border)] p-4 text-sm text-[var(--netops-muted)]">
            Ainda não há planos neste escopo.
          </p>
        ) : (
          <ul className="space-y-2">
            {sortedPlans.map((p) => (
              <li key={p.id} className="rounded border border-[var(--netops-border)] p-3">
                <Link
                  href={`/automacao/${p.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 hover:bg-[var(--netops-bg)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                >
                  <span className="text-sm">
                    {p.intent_text ?? "Intenção omitida para este perfil."}
                  </span>
                  <StatusBadge status={p.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
