import { describe, it, expect } from "vitest";
import { ALLOWED_FIELDS, UndeclaredActionError, redact } from "@/lib/audit/redact.js";
import { ACTIONS } from "@netops/contracts";

/**
 * T118 · Cobertura da lista de permissão da trilha (FR-016, FR-013).
 *
 * Duas garantias, e a segunda é a que costuma se perder numa refatoração:
 *
 *   1. toda ação auditável do 1A.2 TEM declaração;
 *   2. campo não declarado NUNCA chega à trilha.
 *
 * A lista é de PERMISSÃO, não de negação, e a diferença é o ponto inteiro: com
 * denylist, um campo de nome inesperado vaza até alguém notar. Aqui, esquecer de
 * declarar omite — falha fechada também na redação.
 */

/** Ações do 1A.2 que produzem efeito e, por isso, exigem declaração. */
const ACOES_1A2_COM_EFEITO = [
  "preflight.run",
  "retention.update",
  "alert.acknowledge",
  "alert.resolve",
  "webhook.manage",
  "audit.ingest",
] as const;

/** Eventos originados no worker: auditáveis sem serem permissões de RBAC. */
const ACOES_DO_WORKER = [
  "worker.identity_rejected",
  "worker.scope_mismatch",
  "worker.queue_saturated",
] as const;

describe("cobertura da lista de permissão", () => {
  it.each([...ACOES_1A2_COM_EFEITO, ...ACOES_DO_WORKER])("%s declara campos", (acao) => {
    expect(ALLOWED_FIELDS[acao], `${acao} sem declaração`).toBeDefined();
    expect(ALLOWED_FIELDS[acao]!.length, `${acao} declara lista vazia`).toBeGreaterThan(0);
  });

  it("as ações do worker NÃO são permissões de RBAC", () => {
    // Nenhum perfil as recebe e nenhuma rota de usuário as dispara: são fatos
    // que a fronteira registra sobre si mesma. Colocá-las em ACTIONS as tornaria
    // concedíveis a um perfil, que é justamente o que não pode acontecer.
    const rbac = new Set<string>(ACTIONS);
    for (const acao of ACOES_DO_WORKER) {
      expect(rbac.has(acao), `${acao} não deveria ser permissão de RBAC`).toBe(false);
    }
  });

  it("org.update cobre a alteração de fuso sem ação própria", () => {
    // A forma campo/de/para descreve qualquer alteração de atributo. Uma ação
    // por atributo faria a lista crescer sem acrescentar garantia.
    const campos = ALLOWED_FIELDS["org.update"]!;
    expect(campos).toEqual(expect.arrayContaining(["field", "from", "to"]));
    const gravado = redact("org.update", {
      org_id: "o-1", field: "timezone", from: "America/Sao_Paulo", to: "Europe/Lisbon",
    });
    expect(gravado["field"]).toBe("timezone");
    expect(gravado["to"]).toBe("Europe/Lisbon");
  });
});

describe("a lista falha fechada", () => {
  it("ação sem declaração NÃO grava campo nenhum — recusa antes disso", () => {
    // O comportamento do 1A.1 é mais estrito que "gravar evento sem
    // parâmetros": recusa a redação inteira. Dentro de `auditedOperation` isso
    // reverte a transação, então a operação não acontece sem registro. O
    // essencial de FR-016 vale nos dois desenhos — campo não declarado não
    // chega à trilha —, e este é o mais rigoroso dos dois.
    expect(() => redact("acao.nunca.declarada", { qualquer: "coisa" }))
      .toThrow(UndeclaredActionError);
  });

  it("campo não declarado é descartado, mesmo quando a ação é conhecida", () => {
    const gravado = redact("worker.identity_rejected", {
      subject_dn: "CN=worker,O=NetOps",
      reason: "certificado_desconhecido",
      // Nada disto está declarado. Nada disto pode aparecer.
      certificado_bruto: "-----BEGIN CERTIFICATE-----",
      mensagem_tls: "unable to verify the first certificate",
      token: "valor-que-jamais-pode-vazar",
    });
    expect(Object.keys(gravado).sort()).toEqual(["reason", "subject_dn"]);
    expect(JSON.stringify(gravado)).not.toContain("token");
    expect(JSON.stringify(gravado)).not.toContain("BEGIN CERTIFICATE");
  });

  it("objeto aninhado é descartado: é o caminho fácil de um segredo entrar", () => {
    const gravado = redact("webhook.manage", {
      endpoint_id: "e-1",
      // Declarado, mas com forma não escalar: descartado assim mesmo.
      endpoint_url: { href: "https://destino", auth: "Bearer nao-pode-vazar" },
      operation: "create",
    });
    expect(gravado["endpoint_url"]).toBeUndefined();
    expect(gravado["endpoint_id"]).toBe("e-1");
    expect(JSON.stringify(gravado)).not.toContain("Bearer");
  });

  it("declarar campo a mais não faz a trilha inventar valor", () => {
    // Campo declarado e ausente do payload simplesmente não aparece — a trilha
    // não grava `null` por omissão, que seria afirmar algo sobre o que não se
    // sabe.
    const gravado = redact("worker.queue_saturated", {
      service_identity: "worker-1", queued_events: 8000,
    });
    expect(Object.keys(gravado).sort()).toEqual(["queued_events", "service_identity"]);
    expect("queue_bytes" in gravado).toBe(false);
  });

  it("toda ação declarada tem campos únicos e em forma de lista", () => {
    for (const [acao, campos] of Object.entries(ALLOWED_FIELDS)) {
      expect(Array.isArray(campos), `${acao} não declara lista`).toBe(true);
      expect(new Set(campos).size, `${acao} tem campo repetido`).toBe(campos.length);
    }
  });

  it("nenhuma declaração contém campo com cara de segredo", () => {
    // Um campo chamado `password`, `token` ou `secret` (sem ser `_ref`) na lista
    // de permissão seria autorização explícita para o segredo entrar na trilha.
    const proibido = /(^|_)(password|senha|token|secret|private_key|credential_value)$/;
    for (const [acao, campos] of Object.entries(ALLOWED_FIELDS)) {
      for (const campo of campos) {
        expect(proibido.test(campo), `${acao} declara campo suspeito: ${campo}`).toBe(false);
      }
    }
  });
});
