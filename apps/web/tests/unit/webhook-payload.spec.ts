import { describe, it, expect } from "vitest";
import {
  montarPayload, classificarErro, atrasoDaTentativa, CAMPOS_PERMITIDOS, TIPOS_DE_ERRO,
} from "@/lib/alerting/payload.js";
import { validarDestino, lerAllowlist } from "@/lib/alerting/allowlist.js";
import { nomeDaChave, PREFIXO_CHAVE } from "@/lib/alerting/signer.js";

/**
 * T156 · Sanitização do payload e validação de destino (FR-043, SR-002, ADR-0011).
 *
 * O webhook é a primeira saída de rede iniciada pela plataforma. A allowlist
 * reduz o risco de um destino errado; a sanitização reduz o dano quando um
 * destino legítimo é comprometido. As duas são necessárias, e por razões
 * diferentes.
 */
describe("payload do webhook", () => {
  const base = {
    alert_id: "a-1",
    component: "trilha",
    severity: "critico",
    state: "aberto",
    scope: "organizacao",
    runbook_ref: "docs/runbooks/trilha-indisponivel.md",
  };

  it("carrega metadado de alerta", () => {
    const p = montarPayload(base);
    expect(p.component).toBe("trilha");
    expect(p.runbook_ref).toMatch(/runbooks/);
  });

  it("campo NÃO declarado não é enviado, mesmo que exista", () => {
    const p = montarPayload({
      ...base,
      // Tudo isto existe no domínio e nada disto pode sair.
      params_masked: "{...}",
      credential_id: "c-1",
      secret: "nao-pode-vazar",
      db_error: "relation audit_log does not exist",
    });
    const texto = JSON.stringify(p);
    expect(texto).not.toContain("nao-pode-vazar");
    expect(texto).not.toContain("audit_log");
    expect(texto).not.toContain("c-1");
    expect(Object.keys(p).every((k) => (CAMPOS_PERMITIDOS as readonly string[]).includes(k)))
      .toBe(true);
  });

  it("esquecer de declarar OMITE — nunca vaza", () => {
    // A lista é positiva de propósito: uma lista de proibições precisaria
    // antecipar o que ainda não existe.
    const p = montarPayload({ campo_novo_do_futuro: "valor" });
    expect(p).toEqual({});
  });

  it("data vira ISO 8601, não objeto", () => {
    const p = montarPayload({ ...base, first_seen_at: new Date("2026-08-29T10:00:00.000Z") });
    expect(p.first_seen_at).toBe("2026-08-29T10:00:00.000Z");
  });

  it("nulo e ausente não entram no corpo", () => {
    const p = montarPayload({ ...base, installation: null });
    expect("installation" in p).toBe(false);
  });
});

describe("classificação do erro de entrega", () => {
  it("`error_kind` é sempre uma das quatro categorias", () => {
    for (const e of [new Error("qualquer coisa"), "texto", null, 42]) {
      expect(TIPOS_DE_ERRO).toContain(classificarErro(e));
    }
  });

  it("timeout, tls e rede são distinguidos", () => {
    const t = new Error("x"); t.name = "AbortError";
    expect(classificarErro(t)).toBe("timeout");
    expect(classificarErro(new Error("self signed certificate"))).toBe("tls");
    expect(classificarErro(new Error("connect ECONNREFUSED 10.0.0.1:443"))).toBe("rede");
  });

  it("a mensagem CRUA do destino nunca é devolvida", () => {
    const eco = new Error("upstream disse: cliente=ACME token=abc123");
    const kind = classificarErro(eco);
    // O texto de um destino externo pode conter o que ele resolveu ecoar —
    // inclusive dado de outro cliente dele.
    expect(kind).not.toContain("ACME");
    expect(kind).not.toContain("abc123");
  });
});

describe("backoff", () => {
  it("é exponencial: 1, 2, 4, 8, 16 segundos", () => {
    expect([1, 2, 3, 4, 5].map(atrasoDaTentativa)).toEqual([1000, 2000, 4000, 8000, 16000]);
  });
});

describe("allowlist de destino", () => {
  const lista = ["alertas.cliente.com", ".interno.cliente.com"];

  it("HTTPS é obrigatório", () => {
    expect(validarDestino("http://alertas.cliente.com/hook", lista)).toEqual({
      ok: false, motivo: "esquema_nao_https",
    });
  });

  it("host exato da lista passa", () => {
    expect(validarDestino("https://alertas.cliente.com/hook", lista)).toEqual({
      ok: true, host: "alertas.cliente.com",
    });
  });

  it("sufixo declarado com ponto inicial passa", () => {
    expect(validarDestino("https://plantao.interno.cliente.com/x", lista)).toMatchObject({ ok: true });
  });

  it("host fora da lista é recusado", () => {
    expect(validarDestino("https://atacante.net/hook", lista)).toEqual({
      ok: false, motivo: "host_fora_da_allowlist",
    });
  });

  it("sufixo NÃO casa por `includes` — a brecha clássica", () => {
    // `alertas.cliente.com.atacante.net` contém o host permitido como substring.
    expect(validarDestino("https://alertas.cliente.com.atacante.net/x", lista)).toEqual({
      ok: false, motivo: "host_fora_da_allowlist",
    });
  });

  it("lista vazia recusa TUDO — falha fechada", () => {
    // "Sem lista, tudo liberado" transformaria esquecer de configurar em
    // permitir tudo.
    expect(validarDestino("https://alertas.cliente.com/x", [])).toEqual({
      ok: false, motivo: "allowlist_vazia",
    });
  });

  it("URL malformada é recusada com motivo próprio", () => {
    expect(validarDestino("nao é url", lista)).toEqual({ ok: false, motivo: "url_malformada" });
  });

  it("a allowlist vem do ambiente da INSTALAÇÃO, não do tenant", () => {
    expect(lerAllowlist({ WEBHOOK_ALLOWLIST: " A.com , .b.com ,, " })).toEqual(["a.com", ".b.com"]);
    expect(lerAllowlist({})).toEqual([]);
  });
});

describe("nome da chave de assinatura", () => {
  it("deriva do `secret_ref` com o prefixo da política", () => {
    expect(nomeDaChave("org-1-prod")).toBe(`${PREFIXO_CHAVE}org-1-prod`);
  });

  it("caractere de caminho é neutralizado", () => {
    // O glob da política termina em `*`: um `/` injetado atravessaria para onde
    // a política não pretendia ir.
    expect(nomeDaChave("../../transit/keys/netops-claim")).not.toContain("/");
  });
});
