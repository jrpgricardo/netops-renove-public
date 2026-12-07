/**
 * Testes negativos SC-FTG-W Address Object — bypass / segredo / escopo.
 * Parecer de código (não sessão live). Expande cenários de bypass fail-closed.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  avaliarDevReadinessF2Fortios,
  avaliarPreRequisitosLiveF2Fortios,
  podeIniciarExecucaoF2Fortios,
  transicionarSessaoF2Fortios,
  type F2FortiosLiveBlockCode,
  type F2FortiosLivePrereqInput,
} from "@/lib/automacao/f2-fortios-live-prerequisites.js";
import {
  F2_FORTIOS_ADDRESS_NAME_PREFIX,
  validateF2FortiosAddressParams,
} from "@/lib/automacao/f2-fortios-address-precheck.js";
import {
  avaliarExecucaoF2Fortios,
  ehPlaybookHwF2FortiosHomologado,
  ehPlaybookSimuladorFortios,
  F2_FORTIOS_ALIAS_WRITE,
  F2_FORTIOS_EXECUTION_VERDICT,
  recusarMutacaoF2FortiosHw,
} from "@/lib/automacao/f2-fortios-prep.js";
import { precheckToDomainError } from "@/lib/automacao/precheck.js";
import {
  MENSAGEM_F2_FORTIOS_SEM_SEGREDO,
  PASSOS_HUMANOS_F2_FORTIOS_LIVE,
} from "@/lib/devices/f2-fortios-readiness.js";

const webRoot = process.cwd();

const liveVerde: F2FortiosLivePrereqInput = {
  roCredentialOperational: true,
  writeCredentialPresent: true,
  sodExecutorDistinct: true,
  windowValid: true,
  hostIdentityOk: true,
  objectPrecheckOk: true,
  connectivityOk: true,
  hwHomologated: true,
  vaultAvailable: true,
  sessionNotExpired: true,
  playbookHashAligned: true,
};

/** Padrões proibidos: nome de campo de segredo associado a valor no código. */
const FORBIDDEN_SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bapi_token\s*[:=]\s*['"`][^'"`]+['"`]/,
  /\bpassword\s*[:=]\s*['"`][^'"`]+['"`]/,
  /\bsecret_value\s*[:=]/,
  /\bprivate_key\s*[:=]\s*['"`]/,
  /\bvault_token\s*[:=]\s*['"`]/,
  /Bearer\s+[A-Za-z0-9._-]{8,}/,
  /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\./,
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];

const AUDIT_WRITE_SESSION_SOURCES = [
  "lib/automacao/f2-fortios-write-session.ts",
  "lib/automacao/f2-fortios-create-preflight.ts",
  "lib/automacao/f2-fortios-write-binding.ts",
  "lib/automacao/sc134-write-session.ts",
  "lib/automacao/f2-cml-iosxe-write-session.ts",
  "lib/audit/writer.ts",
  "lib/audit/redact.ts",
  "app/api/automacao/f2-fortios-write-sessions/route.ts",
  "app/api/automacao/f2-fortios-write-sessions/[id]/revogar/route.ts",
] as const;

describe("f2-fortios security negatives (código)", () => {
  it("não inicia execução fora de GO_REAL_SESSION", () => {
    for (const s of [
      "PREPARED",
      "PRECHECK_BLOCKED",
      "EXECUTING",
      "ROLLBACK_REQUIRED",
      "PASS",
      "ABORTED",
    ] as const) {
      expect(podeIniciarExecucaoF2Fortios(s)).toBe(false);
    }
  });

  it("bloqueia arco PREPARED→EXECUTING (bypass de pré-voo)", () => {
    expect(transicionarSessaoF2Fortios("PREPARED", "EXECUTING")).toEqual({
      ok: false,
      codigo: "f2_fortios_transicao_invalida",
    });
    expect(transicionarSessaoF2Fortios("PRECHECK_BLOCKED", "EXECUTING")).toEqual(
      {
        ok: false,
        codigo: "f2_fortios_transicao_invalida",
      },
    );
  });

  it("qualquer pré-condição ausente impede GO_REAL_SESSION", () => {
    const keys = Object.keys(liveVerde) as (keyof typeof liveVerde)[];
    for (const k of keys) {
      const r = avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        [k]: false,
      });
      expect(r.verdict).toBe("PRECHECK_FAIL");
      expect(r.sessionState).toBe("PRECHECK_BLOCKED");
      expect(r.blockCode).not.toBeNull();
    }
  });

  it("prep nunca devolve READY_FOR_EXECUTION sem WRITE+sessão+op", () => {
    const a = avaliarExecucaoF2Fortios({
      operacaoTipo: "address_object",
      aliasWritePresente: false,
      sessaoF2Ativa: false,
    });
    expect(a.verdict).not.toBe(F2_FORTIOS_EXECUTION_VERDICT);
    expect(a.execucaoPermitida).toBe(false);
  });

  it("rejeita policy/NAT/VDOM e name fora do prefixo lab", () => {
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-x",
        subnet: "203.0.113.1/32",
        vdom: "root",
      }).ok,
    ).toBe(false);
    expect(
      validateF2FortiosAddressParams({
        name: "customer-obj",
        subnet: "203.0.113.1/32",
      }).ok,
    ).toBe(false);
  });

  it("DEV_READY não implica GO live — live permanece bloqueado", () => {
    const live = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      roCredentialOperational: false,
      sodExecutorDistinct: false,
    });
    const d = avaliarDevReadinessF2Fortios({
      simTestsGreen: true,
      unitContractGreen: true,
      hwStructureHomologated: true,
      live,
    });
    expect(d.verdict).toBe("DEV_READY_PENDING_LIVE_PREREQUISITES");
    expect(d.liveBlocked).toBe(true);
    expect(d.blockCode).toBe("PENDING_RO_CREDENTIAL_RESEED");
  });

  it("painel/readiness não embutem token JWT nem FP completo", () => {
    for (const rel of [
      "lib/devices/f2-fortios-readiness.ts",
      "components/devices/f2-fortios-readiness-panel.tsx",
      "lib/automacao/f2-fortios-live-prerequisites.ts",
    ]) {
      const src = readFileSync(join(webRoot, rel), "utf8");
      expect(src.toLowerCase()).not.toMatch(/bearer\s+[a-z0-9._-]+/);
      expect(src).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);
      expect(src).not.toMatch(/-----BEGIN/);
    }
    expect(MENSAGEM_F2_FORTIOS_SEM_SEGREDO).toMatch(/nenhum token/i);
    expect(PASSOS_HUMANOS_F2_FORTIOS_LIVE.length).toBeGreaterThanOrEqual(3);
  });

  it("auditoria de sessão WRITE não inclui campos de segredo no módulo", () => {
    const src = readFileSync(
      join(webRoot, "lib/automacao/f2-fortios-write-session.ts"),
      "utf8",
    );
    expect(src).toMatch(/recordAudit/);
    expect(src).not.toMatch(/api_token\s*:/);
    expect(src).not.toMatch(/password\s*:/);
    expect(src).not.toMatch(/secret_value/);
  });
});

describe("f2-fortios bypass attempts (códigos factuais)", () => {
  const casos: ReadonlyArray<{
    label: string;
    patch: Partial<F2FortiosLivePrereqInput>;
    blockCode: F2FortiosLiveBlockCode;
  }> = [
    {
      label: "TLS HI drift",
      patch: { hostIdentityOk: false },
      blockCode: "PRECHECK_HOST_IDENTITY_DRIFT",
    },
    {
      label: "RO vault unavailable",
      patch: { vaultAvailable: false },
      blockCode: "PRECHECK_RO_VAULT_UNAVAILABLE",
    },
    {
      label: "RO credential reseed (cofre metadata)",
      patch: { roCredentialOperational: false },
      blockCode: "PENDING_RO_CREDENTIAL_RESEED",
    },
    {
      label: "WRITE alias absent",
      patch: { writeCredentialPresent: false },
      blockCode: "PENDING_WRITE_CREDENTIAL",
    },
    {
      label: "SoD executor missing",
      patch: { sodExecutorDistinct: false },
      blockCode: "PENDING_SOD_EXECUTOR",
    },
    {
      label: "window expired",
      patch: { windowValid: false },
      blockCode: "PENDING_WINDOW_REAPPROVAL",
    },
    {
      label: "playbook hash diverge",
      patch: { playbookHashAligned: false },
      blockCode: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
    },
    {
      label: "objeto já existente / conflito",
      patch: { objectPrecheckOk: false },
      blockCode: "PRECHECK_OBJECT_CONFLICT",
    },
    {
      label: "playbook HW not homologated",
      patch: { hwHomologated: false },
      blockCode: "PENDING_HW_HOMOLOGATION",
    },
  ];

  for (const c of casos) {
    it(`bloqueia bypass: ${c.label} → ${c.blockCode}`, () => {
      const r = avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        ...c.patch,
      });
      expect(r.verdict).toBe("PRECHECK_FAIL");
      expect(r.sessionState).toBe("PRECHECK_BLOCKED");
      expect(r.blockCode).toBe(c.blockCode);
      expect(podeIniciarExecucaoF2Fortios(r.sessionState)).toBe(false);
      expect(recusarMutacaoF2FortiosHw().ok).toBe(false);
    });
  }

  it("allowlist residual e WRITE bind residual bloqueiam PASS", () => {
    const allowlistResidual = {
      sessionActiveCount: 0,
      writeDevicesBound: 0,
      nftTagCount82: 0,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 2,
      interrupted: false,
    } as const;
    const writeBindResidual = {
      sessionActiveCount: 0,
      writeDevicesBound: 1,
      nftTagCount82: 0,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 0,
      interrupted: false,
    } as const;
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS", {
        cleanup: allowlistResidual,
      }),
    ).toEqual({ ok: false, codigo: "CLEANUP_INCOMPLETE" });
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS", {
        cleanup: writeBindResidual,
      }),
    ).toEqual({ ok: false, codigo: "CLEANUP_INCOMPLETE" });
  });

  it("falha ida → ROLLBACK_REQUIRED; residual pós-rollback bloqueia PASS", () => {
    expect(
      transicionarSessaoF2Fortios("EXECUTING", "ROLLBACK_REQUIRED"),
    ).toEqual({ ok: true, state: "ROLLBACK_REQUIRED" });
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS", {
        cleanup: {
          sessionActiveCount: 0,
          writeDevicesBound: 0,
          nftTagCount82: 0,
          nftTagCount81: 0,
          deviceInstallationAllowlistLen: 1,
          interrupted: false,
        },
      }),
    ).toEqual({ ok: false, codigo: "CLEANUP_INCOMPLETE" });
  });

  it("hash diverge / catálogo desalinhado → awx_drift fail-closed (sem mutação)", () => {
    // content_hash vazio ou drift de alinhamento mapeia para awx_drift no precheck.
    expect(precheckToDomainError("awx_drift")).toMatchObject({
      status: 409,
      code: "awx_drift",
    });
    // Slug HW fora do catálogo homologado estrutural ≠ bypass de launch.
    expect(ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object-hw-tampered")).toBe(
      false,
    );
    expect(ehPlaybookHwF2FortiosHomologado("lab-fortios-fw-policy")).toBe(false);
    expect(ehPlaybookSimuladorFortios("lab-fortios-address-object-hw")).toBe(false);
    const live = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      hwHomologated: false,
    });
    expect(live.blockCode).toBe("PENDING_HW_HOMOLOGATION");
    expect(avaliarExecucaoF2Fortios({
      operacaoTipo: "address_object",
      aliasWritePresente: true,
      sessaoF2Ativa: true,
    }).execucaoPermitida).toBe(false);
  });

  it("objeto fora do prefixo netops-lab- é recusado", () => {
    expect(F2_FORTIOS_ADDRESS_NAME_PREFIX).toBe("netops-lab-");
    for (const name of [
      "prod-addr-1",
      "lab-ao-f2",
      "netops-lab",
      "NETOPS-LAB-ao",
      "netops_lab_ao",
      "x-netops-lab-ao",
    ]) {
      const r = validateF2FortiosAddressParams({
        name,
        subnet: "203.0.113.50/32",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.codigo).toMatch(
          /parametro_invalido_lab_fortios_address|f2_fortios_operacao_nao_permitida/,
        );
      }
    }
  });

  it("recusa bind WRITE persistente: sessão não altera device; trap/finally no helper", () => {
    const sessionSrc = readFileSync(
      join(webRoot, "lib/automacao/f2-fortios-write-session.ts"),
      "utf8",
    );
    // Gate só consulta presença do alias WRITE (metadata) — sem kv get / bind.
    expect(sessionSrc).toMatch(/F2_FORTIOS_ALIAS_WRITE/);
    expect(sessionSrc).toMatch(/f2_fortios_write_ausente/);
    expect(sessionSrc).toMatch(/Sem kv get/);
    expect(sessionSrc.toLowerCase()).not.toMatch(/update\s+device\b/);
    expect(sessionSrc).not.toMatch(/set\s+credential_id/i);
    expect(sessionSrc).not.toMatch(/device\.credential_id\s*=/);

    // H-F2-M1: helper temporário com trap/finally (paridade CML); sessão ≠ bind.
    const bindingPath = join(webRoot, "lib/automacao/f2-fortios-write-binding.ts");
    expect(existsSync(bindingPath)).toBe(true);
    const bindingSrc = readFileSync(bindingPath, "utf8");
    expect(bindingSrc).toMatch(/withF2FortiosWriteBinding/);
    expect(bindingSrc).toMatch(/} finally \{/);
    expect(bindingSrc).toMatch(/restoreRo/);
    expect(bindingSrc).toMatch(/device\.lab_write_binding/);
    expect(bindingSrc).toMatch(/device\.f2_fortios_write_bind/);
    expect(bindingSrc).toMatch(/device\.f2_fortios_write_restore/);
    // Swap lab não marca validation_required (só credential_id) — comentário CML ok.
    expect(bindingSrc).not.toMatch(/set\s+validation_state/i);
    expect(bindingSrc).not.toMatch(/validation_required\s*=/);
    expect(bindingSrc).not.toMatch(/kv\s+get/i);
    expect(bindingSrc).not.toMatch(/secret_bridge|resolverSegredo/i);

    // Agente F: trap WRITE no path execute HW (fail-closed antes do launch).
    const executeSrc = readFileSync(join(webRoot, "lib/automacao/execute.ts"), "utf8");
    expect(executeSrc).toMatch(/withF2FortiosWriteBinding/);
    expect(executeSrc).toMatch(/playbookRequerSessaoEscritaF2Fortios/);
    // Bind envolve o pré-check. O HTTP de launch fica depois, fora da transação.
    expect(executeSrc).toMatch(
      /withF2FortiosWriteBinding\([\s\S]*?executarPrecheckELaunch/,
    );
    const precheckFn = executeSrc.slice(
      executeSrc.indexOf("const executarPrecheckELaunch"),
      executeSrc.indexOf("SC-CML-IOSXE-W"),
    );
    expect(precheckFn).not.toMatch(/lancarExecucaoForaDaTransacao|tentarLaunchAwx/);
    expect(executeSrc).toMatch(/lancarExecucaoForaDaTransacao/);

    // Agente F residual: mesma trap no path rollback HW (paridade execute).
    const rollbackSrc = readFileSync(join(webRoot, "lib/automacao/rollback.ts"), "utf8");
    expect(rollbackSrc).toMatch(/withF2FortiosWriteBinding/);
    expect(rollbackSrc).toMatch(/playbookRequerSessaoEscritaF2Fortios/);
    expect(rollbackSrc).toMatch(
      /withF2FortiosWriteBinding\([\s\S]*?executarPrecheckELaunchRollback/,
    );
    const precheckRollback = rollbackSrc.slice(
      rollbackSrc.indexOf("const executarPrecheckELaunchRollback"),
      rollbackSrc.indexOf("SC-FTG-W HW"),
    );
    expect(precheckRollback).not.toMatch(/lancarRollbackForaDaTransacao|tentarLaunchAwx/);
    expect(rollbackSrc).toMatch(/lancarRollbackForaDaTransacao/);
    expect(rollbackSrc).toMatch(/f2_fortios_device_divergente/);

    const executarRoute = readFileSync(
      join(webRoot, "app/api/automacao/planos/[id]/executar/route.ts"),
      "utf8",
    );
    const rollbackRoute = readFileSync(
      join(webRoot, "app/api/automacao/execucoes/[id]/rollback/route.ts"),
      "utf8",
    );
    expect(executarRoute).toMatch(/restoreFortiNaoPodeConfirmar/);
    expect(rollbackRoute).toMatch(/restoreFortiNaoPodeConfirmar/);
    expect(executarRoute).toMatch(
      /if \(err instanceof DomainError && !restoreFortiNaoPodeConfirmar\(err\)\)/,
    );
    expect(rollbackRoute).toMatch(
      /if \(err instanceof DomainError && !restoreFortiNaoPodeConfirmar\(err\)\)/,
    );

    expect(F2_FORTIOS_ALIAS_WRITE).toBe("fortigate-lab-write");
    // H-F2-L1: mapa explícito 409 (paridade CML / create sessão).
    expect(precheckToDomainError("f2_fortios_write_ausente")).toMatchObject({
      status: 409,
      code: "f2_fortios_write_ausente",
    });
    // H-F2-M2: mapa explícito dos códigos factuais do create.
    expect(precheckToDomainError("PENDING_HW_HOMOLOGATION")).toMatchObject({
      status: 409,
      code: "PENDING_HW_HOMOLOGATION",
    });
    expect(precheckToDomainError("PRECHECK_PLAYBOOK_HASH_DIVERGE")).toMatchObject({
      status: 409,
      code: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
    });
    expect(precheckToDomainError("f2_fortios_go_implicito_proibido")).toMatchObject({
      status: 409,
      code: "f2_fortios_go_implicito_proibido",
    });
  });

  it("H-F2-M2: create revalida factual e rejeita GO implícito (fonte)", () => {
    const sessionSrc = readFileSync(
      join(webRoot, "lib/automacao/f2-fortios-write-session.ts"),
      "utf8",
    );
    expect(sessionSrc).toMatch(/assertPrecondsFatuaisCreateF2Fortios/);
    expect(sessionSrc).toMatch(/preflight_go_real_session/);
    expect(sessionSrc).toMatch(/claim_go_real_session/);
    const preflightSrc = readFileSync(
      join(webRoot, "lib/automacao/f2-fortios-create-preflight.ts"),
      "utf8",
    );
    expect(preflightSrc).toMatch(/go_real_session: false/);
    expect(preflightSrc).toMatch(/f2_fortios_go_implicito_proibido/);
    expect(preflightSrc).toMatch(/PRECHECK_PLAYBOOK_HASH_DIVERGE/);
    expect(preflightSrc).toMatch(/f2_fortios_write_ausente/);
    expect(preflightSrc).not.toMatch(/kv\s+get/i);
    expect(preflightSrc).not.toMatch(/secret_bridge|resolverSegredo/i);
  });

  it("rollback/cleanup incompleto: estados terminais e arcos de retorno bloqueados", () => {
    // Não reabrir execução a partir de PASS/ABORTED/ROLLBACK_REQUIRED.
    expect(transicionarSessaoF2Fortios("PASS", "EXECUTING").ok).toBe(false);
    expect(transicionarSessaoF2Fortios("PASS", "GO_REAL_SESSION").ok).toBe(false);
    expect(transicionarSessaoF2Fortios("ABORTED", "EXECUTING").ok).toBe(false);
    expect(transicionarSessaoF2Fortios("ABORTED", "GO_REAL_SESSION").ok).toBe(
      false,
    );
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "EXECUTING"),
    ).toEqual({ ok: false, codigo: "f2_fortios_transicao_invalida" });
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "GO_REAL_SESSION"),
    ).toEqual({ ok: false, codigo: "f2_fortios_transicao_invalida" });
    // Cleanup incompleto não autoriza novo launch.
    expect(podeIniciarExecucaoF2Fortios("ROLLBACK_REQUIRED")).toBe(false);
    expect(podeIniciarExecucaoF2Fortios("PASS")).toBe(false);
    expect(podeIniciarExecucaoF2Fortios("ABORTED")).toBe(false);
    // Arco → PASS sem snapshot de cleanup: fail-closed (H-F2-L2).
    expect(transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS")).toEqual({
      ok: false,
      codigo: "CLEANUP_INCOMPLETE",
    });
    expect(transicionarSessaoF2Fortios("EXECUTING", "PASS")).toEqual({
      ok: false,
      codigo: "CLEANUP_INCOMPLETE",
    });
    // Arco legítimo pós-cleanup: ROLLBACK_REQUIRED → PASS | ABORTED.
    const cleanupOk = {
      sessionActiveCount: 0,
      writeDevicesBound: 0,
      nftTagCount82: 0,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 0,
      interrupted: false,
    } as const;
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS", {
        cleanup: cleanupOk,
      }),
    ).toEqual({
      ok: true,
      state: "PASS",
    });
    expect(transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "ABORTED")).toEqual(
      {
        ok: true,
        state: "ABORTED",
      },
    );
  });
});

describe("f2-fortios audit/write-session — scan de padrões proibidos", () => {
  it("módulos audit e write-session nunca logam campo de segredo com valor", () => {
    for (const rel of AUDIT_WRITE_SESSION_SOURCES) {
      const path = join(webRoot, rel);
      expect(existsSync(path), `esperado: ${rel}`).toBe(true);
      const src = readFileSync(path, "utf8");
      for (const re of FORBIDDEN_SECRET_VALUE_PATTERNS) {
        expect(src, `${rel} casou ${re}`).not.toMatch(re);
      }
      // Params de auditoria Forti: só metadados de sessão.
      if (rel.includes("f2-fortios-write-session.ts")) {
        expect(src).toMatch(/session_id/);
        expect(src).toMatch(/correlation_id/);
        expect(src).not.toMatch(/params:\s*\{[^}]*api_token/s);
        expect(src).not.toMatch(/params:\s*\{[^}]*password/s);
        expect(src).not.toMatch(/params:\s*\{[^}]*secret/s);
      }
    }
  });

  it("allowlist redact F2 Forti não declara campos de valor de segredo", () => {
    const redact = readFileSync(join(webRoot, "lib/audit/redact.ts"), "utf8");
    const created = redact.match(
      /"automation\.f2_fortios_write_session\.created":\s*\[([^\]]+)\]/,
    );
    const revoked = redact.match(
      /"automation\.f2_fortios_write_session\.revoked":\s*\[([^\]]+)\]/,
    );
    expect(created?.[1]).toBeTruthy();
    expect(revoked?.[1]).toBeTruthy();
    for (const block of [created![1], revoked![1]]) {
      expect(block).not.toMatch(/password|api_token|secret_value|private_key|token|vault_path/i);
      expect(block).toMatch(/session_id/);
      expect(block).toMatch(/correlation_id/);
    }
    const bind = redact.match(
      /"device\.f2_fortios_write_bind":\s*\[([^\]]+)\]/,
    );
    const restore = redact.match(
      /"device\.f2_fortios_write_restore":\s*\[([^\]]+)\]/,
    );
    expect(bind?.[1]).toBeTruthy();
    expect(restore?.[1]).toBeTruthy();
    for (const block of [bind![1], restore![1]]) {
      expect(block).not.toMatch(/password|api_token|secret_value|private_key|vault_path/i);
      expect(block).toMatch(/device_id/);
      expect(block).toMatch(/correlation_id/);
    }
  });

  it("rotas API f2-fortios-write-sessions não ecoam corpo com segredo", () => {
    const routeDir = join(webRoot, "app/api/automacao/f2-fortios-write-sessions");
    const files = readdirSync(routeDir, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(join(routeDir, f), "utf8");
      for (const re of FORBIDDEN_SECRET_VALUE_PATTERNS) {
        expect(src, f).not.toMatch(re);
      }
      expect(src).not.toMatch(/kv\s+get/i);
      expect(src).not.toMatch(/secret_bridge|resolverSegredo/i);
    }
  });
});
