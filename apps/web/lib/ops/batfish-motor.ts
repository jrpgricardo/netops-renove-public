import type { CasoBatfish, OutcomeBatfish } from "@/lib/ops/batfish.js";

/**
 * Seleção do motor Batfish.
 * - `lab_fixture` — grafo declarado (somente testes automatizados / CI).
 * - `real` — contêiner Batfish via worker/pybatfish; sem config_texts → limitacao.
 * - ausente — motor_ausente.
 */

export type CaseParamsBatfish = {
  src?: string;
  dst?: string;
  interface?: string;
};

export type ResultadoMotorBatfish = {
  outcome: OutcomeBatfish;
  limitations: string;
  summary: string;
};

export const LIMITACAO_MOTOR_AUSENTE =
  "Motor Batfish não configurado neste ambiente. A solicitação foi registrada sem " +
  "análise de reachability/rota. Um resultado positivo futuro não substitui revisão de engenharia.";

export const LIMITACAO_LAB_FIXTURE =
  "Motor lab por grafo declarado (NETOPS_BATFISH_MOTOR=lab_fixture). Não faz parsing " +
  "Batfish de configuração de dispositivo. Uso restrito a testes automatizados.";

export const LIMITACAO_REAL_SEM_SNAPSHOT =
  "Motor Batfish real alcançável, mas sem snapshot/rede carregada para este workspace. " +
  "Carregue um snapshot de configuração antes de exigir veredito de reachability. " +
  "Um resultado positivo não substitui revisão de engenharia.";

export const LIMITACAO_REAL_INDISPONIVEL =
  "Contêiner/serviço Batfish indisponível (NETOPS_BATFISH_HOST). Verifique o Compose " +
  "(serviço batfish). A solicitação ficou sem veredito de análise.";

export const LIMITACAO_REAL_SEM_PONTE =
  "Configs de snapshot presentes, mas ponte mTLS/claim ausente " +
  "(emita claim batfish.validate e use WORKER_CHECK_URL, ou " +
  "NETOPS_BATFISH_ANALYZE_URL só em lab/teste). Sem ponte, o motor não inventa veredito.";

/** Topologia lab: A→B→C (dirigido) — só lab_fixture. */
export const LAB_EDGES: ReadonlyArray<readonly [string, string]> = [
  ["lab-a", "lab-b"],
  ["lab-b", "lab-c"],
];

export const LAB_INTERFACES_CRITICAS = new Set(["GigabitEthernet0/0", "wan1"]);

function norm(s: string | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

function alcancavel(src: string, dst: string): boolean {
  if (src === dst) return true;
  const adj = new Map<string, string[]>();
  for (const [a, b] of LAB_EDGES) {
    const lista = adj.get(a) ?? [];
    lista.push(b);
    adj.set(a, lista);
  }
  const visto = new Set<string>([src]);
  const fila = [src];
  while (fila.length > 0) {
    const u = fila.shift()!;
    for (const v of adj.get(u) ?? []) {
      if (v === dst) return true;
      if (!visto.has(v)) {
        visto.add(v);
        fila.push(v);
      }
    }
  }
  return false;
}

export type MotorBatfishKind = "ausente" | "lab_fixture" | "real";

export function motorSelecionado(): MotorBatfishKind {
  const v = (process.env.NETOPS_BATFISH_MOTOR ?? "").trim().toLowerCase();
  if (v === "lab_fixture" || v === "fixture") return "lab_fixture";
  if (v === "real" || v === "pybatfish" || v === "allinone") return "real";
  return "ausente";
}

export function batfishHost(): string {
  return (process.env.NETOPS_BATFISH_HOST ?? "batfish").trim() || "batfish";
}

/** URL do POST /v3/batfish-analyze (lab/proxy). Preferir ponte explícita. */
export function batfishAnalyzeUrl(): string | null {
  const direto = (process.env.NETOPS_BATFISH_ANALYZE_URL ?? "").trim();
  if (direto) return direto.replace(/\/$/, "");
  return null;
}

function configsUteis(
  configTexts: Record<string, string> | undefined,
): Record<string, string> | null {
  if (!configTexts) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(configTexts)) {
    if (typeof k === "string" && typeof v === "string" && k.trim() && v.trim()) {
      out[k.trim().slice(0, 120)] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

const OUTCOMES = new Set<OutcomeBatfish>([
  "sucesso",
  "falha",
  "limitacao",
  "motor_ausente",
]);

/**
 * POST JSON à ponte de análise. Não regista config_texts.
 * Aceita 200 com outcome de domínio (sucesso|falha|limitacao|motor_ausente).
 */
export async function postAnaliseBatfish(
  url: string,
  corpo: {
    case_kind: CasoBatfish;
    params: CaseParamsBatfish;
    config_texts: Record<string, string>;
    host: string;
  },
  timeoutMs = 25_000,
): Promise<ResultadoMotorBatfish> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      return {
        outcome: "limitacao",
        limitations: LIMITACAO_REAL_SEM_PONTE,
        summary: `Ponte Batfish respondeu HTTP ${r.status}; sem veredito.`,
      };
    }
    const json = (await r.json()) as Record<string, unknown>;
    const outcome = json.outcome;
    if (typeof outcome !== "string" || !OUTCOMES.has(outcome as OutcomeBatfish)) {
      return {
        outcome: "limitacao",
        limitations: LIMITACAO_REAL_SEM_SNAPSHOT,
        summary: "Resposta da ponte Batfish sem outcome válido.",
      };
    }
    return {
      outcome: outcome as OutcomeBatfish,
      limitations:
        typeof json.limitations === "string" && json.limitations
          ? json.limitations.slice(0, 2000)
          : LIMITACAO_REAL_SEM_SNAPSHOT,
      summary:
        typeof json.summary === "string" && json.summary
          ? json.summary.slice(0, 500)
          : `Caso ${corpo.case_kind}: análise concluída.`,
    };
  } catch {
    return {
      outcome: "motor_ausente",
      limitations: LIMITACAO_REAL_INDISPONIVEL,
      summary: `Validação ${corpo.case_kind}: ponte/análise Batfish inacessível.`,
    };
  } finally {
    clearTimeout(t);
  }
}

/** Sonda TCP/HTTP leve ao allinone (porta do coordinator 9996/9997). */
export async function batfishAlcancavel(
  host = batfishHost(),
  timeoutMs = 2_500,
): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // allinone expõe UI/coord; qualquer resposta (mesmo erro HTTP) prova alcance.
    const r = await fetch(`http://${host}:9997/`, { signal: ctrl.signal });
    void r;
    return true;
  } catch {
    try {
      const r2 = await fetch(`http://${host}:8888/`, { signal: ctrl.signal });
      void r2;
      return true;
    } catch {
      return false;
    }
  } finally {
    clearTimeout(t);
  }
}

function executarFixture(
  caseKind: CasoBatfish,
  params: CaseParamsBatfish,
): ResultadoMotorBatfish {
  if (caseKind === "reachability" || caseKind === "rota") {
    const src = norm(params.src);
    const dst = norm(params.dst);
    if (!src || !dst) {
      return {
        outcome: "limitacao",
        limitations: LIMITACAO_LAB_FIXTURE,
        summary: `Caso ${caseKind} sem src/dst — sem veredito no motor lab.`,
      };
    }
    const ok = alcancavel(src, dst);
    return {
      outcome: ok ? "sucesso" : "falha",
      limitations: LIMITACAO_LAB_FIXTURE,
      summary: ok
        ? `${caseKind}: caminho lab ${src} → ${dst} encontrado no grafo declarado.`
        : `${caseKind}: sem caminho lab ${src} → ${dst} no grafo declarado.`,
    };
  }

  const iface = (params.interface ?? "").trim();
  if (!iface) {
    return {
      outcome: "limitacao",
      limitations: LIMITACAO_LAB_FIXTURE,
      summary: "Caso interface_critica sem interface — sem veredito no motor lab.",
    };
  }
  const critica = LAB_INTERFACES_CRITICAS.has(iface);
  return {
    outcome: critica ? "falha" : "sucesso",
    limitations: LIMITACAO_LAB_FIXTURE,
    summary: critica
      ? `Interface ${iface} está na lista crítica do fixture lab.`
      : `Interface ${iface} fora da lista crítica do fixture lab.`,
  };
}

export type OpcoesMotorBatfish = {
  /** Claim assinada com ``batfish.validate`` — caminho mTLS preferido. */
  claim?: string | null;
  /**
   * Cliente mTLS injetável (testes). Default: ``clienteBatfishAnalyze``
   * quando ``claim`` está presente.
   */
  clienteMtls?: (entrada: {
    claim: string;
    caseKind: CasoBatfish;
    params: CaseParamsBatfish;
    configTexts: Record<string, string>;
    timeoutMs: number;
  }) => Promise<ResultadoMotorBatfish>;
};

/**
 * Motor real: sonda Batfish; com ``configTexts`` + claim mTLS (ou ponte lab
 * ``NETOPS_BATFISH_ANALYZE_URL``) delega ao worker. Sem configs/ponte →
 * ``limitacao`` honesta (não simula sucesso).
 */
export async function executarMotorBatfishAsync(
  caseKind: CasoBatfish,
  params: CaseParamsBatfish,
  configTexts?: Record<string, string>,
  opcoes: OpcoesMotorBatfish = {},
): Promise<ResultadoMotorBatfish> {
  const motor = motorSelecionado();
  if (motor === "ausente") {
    return {
      outcome: "motor_ausente",
      limitations: LIMITACAO_MOTOR_AUSENTE,
      summary: `Validação ${caseKind} solicitada; motor ausente — sem veredito de análise.`,
    };
  }
  if (motor === "lab_fixture") {
    return executarFixture(caseKind, params);
  }

  const ok = await batfishAlcancavel();
  if (!ok) {
    return {
      outcome: "motor_ausente",
      limitations: LIMITACAO_REAL_INDISPONIVEL,
      summary: `Validação ${caseKind}: Batfish real inacessível em ${batfishHost()}.`,
    };
  }

  const configs = configsUteis(configTexts);
  const detalhe =
    caseKind === "interface_critica"
      ? `interface=${(params.interface ?? "").trim() || "?"}`
      : `src=${norm(params.src) || "?"} dst=${norm(params.dst) || "?"}`;

  if (!configs) {
    return {
      outcome: "limitacao",
      limitations: LIMITACAO_REAL_SEM_SNAPSHOT,
      summary:
        `Batfish real em ${batfishHost()} respondeu; caso ${caseKind} (${detalhe}) ` +
        "aguardando snapshot de configuração no workspace.",
    };
  }

  const claim = typeof opcoes.claim === "string" && opcoes.claim.trim() ? opcoes.claim : null;
  if (claim) {
    try {
      if (opcoes.clienteMtls) {
        return await opcoes.clienteMtls({
          claim,
          caseKind,
          params,
          configTexts: configs,
          timeoutMs: 25_000,
        });
      }
      const { clienteBatfishAnalyze } = await import("@/lib/devices/worker-client.js");
      const r = await clienteBatfishAnalyze({
        claim,
        caseKind,
        params,
        configTexts: configs,
        timeoutMs: 25_000,
      });
      return {
        outcome: r.outcome,
        limitations: r.limitations,
        summary: r.summary,
      };
    } catch {
      return {
        outcome: "motor_ausente",
        limitations: LIMITACAO_REAL_INDISPONIVEL,
        summary: `Validação ${caseKind}: canal mTLS/Batfish inacessível.`,
      };
    }
  }

  // Ponte HTTP lab/teste (sem claim). Produção deve usar claim mTLS acima.
  const ponte = batfishAnalyzeUrl();
  if (!ponte) {
    return {
      outcome: "limitacao",
      limitations: LIMITACAO_REAL_SEM_PONTE,
      summary:
        `Batfish real em ${batfishHost()} com ${Object.keys(configs).length} config(s); ` +
        `caso ${caseKind} (${detalhe}) sem claim mTLS nem NETOPS_BATFISH_ANALYZE_URL.`,
    };
  }

  return postAnaliseBatfish(ponte, {
    case_kind: caseKind,
    params,
    config_texts: configs,
    host: batfishHost(),
  });
}

/** Sync wrapper: fixture/ausente síncronos; real usa probe sync best-effort via deasync-free path. */
export function executarMotorBatfish(
  caseKind: CasoBatfish,
  params: CaseParamsBatfish,
): ResultadoMotorBatfish {
  const motor = motorSelecionado();
  if (motor === "ausente") {
    return {
      outcome: "motor_ausente",
      limitations: LIMITACAO_MOTOR_AUSENTE,
      summary: `Validação ${caseKind} solicitada; motor ausente — sem veredito de análise.`,
    };
  }
  if (motor === "lab_fixture") {
    return executarFixture(caseKind, params);
  }
  // Em caminhos sync (legado), não bloqueamos o event loop com fetch:
  // devolvemos limitacao pedindo uso do caminho async / presença do host.
  const host = batfishHost();
  return {
    outcome: "limitacao",
    limitations: LIMITACAO_REAL_SEM_SNAPSHOT,
    summary:
      `Motor real selecionado (host=${host}); use o pipeline async de validação ` +
      `com snapshot carregado. Caso ${caseKind} registrado sem veredito falso.`,
  };
}
