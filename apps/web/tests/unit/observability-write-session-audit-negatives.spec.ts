import { describe, it, expect, vi } from "vitest";
import { ALLOWED_FIELDS, redact } from "@/lib/audit/redact.js";
import { resolveCorrelation, isValid, uuidV7 } from "@/lib/observability/correlation.js";
import { log } from "@/lib/observability/logger.js";

/**
 * C3 · Observabilidade — testes negativos de auditoria de sessões WRITE
 * (SC-134 / F2 CML IOS-XE / F2 FortiOS) e correlação.
 *
 * Garante: params poluídos com segredo NÃO chegam à trilha; justification
 * livre nunca é campo permitido; correlation_id só sobrevive se for escalar
 * declarado; logger redige chaves sensíveis mesmo com correlationId presente.
 */

const WRITE_SESSION_CREATED = [
  "automation.sc134_write_session.created",
  "automation.f2_cml_iosxe_write_session.created",
  "automation.f2_fortios_write_session.created",
] as const;

const WRITE_SESSION_REVOKED = [
  "automation.sc134_write_session.revoked",
  "automation.f2_cml_iosxe_write_session.revoked",
  "automation.f2_fortios_write_session.revoked",
] as const;

const WRITE_SESSION_EXPIRED = [
  "automation.sc134_write_session.expired",
  "automation.f2_cml_iosxe_write_session.expired",
  "automation.f2_fortios_write_session.expired",
] as const;

const CAMPOS_CREATED = [
  "session_id",
  "starts_at",
  "ends_at",
  "device_id",
  "backup_ref",
  "correlation_id",
] as const;

/** H-F2-M2: snapshot sanitizado de pré-voo no create Forti (sem segredo). */
const CAMPOS_CREATED_F2_FORTIOS = [
  ...CAMPOS_CREATED,
  "preflight_verdict",
  "preflight_go_real_session",
  "preflight_checks",
  "preflight_external_intact",
] as const;

const CAMPOS_REVOKED = ["session_id", "correlation_id"] as const;

function camposCreatedEsperados(acao: string): readonly string[] {
  return acao === "automation.f2_fortios_write_session.created"
    ? CAMPOS_CREATED_F2_FORTIOS
    : CAMPOS_CREATED;
}

const SEGREDO = "efemero-senha-c3-nunca-na-trilha";
const TOKEN = "tok_live_c3_nao_versionar";
const PEM = "-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----";

const POLUICAO: Record<string, unknown> = {
  password: SEGREDO,
  senha: SEGREDO,
  api_token: TOKEN,
  secret_value: SEGREDO,
  token: TOKEN,
  private_key: PEM,
  authorization: `Bearer ${TOKEN}`,
  bao_token: TOKEN,
  justification: `operador colou ${SEGREDO} na justificativa`,
  vault_path: "org/x/env/y/credential/z",
  extra_vars: { ansible_password: SEGREDO },
  raw_output: PEM,
  cookie: "netops_session=abc",
};

describe("C3 · allowlist de sessão WRITE (created/revoked)", () => {
  it.each([...WRITE_SESSION_CREATED])("%s declara exatamente metadados de sessão", (acao) => {
    expect(ALLOWED_FIELDS[acao]).toEqual([...camposCreatedEsperados(acao)]);
  });

  it.each([...WRITE_SESSION_REVOKED])("%s declara só session_id + correlation_id", (acao) => {
    expect(ALLOWED_FIELDS[acao]).toEqual([...CAMPOS_REVOKED]);
  });

  it.each([...WRITE_SESSION_EXPIRED])("%s declara só session_id + correlation_id", (acao) => {
    expect(ALLOWED_FIELDS[acao]).toEqual([...CAMPOS_REVOKED]);
  });

  it("nenhuma ação de sessão WRITE declara justification nem campo de valor", () => {
    const proibido =
      /(^|_)(password|senha|token|secret|private_key|credential_value|api_token|justification|extra_vars|raw_output)$/i;
    for (const acao of [
      ...WRITE_SESSION_CREATED,
      ...WRITE_SESSION_REVOKED,
      ...WRITE_SESSION_EXPIRED,
    ]) {
      for (const campo of ALLOWED_FIELDS[acao]!) {
        expect(proibido.test(campo), `${acao}.${campo}`).toBe(false);
      }
    }
  });
});

describe("C3 · redact negativo — segredo injetado some da trilha", () => {
  it.each([...WRITE_SESSION_CREATED])("%s omite poluição e mantém só allowlist", (acao) => {
    const gravado = redact(acao, {
      session_id: "s-1",
      starts_at: "2026-09-25T10:00:00.000Z",
      ends_at: "2026-09-25T12:00:00.000Z",
      device_id: "d-1",
      backup_ref: "bak-ref-1",
      correlation_id: "corr-1",
      preflight_verdict: "PRECHECK_BLOCKED",
      preflight_go_real_session: false,
      preflight_checks: ["device_id_uuid=ok", "hw_homologated_pg=fail"],
      preflight_external_intact: ["PENDING_RO_CREDENTIAL_RESEED", "T1422_PG_REPUBLICAR"],
      ...POLUICAO,
    });
    expect(Object.keys(gravado).sort()).toEqual([...camposCreatedEsperados(acao)].sort());
    const serial = JSON.stringify(gravado);
    expect(serial).not.toContain(SEGREDO);
    expect(serial).not.toContain(TOKEN);
    expect(serial).not.toContain("BEGIN PRIVATE KEY");
    expect(serial).not.toContain("Bearer");
    expect(serial).not.toContain("justificativa");
    expect(gravado["justification"]).toBeUndefined();
    expect(gravado["password"]).toBeUndefined();
    expect(gravado["vault_path"]).toBeUndefined();
    expect(gravado["extra_vars"]).toBeUndefined();
  });

  it.each([...WRITE_SESSION_REVOKED])("%s omite poluição no revoke", (acao) => {
    const gravado = redact(acao, {
      session_id: "s-1",
      correlation_id: "corr-1",
      ...POLUICAO,
    });
    expect(Object.keys(gravado).sort()).toEqual([...CAMPOS_REVOKED].sort());
    expect(JSON.stringify(gravado)).not.toContain(SEGREDO);
    expect(JSON.stringify(gravado)).not.toContain(TOKEN);
  });

  it("objeto aninhado em campo declarado é descartado (caminho fácil de vazamento)", () => {
    for (const acao of WRITE_SESSION_CREATED) {
      const gravado = redact(acao, {
        session_id: "s-1",
        correlation_id: { nested: TOKEN },
        backup_ref: { path: "/tmp", password: SEGREDO },
        device_id: "d-1",
        starts_at: "t0",
        ends_at: "t1",
      });
      expect(gravado["correlation_id"]).toBeUndefined();
      expect(gravado["backup_ref"]).toBeUndefined();
      expect(JSON.stringify(gravado)).not.toContain(SEGREDO);
      expect(JSON.stringify(gravado)).not.toContain(TOKEN);
    }
  });
});

describe("C3 · correlation ID (FR-037) em contexto de sessão", () => {
  it("preserva UUID v7 válido e gera novo quando inválido/em branco", () => {
    const bom = uuidV7();
    expect(resolveCorrelation(bom)).toEqual({ id: bom, generated: false });
    for (const ruim of ["  ", "corr-nao-uuid", "00000000-0000-4000-8000-000000000000", null]) {
      const r = resolveCorrelation(ruim);
      expect(r.generated).toBe(true);
      expect(isValid(r.id)).toBe(true);
    }
  });

  it("correlation_id na trilha é escalar — objeto poluído não entra", () => {
    const gravado = redact("automation.sc134_write_session.created", {
      session_id: "s-1",
      starts_at: "t0",
      ends_at: "t1",
      device_id: null,
      backup_ref: null,
      correlation_id: { id: TOKEN, password: SEGREDO },
    });
    expect(gravado["correlation_id"]).toBeUndefined();
    expect(JSON.stringify(gravado)).not.toContain(SEGREDO);
  });
});

describe("C3 · logger estruturado não ecoa segredo com correlationId", () => {
  it("redige password/token mesmo com correlationId de sessão", () => {
    const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      log.info("sessao.write", {
        correlationId: "corr-sessao-1",
        session_id: "s-1",
        password: SEGREDO,
        api_token: TOKEN,
        nested: { bao_token: TOKEN, ok: true },
      });
      const line = String(spy.mock.calls.at(-1)?.[0] ?? "{}");
      const out = JSON.parse(line) as Record<string, unknown>;
      expect(out.correlationId).toBe("corr-sessao-1");
      expect(out.password).toBe("[redigido]");
      expect(out.api_token).toBe("[redigido]");
      expect(out.nested).toEqual({ bao_token: "[redigido]", ok: true });
      expect(line).not.toContain(SEGREDO);
      expect(line).not.toContain(TOKEN);
    } finally {
      spy.mockRestore();
    }
  });
});

/**
 * Agente D · cadeia SC-FTG-W: precheck / sessão / bind / AWX / rollback.
 * Cleanup residual é avaliação pura (sem ação audit dedicada) — coberto por
 * revoke + helpers; aqui só allowlist redact das ações emitidas.
 */
const SC_FTG_W_AUDIT_CHAIN = [
  "preflight.run",
  "automation.f2_fortios_write_session.created",
  "automation.f2_fortios_write_session.revoked",
  "device.f2_fortios_write_bind",
  "device.f2_fortios_write_restore",
  "automation.awx.health",
  "automation.catalog.aligned",
  "automation.catalog.drift",
  "automation.execution.started",
  "automation.execution.completed",
  "automation.rollback.started",
  "automation.rollback.completed",
] as const;

const CAMPOS_MINIMOS_POR_ACAO: Readonly<Record<(typeof SC_FTG_W_AUDIT_CHAIN)[number], readonly string[]>> = {
  "preflight.run": ["credential_id", "outcome", "duration_ms"],
  "automation.f2_fortios_write_session.created": CAMPOS_CREATED_F2_FORTIOS,
  "automation.f2_fortios_write_session.revoked": CAMPOS_REVOKED,
  "device.f2_fortios_write_bind": [
    "device_id",
    "from_alias",
    "to_alias",
    "correlation_id",
  ],
  "device.f2_fortios_write_restore": [
    "device_id",
    "restored_alias",
    "correlation_id",
  ],
  "automation.awx.health": ["status", "version_pin", "label", "result"],
  "automation.catalog.aligned": [
    "playbook_id",
    "instance_id",
    "result",
    "template_found",
    "hash_matches",
    "inventory_lab_only",
    "content_hash",
    "correlation_id",
  ],
  "automation.catalog.drift": [
    "playbook_id",
    "instance_id",
    "result",
    "template_found",
    "hash_matches",
    "inventory_lab_only",
    "content_hash",
    "correlation_id",
  ],
  "automation.execution.started": [
    "plan_id",
    "execution_id",
    "playbook_id",
    "window_id",
    "status",
    "awx_job_id",
    "correlation_id",
  ],
  "automation.execution.completed": [
    "execution_id",
    "plan_id",
    "status",
    "awx_job_id",
    "reason",
    "correlation_id",
  ],
  "automation.rollback.started": [
    "execution_id",
    "plan_id",
    "compensates_execution_id",
    "status",
    "awx_job_id",
    "correlation_id",
  ],
  "automation.rollback.completed": [
    "execution_id",
    "plan_id",
    "compensates_execution_id",
    "status",
    "awx_job_id",
    "reason",
    "correlation_id",
  ],
};

describe("Agente D · allowlist SC-FTG-W (precheck/sessão/bind/AWX/rollback)", () => {
  it.each([...SC_FTG_W_AUDIT_CHAIN])("%s declara allowlist e omite poluição", (acao) => {
    expect(ALLOWED_FIELDS[acao]).toEqual([...CAMPOS_MINIMOS_POR_ACAO[acao]]);
    const proibido =
      /(^|_)(password|senha|token|secret|private_key|credential_value|api_token|justification|extra_vars|raw_output|fingerprint_full)$/i;
    for (const campo of ALLOWED_FIELDS[acao]!) {
      expect(proibido.test(campo), `${acao}.${campo}`).toBe(false);
    }
    const base: Record<string, unknown> = {
      ...POLUICAO,
      fingerprint_full: "a".repeat(64),
      tls_fp: "b".repeat(64),
    };
    for (const campo of CAMPOS_MINIMOS_POR_ACAO[acao]) {
      if (!(campo in base) || POLUICAO[campo] !== undefined) {
        base[campo] =
          campo.endsWith("_ms") || campo === "awx_job_id" ? 1 : `ok-${campo}`;
      }
    }
    const gravado = redact(acao, base);
    expect(Object.keys(gravado).sort()).toEqual(
      [...CAMPOS_MINIMOS_POR_ACAO[acao]].sort(),
    );
    const serial = JSON.stringify(gravado);
    expect(serial).not.toContain(SEGREDO);
    expect(serial).not.toContain(TOKEN);
    expect(serial).not.toContain("BEGIN PRIVATE KEY");
    expect(serial).not.toContain("Bearer");
    expect(gravado["password"]).toBeUndefined();
    expect(gravado["fingerprint_full"]).toBeUndefined();
    expect(gravado["extra_vars"]).toBeUndefined();
  });

  it("cleanup residual não tem ação audit com campo de segredo (gap documentado)", () => {
    // Cleanup F2 Forti é snapshot puro + revoke/restore — não há
    // automation.f2_fortios_cleanup.* na allowlist (fail-closed se inventada).
    expect(ALLOWED_FIELDS["automation.f2_fortios_cleanup.confirmed"]).toBeUndefined();
    expect(ALLOWED_FIELDS["automation.f2_fortios_cleanup"]).toBeUndefined();
    expect(() =>
      redact("automation.f2_fortios_cleanup.confirmed", {
        password: SEGREDO,
        ok: true,
      }),
    ).toThrow();
  });
});
