"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { F1ReadinessPanel } from "@/components/devices/f1-readiness-panel.js";
import { DiagnosticoPainel } from "./diagnostico-painel.js";
import { FrescorPainel } from "./frescor-painel.js";
import { LinhaTempoPainel } from "./linha-tempo-painel.js";
import { NapalmConjuntoPainel } from "./napalm-conjunto-painel.js";
import { NapalmFactsPainel } from "./napalm-facts-painel.js";
import { OxidizedNodePainel } from "./oxidized-node-painel.js";
import { F2FortiosReadinessPanel } from "@/components/devices/f2-fortios-readiness-panel.js";
import { mensagemErroApi } from "@/lib/devices/erros-ui.js";
import {
  labKindDePlataforma,
  mensagemF1DeVeredito,
} from "@/lib/devices/f1-readiness.js";
import {
  F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC,
  F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
} from "@/lib/devices/f2-fortios-readiness.js";
import { acaoSugerida, rotuloEstado } from "@/lib/devices/states.js";
import { rotuloVeredito } from "@/lib/devices/verdicts.js";
import type {
  CandidatoReconciliacaoUi,
  ConectorNautobotUi,
  CredencialUi,
  DispositivoUi,
  ExecucaoSyncUi,
  FabricanteUi,
  PermissoesDispositivos,
  ResumoSyncUi,
  UnidadeUi,
  VisaoDescobertaUi,
} from "./types.js";
import { ROTULO_ESTADO_INVENTARIO, ROTULO_ORIGEM } from "./types.js";

type Props = {
  dispositivosIniciais: DispositivoUi[];
  catalogo: FabricanteUi[];
  credenciais: CredencialUi[];
  unidades: UnidadeUi[];
  conectoresNautobot: ConectorNautobotUi[];
  conectoresOxidized: ConectorNautobotUi[];
  permissoes: PermissoesDispositivos;
};

type Formulario = {
  name: string;
  managementAddress: string;
  managementPort: string;
  vendorId: string;
  platformId: string;
  site: string;
  operationalUnitId: string;
  tags: string;
  credentialId: string;
};

const vazio: Formulario = {
  name: "",
  managementAddress: "",
  managementPort: "22",
  vendorId: "",
  platformId: "",
  site: "",
  operationalUnitId: "",
  tags: "",
  credentialId: "",
};

const ENDERECO_EMBUTIDO = /@|:\/\/|^https?:/i;

function validarLocal(f: Formulario): string | null {
  if (!f.name.trim()) return "Informe o nome do dispositivo.";
  if (!f.managementAddress.trim()) return "Informe o endereço de gerenciamento.";
  if (ENDERECO_EMBUTIDO.test(f.managementAddress)) {
    return "Use apenas host ou IP — credenciais são vinculadas separadamente.";
  }
  const porta = Number(f.managementPort);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    return "Porta deve ser um número entre 1 e 65535.";
  }
  if (!f.vendorId || !f.platformId) return "Selecione fabricante e plataforma.";
  return null;
}

function corpoApi(f: Formulario): Record<string, unknown> {
  const tags = f.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const body: Record<string, unknown> = {
    name: f.name.trim(),
    managementAddress: f.managementAddress.trim(),
    managementPort: Number(f.managementPort),
    vendorId: f.vendorId,
    platformId: f.platformId,
    site: f.site.trim() || undefined,
    tags: tags.length ? tags : undefined,
  };
  if (f.operationalUnitId) body.operationalUnitId = f.operationalUnitId;
  else body.operationalUnitId = null;
  if (f.credentialId) body.credentialId = f.credentialId;
  else body.credentialId = null;
  return body;
}

function deDispositivo(d: DispositivoUi): Formulario {
  return {
    name: d.name,
    managementAddress: d.managementAddress,
    managementPort: String(d.managementPort),
    vendorId: d.vendorId,
    platformId: d.platformId,
    site: d.site,
    operationalUnitId: d.operationalUnitId ?? "",
    tags: d.tags.join(", "),
    credentialId: d.credentialId ?? "",
  };
}

const inputCls =
  "mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none";
const btnPrimario =
  "rounded bg-[var(--netops-accent-strong)] px-4 py-2 font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50";
const btnSecundario =
  "rounded border border-[var(--netops-border)] px-4 py-2 text-[var(--netops-text)] hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50";
const btnPerigo =
  "rounded border border-red-800 px-4 py-2 text-red-800 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950";

export function DispositivosPainel({
  dispositivosIniciais,
  catalogo,
  credenciais,
  unidades,
  conectoresNautobot,
  conectoresOxidized,
  permissoes,
}: Props) {
  const [lista, setLista] = useState(dispositivosIniciais);
  const [form, setForm] = useState<Formulario>(() => ({
    ...vazio,
    vendorId: catalogo[0]?.id ?? "",
    platformId: catalogo[0]?.platforms[0]?.id ?? "",
    managementPort: String(catalogo[0]?.platforms[0]?.defaultPort ?? 22),
  }));
  const [modo, setModo] = useState<"criar" | "editar" | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  /** Último veredito por dispositivo — só client-side (após validate F1). */
  const [ultimoVeredito, setUltimoVeredito] = useState<Record<string, string>>({});
  const [confirmacao, setConfirmacao] = useState<"desvincular" | "arquivar" | null>(null);
  const [alvoConfirmacao, setAlvoConfirmacao] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const plataformas = useMemo(() => {
    const f = catalogo.find((c) => c.id === form.vendorId);
    return f?.platforms ?? [];
  }, [catalogo, form.vendorId]);

  const aliasCredencial = useCallback(
    (id: string | null) => credenciais.find((c) => c.id === id)?.alias ?? null,
    [credenciais],
  );

  const abrirCriar = () => {
    const primeiro = catalogo[0];
    const plat = primeiro?.platforms[0];
    setForm({
      ...vazio,
      vendorId: primeiro?.id ?? "",
      platformId: plat?.id ?? "",
      managementPort: String(plat?.defaultPort ?? 22),
    });
    setModo("criar");
    setEditandoId(null);
    setErro(null);
    setSucesso(null);
  };

  const abrirEditar = (d: DispositivoUi) => {
    setForm(deDispositivo(d));
    setModo("editar");
    setEditandoId(d.id);
    setErro(null);
    setSucesso(null);
  };

  const fecharForm = () => {
    setModo(null);
    setEditandoId(null);
    setErro(null);
  };

  const alterar = (campo: keyof Formulario, valor: string) => {
    setForm((prev) => {
      const next = { ...prev, [campo]: valor };
      if (campo === "vendorId") {
        const f = catalogo.find((c) => c.id === valor);
        const p = f?.platforms[0];
        next.platformId = p?.id ?? "";
        next.managementPort = String(p?.defaultPort ?? 22);
      }
      if (campo === "platformId") {
        const f = catalogo.find((c) => c.id === prev.vendorId);
        const p = f?.platforms.find((x) => x.id === valor);
        if (p) next.managementPort = String(p.defaultPort);
      }
      return next;
    });
  };

  const [validandoId, setValidandoId] = useState<string | null>(null);
  const [descobertas, setDescobertas] = useState<Record<string, VisaoDescobertaUi>>({});
  const [saidaBruta, setSaidaBruta] = useState<Record<string, string>>({});
  const [carregandoDescoberta, setCarregandoDescoberta] = useState<string | null>(null);

  const [conectorSyncId, setConectorSyncId] = useState(conectoresNautobot[0]?.id ?? "");
  const [sincronizando, setSincronizando] = useState(false);
  const [ultimoSync, setUltimoSync] = useState<ResumoSyncUi | null>(null);
  const [ultimaExecucao, setUltimaExecucao] = useState<ExecucaoSyncUi | null>(null);
  const [candidatos, setCandidatos] = useState<CandidatoReconciliacaoUi[]>([]);
  const [carregandoReconciliacao, setCarregandoReconciliacao] = useState(false);
  const [resolvendoCandidatoId, setResolvendoCandidatoId] = useState<string | null>(null);

  const recarregarDispositivos = useCallback(async () => {
    const r = await fetch("/api/devices");
    if (!r.ok) return;
    const body = (await r.json()) as { devices: DispositivoUi[] };
    setLista(body.devices);
  }, []);

  const carregarReconciliacao = useCallback(async () => {
    if (!permissoes.podeLerSync) return;
    setCarregandoReconciliacao(true);
    try {
      const [runsR, candR] = await Promise.all([
        fetch(
          conectorSyncId
            ? `/api/connectors/${conectorSyncId}/sync?limit=5`
            : "/api/sync-runs?limit=5",
        ),
        fetch("/api/reconciliation/candidates?status=pending"),
      ]);
      if (runsR.ok) {
        const runs = (await runsR.json()) as { items: ExecucaoSyncUi[] };
        setUltimaExecucao(runs.items[0] ?? null);
      }
      if (candR.ok) {
        const cand = (await candR.json()) as { items: CandidatoReconciliacaoUi[] };
        setCandidatos(cand.items);
      }
    } finally {
      setCarregandoReconciliacao(false);
    }
  }, [permissoes.podeLerSync, conectorSyncId]);

  useEffect(() => {
    void carregarReconciliacao();
  }, [carregarReconciliacao]);

  const dispararSync = async () => {
    if (!conectorSyncId) {
      setErro("Selecione um conector Nautobot para sincronizar.");
      return;
    }
    setSincronizando(true);
    setErro(null);
    setSucesso(null);
    try {
      const r = await fetch(`/api/connectors/${conectorSyncId}/sync`, { method: "POST" });
      const texto = await r.text();
      if (!r.ok) {
        try {
          const j = JSON.parse(texto) as { error?: string };
          setErro(mensagemErroApi(j.error ?? "erro_desconhecido"));
        } catch {
          setErro(mensagemErroApi("erro_desconhecido"));
        }
        return;
      }
      const body = JSON.parse(texto) as ResumoSyncUi;
      setUltimoSync(body);
      setSucesso(
        body.status === "succeeded"
          ? `Sincronização concluída: ${body.imported} importado(s), ${body.linked} vinculado(s), ${body.conflicts} conflito(s), ${body.candidates} candidato(s).`
          : `Sincronização falhou: ${body.errorSummary ?? "erro desconhecido"}.`,
      );
      await Promise.all([carregarReconciliacao(), recarregarDispositivos()]);
    } finally {
      setSincronizando(false);
    }
  };

  const resolverCandidato = async (id: string, decision: "confirm" | "reject") => {
    setResolvendoCandidatoId(id);
    setErro(null);
    try {
      const r = await fetch(`/api/reconciliation/candidates/${id}/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const texto = await r.text();
      if (!r.ok) {
        const j = JSON.parse(texto) as { error?: string };
        setErro(mensagemErroApi(j.error ?? "erro_desconhecido"));
        return;
      }
      setCandidatos((prev) => prev.filter((c) => c.id !== id));
      setSucesso(
        decision === "confirm"
          ? "Candidato confirmado — dispositivo reconciliado com o Nautobot."
          : "Candidato rejeitado — nenhuma alteração no inventário local.",
      );
      await recarregarDispositivos();
    } finally {
      setResolvendoCandidatoId(null);
    }
  };

  const conflitosUltimoSync = ultimoSync?.conflicts ?? ultimaExecucao?.conflictCount ?? null;

  const carregarDescoberta = useCallback(async (id: string): Promise<VisaoDescobertaUi | null> => {
    setCarregandoDescoberta(id);
    try {
      const r = await fetch(`/api/devices/${id}/discovery`);
      const texto = await r.text();
      if (!r.ok) return null;
      const body = JSON.parse(texto) as VisaoDescobertaUi & {
        discovery: { collectedAt: string; partial?: boolean } | null;
      };
      const visao: VisaoDescobertaUi = {
        deviceId: body.deviceId,
        campos: body.campos,
        temDivergencia: body.temDivergencia,
        limitacaoColeta: body.limitacaoColeta,
        partial: Boolean(body.discovery?.partial ?? body.partial),
        collectedAt: body.discovery?.collectedAt ?? null,
      };
      setDescobertas((prev) => ({
        ...prev,
        [id]: visao,
      }));
      return visao;
    } finally {
      setCarregandoDescoberta(null);
    }
  }, []);

  const carregarSaidaBruta = async (id: string) => {
    const r = await fetch(`/api/devices/${id}/discovery/raw`);
    const texto = await r.text();
    if (!r.ok) {
      setErro(mensagemErroApi("sem_permissao"));
      return;
    }
    const body = JSON.parse(texto) as { contentRedacted: string };
    setSaidaBruta((prev) => ({ ...prev, [id]: body.contentRedacted }));
  };

  const adotarCampo = async (deviceId: string, campo: string) => {
    setValidandoId(deviceId);
    setErro(null);
    try {
      const r = await fetch(`/api/devices/${deviceId}/adopt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ field: campo, confirm: true }),
      });
      const texto = await r.text();
      if (!r.ok) {
        const j = JSON.parse(texto) as { error?: string };
        setErro(mensagemErroApi(j.error ?? "erro_desconhecido"));
        return;
      }
      const body = JSON.parse(texto) as VisaoDescobertaUi & {
        discovery: { collectedAt: string; partial?: boolean } | null;
      };
      setDescobertas((prev) => ({
        ...prev,
        [deviceId]: {
          deviceId: body.deviceId,
          campos: body.campos,
          temDivergencia: body.temDivergencia,
          limitacaoColeta: body.limitacaoColeta,
          partial: Boolean(body.discovery?.partial ?? body.partial),
          collectedAt: body.discovery?.collectedAt ?? null,
        },
      }));
      if (campo === "name" || campo === "vendorId" || campo === "platformId") {
        const campoAtualizado = body.campos.find((c) => c.campo === campo);
        if (campoAtualizado?.declarado) {
          setLista((prev) =>
            prev.map((d) =>
              d.id === deviceId
                ? {
                    ...d,
                    ...(campo === "name" ? { name: campoAtualizado.declarado! } : {}),
                    ...(campo === "vendorId" ? { vendorId: campoAtualizado.declarado! } : {}),
                    ...(campo === "platformId" ? { platformId: campoAtualizado.declarado! } : {}),
                  }
                : d,
            ),
          );
        }
      }
      setSucesso(`Valor adotado para ${campo}. Registro de auditoria gravado.`);
    } finally {
      setValidandoId(null);
    }
  };

  const dispararValidacao = async (id: string) => {
    setValidandoId(id);
    setErro(null);
    setSucesso(null);
    const alvo = lista.find((d) => d.id === id);
    const labF1 = labKindDePlataforma(alvo?.platformId);
    try {
      const r = await fetch(`/api/devices/${id}/validate`, { method: "POST" });
      const texto = await r.text();
      if (!r.ok) {
        try {
          const j = JSON.parse(texto) as { error?: string };
          setErro(mensagemErroApi(j.error ?? "erro_desconhecido"));
        } catch {
          setErro(mensagemErroApi("erro_desconhecido"));
        }
        return;
      }
      const body = JSON.parse(texto) as {
        validationState: string;
        verdict: string;
        observedFingerprint: string | null;
        observedFingerprintKind: string | null;
      };
      setLista((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                validationState: body.validationState,
                pendingHostFingerprint:
                  body.verdict === "host_identity_pending" ? body.observedFingerprint : d.pendingHostFingerprint,
                pendingHostFingerprintKind:
                  body.verdict === "host_identity_pending"
                    ? body.observedFingerprintKind
                    : d.pendingHostFingerprintKind,
              }
            : d,
        ),
      );
      setUltimoVeredito((prev) => ({ ...prev, [id]: body.verdict }));
      let discoveryPartial = false;
      if (body.verdict === "success" || body.verdict === "host_identity_pending") {
        const disc = await carregarDescoberta(id);
        discoveryPartial = Boolean(disc?.partial);
      }
      setSucesso(
        labF1
          ? mensagemF1DeVeredito(body.verdict, labF1, { discoveryPartial })
          : body.verdict === "host_identity_pending"
            ? "Conectividade OK — confirme a identidade do equipamento abaixo."
            : `Validação concluída: ${rotuloVeredito(body.verdict)}`,
      );
    } finally {
      setValidandoId(null);
    }
  };

  const confirmarIdentidade = async (id: string) => {
    setValidandoId(id);
    setErro(null);
    try {
      const r = await fetch(`/api/devices/${id}/confirm-host-identity`, { method: "POST" });
      const texto = await r.text();
      if (!r.ok) {
        const j = JSON.parse(texto) as { error?: string };
        setErro(mensagemErroApi(j.error ?? "erro_desconhecido"));
        return;
      }
      const body = JSON.parse(texto) as DispositivoUi & {
        knownHostFingerprint: string | null;
        pendingHostFingerprint: string | null;
        validationState: string;
      };
      setLista((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                validationState: body.validationState,
                knownHostFingerprint: body.knownHostFingerprint,
                pendingHostFingerprint: body.pendingHostFingerprint,
                pendingHostFingerprintKind: null,
              }
            : d,
        ),
      );
      setSucesso("Identidade do equipamento confirmada e fixada.");
    } finally {
      setValidandoId(null);
    }
  };

  const parseResposta = async (r: Response): Promise<{ ok: boolean; data?: DispositivoUi; erro?: string }> => {
    if (r.status === 204) return { ok: true };
    const texto = await r.text();
    if (!r.ok) {
      try {
        const j = JSON.parse(texto) as { error?: string };
        return { ok: false, erro: mensagemErroApi(j.error ?? "erro_desconhecido") };
      } catch {
        return { ok: false, erro: mensagemErroApi("erro_desconhecido") };
      }
    }
    const d = JSON.parse(texto) as DispositivoUi;
    return { ok: true, data: d };
  };

  const salvar = async () => {
    const local = validarLocal(form);
    if (local) {
      setErro(local);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const body = corpoApi(form);
      const r =
        modo === "criar"
          ? await fetch("/api/devices", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            })
          : await fetch(`/api/devices/${editandoId}`, {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            });
      const parsed = await parseResposta(r);
      if (!parsed.ok || !parsed.data) {
        setErro(parsed.erro ?? "Falha ao salvar.");
        return;
      }
      if (modo === "criar") {
        setLista((prev) => [...prev, parsed.data!]);
        setSucesso(`Dispositivo "${parsed.data.name}" cadastrado.`);
      } else {
        setLista((prev) => prev.map((d) => (d.id === parsed.data!.id ? parsed.data! : d)));
        setSucesso(`Dispositivo "${parsed.data.name}" atualizado.`);
      }
      fecharForm();
    } finally {
      setCarregando(false);
    }
  };

  const abrirConfirmacao = (tipo: "desvincular" | "arquivar", id: string) => {
    setAlvoConfirmacao(id);
    setConfirmacao(tipo);
    dialogRef.current?.showModal();
  };

  const fecharDialog = () => {
    setConfirmacao(null);
    setAlvoConfirmacao(null);
    dialogRef.current?.close();
  };

  const executarConfirmacao = async () => {
    const alvo = alvoConfirmacao;
    if (!alvo || !confirmacao) return;
    setCarregando(true);
    setErro(null);
    fecharDialog();
    try {
      if (confirmacao === "desvincular") {
        const r = await fetch(`/api/devices/${alvo}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ credentialId: null }),
        });
        const parsed = await parseResposta(r);
        if (!parsed.ok || !parsed.data) {
          setErro(parsed.erro ?? "Falha ao desvincular credencial.");
          return;
        }
        setLista((prev) => prev.map((d) => (d.id === parsed.data!.id ? parsed.data! : d)));
        if (editandoId === alvo) setForm(deDispositivo(parsed.data));
        setSucesso("Credencial desvinculada — veredito marcado como validação necessária.");
      } else {
        const r = await fetch(`/api/devices/${alvo}?acao=archive`, { method: "POST" });
        const parsed = await parseResposta(r);
        if (!parsed.ok) {
          setErro(parsed.erro ?? "Falha ao arquivar.");
          return;
        }
        setLista((prev) => prev.filter((d) => d.id !== alvo));
        if (editandoId === alvo) fecharForm();
        setSucesso("Dispositivo arquivado — removido da listagem ativa.");
      }
    } finally {
      setCarregando(false);
    }
  };

  const camposFormulario = (idPrefix: string) => (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-sm text-[var(--netops-muted)] sm:col-span-2">
        Nome
        <input
          id={`${idPrefix}-nome`}
          required
          value={form.name}
          onChange={(e) => alterar("name", e.target.value)}
          className={inputCls}
          maxLength={256}
        />
      </label>
      <label className="block text-sm text-[var(--netops-muted)]">
        Endereço de gerenciamento
        <input
          id={`${idPrefix}-endereco`}
          required
          value={form.managementAddress}
          onChange={(e) => alterar("managementAddress", e.target.value)}
          className={inputCls}
          maxLength={253}
          aria-describedby={`${idPrefix}-endereco-ajuda`}
        />
        <span id={`${idPrefix}-endereco-ajuda`} className="mt-1 block text-xs text-[var(--netops-muted)]">
          Host ou IP — deve constar na allowlist de destinos autorizados.
        </span>
      </label>
      <label className="block text-sm text-[var(--netops-muted)]">
        Porta
        <input
          id={`${idPrefix}-porta`}
          type="number"
          required
          min={1}
          max={65535}
          value={form.managementPort}
          onChange={(e) => alterar("managementPort", e.target.value)}
          className={inputCls}
        />
      </label>
      <label className="block text-sm text-[var(--netops-muted)]">
        Fabricante
        <select
          id={`${idPrefix}-fabricante`}
          required
          value={form.vendorId}
          onChange={(e) => alterar("vendorId", e.target.value)}
          className={inputCls}
        >
          {catalogo.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-[var(--netops-muted)]">
        Plataforma
        <select
          id={`${idPrefix}-plataforma`}
          required
          value={form.platformId}
          onChange={(e) => alterar("platformId", e.target.value)}
          className={inputCls}
        >
          {plataformas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id} (fase {p.implementationPhase})
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-[var(--netops-muted)]">
        Site
        <input
          id={`${idPrefix}-site`}
          value={form.site}
          onChange={(e) => alterar("site", e.target.value)}
          className={inputCls}
          maxLength={256}
        />
      </label>
      {unidades.length > 0 && (
        <label className="block text-sm text-[var(--netops-muted)]">
          Unidade operacional
          <select
            id={`${idPrefix}-unidade`}
            value={form.operationalUnitId}
            onChange={(e) => alterar("operationalUnitId", e.target.value)}
            className={inputCls}
          >
            <option value="">— nenhuma —</option>
            {unidades.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm text-[var(--netops-muted)] sm:col-span-2">
        Tags
        <input
          id={`${idPrefix}-tags`}
          value={form.tags}
          onChange={(e) => alterar("tags", e.target.value)}
          className={inputCls}
          placeholder="core, borda, piloto"
          aria-describedby={`${idPrefix}-tags-ajuda`}
        />
        <span id={`${idPrefix}-tags-ajuda`} className="mt-1 block text-xs text-[var(--netops-muted)]">
          Separe por vírgula — até 32 tags.
        </span>
      </label>
      {credenciais.length > 0 && (
        <label className="block text-sm text-[var(--netops-muted)] sm:col-span-2">
          Credencial vinculada
          <select
            id={`${idPrefix}-credencial`}
            value={form.credentialId}
            onChange={(e) => alterar("credentialId", e.target.value)}
            className={inputCls}
            aria-describedby={`${idPrefix}-credencial-ajuda`}
          >
            <option value="">— nenhuma —</option>
            {credenciais.map((c) => (
              <option key={c.id} value={c.id}>
                {c.alias}
              </option>
            ))}
          </select>
          <span id={`${idPrefix}-credencial-ajuda`} className="mt-1 block text-xs text-[var(--netops-muted)]">
            Apenas metadados — o segredo não é legível nesta tela.
          </span>
        </label>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {sucesso ? (
        <div
          role="status"
          data-testid="dispositivos-feedback-sucesso"
          className="rounded border border-[var(--netops-border)] bg-[var(--netops-card)] px-4 py-3 text-sm text-[var(--netops-accent-soft)]"
        >
          {sucesso}
        </div>
      ) : null}

      {erro && modo === null ? (
        <p
          role="alert"
          data-testid="dispositivos-feedback-erro"
          className="rounded border border-red-900/80 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-300"
        >
          {erro}
        </p>
      ) : null}

      {permissoes.podeCadastrar && modo !== "criar" && (
        <div>
          <button type="button" onClick={abrirCriar} className={btnPrimario}>
            Cadastrar dispositivo
          </button>
        </div>
      )}

      {(permissoes.podeLerSync || permissoes.podeSincronizar) && (
        <section
          aria-labelledby="reconciliacao-titulo"
          className="netops-card space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="reconciliacao-titulo" className="text-base font-medium">
                Reconciliação com Nautobot
              </h2>
              <p className="mt-1 text-sm text-[var(--netops-muted)]">
                Importação somente leitura do inventário canônico. Candidatos exigem confirmação
                explícita antes de vincular registros locais.
              </p>
            </div>
            <Link
              href="/conectores"
              className="text-sm text-[var(--netops-accent-soft)] underline hover:text-[var(--netops-accent)]"
            >
              Gerenciar conectores
            </Link>
          </div>

          {conflitosUltimoSync !== null && (
            <p className="font-mono text-sm" role="status">
              Última sincronização:{" "}
              <strong>{conflitosUltimoSync}</strong> conflito(s) detectado(s)
              {ultimaExecucao?.finishedAt
                ? ` em ${ultimaExecucao.finishedAt.replace("T", " ").slice(0, 19)} UTC`
                : ""}
            </p>
          )}

          {permissoes.podeSincronizar && (
            <div className="flex flex-wrap items-end gap-3">
              {conectoresNautobot.length > 0 ? (
                <label className="block text-sm text-[var(--netops-muted)]">
                  Conector Nautobot
                  <select
                    id="conector-sync"
                    value={conectorSyncId}
                    onChange={(e) => setConectorSyncId(e.target.value)}
                    className={inputCls}
                    aria-describedby="conector-sync-ajuda"
                  >
                    {conectoresNautobot.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.baseUrl}
                      </option>
                    ))}
                  </select>
                  <span id="conector-sync-ajuda" className="mt-1 block text-xs text-[var(--netops-muted)]">
                    Somente conectores Nautobot ativos do ambiente corrente.
                  </span>
                </label>
              ) : (
                <p className="font-mono text-sm text-[var(--netops-muted)]">
                  [NENHUM CONECTOR NAUTOBOT ATIVO — registre em /conectores]
                </p>
              )}
              <button
                type="button"
                onClick={() => void dispararSync()}
                disabled={sincronizando || conectoresNautobot.length === 0}
                className={btnPrimario}
                aria-label="Sincronizar inventário com o Nautobot"
              >
                {sincronizando ? "Sincronizando…" : "Sincronizar inventário"}
              </button>
            </div>
          )}

          {permissoes.podeLerSync && (
            <div
              role="region"
              aria-label="Candidatos de reconciliação pendentes"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">Candidatos pendentes</h3>
                <button
                  type="button"
                  onClick={() => void carregarReconciliacao()}
                  disabled={carregandoReconciliacao}
                  className={btnSecundario}
                  aria-label="Atualizar lista de candidatos de reconciliação"
                >
                  {carregandoReconciliacao ? "Atualizando…" : "Atualizar"}
                </button>
              </div>

              {candidatos.length === 0 ? (
                <p className="font-mono text-sm text-[var(--netops-muted)]">
                  [NENHUM CANDIDATO PENDENTE]
                </p>
              ) : (
                <ul className="space-y-3" aria-label="Lista de candidatos de reconciliação">
                  {candidatos.map((c) => (
                    <li
                      key={c.id}
                      className="rounded border border-[var(--netops-border)] p-3 text-sm space-y-2"
                    >
                      <p>
                        <strong>{c.localDeviceName}</strong> ↔ {c.nautobotName}
                      </p>
                      <p className="font-mono text-xs text-[var(--netops-muted)]">
                        IP local: {c.nautobotAddress} · site: {c.nautobotSite || "—"} · Nautobot ID:{" "}
                        {c.nautobotExternalId} · correspondência: {c.matchKind}
                      </p>
                      {permissoes.podeResolverReconciliacao && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={btnPrimario}
                            disabled={resolvendoCandidatoId === c.id}
                            onClick={() => void resolverCandidato(c.id, "confirm")}
                            aria-label={`Confirmar reconciliação de ${c.localDeviceName} com ${c.nautobotName}`}
                          >
                            {resolvendoCandidatoId === c.id ? "Processando…" : "Confirmar"}
                          </button>
                          <button
                            type="button"
                            className={btnPerigo}
                            disabled={resolvendoCandidatoId === c.id}
                            onClick={() => void resolverCandidato(c.id, "reject")}
                            aria-label={`Rejeitar candidato de reconciliação para ${c.localDeviceName}`}
                          >
                            Rejeitar
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {!permissoes.podeCadastrar && (
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA CADASTRAR]</p>
      )}

      {modo === "criar" && (
        <section
          aria-labelledby="form-criar-titulo"
          className="space-y-4 rounded border border-[var(--netops-border)] p-4"
        >
          <h2 id="form-criar-titulo" className="text-base font-medium">
            Novo dispositivo
          </h2>
          {camposFormulario("criar")}
          {erro && (
            <p role="alert" className="text-sm text-red-800 dark:text-red-300">
              {erro}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void salvar()} disabled={carregando} className={btnPrimario}>
              {carregando ? "Salvando…" : "Salvar dispositivo"}
            </button>
            <button type="button" onClick={fecharForm} disabled={carregando} className={btnSecundario}>
              Cancelar
            </button>
          </div>
        </section>
      )}

      {lista.length === 0 ? (
        <div className="netops-empty space-y-2 text-left" role="status" data-testid="dispositivos-vazio">
          <p className="font-medium text-[var(--netops-text)]">Nenhum dispositivo neste ambiente.</p>
          <p className="text-sm text-[var(--netops-muted)]">
            Cadastre um equipamento ou importe candidatos via reconciliação Nautobot (somente
            leitura). Validação e identidade ficam no cartão após o cadastro.
          </p>
          {permissoes.podeCadastrar ? (
            <button type="button" onClick={abrirCriar} className={btnPrimario}>
              Cadastrar primeiro dispositivo
            </button>
          ) : null}
        </div>
      ) : (
        <>
        <NapalmConjuntoPainel
          dispositivos={lista.map((item) => ({
            id: item.id,
            name: item.name,
            site: item.site,
            tags: item.tags,
            platformId: item.platformId,
          }))}
          podeValidar={permissoes.podeValidar}
        />
        <ul className="space-y-4" aria-label="Dispositivos cadastrados">
          {lista.map((d) => (
            <li key={d.id} className="netops-card space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-2">
                  <h2 className="font-medium">
                    <Link
                      href={`/dispositivos/${d.id}`}
                      className="text-[var(--netops-accent-soft)] underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                    >
                      {d.name}
                    </Link>
                    <span className="text-[var(--netops-muted)]">
                      {" "}
                      — {d.managementAddress}:{d.managementPort}
                    </span>
                  </h2>
                  <div className="flex flex-wrap gap-2" aria-label="Estado do dispositivo">
                    <span className="rounded border border-[var(--netops-border)] px-2 py-0.5 font-mono text-xs">
                      {rotuloEstado(d.validationState)}
                    </span>
                    {d.pendingHostFingerprint ? (
                      <span
                        className="rounded border border-amber-800 px-2 py-0.5 font-mono text-xs text-amber-800 dark:text-amber-200"
                        data-testid={`badge-identidade-pendente-${d.id}`}
                      >
                        [IDENTIDADE PENDENTE]
                      </span>
                    ) : d.validationState === "validated" ? (
                      <span
                        className="rounded border border-[var(--netops-border)] px-2 py-0.5 font-mono text-xs text-[var(--netops-accent-soft)]"
                        data-testid={`badge-identidade-confirmada-${d.id}`}
                      >
                        [IDENTIDADE CONFIRMADA]
                      </span>
                    ) : null}
                    {ultimoVeredito[d.id] ? (
                      <span className="rounded border border-[var(--netops-border)] px-2 py-0.5 font-mono text-xs text-[var(--netops-muted)]">
                        último veredito: {ultimoVeredito[d.id]}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/dispositivos/${d.id}`} className={btnPrimario}>
                    Abrir perfil
                  </Link>
                  {permissoes.podeValidar && d.credentialId ? (
                    <button
                      type="button"
                      onClick={() => void dispararValidacao(d.id)}
                      disabled={validandoId === d.id}
                      className={btnSecundario}
                    >
                      {validandoId === d.id ? "Validando…" : "Validar conectividade"}
                    </button>
                  ) : null}
                  {(permissoes.podeAtualizar || permissoes.podeArquivar) ? (
                    <details className="rounded border border-[var(--netops-border)] px-2 py-1 text-sm">
                      <summary className="cursor-pointer text-[var(--netops-muted)]">
                        Cadastro
                      </summary>
                      <div className="mt-2 flex flex-col gap-2">
                        {permissoes.podeAtualizar ? (
                          <button type="button" onClick={() => abrirEditar(d)} className={btnSecundario}>
                            Editar
                          </button>
                        ) : null}
                        {permissoes.podeArquivar ? (
                          <button
                            type="button"
                            onClick={() => abrirConfirmacao("arquivar", d.id)}
                            className={btnPerigo}
                          >
                            Arquivar
                          </button>
                        ) : null}
                      </div>
                    </details>
                  ) : null}
                </div>
              </div>
              <p className="text-sm text-[var(--netops-muted)]">{acaoSugerida(d.validationState)}</p>
              {(() => {
                const lab = labKindDePlataforma(d.platformId);
                if (!lab) return null;
                const veredito =
                  ultimoVeredito[d.id] ??
                  (d.pendingHostFingerprint ? "host_identity_pending" : null);
                const discoveryPartial = Boolean(descobertas[d.id]?.partial);
                const temCredencialRo = Boolean(d.credentialId);
                // Destino mínimo: vendor/plataforma/endereço no card.
                const destinoCompleto = Boolean(
                  d.vendorId && d.platformId && d.managementAddress,
                );
                const f1Ok =
                  veredito === "success" ||
                  discoveryPartial ||
                  d.validationState === "validated";
                const hiOk = !d.pendingHostFingerprint;
                return (
                  <>
                    <F1ReadinessPanel
                      lab={lab}
                      veredito={veredito}
                      discoveryPartial={discoveryPartial}
                      temCredencialRo={temCredencialRo}
                      destinoCompleto={destinoCompleto}
                      tags={d.tags}
                      carregando={validandoId === d.id}
                    />
                    {lab === "fortigate_appliance" ? (
                      <F2FortiosReadinessPanel
                        f1RoPass={f1Ok && temCredencialRo}
                        hostIdentityTlsConfirmada={hiOk && temCredencialRo}
                        aliasWritePresente={false}
                        sessaoF2Ativa={false}
                        operacaoTipo={F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT}
                        operacaoAlvos={[F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC]}
                        carregando={validandoId === d.id}
                      />
                    ) : null}
                  </>
                );
              })()}
              <p className="font-mono text-xs text-[var(--netops-muted)]">
                {d.vendorId}/{d.platformId}
                {d.site ? ` · ${d.site}` : ""}
                {d.tags.length ? ` · tags: ${d.tags.join(", ")}` : ""}
                {aliasCredencial(d.credentialId)
                  ? ` · credencial: ${aliasCredencial(d.credentialId)}`
                  : " · sem credencial"}
                {d.lastValidatedAt
                  ? ` · última validação ${d.lastValidatedAt.replace("T", " ").slice(0, 19)} UTC`
                  : " · nunca validado"}
              </p>
              <p className="font-mono text-xs text-[var(--netops-muted)]">
                origem: {ROTULO_ORIGEM[d.origin] ?? d.origin}
                {" · "}
                inventário: {ROTULO_ESTADO_INVENTARIO[d.inventoryState] ?? d.inventoryState}
                {d.serialNumber ? ` · série: ${d.serialNumber}` : " · série: —"}
                {d.nautobotExternalId
                  ? ` · Nautobot ID: ${d.nautobotExternalId}`
                  : " · Nautobot ID: —"}
              </p>

              {(d.validationState === "validated" || descobertas[d.id]) && (
                <div
                  role="region"
                  aria-label="Descoberta inicial — comparação declarado vs observado"
                  className="mt-2 space-y-2 rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">Descoberta inicial</p>
                    {!descobertas[d.id] && (
                      <button
                        type="button"
                        className={btnSecundario}
                        disabled={carregandoDescoberta === d.id}
                        onClick={() => void carregarDescoberta(d.id)}
                      >
                        {carregandoDescoberta === d.id ? "Carregando…" : "Ver descoberta"}
                      </button>
                    )}
                  </div>
                  {(() => {
                    const disc = descobertas[d.id];
                    if (!disc) return null;
                    return (
                      <>
                        {disc.limitacaoColeta && (
                          <p className="text-[var(--netops-muted)]">{disc.limitacaoColeta}</p>
                        )}
                        {disc.collectedAt && (
                          <p className="text-xs text-[var(--netops-muted)]">
                            Coletado em {disc.collectedAt.replace("T", " ").slice(0, 19)} UTC
                          </p>
                        )}
                        {disc.campos.length ? (
                          <table className="mt-2 w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-[var(--netops-border)] text-[var(--netops-muted)]">
                                <th className="py-1 pr-2">Campo</th>
                                <th className="py-1 pr-2">Declarado</th>
                                <th className="py-1 pr-2">Observado</th>
                                <th className="py-1">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {disc.campos.map((c) => (
                                <tr key={c.campo} className="border-b border-[var(--netops-border)]">
                                  <td className="py-2 pr-2 font-medium">{c.rotulo}</td>
                                  <td className="py-2 pr-2 font-mono">{c.declarado ?? "—"}</td>
                                  <td className="py-2 pr-2 font-mono">
                                    {c.indisponivel ? "Campo não coletado" : (c.descoberto ?? "—")}
                                  </td>
                                  <td className="py-2">
                                    {c.divergente && (
                                      <span className="text-amber-300">Divergente</span>
                                    )}
                                    {!c.divergente && !c.indisponivel && c.descoberto && (
                                      <span className="text-[var(--netops-muted)]">Conferido</span>
                                    )}
                                    {c.divergente && c.adotavel && permissoes.podeAtualizar && (
                                      <button
                                        type="button"
                                        className={`${btnSecundario} ml-2 px-2 py-1 text-xs`}
                                        disabled={validandoId === d.id}
                                        onClick={() => void adotarCampo(d.id, c.campo)}
                                      >
                                        Adotar observado
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="text-[var(--netops-muted)]">Sem campos de descoberta registrados.</p>
                        )}
                      </>
                    );
                  })()}
                  {permissoes.podeLerSaidaBruta && descobertas[d.id] && (
                    <div className="pt-2">
                      <button
                        type="button"
                        className={btnSecundario}
                        onClick={() => void carregarSaidaBruta(d.id)}
                      >
                        Ver saída bruta redigida
                      </button>
                      {saidaBruta[d.id] && (
                        <pre className="mt-2 max-h-40 overflow-auto rounded bg-[var(--netops-bg)] p-2 font-mono text-xs text-[var(--netops-muted)]">
                          {saidaBruta[d.id]}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )}

              {d.pendingHostFingerprint && (
                <div
                  role="region"
                  aria-label="Identidade do equipamento aguardando confirmação"
                  className="mt-2 rounded border border-amber-800 bg-amber-950/40 p-3 text-sm"
                  data-testid="identidade-pendente-painel"
                >
                  <p className="font-medium text-amber-800 dark:text-amber-200">Identidade observada — confirmação necessária</p>
                  <p className="mt-1 font-mono text-xs break-all text-[var(--netops-muted)]">
                    {d.vendorId} · {d.managementAddress} · {d.pendingHostFingerprintKind ?? "?"}{" "}
                    · {d.pendingHostFingerprint}
                  </p>
                  <p className="mt-2 text-[var(--netops-muted)]">
                    Compare com o registro do fabricante antes de fixar. Sem confirmação explícita a
                    identidade não é aceita automaticamente.
                  </p>
                  {permissoes.podeConfirmarIdentidade ? (
                    <button
                      type="button"
                      className={`${btnPrimario} mt-3`}
                      disabled={validandoId === d.id}
                      onClick={() => void confirmarIdentidade(d.id)}
                    >
                      Confirmar identidade do equipamento
                    </button>
                  ) : (
                    <p className="mt-3 text-sm text-[var(--netops-muted)]" data-testid="identidade-sem-permissao">
                      Seu perfil não pode confirmar identidade neste escopo. Peça a um operador com
                      permissão <span className="font-mono">device.host_identity.confirm</span>.
                    </p>
                  )}
                </div>
              )}

              <OxidizedNodePainel
                deviceId={d.id}
                conectores={conectoresOxidized}
                podeAtualizar={permissoes.podeAtualizar}
                podeLer={permissoes.podeLerSaidaBruta}
              />
              <NapalmFactsPainel
                deviceId={d.id}
                platformId={d.platformId}
                podeValidar={permissoes.podeValidar}
              />
              <FrescorPainel deviceId={d.id} />
              <LinhaTempoPainel deviceId={d.id} />
              <DiagnosticoPainel deviceId={d.id} />

              {modo === "editar" && editandoId === d.id && (
                <section
                  aria-labelledby={`form-editar-${d.id}`}
                  className="mt-4 space-y-4 rounded border border-[var(--netops-border)] p-4"
                >
                  <h3 id={`form-editar-${d.id}`} className="text-sm font-medium">
                    Editar dispositivo
                  </h3>
                  {camposFormulario(`editar-${d.id}`)}
                  {erro && (
                    <p role="alert" className="text-sm text-red-800 dark:text-red-300">
                      {erro}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void salvar()}
                      disabled={carregando}
                      className={btnPrimario}
                    >
                      {carregando ? "Salvando…" : "Salvar alterações"}
                    </button>
                    {form.credentialId && permissoes.podeAtualizar && (
                      <button
                        type="button"
                        onClick={() => abrirConfirmacao("desvincular", d.id)}
                        disabled={carregando}
                        className={btnPerigo}
                      >
                        Desvincular credencial
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={fecharForm}
                      disabled={carregando}
                      className={btnSecundario}
                    >
                      Cancelar
                    </button>
                  </div>
                </section>
              )}
            </li>
          ))}
        </ul>
        </>
      )}

      <dialog
        ref={dialogRef}
        className="max-w-md rounded-lg border border-[var(--netops-border)] bg-[var(--netops-card)] p-6 text-[var(--netops-text)] backdrop:bg-black/60"
        onClose={fecharDialog}
      >
        {confirmacao === "desvincular" && (
          <>
            <h2 className="text-base font-medium">Desvincular credencial?</h2>
            <p className="mt-2 text-sm text-[var(--netops-muted)]">
              O veredito de conectividade será invalidado e o dispositivo passará ao estado{" "}
              <strong>Validação necessária</strong>. A validação real não é disparada por esta ação.
            </p>
          </>
        )}
        {confirmacao === "arquivar" && (
          <>
            <h2 className="text-base font-medium">Arquivar dispositivo?</h2>
            <p className="mt-2 text-sm text-[var(--netops-muted)]">
              O dispositivo sai da listagem ativa, mas o histórico permanece no banco para auditoria.
              Esta ação não pode ser desfeita pela interface.
            </p>
          </>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void executarConfirmacao()}
            disabled={carregando}
            className={confirmacao === "arquivar" ? btnPerigo : btnPrimario}
          >
            {carregando ? "Processando…" : "Confirmar"}
          </button>
          <button type="button" onClick={fecharDialog} className={btnSecundario}>
            Cancelar
          </button>
        </div>
      </dialog>
    </div>
  );
}
