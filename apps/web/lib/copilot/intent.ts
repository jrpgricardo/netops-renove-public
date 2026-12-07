import { COPILOT_DOMAINS } from "./types.js";
import type { CopilotDomain, IntentEntities, IntentResult } from "./types.js";

/**
 * T619/FR-007 · Heurística de intenção — SEM tool-use livre (ADR-0023, FR-021).
 *
 * Palavras-chave em pt-BR mapeiam a pergunta a domínios DECLARADOS. Nenhum
 * modelo decide "que ferramenta chamar" — a superfície inteira é fixa antes
 * da pergunta chegar, e é isso que torna o caminho auditável e previsível.
 * Uma pergunta que não casa com palavra nenhuma cai no domínio padrão
 * (`device`), que é o ponto de entrada mais comum do turno operacional
 * (US1) — nunca em lista vazia, que produziria resposta silenciosa (SC-001).
 */

const DOMAIN_KEYWORDS: Readonly<Record<CopilotDomain, RegExp>> = {
  device: /\b(dispositivos?|equipamentos?|roteador(es)?|switch(es)?|host|ativos?|invent[aá]rio)\b/i,
  validation: /\b(valida(d|ç)[a-z]*|credencia(l|is)\s+inv[aá]lid[a-z]*|autentica[cç][aã]o)\b/i,
  // FR-010 / T641: pedido explícito de saída bruta — domínio gated por
  // `device.raw_output.read`. Não confundir com "validação" genérica.
  validation_raw:
    /\b(sa[ií]da\s+(bruta|completa|ssh|raw)|output\s+(bruto|completo|ssh|raw)|raw\s*output|dump\s+ssh|trecho\s+bruto)\b/i,
  discovery: /\b(descoberta|descobrir|descobert[oa]s?|coletad[oa]s?)\b/i,
  alert: /\b(alertas?|cr[ií]tico[a-z]*|incidentes?|aten[cç][aã]o|indispon[ií]ve(l|is))\b/i,
  connector: /\b(conectores?|nautobot|oxidized|integra[cç][aã]o)\b/i,
  sync: /\b(sync|sincroniza[a-z]*|importa[cç][aã]o|importad[oa]s?)\b/i,
  candidate: /\b(candidatos?|reconcilia[a-z]*|pendente\s+de\s+reconcilia[cç][aã]o)\b/i,
  audit_summary: /\b(auditoria|trilha|log\s+de\s+auditoria|evento(s)?\s+de\s+auditoria)\b/i,
  // T636 · superfícies de aceitação (0076): diff/jobs/incidente/docs.
  config_diff:
    /\b(diff|diferen[cç]a\s+de\s+config|configura[cç]([aã]o|ões)|oxidized|backup\s+de\s+config)\b/i,
  automation_job:
    /\b(jobs?|execu[cç]([aã]o|ões)|playbooks?|awx|automa[cç]([aã]o|ões))\b/i,
  incident: /\b(incidentes?|itsm|causa(\s+prov[aá]vel)?|an[aá]lise\s+de\s+incidente)\b/i,
  docs: /\b(docs?|documenta[cç]([aã]o|ões)|runbooks?|manuais?|procedimento)\b/i,
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
const HOSTNAME_RE = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}\b/i;

/** Domínio padrão quando nenhuma palavra-chave casa (SC-001: nunca vazio). */
const DEFAULT_DOMAIN: CopilotDomain = "device";

export function classifyIntent(question: string): IntentResult {
  const domains = new Set<CopilotDomain>();
  for (const domain of COPILOT_DOMAINS) {
    if (DOMAIN_KEYWORDS[domain].test(question)) domains.add(domain);
  }
  if (domains.size === 0) domains.add(DEFAULT_DOMAIN);

  const entities: IntentEntities = {};

  const uuid = question.match(UUID_RE)?.[0];
  if (uuid) {
    // A pergunta não diz A QUE o identificador se refere — deixamos que cada
    // retriever decida se ele se aplica (device_id, connector_id, etc.); o
    // orquestrador propaga o mesmo valor para os três campos de entidade.
    entities.deviceId = uuid;
    entities.connectorId = uuid;
    entities.syncRunId = uuid;
  }

  const ip = question.match(IP_RE)?.[0];
  if (ip) {
    entities.hostOrIp = ip;
  } else {
    const host = question.match(HOSTNAME_RE)?.[0];
    if (host) entities.hostOrIp = host;
  }

  return { domains: [...domains], entities };
}
