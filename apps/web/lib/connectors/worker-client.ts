import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import type { SegredoResolvido } from "./types.js";

/**
 * T324 · Canal da aplicação para o worker (ADR-0016, FR-028).
 *
 * **mTLS obrigatório, com o certificado da instalação.** O segredo da
 * credencial atravessa esta chamada; um canal sem autenticação mútua entregaria
 * o valor a quem conseguisse se passar pelo worker — que é o cenário exato que
 * a fronteira do 1A.2 existe para impedir.
 *
 * Usa `node:https` e não `fetch`. O `fetch` do Node não aceita certificado de
 * cliente sem um dispatcher da undici, que não é dependência declarada deste
 * pacote; `node:https` é biblioteca padrão e expõe `cert`/`key`/`ca` direto.
 * Trocar uma garantia de canal por conveniência de API seria o tipo de escolha
 * que só aparece no incidente.
 *
 * **Nada do que passa por aqui é registrado.** Não há log de corpo, nem de
 * cabeçalho, nem em caso de erro: o corpo carrega o segredo, e um log de
 * diagnóstico é o jeito mais comum de um segredo virar arquivo.
 */

export type ResultadoDoWorker = {
  state: string;
  durationMs: number;
  sanitizedError: string | null;
};

export type MotivoDeCanal =
  | "worker_nao_configurado"
  | "canal_indisponivel"
  | "identidade_recusada"
  | "resposta_invalida";

export class CanalDoWorkerError extends Error {
  constructor(readonly motivo: MotivoDeCanal) {
    super(motivo);
    this.name = "CanalDoWorkerError";
  }
}

export type ClienteDoWorker = (entrada: {
  claim: string;
  kind: string;
  baseUrl: string;
  segredo: SegredoResolvido;
  timeoutMs: number;
}) => Promise<ResultadoDoWorker>;

type Config = { url: string; cert: Buffer; key: Buffer; ca: Buffer };

function configuracao(env: Partial<Record<string, string>> = process.env): Config {
  const url = env.WORKER_CHECK_URL;
  const dir = env.MTLS_CERT_DIR;
  if (!url || !dir) throw new CanalDoWorkerError("worker_nao_configurado");
  try {
    return {
      url,
      cert: readFileSync(join(dir, "app.crt")),
      key: readFileSync(join(dir, "app.key")),
      ca: readFileSync(join(dir, "ca.crt")),
    };
  } catch {
    // O caminho não entra na mensagem: ele descreve o layout do contêiner, e
    // uma resposta de erro não é lugar para topologia de arquivos.
    throw new CanalDoWorkerError("worker_nao_configurado");
  }
}

/** Cliente real. Injetável para que o teste prove a orquestração sem rede. */
export const clienteMtls: ClienteDoWorker = async (entrada) => {
  const cfg = configuracao();
  const alvo = new URL("/v2/connector-check", cfg.url);

  const corpo = JSON.stringify({
    kind: entrada.kind,
    base_url: entrada.baseUrl,
    secret: entrada.segredo.valor,
    timeout_ms: entrada.timeoutMs,
  });

  return new Promise<ResultadoDoWorker>((resolver, recusar) => {
    const req = httpsRequest(
      {
        host: alvo.hostname,
        port: alvo.port || 443,
        path: alvo.pathname,
        method: "POST",
        cert: cfg.cert,
        key: cfg.key,
        ca: cfg.ca,
        // A verificação do certificado do worker é obrigatória: sem ela, o
        // canal continuaria cifrado e deixaria de ser autenticado — e o segredo
        // iria para quem estivesse do outro lado.
        rejectUnauthorized: true,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(corpo),
          "x-service-claim": entrada.claim,
        },
        // Folga sobre o limite do próprio conector: o worker precisa poder
        // concluir e classificar `tempo_limite` em vez de a aplicação cortar
        // antes e transformar tudo em falha de canal.
        timeout: entrada.timeoutMs + 5_000,
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (c: Buffer) => partes.push(c));
        res.on("end", () => {
          if (res.statusCode === 401 || res.statusCode === 403) {
            recusar(new CanalDoWorkerError("identidade_recusada"));
            return;
          }
          if (res.statusCode !== 200) {
            recusar(new CanalDoWorkerError("resposta_invalida"));
            return;
          }
          try {
            const json = JSON.parse(Buffer.concat(partes).toString("utf8")) as {
              state?: unknown;
              duration_ms?: unknown;
              sanitized_error?: unknown;
            };
            if (typeof json.state !== "string" || typeof json.duration_ms !== "number") {
              recusar(new CanalDoWorkerError("resposta_invalida"));
              return;
            }
            resolver({
              state: json.state,
              durationMs: json.duration_ms,
              sanitizedError:
                typeof json.sanitized_error === "string" ? json.sanitized_error : null,
            });
          } catch {
            recusar(new CanalDoWorkerError("resposta_invalida"));
          }
        });
      },
    );

    req.on("timeout", () => req.destroy(new CanalDoWorkerError("canal_indisponivel")));
    req.on("error", (e) =>
      recusar(e instanceof CanalDoWorkerError ? e : new CanalDoWorkerError("canal_indisponivel")),
    );
    req.end(corpo);
  });
};
