/**
 * Vetores de paridade entre as implementações TypeScript e Python da forma
 * canônica (T186). São a MESMA entrada para os dois lados: o hash gravado no
 * contrato é o que ambos precisam produzir.
 *
 * Divergir aqui é grave — a aplicação chamaria de adulteração um evento íntegro
 * emitido pelo worker, e um evento legítimo seria recusado para sempre.
 */
export const VETORES = [
  {
    nome: "minimo",
    evento: {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: "2026-08-29T10:00:00.000Z",
      correlation_id: "c-1",
    },
  },
  {
    nome: "com_params",
    evento: {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: "2026-08-29T10:00:00.000Z",
      correlation_id: "c-2",
      params_masked: { reason: "impressao_divergente", subject_dn: "CN=worker-1" },
    },
  },
  {
    nome: "fuso_deslocado",
    evento: {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: "2026-08-29T07:00:00.000-03:00",
      correlation_id: "c-1",
    },
  },
  {
    nome: "nulos_e_ausentes",
    evento: {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: "2026-08-29T10:00:00.000Z",
      correlation_id: "c-3",
      target_type: null,
      target_id: "roteador-7",
      params_masked: {},
    },
  },
  {
    nome: "acentos_e_unicode",
    evento: {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: "2026-08-29T10:00:00.000Z",
      correlation_id: "correlação-é-ção",
      params_masked: { reason: "não-autorizado" },
    },
  },
] as const;
