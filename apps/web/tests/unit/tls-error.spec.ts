import { describe, it, expect } from "vitest";
import { classificarFalhaTls, eProblemaDeIdentidade } from "@/lib/identity/tls-error.js";

/**
 * T138 · Falha de certificado nunca é indisponibilidade (FR-034, SC-007).
 *
 * Confundir as duas manda alguém reiniciar um serviço saudável enquanto o
 * problema é uma data de validade — e o serviço volta com a mesma falha, o que
 * faz a pessoa reiniciar de novo.
 */
describe("classificação de falha de TLS", () => {
  const classificar = (msg: string, code?: string) => {
    const e = new Error(msg) as Error & { code?: string };
    if (code) e.code = code;
    return classificarFalhaTls(e);
  };

  it.each([
    ["certificate has expired", "certificado_expirado"],
    ["certificate is not yet valid", "certificado_ainda_nao_valido"],
    ["certificate revoked", "certificado_revogado"],
    ["unable to verify the first certificate", "autoridade_desconhecida"],
    ["peer did not return a certificate", "certificado_ausente"],
  ])("'%s' é classificado como %s", (msg, esperado) => {
    expect(classificar(msg).estado).toBe(esperado);
  });

  it.each([
    "certificate has expired",
    "certificate is not yet valid",
    "certificate revoked",
    "unable to verify the first certificate",
    "peer did not return a certificate",
  ])("'%s' NÃO é apresentado como indisponibilidade", (msg) => {
    const d = classificar(msg);
    expect(d.eIndisponibilidade, `${msg} não pode virar indisponibilidade`).toBe(false);
    expect(eProblemaDeIdentidade(d)).toBe(true);
  });

  it("só erro de rede é indisponibilidade", () => {
    const d = classificar("connect ECONNREFUSED", "ECONNREFUSED");
    expect(d.estado).toBe("servico_indisponivel");
    expect(d.eIndisponibilidade).toBe(true);
    expect(eProblemaDeIdentidade(d)).toBe(false);
  });

  it("falha desconhecida NÃO vira indisponibilidade por padrão", () => {
    // O desfecho mais provável de um handshake que falha é problema de
    // identidade; chutar "serviço fora" mandaria reiniciar o que está de pé.
    const d = classificar("erro que ninguém previu");
    expect(d.eIndisponibilidade).toBe(false);
  });

  it("cada estado traz ação corretiva", () => {
    for (const msg of ["certificate has expired", "certificate revoked", "unknown ca"]) {
      const d = classificar(msg);
      // Um erro que diz "falhou" sem dizer o que fazer transfere o diagnóstico
      // para quem menos tem contexto: quem está de plantão às três da manhã.
      expect(d.mensagem.length).toBeGreaterThan(40);
      expect(d.mensagem).toMatch(/rotacione|verifique|emita|registre/i);
    }
  });

  it("expirado e 'ainda não válido' apontam o RELÓGIO como suspeito", () => {
    // Deriva de relógio produz os dois sintomas, e reemitir certificado não
    // resolve — é o erro que o ADR-0012 existe para evitar.
    expect(classificar("certificate has expired").mensagem).toMatch(/relógio/i);
    expect(classificar("certificate is not yet valid").mensagem).toMatch(/relógio|NTP/i);
  });

  it("a mensagem nunca ecoa o erro cru nem material do certificado", () => {
    const cru = "-----BEGIN CERTIFICATE----- MIIC vazamento";
    const d = classificarFalhaTls(new Error(`certificate has expired: ${cru}`));
    // Mensagem de biblioteca de TLS pode ecoar conteúdo do que foi apresentado,
    // que é dado de origem possivelmente comprometida.
    expect(d.mensagem).not.toContain("BEGIN CERTIFICATE");
    expect(d.mensagem).not.toContain("vazamento");
  });

  it("identifica o certificado quando informado, sem expor conteúdo", () => {
    const d = classificarFalhaTls(new Error("certificate has expired"), "worker-1");
    expect(d.certificado).toBe("worker-1");
  });

  it("valor não-Error e não-string não é classificado por acidente", () => {
    // Um objeto viraria "[object Object]" e casaria com padrão nenhum — a
    // classificação passaria a depender de como algo se serializa.
    expect(classificarFalhaTls({ qualquer: "coisa" }).estado).toBe("autoridade_desconhecida");
  });
});
