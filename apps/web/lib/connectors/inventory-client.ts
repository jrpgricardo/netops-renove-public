import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import type { SegredoResolvido } from "./types.js";
import { CanalDoWorkerError } from "./worker-client.js";

export type RecursoInventarioNautobot =
  | "devices"
  | "interfaces"
  | "ip_addresses"
  | "racks"
  | "platforms";

/** Item sanitizado devolvido pelo worker (campos variam por recurso). */
export type ItemInventarioNautobot = {
  id: string;
  name?: string;
  serial?: string | null;
  primary_ip?: string | null;
  site?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  status?: string | null;
  tags?: string[];
  device_nautobot_id?: string | null;
  enabled?: boolean | null;
  mtu?: number | null;
  mac_address?: string | null;
  type_label?: string | null;
  address?: string;
  dns_name?: string | null;
};

export type PaginaInventario = {
  count: number;
  results: ItemInventarioNautobot[];
  nextOffset: number | null;
};

export type ClienteInventarioNautobot = (entrada: {
  claim: string;
  baseUrl: string;
  segredo: SegredoResolvido;
  timeoutMs: number;
  offset: number;
  limit: number;
  resource?: RecursoInventarioNautobot;
}) => Promise<PaginaInventario>;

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

export const clienteInventarioNautobot: ClienteInventarioNautobot = async (entrada) => {
  const cfg = configuracao();
  const alvo = new URL("/v2/nautobot-inventory", cfg.url);
  const corpo = JSON.stringify({
    base_url: entrada.baseUrl,
    secret: entrada.segredo.valor,
    timeout_ms: entrada.timeoutMs,
    offset: entrada.offset,
    limit: entrada.limit,
    resource: entrada.resource ?? "devices",
  });

  return new Promise<PaginaInventario>((resolver, recusar) => {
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
            const json = JSON.parse(Buffer.concat(partes).toString("utf8")) as {
              count?: number;
              results?: ItemInventarioNautobot[];
              next_offset?: number | null;
            };
            resolver({
              count: typeof json.count === "number" ? json.count : 0,
              results: Array.isArray(json.results) ? json.results : [],
              nextOffset: json.next_offset ?? null,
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
