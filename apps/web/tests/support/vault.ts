import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DesfechoReferencia, Vault, VaultRef } from "../../lib/vault/client.js";
import { VaultError } from "../../lib/vault/client.js";
import type { AuthMethod, SecretPayload } from "../../lib/vault/methods.js";

/**
 * Cofre real para os testes de integração (decisão do responsável pelo
 * produto, 2026-08-27): criação, rotação e revogação correm contra um OpenBao
 * de verdade. Só as falhas controladas — indisponibilidade, timeout, política
 * negada, versão inexistente — usam o duplo abaixo, porque produzi-las no
 * contêiner real exigiria derrubá-lo no meio da suíte.
 *
 * O dispositivo de auditoria do cofre é habilitado em arquivo. É ele que
 * permite a SC-009 ser verificada como fato e não como intenção: a suíte lê a
 * trilha do próprio cofre e exige zero leituras de `secret/data/*`.
 */
const POLICY = join(
  import.meta.dirname,
  "../../../../deploy/compose/openbao/policies/netops-app.hcl",
);

export type VaultHarness = {
  container: StartedTestContainer;
  addr: string;
  rootToken: string;
  /** Token com a política da aplicação — sem capacidade de ler valor. */
  appToken: string;
  /** Conteúdo atual da trilha de auditoria do cofre, uma entrada por linha. */
  auditLog: () => Promise<unknown[]>;
  stop: () => Promise<void>;
};

const AUDIT_PATH = "/tmp/bao-audit.log";
const ROOT_TOKEN = "root-de-teste";

export async function startVault(): Promise<VaultHarness> {
  const container = await new GenericContainer("openbao/openbao:2.0")
    .withExposedPorts(8200)
    .withEnvironment({
      BAO_DEV_ROOT_TOKEN_ID: ROOT_TOKEN,
      BAO_DEV_LISTEN_ADDRESS: "0.0.0.0:8200",
    })
    .withCommand(["server", "-dev", "-dev-listen-address=0.0.0.0:8200"])
    .withWaitStrategy(Wait.forLogMessage(/Development mode should NOT be used in production/i))
    .start();

  const addr = `http://${container.getHost()}:${container.getMappedPort(8200)}`;

  const api = async (method: string, path: string, body?: unknown, token = ROOT_TOKEN) => {
    const res = await fetch(`${addr}/v1/${path}`, {
      method,
      headers: {
        "X-Vault-Token": token,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const texto = await res.text();
    return { status: res.status, json: texto ? (JSON.parse(texto) as Record<string, unknown>) : null };
  };

  // Trilha do cofre em arquivo — a prova de SC-009 sai daqui.
  await api("POST", "sys/audit/file", {
    type: "file",
    options: { file_path: AUDIT_PATH, log_raw: false },
  });

  // A política real do repositório, não uma cópia de teste: se o arquivo
  // versionado permitir leitura de valor, é aqui que isso aparece.
  const policy = readFileSync(POLICY, "utf8");
  await api("PUT", "sys/policies/acl/netops-app", { policy });

  const criado = await api("POST", "auth/token/create", {
    policies: ["netops-app"],
    ttl: "1h",
    no_default_policy: true,
  });
  const auth = criado.json?.auth as { client_token?: string } | undefined;
  const appToken = auth?.client_token;
  if (!appToken) throw new Error("não foi possível criar token com a política da aplicação");

  return {
    container,
    addr,
    rootToken: ROOT_TOKEN,
    appToken,
    auditLog: async () => {
      const { output } = await container.exec(["cat", AUDIT_PATH]);
      return output
        .split("\n")
        .filter((l) => l.trim().startsWith("{"))
        .map((l) => JSON.parse(l) as unknown);
    },
    stop: async () => {
      await container.stop();
    },
  };
}

/**
 * Duplo do cofre para falhas controladas. Implementa o mesmo contrato do
 * adaptador (Princípio IV) — é isso que o torna substituível sem que a rota
 * saiba a diferença.
 */
export class FakeVault implements Vault {
  private versoes = new Map<string, number>();
  constructor(private readonly falha?: VaultError) {}

  private guard(): void {
    if (this.falha) throw this.falha;
  }

  write(path: string, method: AuthMethod, secret: SecretPayload): Promise<VaultRef> {
    this.guard();
    // O duplo ignora método e segredo de propósito: o que ele reproduz é o
    // CONTRATO (versão nova a cada escrita), não o armazenamento. Guardar o
    // valor aqui criaria uma cópia de segredo em memória de teste sem ganho
    // nenhum de fidelidade.
    void method;
    void secret;
    const v = (this.versoes.get(path) ?? 0) + 1;
    this.versoes.set(path, v);
    return Promise.resolve({ path, version: v });
  }

  rotate(path: string, m: AuthMethod, s: SecretPayload): Promise<VaultRef> {
    return this.write(path, m, s);
  }

  destroyAll(path: string): Promise<number> {
    this.guard();
    const v = this.versoes.get(path);
    if (v === undefined) throw new VaultError("caminho inexistente", "nao_encontrado", 404);
    this.versoes.delete(path);
    return Promise.resolve(v);
  }

  /**
   * Reproduz os quatro desfechos de FR-035 a partir do estado do duplo. A falha
   * injetada é traduzida para o desfecho correspondente — é o contrato do
   * adaptador que o duplo precisa honrar, não o comportamento do OpenBao.
   */
  checkReference(path: string, version?: number): Promise<DesfechoReferencia> {
    if (this.falha) {
      return Promise.resolve(
        this.falha.kind === "negado"
          ? { outcome: "politica_negou" as const }
          : { outcome: "cofre_indisponivel" as const },
      );
    }
    const v = this.versoes.get(path);
    if (v === undefined) return Promise.resolve({ outcome: "referencia_inexistente" as const });
    if (version !== undefined && version > v) {
      return Promise.resolve({ outcome: "referencia_inexistente" as const });
    }
    return Promise.resolve({ outcome: "apto" as const, versoes: v });
  }

  health(): Promise<boolean> {
    return Promise.resolve(!this.falha);
  }
}

export const falhas = {
  indisponivel: () => new FakeVault(new VaultError("cofre indisponível", "indisponivel")),
  timeout: () => new FakeVault(new VaultError("cofre indisponível", "indisponivel")),
  negado: () => new FakeVault(new VaultError("política do cofre negou", "negado", 403)),
  naoEncontrado: () => new FakeVault(new VaultError("caminho não existe", "nao_encontrado", 404)),
};
