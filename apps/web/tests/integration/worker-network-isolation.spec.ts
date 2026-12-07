import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";

/**
 * T188 · O worker não alcança banco nem cofre — por nome E por endereço IP.
 *
 * Este arquivo existe por causa de um erro concreto. Em 2026-08-27 a Subfase
 * 1.1 foi validada verificando só o nome DNS: `postgres` e `openbao` não
 * resolviam de dentro do worker, e o isolamento foi dado por bom. A conexão TCP
 * ao endereço IP conectava nos dois. A segmentação por redes do Compose separa
 * o DNS e deixa a rota aberta (ADR-0010).
 *
 * Por isso o caso por IP não é um extra: é o teste. O caso por nome fica junto
 * porque a regressão inversa também importa — se o DNS voltasse a resolver,
 * seria sinal de que as redes foram fundidas.
 *
 * Ambiente homologado: Linux com nftables e a política de T187 carregada.
 * Docker Desktop e OrbStack NÃO garantem esta propriedade. Ali a suíte é
 * pulada com motivo — nunca dada como aprovada, porque "não verifiquei" e
 * "verifiquei e passou" não podem terminar no mesmo verde.
 */

const sh = (cmd: string, args: string[]): string => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

// Caminho ABSOLUTO: o vitest roda a partir de apps/web, e um caminho relativo
// faria o `docker compose` não encontrar o arquivo — os comandos voltariam
// vazios e os testes falhariam por motivo nenhum, dizendo "isolamento furado".
const raiz = new URL("../../../../", import.meta.url).pathname;
const COMPOSE = ["compose", "-f", `${raiz}deploy/compose/docker-compose.yml`];

const ambienteHomologado = (): { ok: boolean; motivo: string } => {
  if (process.platform !== "linux")
    return { ok: false, motivo: `plataforma ${process.platform}: só Linux é homologado` };
  if (!sh("sh", ["-c", "command -v nft"]))
    return { ok: false, motivo: "nftables ausente no host" };
  // A política vive na chain DOCKER-USER desde 2026-08-27 (ADR-0010), aplicada
  // por iptables-nft — não mais numa tabela nftables própria, que teria ordem
  // de avaliação indefinida em relação às chains do Docker.
  // `iptables -S` exige root. `sudo -n` não abre prompt: onde não houver sudo
  // sem TTY, a detecção diz "não homologado" — que é a leitura correta, porque
  // sem conseguir ler a chain não há como afirmar que a política está de pé.
  if (!sh("sh", ["-c", "sudo -n iptables -S DOCKER-USER 2>/dev/null | grep -q netops-isolation: && echo ok"]))
    return {
      ok: false,
      motivo:
        "política de T187 não carregada, ou sem sudo sem TTY para verificá-la — " +
        "rode deploy/host-firewall/apply.sh",
    };
  // Política órfã (regras no host sem o Compose deste caminho) não é ambiente
  // homologado: os asserts falhariam com string vazia e mentiriam sobre isolamento.
  if (!sh("docker", [...COMPOSE, "ps", "-q", "worker"]))
    return {
      ok: false,
      motivo: "worker do Compose NetOps não está no ar neste caminho — rode validate-environment.sh",
    };
  return { ok: true, motivo: "" };
};

const env = ambienteHomologado();

const ipDe = (servico: string): string => {
  const id = sh("docker", [...COMPOSE, "ps", "-q", servico]).split("\n")[0];
  if (!id) return "";
  return sh("docker", [
    "inspect",
    id,
    "--format",
    "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}",
  ]).split(/\s+/)[0] ?? "";
};

/** Tenta conectar de DENTRO do worker. Devolve "CONECTOU" ou "BLOQUEADO:<causa>". */
const tentaDoWorker = (host: string, porta: number): string => {
  const script = [
    "import socket,sys",
    "s=socket.socket(); s.settimeout(5)",
    "try: s.connect((sys.argv[1], int(sys.argv[2]))); print('CONECTOU')",
    "except socket.gaierror: print('BLOQUEADO:dns')",
    "except Exception as e: print(f'BLOQUEADO:{type(e).__name__}')",
    "finally: s.close()",
  ].join("\n");
  return sh("docker", [...COMPOSE, "exec", "-T", "worker", "python", "-c", script, host, String(porta)]);
};

describe.skipIf(!env.ok)("isolamento de rede do worker (T188)", () => {
  it("recusa PostgreSQL por nome DNS", () => {
    expect(tentaDoWorker("postgres", 5432)).toMatch(/^BLOQUEADO/);
  });

  it("recusa OpenBao por nome DNS", () => {
    expect(tentaDoWorker("openbao", 8200)).toMatch(/^BLOQUEADO/);
  });

  it("recusa PostgreSQL por ENDEREÇO IP", () => {
    const ip = ipDe("postgres");
    expect(ip, "postgres precisa estar de pé para o teste valer").not.toBe("");
    const r = tentaDoWorker(ip, 5432);
    // Recusa por DNS num teste por IP indicaria teste quebrado, não isolamento.
    expect(r).not.toBe("BLOQUEADO:dns");
    expect(r).toMatch(/^BLOQUEADO/);
  });

  it("recusa OpenBao por ENDEREÇO IP", () => {
    const ip = ipDe("openbao");
    expect(ip, "openbao precisa estar de pé para o teste valer").not.toBe("");
    const r = tentaDoWorker(ip, 8200);
    expect(r).not.toBe("BLOQUEADO:dns");
    expect(r).toMatch(/^BLOQUEADO/);
  });

  it("preserva o único destino permitido: web:3443", () => {
    // Porta fechada conta como alcance: prova que a rota existe e que a
    // política não cortou o caminho que o worker precisa ter.
    expect(tentaDoWorker("web", 3443)).toMatch(/^(CONECTOU|BLOQUEADO:ConnectionRefusedError)$/);
  });
});

describe("declaração de ambiente do isolamento (T188)", () => {
  // O motivo vai no NOME do teste, não em log: assim aparece em toda execução,
  // inclusive em CI, sem depender de alguém ler a saída de aviso — e sem
  // afrouxar a regra `no-console` do projeto. Um `skip` silencioso deixaria a
  // suíte verde sem ninguém saber que a garantia central não foi exercitada.
  const rotulo = env.ok
    ? "ambiente HOMOLOGADO — isolamento por IP foi verificado acima"
    : `ambiente NAO HOMOLOGADO (${env.motivo}) — isolamento por IP NAO verificado; este verde nao e prova de isolamento`;

  it(rotulo, () => {
    expect(typeof env.ok).toBe("boolean");
    expect(raiz.length).toBeGreaterThan(0);
  });
});
