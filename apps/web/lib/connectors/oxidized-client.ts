import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import type { SegredoResolvido } from "./types.js";
import { CanalDoWorkerError } from "./worker-client.js";

export type LinhaDiffClassificada = {
  linha: string;
  categoria: string;
  sensivel: boolean;
  motivoSensivel: string | null;
};

export type LeituraOxidized = {
  state: string;
  status: string | null;
  time: string | null;
  history: string;
  versions: { oid: string; date: string | null }[];
  added: string[];
  removed: string[];
  lines: string[];
  maskingIncomplete: boolean;
  sanitizedError: string | null;
  classification?: {
    added: LinhaDiffClassificada[];
    removed: LinhaDiffClassificada[];
    categorias: string[];
    temSensivel: boolean;
  };
};

export type ClienteLeituraOxidized = (entrada: {
  claim: string;
  baseUrl: string;
  segredo: SegredoResolvido;
  timeoutMs: number;
  nodeName: string;
  nodeGroup: string | null;
  oidA: string | null;
  oidB: string | null;
  oidView?: string | null;
}) => Promise<LeituraOxidized>;

type Config = { url: string; cert: Buffer; key: Buffer; ca: Buffer };

function configuracao(env: Partial<Record<string, string>> = process.env): Config {
  const url = env.WORKER_CHECK_URL;
  const dir = env.MTLS_CERT_DIR;
  if (!url || !dir) throw new CanalDoWorkerError("worker_nao_configurado");
  return {
    url,
    cert: readFileSync(join(dir, "app.crt")),
    key: readFileSync(join(dir, "app.key")),
    ca: readFileSync(join(dir, "ca.crt")),
  };
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" ? valor : null;
}

export const clienteLeituraOxidized: ClienteLeituraOxidized = async (entrada) => {
  const cfg = configuracao();
  const alvo = new URL("/v2/oxidized-leitura", cfg.url);
  const corpo = JSON.stringify({
    base_url: entrada.baseUrl,
    secret: entrada.segredo.valor,
    timeout_ms: entrada.timeoutMs,
    node_name: entrada.nodeName,
    node_group: entrada.nodeGroup,
    oid_a: entrada.oidA,
    oid_b: entrada.oidB,
    oid_view: entrada.oidView ?? null,
  });

  return new Promise<LeituraOxidized>((resolver, recusar) => {
    const req = httpsRequest(
      {
        host: alvo.hostname,
        port: alvo.port || 443,
        path: alvo.pathname,
        method: "POST",
        cert: cfg.cert,
        key: cfg.key,
        ca: cfg.ca,
        rejectUnauthorized: true,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(corpo),
          "x-service-claim": entrada.claim,
        },
        timeout: entrada.timeoutMs + 5_000,
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (c: Buffer) => partes.push(c));
        res.on("end", () => {
          if (res.statusCode !== 200) {
            recusar(new CanalDoWorkerError("resposta_invalida"));
            return;
          }
          try {
            const json = JSON.parse(Buffer.concat(partes).toString("utf8")) as Record<string, unknown>;
            resolver({
              state: texto(json.state) ?? "resposta_invalida",
              status: texto(json.status),
              time: texto(json.time),
              history: texto(json.history) ?? "indisponivel",
              versions: Array.isArray(json.versions)
                ? json.versions.flatMap((item) => {
                    if (!item || typeof item !== "object") return [];
                    const oid = texto((item as { oid?: unknown }).oid);
                    if (!oid) return [];
                    return [{ oid, date: texto((item as { date?: unknown }).date) }];
                  })
                : [],
              added: Array.isArray(json.added) ? json.added.filter((l): l is string => typeof l === "string") : [],
              removed: Array.isArray(json.removed)
                ? json.removed.filter((l): l is string => typeof l === "string")
                : [],
              lines: Array.isArray(json.lines)
                ? json.lines.filter((l): l is string => typeof l === "string")
                : [],
              maskingIncomplete: json.masking_incomplete === true,
              sanitizedError: texto(json.sanitized_error),
            });
          } catch {
            recusar(new CanalDoWorkerError("resposta_invalida"));
          }
        });
      },
    );
    req.on("error", () => recusar(new CanalDoWorkerError("canal_indisponivel")));
    req.end(corpo);
  });
};
