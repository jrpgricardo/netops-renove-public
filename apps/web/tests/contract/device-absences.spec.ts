import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MATRIX } from "@netops/contracts";

describe("presença do incremento 2 — validação", () => {
  const raizApi = join(process.cwd(), "app/api");
  const raizRepo = join(process.cwd(), "../..");

  const rotas = (() => {
    const encontradas: string[] = [];
    const varrer = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) { varrer(caminho); continue; }
        if (nome === "route.ts") {
          encontradas.push(caminho.slice(raizApi.length + 1).replace(/\/route\.ts$/, ""));
        }
      }
    };
    varrer(raizApi);
    return encontradas;
  })();

  it("rotas validate e confirm-host-identity existem", () => {
    expect(rotas.some((r) => r.endsWith("devices/[id]/validate"))).toBe(true);
    expect(rotas.some((r) => r.endsWith("devices/[id]/confirm-host-identity"))).toBe(true);
  });

  it("secret-bridge de dispositivo existe", () => {
    expect(existsSync(join(process.cwd(), "lib/devices/secret-bridge.ts"))).toBe(true);
  });

  it("rotas discovery e adopt existem", () => {
    expect(rotas.some((r) => r.endsWith("devices/[id]/discovery"))).toBe(true);
    expect(rotas.some((r) => r.endsWith("devices/[id]/discovery/raw"))).toBe(true);
    expect(rotas.some((r) => r.endsWith("devices/[id]/adopt"))).toBe(true);
  });

  it("device.raw_output.read mapeada à rota raw", () => {
    expect(Object.keys(MATRIX)).toContain("device.raw_output.read");
    expect(rotas.some((r) => r.includes("discovery/raw"))).toBe(true);
  });

  it("device.host_identity.confirm mapeada à rota confirm-host-identity", () => {
    expect(Object.keys(MATRIX)).toContain("device.host_identity.confirm");
    expect(rotas.some((r) => r.endsWith("devices/[id]/confirm-host-identity"))).toBe(true);
  });

  it("migração 0045 declara RouterOS api_token e porta HTTPS 443", () => {
    const path = join(raizRepo, "db/migrations/0045_routeros_https_api_token.sql");
    expect(existsSync(path)).toBe(true);
    const sql = readFileSync(path, "utf8");
    expect(sql).toMatch(/api_token/);
    expect(sql).toMatch(/default_port\s*=\s*443/);
    expect(sql).toMatch(/id\s*=\s*'routeros'/);
    expect(sql).not.toMatch(/\d{1,3}(?:\.\d{1,3}){3}/); // sem IPv4 de bancada
  });

  it("migração 0046 troca RouterOS para https_basic (sem api_token no catálogo)", () => {
    const path = join(raizRepo, "db/migrations/0046_routeros_https_basic.sql");
    expect(existsSync(path)).toBe(true);
    const sql = readFileSync(path, "utf8");
    expect(sql).toMatch(/https_basic/);
    expect(sql).toContain("https_basic");
    expect(sql).toMatch(/default_port\s*=\s*443/);
    expect(sql).toMatch(/id\s*=\s*'routeros'/);
    // Catálogo RouterOS final sem api_token nesta migração
    expect(sql).toMatch(
      /auth_methods\s*=\s*ARRAY\['ssh_password',\s*'ssh_key',\s*'https_basic'\]/,
    );
    expect(sql).not.toMatch(/\d{1,3}(?:\.\d{1,3}){3}/);
  });

  it("worker aceita https_basic no pedido e nas capabilities RouterOS (B-034)", () => {
    const path = join(raizRepo, "apps/worker/netops_worker/server.py");
    const fonte = readFileSync(path, "utf8");
    expect(fonte).toMatch(/ssh_password\|ssh_key\|api_token\|https_basic/);
    expect(fonte).toMatch(/"platform": "routeros"/);
    expect(fonte).toMatch(
      /"platform": "routeros"[\s\S]*?"auth_methods": \["ssh_password", "ssh_key", "https_basic"\]/,
    );
    // RouterOS capabilities não listam api_token
    const blocoRos = fonte.slice(fonte.indexOf('"platform": "routeros"'));
    const authLine = blocoRos.match(/"auth_methods": \[[^\]]+\]/)?.[0] ?? "";
    expect(authLine).toContain("https_basic");
    expect(authLine).not.toContain("api_token");
  });
});
