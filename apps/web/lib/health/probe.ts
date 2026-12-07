import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import type postgres from "postgres";
import { medirDeriva } from "../identity/clock.js";
import { classificarFalhaTls } from "../identity/tls-error.js";
import { vaultFromEnv, type Vault } from "../vault/client.js";

/**
 * T064 · Sondagem de saúde dos componentes (FR-036, ADR-0008).
 *
 * A sondagem confirma a capacidade de **persistir**, não apenas de conectar.
 * Um `select 1` responde com disco cheio, com privilégio revogado e em réplica
 * somente-leitura — três falhas que param a plataforma inteira, porque toda
 * operação crítica depende de gravar a trilha na mesma transação (FR-047).
 * Por isso a sonda escreve de verdade, em transação que sempre reverte.
 *
 * Ela roda em processo interno, a cada 30 segundos por instância, e o
 * resultado fica em memória. A rota autenticada apenas CONSULTA esse
 * resultado: uma verificação de saúde que grava a cada acesso do operador
 * transformaria a tela de diagnóstico em fonte de carga, justamente quando
 * alguém a abre porque a plataforma já está sob estresse.
 *
 * O intervalo é `unref`: a sonda não segura o processo vivo na hora de encerrar.
 */
export type ComponentState = "ok" | "degradado" | "indisponivel" | "desconhecido";

export type ComponentHealth = {
  /**
   * `false` quando a instância não tem como sondar o componente — endereço ou
   * credencial ausentes. Distinto de "sondei e não sei": o primeiro é escolha
   * de instalação, o segundo é sintoma. Só o segundo derruba o agregado; o
   * primeiro aparece na própria linha, para quem lê decidir se falta configurar.
   */
  configured?: boolean;
  state: ComponentState;
  /** Rótulo textual — Princípio VII: cor nunca é o único meio. */
  label: string;
  detail: string;
  latencyMs: number | null;
};

export type HealthSnapshot = {
  checkedAt: Date | null;
  database: ComponentHealth;
  vault: ComponentHealth;
  /**
   * T169 · Os QUATRO componentes de FR-039, mais o tempo.
   *
   * `trilha` é distinta de `database`: o banco pode responder e a trilha não
   * poder gravar — privilégio revogado, réplica somente-leitura, disco cheio.
   * Apresentá-las como uma só faria o operador olhar o serviço quando o
   * problema é permissão.
   *
   * `tempo` é estado PRÓPRIO, e não uma variedade de falha de certificado: com
   * mTLS, relógio adiantado produz "certificado ainda não válido", e mostrar as
   * duas causas igual manda alguém renovar um certificado válido enquanto o
   * problema é NTP (ADR-0012).
   */
  worker: ComponentHealth;
  trilha: ComponentHealth;
  tempo: ComponentHealth;
  overall: ComponentState;
};

const DESCONHECIDO: ComponentHealth = {
  state: "desconhecido",
  label: "[DESCONHECIDO]",
  detail: "ainda não verificado por esta instância",
  latencyMs: null,
};

export const PROBE_INTERVAL_MS = Number(process.env.HEALTH_PROBE_INTERVAL_MS ?? 30_000);

/**
 * Idade acima da qual o resultado deixa de ser confiável. Duas janelas de
 * sondagem mais folga: se a sonda parou, o operador precisa saber que está
 * olhando um dado velho em vez de acreditar num "ok" congelado.
 */
export const STALE_AFTER_MS = PROBE_INTERVAL_MS * 2 + 5_000;

/**
 * `GET /healthz` do worker, apresentando o certificado de CLIENTE da aplicação.
 *
 * `node:https` e não `fetch`: o `fetch` do Node não aceita certificado de
 * cliente sem um dispatcher da undici, que não é dependência declarada deste
 * pacote. `node:https` é biblioteca padrão e expõe `cert`/`key`/`ca` direto —
 * a mesma escolha de `lib/connectors/worker-client.ts`, pela mesma razão.
 *
 * O material é lido a cada sondagem, e não guardado em módulo: a folha é
 * rotacionada por `pki/issue.sh` sem reiniciar o processo, e um material em
 * cache faria a sonda continuar apresentando um certificado que já não vale —
 * acusando falha de certificado justamente depois de alguém tê-lo renovado.
 */
function baterNoWorker(url: string, timeoutMs: number): Promise<{ ok: boolean }> {
  return new Promise((resolver, recusar) => {
    const alvo = new URL(url);
    const dir = process.env.MTLS_CERT_DIR;

    let identidade: { cert: Buffer; key: Buffer; ca: Buffer } | null = null;
    if (dir) {
      try {
        identidade = {
          cert: readFileSync(join(dir, "app.crt")),
          key: readFileSync(join(dir, "app.key")),
          ca: readFileSync(join(dir, "ca.crt")),
        };
      } catch {
        // Material ausente ou ilegível: segue sem ele. O handshake falha, e a
        // falha é reportada — inventar saúde seria pior.
        identidade = null;
      }
    }

    const req = httpsRequest(
      {
        host: alvo.hostname,
        port: alvo.port || 443,
        path: alvo.pathname,
        method: "GET",
        ...(identidade ?? {}),
        // A verificação continua obrigatória: sem ela o canal seguiria cifrado
        // e deixaria de ser autenticado.
        rejectUnauthorized: true,
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolver({ ok: (res.statusCode ?? 500) >= 200 && (res.statusCode ?? 500) < 300 });
      },
    );
    req.on("timeout", () => req.destroy(new Error("tempo limite")));
    req.on("error", recusar);
    req.end();
  });
}

let snapshot: HealthSnapshot = {
  checkedAt: null,
  database: DESCONHECIDO,
  vault: DESCONHECIDO,
  worker: DESCONHECIDO,
  trilha: DESCONHECIDO,
  tempo: DESCONHECIDO,
  overall: "desconhecido",
};

let timer: NodeJS.Timeout | null = null;

/**
 * Escreve na trilha e REVERTE. A gravação usa uma organização e ambiente reais
 * porque `audit_log` está sob RLS e sob os privilégios do papel da aplicação —
 * sondar uma tabela auxiliar detectaria disco cheio, mas não um `REVOKE` que
 * tivesse atingido justamente a tabela que importa.
 */
async function probeDatabase(pool: postgres.Sql): Promise<ComponentHealth> {
  const inicio = Date.now();
  try {
    // `probe_scope()` existe porque organization e environment estão sob RLS
    // pelo par ATIVO, e a sonda não tem sessão — logo não tem par. Sem ela, a
    // consulta voltaria vazia numa instalação cheia de organizações e a sonda
    // relataria "sem escopo" para sempre (ver 0006_probe_scope.sql).
    const escopo = await pool<{ org_id: string; environment_id: string }[]>`
      select org_id, environment_id from probe_scope()`;
    const par = escopo[0];

    if (!par) {
      // Instalação sem nenhuma organização: não há escopo válido para sondar.
      // Dizer "ok" aqui seria afirmar algo que não foi verificado.
      return {
        state: "desconhecido",
        label: "[SEM ESCOPO PARA SONDAR]",
        detail:
          "nenhuma organização e ambiente ativos; a capacidade de gravar a trilha não foi verificada",
        latencyMs: Date.now() - inicio,
      };
    }

    await pool.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${par.org_id}, true)`;
      await tx`select set_config('app.current_env', ${par.environment_id}, true)`;
      await tx`
        insert into audit_log
          (org_id, environment_id, actor_id, action, target_type, target_id,
           outcome, params_masked, correlation_id, retention_until)
        values (${par.org_id}, ${par.environment_id}, null, 'health.probe', null, null,
                'sucesso', '{}'::jsonb, 'sonda', now())`;
      // A reversão é o ponto: a sonda comprova a capacidade de gravar sem
      // deixar rastro próprio na trilha que ela verifica.
      throw new RollbackProbe();
    });

    return {
      state: "ok",
      label: "[OK]",
      detail: "grava e reverte",
      latencyMs: Date.now() - inicio,
    };
  } catch (err) {
    if (err instanceof RollbackProbe || isRollback(err)) {
      return {
        state: "ok",
        label: "[OK]",
        detail: "grava e reverte",
        latencyMs: Date.now() - inicio,
      };
    }
    return {
      state: "indisponivel",
      label: "[INDISPONÍVEL]",
      // Sem detalhe do erro: a tela de saúde é lida por perfis que não devem
      // receber mensagem interna de banco (SR-014).
      detail: "não foi possível gravar na trilha",
      latencyMs: Date.now() - inicio,
    };
  }
}

class RollbackProbe extends Error {
  constructor() {
    super("sonda revertida");
    this.name = "RollbackProbe";
  }
}

function isRollback(err: unknown): boolean {
  return err instanceof Error && err.name === "RollbackProbe";
}

async function probeVault(vault: Vault): Promise<ComponentHealth> {
  const inicio = Date.now();
  try {
    const vivo = await vault.health();
    return vivo
      ? { state: "ok", label: "[OK]", detail: "responde", latencyMs: Date.now() - inicio }
      : {
          state: "indisponivel",
          label: "[INDISPONÍVEL]",
          detail: "não respondeu à verificação",
          latencyMs: Date.now() - inicio,
        };
  } catch {
    return {
      state: "indisponivel",
      label: "[INDISPONÍVEL]",
      detail: "não respondeu à verificação",
      latencyMs: Date.now() - inicio,
    };
  }
}

function agregar(...estados: ComponentState[]): ComponentState {
  if (estados.includes("indisponivel")) return "indisponivel";
  if (estados.includes("desconhecido")) return "desconhecido";
  if (estados.includes("degradado")) return "degradado";
  return "ok";
}

/**
 * Saúde do worker, pela fronteira mTLS (T169, FR-039).
 *
 * `GET /healthz` do worker não exige claim — é o único caminho que não exige,
 * de propósito: uma sonda que precisasse de claim deixaria de funcionar quando
 * o cofre caísse, e reportaria o worker como fora por causa de outro componente.
 *
 * Sem `WORKER_APP_URL` configurada, o estado é `desconhecido` e NÃO `ok`:
 * afirmar saúde sem ter medido é pior que admitir que não se sabe.
 */
async function probeWorker(): Promise<ComponentHealth> {
  const inicio = Date.now();
  const url = process.env.WORKER_HEALTH_URL;
  if (!url) {
    return {
      state: "desconhecido",
      label: "[NÃO CONFIGURADO]",
      detail: "endereço do worker ausente nesta instância; a saúde dele não foi verificada",
      latencyMs: null,
      configured: false,
    };
  }
  try {
    // A sonda apresenta o certificado de CLIENTE. O `/healthz` do worker não
    // exige claim — é o único caminho que não exige —, mas exige mTLS como
    // todo o resto: `CERT_REQUIRED` recusa no handshake.
    //
    // Um `fetch` simples falha com `SELF_SIGNED_CERT_IN_CHAIN`, e
    // `classificarFalhaTls` classificaria isso como problema de certificado.
    // O painel acusaria "[CERTIFICADO]" para um worker perfeitamente
    // saudável — diagnóstico falso na tela que existe para ser confiável, e
    // exatamente o modo de falha que FR-034 e a ADR-0012 proíbem. Medido em
    // 2026-08-30, ao ligar `WORKER_HEALTH_URL`.
    const r = await baterNoWorker(url, 5_000);
    return r.ok
      ? { state: "ok", label: "[OK]", detail: "responde", latencyMs: Date.now() - inicio }
      : {
          state: "indisponivel",
          label: "[INDISPONÍVEL]",
          detail: "não respondeu à verificação",
          latencyMs: Date.now() - inicio,
        };
  } catch (erro) {
    // T212 · Falha de TLS ou certificado é ESTADO PRÓPRIO, nunca
    // indisponibilidade (FR-034, SC-007).
    //
    // Até 2026-08-30 qualquer falha virava "não respondeu à verificação". Um
    // certificado vencido aparecia igual a um worker fora do ar, e as duas
    // causas pedem ações opostas: uma pede renovar a folha, a outra pede olhar
    // o serviço. O runbook desta plataforma dedica uma seção inteira a esse
    // engano — e a sondagem o produzia.
    const diagnostico = classificarFalhaTls(erro);
    if (!diagnostico.eIndisponibilidade) {
      return {
        state: "degradado",
        label: "[CERTIFICADO]",
        // A mensagem é acionável e não carrega material do certificado nem
        // texto cru de biblioteca (SR-014).
        detail: diagnostico.mensagem,
        latencyMs: Date.now() - inicio,
      };
    }

    return {
      state: "indisponivel",
      label: "[INDISPONÍVEL]",
      detail: "não respondeu à verificação",
      latencyMs: Date.now() - inicio,
    };
  }
}

/**
 * Estado de tempo/NTP (T169, ADR-0012).
 *
 * Mede a deriva do relógio DESTA instância contra a referência declarada em
 * `NTP_REFERENCE_EPOCH_MS`, quando houver. Sem referência, `desconhecido`.
 */
function probeTempo(): ComponentHealth {
  const referencia = process.env.NTP_REFERENCE_EPOCH_MS;
  const r = medirDeriva(referencia ? Number(referencia) / 1000 : null);

  const estado: ComponentState =
    r.estado === "sincronizado"
      ? "ok"
      : r.estado === "deriva"
        ? "degradado"
        : r.estado === "deriva_critica"
          ? "indisponivel"
          : "desconhecido";

  return {
    // Sem referência de tempo declarada, não há o que medir: é ausência de
    // configuração, não sintoma.
    configured: referencia !== undefined,
    state: estado,
    label:
      estado === "ok"
        ? "[OK]"
        : estado === "degradado"
          ? "[DERIVA]"
          : estado === "indisponivel"
            ? "[DERIVA CRÍTICA]"
            : "[NÃO MEDIDO]",
    // O detalhe do módulo de relógio já diz o que fazer — corrigir o NTP —, e é
    // o que separa este estado de "certificado inválido".
    detail: r.detalhe,
    latencyMs: null,
  };
}

/**
 * T160 · Intervalo da CONFIRMAÇÃO (ADR-0012).
 *
 * ~2 segundos, e não o próximo ciclo de 30: esperar duas falhas de 30 s levaria
 * até um minuto, e FR-043 pede alerta na primeira ocorrência confirmada.
 */
export const CONFIRMACAO_MS = Number(process.env.HEALTH_CONFIRM_MS ?? 2_000);

/**
 * T160 · Bloquear é imediato; alertar é confirmado (FR-042, FR-043, ADR-0012).
 *
 * A separação é o coração da decisão, e as duas metades puxam em direções
 * opostas: "primeira ocorrência" pede pressa, "não alarmar por transitório"
 * pede paciência.
 *
 *   BLOQUEIO  — na PRIMEIRA falha. SR-006 não admite janela em que uma operação
 *               crítica tenha sucesso sem registro possível. Quem bloqueia é a
 *               falha fechada (`lib/audit/availability.ts`), que não espera
 *               ninguém confirmar nada.
 *   ALERTA    — só depois da repetição em ~2 s. Um `deadlock` momentâneo ou uma
 *               reconexão de pool não viram incidente; alerta que cria ruído é
 *               alerta que se aprende a ignorar.
 *
 * Esta função é a metade do ALERTA. Ela repete a sondagem e devolve se a falha
 * se confirmou — nunca decide sobre bloqueio, que já aconteceu antes dela.
 */
export async function confirmarFalha(
  sondar: () => Promise<ComponentState>,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ confirmada: boolean; segundoEstado: ComponentState }> {
  await esperar(CONFIRMACAO_MS);
  const segundo = await sondar();
  return {
    // `desconhecido` NÃO confirma: não saber não é o mesmo que estar fora, e
    // alertar sobre o que não foi medido ensina a duvidar do alerta.
    confirmada: segundo === "indisponivel",
    segundoEstado: segundo,
  };
}

/** Executa uma rodada. Exportada para o teste exercer a sonda sem esperar 30s. */
export async function probeOnce(deps?: {
  pool?: postgres.Sql;
  vault?: Vault;
}): Promise<HealthSnapshot> {
  // Import preguiçoso: `db/client` lê DATABASE_URL na importação e lança sem
  // ela. Um import estático aqui acoplaria a sonda ao ambiente já configurado
  // no momento em que o módulo fosse carregado — e amarraria o teste a uma
  // ordem de importação em vez de a um comportamento.
  const pool = deps?.pool ?? (await import("../db/client.js")).sql;
  let vault: Vault | null = null;
  try {
    vault = deps?.vault ?? vaultFromEnv();
  } catch {
    vault = null;
  }

  const [database, cofre, worker, tempo] = await Promise.all([
    probeDatabase(pool),
    vault
      ? probeVault(vault)
      : Promise.resolve<ComponentHealth>({
          state: "desconhecido",
          label: "[NÃO CONFIGURADO]",
          detail: "endereço ou credencial do cofre ausentes nesta instância",
          latencyMs: null,
          configured: false,
        }),
    probeWorker(),
    Promise.resolve(probeTempo()),
  ]);

  snapshot = {
    checkedAt: new Date(),
    database,
    vault: cofre,
    worker,
    // A trilha compartilha a sondagem do banco: quem escreve e reverte em
    // `audit_log` é `probeDatabase`. São componentes distintos na APRESENTAÇÃO
    // porque a causa e a ação diferem — mas medi-los duas vezes seria escrever
    // duas vezes na tabela que a sondagem existe para não onerar.
    trilha: database,
    tempo,
    // O agregado responde "esta instância consegue operar?". Componente NÃO
    // CONFIGURADO fica de fora dele: um worker que a instalação não declarou
    // não torna a plataforma desconhecida — ele aparece na própria linha, e
    // quem lê decide se falta configurar. O que derruba o agregado é o
    // componente que existe e não pôde ser medido.
    overall: agregar(
      ...[database, cofre, worker, tempo].filter((c) => c.configured !== false).map((c) => c.state),
    ),
  };

  // O ALERTA vem depois da confirmação, e nunca antes: `probeOnce` é o que
  // BLOQUEIA — quem consulta `readHealth` já vê `indisponivel` neste instante.
  if (database.state === "indisponivel" || cofre.state === "indisponivel") {
    const componente = database.state === "indisponivel" ? "trilha" : "cofre";
    void confirmarEAlertar(componente, pool, deps).catch(() => undefined);
  }

  return snapshot;
}

/**
 * Repete a sondagem e, se a falha se confirmar, emite o alerta.
 *
 * Roda FORA do caminho da sondagem (`void`): esperar 2 segundos dentro de
 * `probeOnce` atrasaria o próprio ciclo de saúde, e o ciclo é o que responde à
 * tela de diagnóstico que alguém abriu porque a plataforma está sob estresse.
 *
 * O alerta é gravado com `audit_pending` quando o componente fora é a TRILHA:
 * gravar o evento de auditoria nela seria circular. A drenagem (T165) leva o
 * registro quando ela voltar.
 */
async function confirmarEAlertar(
  componente: "trilha" | "cofre",
  pool: postgres.Sql,
  deps?: { pool?: postgres.Sql; vault?: Vault },
): Promise<void> {
  const sondar = async (): Promise<ComponentState> => {
    if (componente === "trilha") return (await probeDatabase(pool)).state;
    try {
      const v = deps?.vault ?? vaultFromEnv();
      return (await probeVault(v)).state;
    } catch {
      return "desconhecido";
    }
  };

  const { confirmada } = await confirmarFalha(sondar);
  if (!confirmada) return;

  const { emitirAlerta } = await import("../alerting/emit.js");
  await pool.begin(async (tx) => {
    await emitirAlerta(tx, {
      componente,
      severidade: "critico",
      // Escopo de SISTEMA: a indisponibilidade é da instalação, não de um
      // tenant. Atribuí-la a uma organização diria a ela que o problema é seu.
      escopo: null,
      correlationId: `sonda-${Date.now()}`,
      // A trilha fora não pode registrar a si mesma.
      auditPendente: componente === "trilha",
    });
  });
}

/**
 * Lê o último resultado. Se ele envelheceu além de duas janelas, o estado vira
 * `desconhecido`: a sonda parou, e um "ok" congelado é pior que a ausência de
 * informação — leva o operador a descartar a hipótese certa.
 */
export function readHealth(now: Date = new Date()): HealthSnapshot & { stale: boolean } {
  const idade = snapshot.checkedAt ? now.getTime() - snapshot.checkedAt.getTime() : Infinity;
  const stale = idade > STALE_AFTER_MS;
  return {
    ...snapshot,
    stale,
    overall: stale ? "desconhecido" : snapshot.overall,
  };
}

/** Inicia a sondagem periódica. Idempotente: chamar duas vezes não duplica. */
export function startHealthProbe(deps?: { pool?: postgres.Sql; vault?: Vault }): void {
  if (timer) return;
  void probeOnce(deps).catch(() => undefined);
  timer = setInterval(() => {
    void probeOnce(deps).catch(() => undefined);
  }, PROBE_INTERVAL_MS);
  timer.unref?.();
}

export function stopHealthProbe(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Apenas para teste: devolve o estado ao inicial. */
export function resetHealth(): void {
  stopHealthProbe();
  snapshot = {
    checkedAt: null,
    database: DESCONHECIDO,
    vault: DESCONHECIDO,
    worker: DESCONHECIDO,
    trilha: DESCONHECIDO,
    tempo: DESCONHECIDO,
    overall: "desconhecido",
  };
}
