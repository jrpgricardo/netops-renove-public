import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";
import { lerRotas, lerCelulas } from "./route-permission-parity-2.spec.js";

/**
 * Incremento 6 · Paridade OpenAPI v3 ↔ permission-matrix ↔ rotas App Router
 * (specs/0044-automacao-governada-awx-real).
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const CONTRATO = join(
  RAIZ,
  "specs/0044-automacao-governada-awx-real/contracts/api-automacao-governada-v3.yaml",
);
const MATRIZ = join(
  RAIZ,
  "specs/0044-automacao-governada-awx-real/contracts/permission-matrix.md",
);
const MATRIZ_PUBLICADA = join(RAIZ, "packages/contracts/rbac-matrix.md");

const rotas = lerRotas(readFileSync(CONTRATO, "utf8"));
const celulasInc = lerCelulas(readFileSync(MATRIZ, "utf8"));
const celulasPublicadas = lerCelulas(readFileSync(MATRIZ_PUBLICADA, "utf8"));
const celulas = new Set([...celulasInc, ...celulasPublicadas]);

const ACOES_AWX_REAL = [
  "automation.awx.health.read",
  "automation.catalog.align.read",
  "automation.inventory.binding.read",
  "automation.inventory.binding.manage",
] as const;

const ACAO_AWX_REAL =
  /^automation\.(awx\.health|catalog\.align|inventory\.binding)\.[a-z_]+$/;

describe("paridade rota ↔ matriz (Incremento 6 — AWX Real / v3)", () => {
  it("o parser encontra as rotas novas do contrato v3", () => {
    expect([...rotas.keys()]).toContain("/api/automacao/awx/saude");
    expect([...rotas.keys()]).toContain(
      "/api/automacao/catalogo/playbooks/{id}/alinhamento",
    );
    expect([...rotas.keys()]).toContain("/api/automacao/inventario-lab");
    expect([...rotas.keys()]).toContain("/api/automacao/planos/{id}/executar");
  });

  it("matriz 0044 e ACTIONS contêm as 4 permissões novas", () => {
    for (const acao of ACOES_AWX_REAL) {
      expect(celulasInc.has(acao), `0044: ${acao}`).toBe(true);
      expect(celulasPublicadas.has(acao), `publicada: ${acao}`).toBe(true);
      expect(ACTIONS.includes(acao as (typeof ACTIONS)[number]), `ACTIONS: ${acao}`).toBe(
        true,
      );
    }
  });

  it("toda rota de usuário declara permissão (callback interno isento)", () => {
    const sem = [...rotas.values()]
      .filter((r) => !r.caminho.includes("/internal/") && r.permissoes.size === 0)
      .map((r) => r.caminho);
    expect(sem, `rotas sem permissão: ${sem.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada por rota tem célula na matriz", () => {
    const orfas: string[] = [];
    for (const rota of rotas.values()) {
      if (rota.caminho.includes("/internal/")) continue;
      for (const acao of rota.permissoes) {
        if (!celulas.has(acao)) orfas.push(`${rota.caminho} → ${acao}`);
      }
    }
    expect(orfas, `fora da matriz: ${orfas.join(", ")}`).toEqual([]);
  });

  it("toda célula AWX Real da matriz 0044 tem rota que a cite", () => {
    const citadas = new Set(
      [...rotas.values()].flatMap((r) => [...r.permissoes]),
    );
    const semRota = [...celulasInc].filter(
      (a) => ACAO_AWX_REAL.test(a) && !citadas.has(a),
    );
    expect(semRota, `células sem rota: ${semRota.join(", ")}`).toEqual([]);
  });

  it("matriz 0044 não contém células ? em tabelas", () => {
    const raw = readFileSync(MATRIZ, "utf8");
    const celulasDuvidosas = raw
      .split("\n")
      .filter((l) => l.startsWith("|"))
      .filter((l) => /\|\s*\?\s*\|/.test(l) || /\|\s*`\?`\s*\|/.test(l));
    expect(celulasDuvidosas, celulasDuvidosas.join("\n")).toEqual([]);
  });

  it("rotas App Router das superfícies v3 existem", () => {
    const saude = join(RAIZ, "apps/web/app/api/automacao/awx/saude/route.ts");
    const alinhamento = join(
      RAIZ,
      "apps/web/app/api/automacao/catalogo/playbooks/[id]/alinhamento/route.ts",
    );
    const homologar = join(
      RAIZ,
      "apps/web/app/api/automacao/catalogo/playbooks/[id]/homologar/route.ts",
    );
    const inventario = join(
      RAIZ,
      "apps/web/app/api/automacao/inventario-lab/route.ts",
    );
    const executar = join(
      RAIZ,
      "apps/web/app/api/automacao/planos/[id]/executar/route.ts",
    );
    const callback = join(
      RAIZ,
      "apps/web/app/api/internal/automacao/awx/callback/route.ts",
    );
    expect(existsSync(saude)).toBe(true);
    expect(existsSync(alinhamento)).toBe(true);
    expect(existsSync(homologar)).toBe(true);
    expect(existsSync(inventario)).toBe(true);
    expect(existsSync(executar)).toBe(true);
    expect(existsSync(callback)).toBe(true);
  });

  it("YAML declara homologar e permissões novas", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    expect(raw).toMatch(/homologarPlaybook|\/homologar/);
    expect(raw).toMatch(/automation\.awx\.health\.read/);
    expect(raw).toMatch(/automation\.catalog\.align\.read/);
    expect(raw).toMatch(/automation\.inventory\.binding\.read/);
    expect(raw).toMatch(/automation\.inventory\.binding\.manage/);
  });

  it("matriz 0044 declara célula rota×papel para homologar (catalog.publish)", () => {
    const raw = readFileSync(MATRIZ, "utf8");
    expect(raw).toMatch(
      /`POST \/api\/automacao\/catalogo\/playbooks\/\{id\}\/homologar`/,
    );
    expect(raw).toMatch(/automation\.catalog\.publish/);
    expect(raw).toMatch(/automation\.catalog\.published/);
    const publicada = readFileSync(MATRIZ_PUBLICADA, "utf8");
    expect(publicada).toMatch(/homologar/);
    expect(celulasPublicadas.has("automation.catalog.publish")).toBe(true);
  });

  it("homologarPlaybook grava trilha published (não RBAC publish) — B-035", () => {
    const src = readFileSync(
      join(RAIZ, "apps/web/lib/automacao/publish-playbook.ts"),
      "utf8",
    );
    expect(src).toMatch(/action:\s*"automation\.catalog\.published"/);
    expect(src).not.toMatch(/action:\s*"automation\.catalog\.publish"/);
    const rota = readFileSync(
      join(
        RAIZ,
        "apps/web/app/api/automacao/catalogo/playbooks/[id]/homologar/route.ts",
      ),
      "utf8",
    );
    expect(rota).toMatch(/authorize\(tx, ctx, "automation\.catalog\.publish"\)/);
  });

  it("YAML declara LabClass lab_routeros_vlan (0045 / ADR-0037)", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    expect(raw).toMatch(/LabClass:[\s\S]*lab_routeros_vlan/);
    expect(raw).toMatch(/simulador_iosxe_vlan/);
    expect(raw).toMatch(/simulador_fortios_policy/);
  });

  it("YAML declara LabClass lab_cml_iosxe_vlan (F2 SC-CML-IOSXE-W)", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    expect(raw).toMatch(/LabClass:[\s\S]*lab_cml_iosxe_vlan/);
  });

  it("YAML declara LabClass lab_fortios_address_object (F2 SC-FTG-W)", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    expect(raw).toMatch(/LabClass:[\s\S]*lab_fortios_address_object/);
  });

  it("H-F2-L1: createF2FortiosWriteSession declara 409 f2_fortios_write_ausente", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    const createBlock = raw.match(
      /operationId:\s*createF2FortiosWriteSession[\s\S]*?(?=\n  \/api\/|\ncomponents:|$)/,
    );
    const block = createBlock?.[0] ?? "";
    expect(block.length).toBeGreaterThan(0);
    // 400 permanece malformação / backup_ref; WRITE ausente é 409 (pré-condição).
    expect(block).toMatch(/"400":[\s\S]*f2_fortios_backup_ref_obrigatorio/);
    expect(block).toMatch(/"409":[\s\S]*f2_fortios_write_ausente/);
    expect(block).toMatch(/"409":[\s\S]*alvo_nao_laboratorio/);
  });

  it("H-F2-M2 / Agente B: create declara 409 hash/HW/GO implícito (EXTERNAL intactos)", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    const createBlock = raw.match(
      /operationId:\s*createF2FortiosWriteSession[\s\S]*?(?=\n  \/api\/|\ncomponents:|$)/,
    );
    const block = createBlock?.[0] ?? "";
    expect(block).toMatch(/"409":[\s\S]*PRECHECK_PLAYBOOK_HASH_DIVERGE/);
    expect(block).toMatch(/"409":[\s\S]*PENDING_HW_HOMOLOGATION/);
    expect(block).toMatch(/"409":[\s\S]*f2_fortios_go_implicito_proibido/);
    expect(block).toMatch(/EXTERNAL RO\/SoD\/janela\/T1422/);
    // Create ≠ autorização live — sem bypass de GO.
    expect(block).toMatch(/create ≠ live/);
  });

  it("LabClass distingue simulador policy · F2 Forti address · F2 CML · RouterOS", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    // simulador policy legado ≠ F2 address_object
    expect(raw).toMatch(/simulador_fortios_policy/);
    expect(raw).toMatch(/lab_fortios_address_object/);
    expect(raw).toMatch(/lab_cml_iosxe_vlan/);
    expect(raw).toMatch(/lab_routeros_vlan/);
    expect(raw).toMatch(/simulador_iosxe_vlan/);
    // enum LabClass deve listar as cinco classes do piloto (0051+0053)
    const labClassBlock = raw.match(/LabClass:[\s\S]*?enum:\s*\[([^\]]+)\]/);
    expect(labClassBlock?.[1]).toBeDefined();
    const enumTxt = labClassBlock![1]!;
    expect(enumTxt).toMatch(/simulador_iosxe_vlan/);
    expect(enumTxt).toMatch(/simulador_fortios_policy/);
    expect(enumTxt).toMatch(/lab_routeros_vlan/);
    expect(enumTxt).toMatch(/lab_cml_iosxe_vlan/);
    expect(enumTxt).toMatch(/lab_fortios_address_object/);
  });

  it("YAML declara AutomationPlan.sod_policy lab_rbac|strict readOnly (ADR-0039 C)", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    expect(raw).toMatch(/AutomationPlan:[\s\S]*sod_policy:/);
    expect(raw).toMatch(/enum:\s*\[\s*lab_rbac,\s*strict\s*\]/);
    expect(raw).toMatch(/readOnly:\s*true/);
  });

  it("F2 address_object: contrato não expande mutadores policy/NAT/rota/intf/user/cert/VDOM", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    const createBlock = raw.match(
      /operationId:\s*createF2FortiosWriteSession[\s\S]*?(?=\n  \/api\/|\ncomponents:|$)/,
    );
    const block = createBlock?.[0] ?? "";
    expect(block).toMatch(/address_object/);
    // Sessão tipada address_object — sem schema de mutação policy/NAT/etc.
    expect(block).not.toMatch(/\bpolicyid\b/);
    expect(block).not.toMatch(/\bsrcintf\b/);
    expect(block).not.toMatch(/\bdstintf\b/);
    expect(block).not.toMatch(/\bnat\b/i);
    expect(block).not.toMatch(/\bstatic_route\b/);
    expect(block).not.toMatch(/\bvdom_write\b/);
    expect(block).not.toMatch(/firewall_policy/);
    // Request body só governança de sessão (device/janela/backup) — sem campos CMDB.
    expect(block).toMatch(/additionalProperties:\s*false/);
    expect(block).toMatch(/required:\s*\[starts_at,\s*ends_at,\s*justification,\s*backup_ref,\s*device_id\]/);
  });

  it("F2 address_object: LabClass e rotas de sessão presentes; policy mutator fora do escopo F2", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    expect(raw).toMatch(/lab_fortios_address_object/);
    expect(raw).toMatch(/f2-fortios-write-sessions/);
    // simulador_fortios_policy permanece LabClass legado — ≠ operação F2 address_object
    expect(raw).toMatch(/simulador_fortios_policy/);
    const labClassBlock = raw.match(/LabClass:[\s\S]*?enum:\s*\[([^\]]+)\]/);
    expect(labClassBlock?.[1]).toMatch(/lab_fortios_address_object/);
  });
});

/** Códigos que rotas de automação devolvem em `error` ou `code`. */
const CODIGOS_HTTP_AUTOMACAO = [
  "acesso_negado",
  "autenticacao_necessaria",
  "sem_escopo",
  "requisicao_malformada",
  "schema_invalido",
  "nao_autorizado",
  "not_found",
  "plano_nao_encontrado",
  "execucao_nao_encontrada",
  "sessao_nao_encontrada",
  "dispositivo_nao_encontrado",
  "dispositivo_ambiguo",
  "binding_lab_ambiguo",
  "content_hash_obrigatorio",
  "playbook_nao_lab_only",
  "preview_hash_divergente",
  "conflito_imperativo_pendente",
  "invalid_state_transition",
  "auto_aprovacao_negada",
  "segregacao_funcoes",
  "plano_expirado",
  "playbook_nao_catalogado",
  "playbook_inativo",
  "fora_da_janela",
  "alvo_fora_da_faixa",
  "alvo_nao_laboratorio",
  "allowlist_vazia",
  "backup_ausente",
  "credencial_ausente",
  "credencial_write_ausente",
  "limite_fornecedor",
  "policy_conflict",
  "awx_drift",
  "fora_do_piloto",
  "motor_indisponivel",
  "callback_audiencia_ausente",
  "claim_callback_indisponivel",
  "feature_set_nao_suporta_operacao",
  "parametro_invalido_lab_cml_iosxe_vlan",
  "parametro_invalido_lab_fortios_address",
  "f2_fortios_operacao_nao_permitida",
  "f2_fortios_sessao_obrigatoria",
  "f2_fortios_backup_ref_obrigatorio",
  "f2_fortios_device_divergente",
  "f2_fortios_write_ausente",
  "f2_fortios_go_implicito_proibido",
  "f2_cml_iosxe_sessao_obrigatoria",
  "PENDING_HW_HOMOLOGATION",
  "PRECHECK_PLAYBOOK_HASH_DIVERGE",
  "correlation_id_cliente",
  "fortios_tls_validate_desligado",
  "type_nao_ipmask",
  "ssh_known_host_divergente",
  "plataforma_nao_fortios",
  "alvo_nao_laboratorio_fortios",
  "plataforma_nao_iosxe",
  "alvo_nao_laboratorio_cml_iosxe",
  "device_sem_credencial",
  "credencial_ro_ausente",
  "credencial_write_igual_ro",
  "device_ja_apontando_write",
  "device_credencial_nao_e_ro",
  "credencial_ro_restore_invalida",
  "restore_nao_e_alias_ro",
  "restore_deixou_write_como_primary",
  "restore_alias_inesperado",
  "cml_write_persistente_proibido",
  "cml_write_correlation_obrigatoria",
  "cml_write_correlation_divergente",
  "cml_write_device_divergente",
  "cml_write_ja_em_curso",
  "cml_write_transicao_ja_consumida",
  "cml_write_inconsistente_bloqueado",
  "cml_sessao_ativa_existente",
  "cml_sessao_revogada",
  "cml_rollback_sem_execucao",
  "cml_cleanup_pendente",
  "f2_cml_iosxe_sessao_expirada",
  "canal_nao_autenticado",
  "evento_malformado",
  "identidade_recusada",
  "claim_invalida",
  "escopo_inexistente",
  "sem_permissao",
  "credencial_inexistente",
  "credencial_revogada",
  "credencial_de_outro_ambiente",
  "cofre_indisponivel",
  "segredo_inexistente",
  "f2_fortios_sessao_ativa_existente",
  "sc134_sessao_ativa_existente",
  "sessao_escrita_nao_autorizada",
  "lab_baseline_ausente",
  "rollback_automatico_hw_proibido",
  "erro_interno",
] as const;

function enumErrorCode(yaml: string): Set<string> {
  const inicio = yaml.indexOf("    ErrorCode:");
  const fim = yaml.indexOf("    AwxHealth:", inicio);
  const bloco = yaml.slice(inicio, fim);
  return new Set([...bloco.matchAll(/^\s+- ([A-Za-z0-9_]+)\s*$/gm)].map((m) => m[1]!));
}

describe("ErrorCode v3 cobre códigos HTTP de automação", () => {
  const yaml = readFileSync(CONTRATO, "utf8");
  const declarados = enumErrorCode(yaml);

  it("cada código emitido pelas rotas está no enum", () => {
    const ausentes = CODIGOS_HTTP_AUTOMACAO.filter((c) => !declarados.has(c));
    expect(ausentes).toEqual([]);
  });

  it("membros anteriores do enum permanecem", () => {
    for (const legado of [
      "auto_aprovacao_negada",
      "rollback_nao_declarado",
      "parametro_invalido_lab_routeros_vlan",
      "routeros_host_identity_divergente",
      "erro_interno",
    ]) {
      expect(declarados.has(legado)).toBe(true);
    }
  });

  it("ErrorResponse exige error e não descreve stack nem segredo", () => {
    const inicio = yaml.indexOf("    ErrorResponse:");
    const fim = yaml.indexOf("    ErrorCode:", inicio);
    const bloco = yaml.slice(inicio, fim);
    expect(bloco).toMatch(/required:\s*\[error\]/);
    expect(bloco).toMatch(/not_found/);
    expect(bloco).toMatch(/acesso_negado/);
    expect(bloco.toLowerCase()).toMatch(/nunca stack/);
    expect(bloco.toLowerCase()).not.toMatch(/password|bearer |begin private/);
  });

  it("códigos fail-closed de execução Forti permanecem no enum", () => {
    for (const codigo of [
      "f2_fortios_write_ausente",
      "f2_fortios_go_implicito_proibido",
      "PENDING_HW_HOMOLOGATION",
      "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      "ssh_known_host_divergente",
      "fortios_tls_validate_desligado",
      "correlation_id_cliente",
      "type_nao_ipmask",
    ]) {
      expect(declarados.has(codigo)).toBe(true);
    }
  });
});
