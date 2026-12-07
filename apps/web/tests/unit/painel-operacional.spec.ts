import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PainelOperacional } from "@/lib/ops/painel.js";
import {
  COR_AUSENCIA,
  COR_FALHA,
  COR_OK,
  corFatia,
  fatiasSaudeAmbiente,
  resumirPlanosEmCurso,
} from "@/lib/ops/painel.js";
import { PATH_HOME_ESCOPO } from "@/lib/auth/post-login.js";

function amostra(): PainelOperacional {
  return {
    cobertura: {
      dispositivos: 2,
      comVinculoOxidized: 1,
      comColetaNapalm: 1,
      comFalhaNapalmRecente: 0,
      sincronizadosNautobot: 1,
      comCredencial: 2,
      dadosIncompletos: 0,
    },
    incidentesAbertos: 0,
    incidentesCriticos: 0,
    planosEmCurso: 1,
    planosEmExecucao: 0,
    batfishNaoSucesso: 0,
    alertasAbertos: 0,
    alertasAlta: 0,
    eventosRecentes: [],
    mudancas24h: 0,
    mudancas7d: 0,
    saudeAmbiente: [
      { chave: "online", rotulo: "Com coleta OK", valor: 1, cor: "#059669" },
      { chave: "degradado", rotulo: "Falha recente", valor: 0, cor: "#dc2626" },
      { chave: "sem_coleta", rotulo: "Sem coleta", valor: 1, cor: "#94a3b8" },
    ],
    dispositivosPorFabricante: [
      { chave: "cisco", rotulo: "Cisco", valor: 2, cor: "#2563eb" },
    ],
    incidentesPorSeveridade: [
      { chave: "critica", rotulo: "Crítica", valor: 0, cor: "#dc2626" },
      { chave: "alta", rotulo: "Alta", valor: 0, cor: "#ea580c" },
      { chave: "media", rotulo: "Média", valor: 0, cor: "#ca8a04" },
      { chave: "baixa", rotulo: "Baixa", valor: 0, cor: "#2563eb" },
    ],
    incidentesEmAndamento: [],
    mudancasEmAndamento: [],
    backupStatus: [
      { chave: "vinculado", rotulo: "Com Oxidized", valor: 1, cor: "#059669" },
      { chave: "sem", rotulo: "Sem vínculo", valor: 1, cor: "#94a3b8" },
    ],
    ultimosBackups: [],
    topologiaSites: [{ site: "lab", dispositivos: 2 }],
    variacao: {
      dispositivos: { pct: null, atual: 2, anterior: 2 },
      incidentes: { pct: 0, atual: 0, anterior: 0 },
      mudancas: { pct: null, atual: 0, anterior: 0 },
      alertas: { pct: 0, atual: 0, anterior: 0 },
    },
  };
}

describe("painel operacional (0062 + Fase 2)", () => {
  it("formato público não carrega segredo", () => {
    expect(JSON.stringify(amostra())).not.toMatch(/password|secret|token|argon2/i);
  });

  it("pós-login de escopo único aponta ao painel", () => {
    expect(PATH_HOME_ESCOPO).toBe("/painel");
  });

  it("agregados densos usam fatias sem inventar totais", () => {
    const p = amostra();
    expect(p.saudeAmbiente.reduce((s, f) => s + f.valor, 0)).toBe(p.cobertura.dispositivos);
    expect(p.backupStatus.reduce((s, f) => s + f.valor, 0)).toBe(p.cobertura.dispositivos);
    expect(p.variacao.dispositivos.pct).toBeNull();
  });

  it("sem coleta é cinza e falha recente é vermelha", () => {
    const fatias = fatiasSaudeAmbiente({
      dispositivos: 4,
      comColetaNapalm: 3,
      comFalhaNapalmRecente: 1,
    });
    expect(fatias.find((f) => f.chave === "online")).toMatchObject({ valor: 2, cor: COR_OK });
    expect(fatias.find((f) => f.chave === "degradado")).toMatchObject({ valor: 1, cor: COR_FALHA });
    expect(fatias.find((f) => f.chave === "sem_coleta")).toMatchObject({
      valor: 1,
      cor: COR_AUSENCIA,
    });
    expect(corFatia("falhou")).toBe(COR_FALHA);
    expect(corFatia("sem_napalm")).toBe(COR_AUSENCIA);
    expect(corFatia("rascunho")).toBe(COR_AUSENCIA);
    expect(corFatia("em_execucao")).not.toBe(COR_FALHA);
  });

  it("planos em curso não misturam status terminal", () => {
    expect(
      resumirPlanosEmCurso([
        { status: "em_execucao", total: 10 },
        { status: "rascunho", total: 6 },
        { status: "executado", total: 4 },
        { status: "falhou", total: 1 },
      ]),
    ).toEqual({ planosEmCurso: 16, planosEmExecucao: 10 });
  });

  it("painel e relatórios nomeiam snapshot e janela de 7 dias", () => {
    const root = join(import.meta.dirname, "../..");
    const painel = readFileSync(join(root, "app/(org)/painel/page.tsx"), "utf8");
    const relatorios = readFileSync(join(root, "app/(org)/relatorios/page.tsx"), "utf8");
    expect(painel).toContain("Mudanças em curso");
    expect(painel).toContain("registrada(s) · 7 dias");
    expect(painel).not.toContain("Últimas 24 horas");
    expect(relatorios).toContain("Mudanças em curso");
    expect(relatorios).toContain("Registradas · 7 dias");
    expect(relatorios).toContain("últimos 7 dias");
  });
});
