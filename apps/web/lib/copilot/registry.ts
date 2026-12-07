import type { CopilotDomain, SourceCatalogEntry } from "./types.js";
import { COPILOT_DOMAINS } from "./types.js";

/**
 * T605/T636/ADR-0025 · Registry DENY-BY-DEFAULT de fontes RAG.
 *
 * Espelha a seed de `copilot_source_catalog` (migrações 0029 + 0076). Vive
 * TAMBÉM em código — e não só no banco — porque é o registry que o
 * orquestrador consulta ANTES de abrir qualquer transação: domínio ausente
 * daqui é negado sem tocar o banco, e um domínio presente aqui mas ausente
 * do catálogo do banco (ou vice-versa) é exatamente a divergência que o
 * teste de contrato de retrievers deve pegar. Alterar a superfície RAG
 * exige mudar os DOIS lugares — nunca um sozinho.
 */
export const SOURCE_CATALOG: Readonly<Record<CopilotDomain, SourceCatalogEntry>> = {
  device: { domain: "device", rbacAction: "device.read", viewName: "copilot_v_device" },
  validation: {
    domain: "validation",
    rbacAction: "device.read",
    viewName: "copilot_v_validation",
  },
  validation_raw: {
    domain: "validation_raw",
    rbacAction: "device.raw_output.read",
    viewName: "copilot_v_validation_raw",
  },
  discovery: {
    domain: "discovery",
    rbacAction: "device.read",
    viewName: "copilot_v_discovery",
  },
  alert: { domain: "alert", rbacAction: "alert.read", viewName: "copilot_v_alert" },
  connector: {
    domain: "connector",
    rbacAction: "connector.read",
    viewName: "copilot_v_connector",
  },
  sync: { domain: "sync", rbacAction: "sync.read", viewName: "copilot_v_sync_run" },
  candidate: {
    domain: "candidate",
    rbacAction: "sync.read",
    viewName: "copilot_v_reconciliation_candidate",
  },
  audit_summary: {
    domain: "audit_summary",
    rbacAction: "audit.read",
    viewName: "copilot_v_audit_summary",
  },
  // T636 · superfícies adicionadas na aceitação (0076).
  config_diff: {
    domain: "config_diff",
    rbacAction: "device.read",
    viewName: "copilot_v_config_diff",
  },
  automation_job: {
    domain: "automation_job",
    rbacAction: "automation.plan.read",
    viewName: "copilot_v_automation_job",
  },
  incident: {
    domain: "incident",
    rbacAction: "incident.read",
    viewName: "copilot_v_incident",
  },
  docs: {
    domain: "docs",
    rbacAction: "copilot.query",
    viewName: "copilot_v_docs",
  },
};

/** Rótulo pt-BR do domínio — usado em mensagens de `unavailable[]` e no mock. */
export const DOMAIN_LABELS: Readonly<Record<CopilotDomain, string>> = {
  device: "dispositivo",
  validation: "validação",
  validation_raw: "saída bruta de validação",
  discovery: "descoberta",
  alert: "alerta",
  connector: "conector",
  sync: "execução de sincronização",
  candidate: "candidato de reconciliação",
  audit_summary: "resumo de auditoria",
  config_diff: "diff de configuração",
  automation_job: "job de automação",
  incident: "incidente",
  docs: "documentação interna",
};

export function isCopilotDomain(value: string): value is CopilotDomain {
  return (COPILOT_DOMAINS as readonly string[]).includes(value);
}

/** `null` para domínio fora da allowlist — negado sem consultar o banco. */
export function lookupSource(domain: string): SourceCatalogEntry | null {
  return isCopilotDomain(domain) ? SOURCE_CATALOG[domain] : null;
}
