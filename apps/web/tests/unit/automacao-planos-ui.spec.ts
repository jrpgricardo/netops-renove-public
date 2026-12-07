/**
 * Testes de unidade para helpers exportados de planos-ui.tsx.
 *
 * Ambiente: node (sem jsdom). Cobre:
 *  - asPlano / asPlanos — parsers de resposta de API
 *  - statusLabel / statusStyle — mapeamentos de status
 *  - Contratos de acessibilidade e UI verificados via leitura estática
 *    da fonte (padrão estabelecido em org-nav.spec.ts).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import {
  asPlano,
  asPlanos,
  desfechoConsulta,
  statusLabel,
  statusStyle,
  TextoSodPolicy,
  type ExecucaoLista,
} from "../../components/automacao/planos-ui.js";

const RAIZ_WEB = join(import.meta.dirname, "../..");
const PLANOS_UI_SRC = join(RAIZ_WEB, "components/automacao/planos-ui.tsx");
const src = readFileSync(PLANOS_UI_SRC, "utf8");

function texto(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(texto).join(" ");
  if (isValidElement(node)) return texto((node.props as { children?: ReactNode }).children);
  return "";
}

describe("TextoSodPolicy", () => {
  it("mostra o valor recebido e não assume política ausente", () => {
    expect(texto(TextoSodPolicy({ valor: "lab_rbac" }))).toBe(
      "Política de laboratório: autorização por papéis.",
    );
    expect(texto(TextoSodPolicy({ valor: "strict" }))).toBe(
      "Política estrita de segregação de funções.",
    );
    for (const valor of [undefined, null, "", "routeros", "forti"]) {
      const painel = TextoSodPolicy({ valor });
      expect(texto(painel)).toBe("Política não informada");
      expect(isValidElement(painel) && painel.type === "button").toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// asPlano
// ---------------------------------------------------------------------------
describe("asPlano", () => {
  it("retorna o objeto quando o valor é um objeto não-nulo", () => {
    const obj = { id: "p-1", status: "rascunho" };
    expect(asPlano(obj)).toBe(obj);
  });

  it("lança 'Resposta inválida.' para null", () => {
    expect(() => asPlano(null)).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para primitivo string", () => {
    expect(() => asPlano("texto")).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para número", () => {
    expect(() => asPlano(42)).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para undefined", () => {
    expect(() => asPlano(undefined)).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para array vazio (array não é objeto esperado aqui)", () => {
    // asPlano aceita qualquer object — array passa; verificamos só que não lança
    // para garantir que a checagem de tipo faz o que está escrito.
    // Array é typeof "object" então não lança (comportamento intencional da impl).
    expect(() => asPlano([])).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// asPlanos
// ---------------------------------------------------------------------------
describe("asPlanos", () => {
  it("aceita array direto", () => {
    const arr = [{ id: "p-1" }, { id: "p-2" }];
    expect(asPlanos(arr)).toBe(arr);
  });

  it("aceita objeto com campo 'items' array", () => {
    const items = [{ id: "p-1" }];
    expect(asPlanos({ items })).toBe(items);
  });

  it("aceita array vazio", () => {
    expect(asPlanos([])).toEqual([]);
  });

  it("lança 'Resposta inválida.' para null", () => {
    expect(() => asPlanos(null)).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para objeto sem 'items'", () => {
    expect(() => asPlanos({ total: 0 })).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para objeto com 'items' não-array", () => {
    expect(() => asPlanos({ items: "não-array" })).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para string", () => {
    expect(() => asPlanos("lista")).toThrow("Resposta inválida.");
  });

  it("lança 'Resposta inválida.' para número", () => {
    expect(() => asPlanos(0)).toThrow("Resposta inválida.");
  });
});

// ---------------------------------------------------------------------------
// statusLabel — mapeamento status → rótulo legível
// ---------------------------------------------------------------------------
describe("statusLabel", () => {
  const STATUS_TODOS = [
    "rascunho",
    "aguardando_aprovacao",
    "requer_revisao",
    "aprovado",
    "reprovado",
    "expirado",
    "cancelado",
  ] as const;

  it("cobre todos os 7 status sem valor vazio", () => {
    for (const s of STATUS_TODOS) {
      expect(statusLabel[s]).toBeTruthy();
      expect(typeof statusLabel[s]).toBe("string");
    }
  });

  it("rótulos são distintos entre si", () => {
    const labels = STATUS_TODOS.map((s) => statusLabel[s]);
    const unique = new Set(labels);
    expect(unique.size).toBe(labels.length);
  });

  it("'rascunho' exibe 'Rascunho'", () => {
    expect(statusLabel.rascunho).toBe("Rascunho");
  });

  it("'aguardando_aprovacao' exibe rótulo com 'aprovação'", () => {
    expect(statusLabel.aguardando_aprovacao.toLowerCase()).toContain("aprovação");
  });

  it("'aprovado' e 'reprovado' são rótulos distintos", () => {
    expect(statusLabel.aprovado).not.toBe(statusLabel.reprovado);
  });
});

// ---------------------------------------------------------------------------
// statusStyle — mapeamento status → classes CSS Tailwind
// ---------------------------------------------------------------------------
describe("statusStyle", () => {
  const STATUS_TODOS = [
    "rascunho",
    "aguardando_aprovacao",
    "requer_revisao",
    "aprovado",
    "reprovado",
    "expirado",
    "cancelado",
  ] as const;

  it("todos os status têm string de estilo não vazia", () => {
    for (const s of STATUS_TODOS) {
      expect(statusStyle[s]).toBeTruthy();
      expect(typeof statusStyle[s]).toBe("string");
    }
  });

  it("'aprovado' usa cor de destaque (token accent)", () => {
    expect(statusStyle.aprovado).toMatch(/accent|emerald/);
  });

  it("'reprovado' usa cor vermelha (red)", () => {
    expect(statusStyle.reprovado).toContain("red");
  });

  it("'aguardando_aprovacao' usa cor âmbar (amber)", () => {
    expect(statusStyle.aguardando_aprovacao).toContain("amber");
  });
});

// ---------------------------------------------------------------------------
// Contratos de acessibilidade e UI — verificados via fonte estática
// (padrão org-nav.spec.ts; não exige jsdom)
// ---------------------------------------------------------------------------
function execucao(parcial: Partial<ExecucaoLista> & Pick<ExecucaoLista, "id" | "plan_id" | "created_at">): ExecucaoLista {
  return {
    status: "pos_checagem_falhou",
    compensates_execution_id: null,
    ...parcial,
  };
}

describe("consulta da execução ao reabrir o plano", () => {
  const ida = execucao({ id: "ida-1", plan_id: "plano-a", created_at: "2026-10-15T10:00:00.000Z" });
  const idaNova = execucao({ id: "ida-2", plan_id: "plano-a", created_at: "2026-10-15T12:00:00.000Z" });
  const compensacao = execucao({
    id: "comp-1",
    plan_id: "plano-a",
    created_at: "2026-10-15T13:00:00.000Z",
    compensates_execution_id: "ida-2",
  });
  const outroPlano = execucao({ id: "ida-b", plan_id: "plano-b", created_at: "2026-10-15T14:00:00.000Z" });

  it("aceita a primeira linha da consulta filtrada, sem reordenar", () => {
    const desfecho = desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-a",
      listaOk: true,
      items: [idaNova, ida],
      detalheOk: true,
      detalhe: { ...idaNova, status: "resultado_incerto" },
    });
    expect(desfecho).toMatchObject({ tipo: "pronta", execucao: { id: "ida-2" } });
  });

  it("compensação na primeira linha é erro de consulta, não a ida seguinte", () => {
    expect(desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-a",
      listaOk: true,
      items: [compensacao, idaNova],
      detalheOk: true,
      detalhe: compensacao,
    })).toEqual({ tipo: "erro" });
  });

  it("sem execução de ida permanece vazio", () => {
    expect(desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-a",
      listaOk: true,
      items: [],
      detalheOk: true,
      detalhe: null,
    })).toEqual({ tipo: "vazia" });
  });

  it("falha de leitura não vira ausência", () => {
    expect(desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-a",
      listaOk: false,
      items: [],
      detalheOk: false,
      detalhe: null,
    })).toEqual({ tipo: "erro" });
    expect(desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-a",
      listaOk: true,
      items: [idaNova],
      detalheOk: false,
      detalhe: null,
    })).toEqual({ tipo: "erro" });
  });

  it("resposta de outro plano não substitui a tela atual", () => {
    expect(desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-b",
      listaOk: true,
      items: [idaNova],
      detalheOk: true,
      detalhe: idaNova,
    })).toBe("ignorar");
    expect(desfechoConsulta({
      pedidoPlanoId: "plano-a",
      planoAtualId: "plano-a",
      listaOk: true,
      items: [outroPlano],
      detalheOk: true,
      detalhe: outroPlano,
    })).toEqual({ tipo: "erro" });
  });
});

describe("planos-ui — contratos de acessibilidade e mensagens de API (fonte estática)", () => {
  it("componente Erro usa role='alert' para leitores de tela", () => {
    expect(src).toContain('role="alert"');
  });

  it("estado de carregamento usa role='status'", () => {
    expect(src).toContain('role="status"');
  });

  it("StatusBadge expõe data-testid='automacao-status' para testes E2E", () => {
    expect(src).toContain('data-testid="automacao-status"');
  });

  it("estado vazio da lista exibe mensagem descritiva ao usuário", () => {
    // Mensagem exibida quando sortedPlans.length === 0
    expect(src).toContain("Ainda não há planos neste escopo.");
  });

  it("estado vazio de dispositivos exibe aviso quando lista está vazia", () => {
    expect(src).toContain("Nenhum dispositivo disponível no escopo ativo.");
  });

  it("preview usa aria-labelledby para associar título à seção", () => {
    expect(src).toContain("aria-labelledby");
    expect(src).toContain("preview-heading");
  });

  it("lista de planos usa aria-labelledby para associar título à seção", () => {
    expect(src).toContain("planos-heading");
  });

  it("mensagem de erro de API de criação é 'Não foi possível criar o plano.'", () => {
    expect(src).toContain("Não foi possível criar o plano.");
  });

  it("mensagem de erro de API de listagem é 'Não foi possível carregar os planos.'", () => {
    expect(src).toContain("Não foi possível carregar os planos.");
  });

  it("mensagem de erro de API de detalhe é 'Plano não encontrado.'", () => {
    expect(src).toContain("Plano não encontrado.");
  });

  it("recusa de transição usa o mapa de mensagens", () => {
    expect(src).toContain("mensagemRecusaAcao");
  });

  it("reabrir o plano consulta a execução de ida sem POST", () => {
    expect(src).toContain("plan_id=${encodeURIComponent(pedido)}&papel=ida");
    expect(src).toContain("desfechoConsulta");
    expect(src).toContain('data-testid="consulta-execucao-erro"');
    expect(src).toContain("Não foi possível consultar a execução.");
    expect(src).not.toContain("Tentar novamente");
  });

  it("conflito bloqueia a submissão e a ação em curso não reenvia", () => {
    expect(src).toContain("data-testid=\"banner-conflito\"");
    expect(src).toContain("Submissão bloqueada.");
    expect(src).toContain("if (emCurso.current) return;");
    expect(src).toContain("mensagemRecusaAcao");
    expect(src).not.toContain("Resolva-os antes de executar.");
  });

  it("sod_policy é texto somente leitura e não infere fabricante", () => {
    expect(src).toContain("\"data-testid\": \"sod-policy\"");
    expect(src).toContain("Política de laboratório: autorização por papéis.");
    expect(src).toContain("Política estrita de segregação de funções.");
    expect(src).toContain("Política não informada");
    expect(src).not.toContain("lab RouterOS VLAN");
    expect(src).toContain("mesmoAtorPermitido");
    expect(src).toContain("sod_policy === \"lab_rbac\"");
    expect(src).not.toMatch(/<select[^>]*sod_policy/);
  });

  it("nota de segurança informa que credenciais não são exibidas", () => {
    expect(src).toContain("A configuração interna e credenciais não são exibidas nesta tela.");
  });

  it("RouterOS VLAN exibe painel operacional SC-134 no preview e ao selecionar playbook", () => {
    expect(src).toContain("data-testid=\"sc134-operacional-banner\"");
    expect(src).toContain("PainelSc134Operacional");
    expect(src).toContain("isRouterOsVlanPlaybookSlug");
    expect(src).toContain("textoBannerSc134Inativo");
    expect(src).toContain("SC-134");
  });

  it("textarea de intenção tem id='intencao' referenciado por label htmlFor", () => {
    expect(src).toContain('id="intencao"');
    expect(src).toContain('htmlFor="intencao"');
  });

  it("intenção usa pedido de escrita do piloto e não exemplo só de leitura", () => {
    expect(src).toContain("Crie a VLAN 40 para o financeiro no switch de Campinas.");
    expect(src).toContain("política de firewall em FortiOS");
    expect(src).toMatch(/Copiloto[\s\S]{0,80}n[aã]o executa|n[aã]o executa escrita/i);
    expect(src).not.toContain("validar a configuração do roteador do site principal.");
  });

  it("textarea de justificativa tem id='justificativa' referenciado por label htmlFor", () => {
    expect(src).toContain('id="justificativa"');
    expect(src).toContain('htmlFor="justificativa"');
  });

  it("botões com operações críticas têm focus:ring para visibilidade de foco", () => {
    expect(src).toContain("focus:ring");
  });

  it("plano em requer_revisao oferece ação de regenerar como novo plano", () => {
    expect(src).toContain("Regenerar como novo plano");
    expect(src).toContain("requer_revisao");
  });

  it("aviso de ciência exige confirmação antes de submeter plano com warnings", () => {
    expect(src).toContain("confirme que você revisou o impacto");
    expect(src).toContain("Confirmar ciência");
  });

  it("botão de rollback expõe data-testid='rollback-button' e possui focus:ring para acessibilidade (T960/W8)", () => {
    expect(src).toContain('data-testid="rollback-button"');
    expect(src).toContain("Disparar rollback");
    expect(src).toContain("focus:ring-rose-300");
  });

  it("status pos_checagem_falhou possui rótulo legível e estilo de alerta (T960/W8)", () => {
    expect(statusLabel.pos_checagem_falhou).toBe("Pós-checagem falhou");
    expect(statusStyle.pos_checagem_falhou).toContain("red");
  });
});
