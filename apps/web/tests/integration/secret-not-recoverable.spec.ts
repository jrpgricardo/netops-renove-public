import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { hashPassword, authenticate } from "../../lib/auth/authenticate.js";

/**
 * T027 · Caso negativo de SR-012 — o segredo do usuário não é recuperável.
 *
 * Um teste que só verificasse "a rota X não devolve a senha" envelheceria mal:
 * a rota Y de amanhã nasce sem essa checagem. Por isso este arquivo ataca a
 * propriedade por três lados independentes:
 *
 *   1. o que está gravado NÃO é o segredo (é hash Argon2id, irreversível);
 *   2. nenhuma projeção de código lê a coluna `password_hash` fora do módulo
 *      de autenticação — logo nenhuma resposta pode carregá-la;
 *   3. o único caminho que existe é a REDEFINIÇÃO: trocar o hash, nunca lê-lo.
 */

const APP = join(import.meta.dirname, "../..");
const SEGREDO = "senha-de-teste-longa-1";

function sourceFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("SR-012 · o segredo do usuário não tem caminho de leitura", () => {
  let h: Harness;
  let org: string, env: string, userId: string;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('sr012','sr012') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'lab','lab') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('sr012@renove.test', ${await hashPassword(SEGREDO)}) returning id`;
    userId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${userId}, 'engenheiro')`;
  }, 180_000);

  it("o que está persistido é hash Argon2id, não o segredo", async () => {
    const [row] = await h.admin<{ password_hash: string }[]>`
      select password_hash from app_user where id = ${userId}`;
    expect(row!.password_hash.startsWith("$argon2id$")).toBe(true);
    expect(row!.password_hash).not.toContain(SEGREDO);
  });

  it("nenhum módulo fora de lib/auth PROJETA a coluna password_hash", () => {
    // Gravar o hash é legítimo (criação e redefinição). Selecioná-lo não é:
    // uma coluna que nunca sai do banco não pode vazar em resposta nenhuma.
    const permitido = [join(APP, "lib/auth"), join(APP, "tests"), join(APP, "db")];
    const projeta = /select[\s\S]{0,400}?password_hash/i;
    const infratores = [
      ...sourceFiles(join(APP, "app")),
      ...sourceFiles(join(APP, "lib")),
    ].filter(
      (f) => !permitido.some((p) => f.startsWith(p)) && projeta.test(readFileSync(f, "utf8")),
    );
    expect(infratores, `projetam o hash: ${infratores.join(", ")}`).toEqual([]);
  });

  it("a autenticação devolve veredito, nunca o segredo nem o hash", async () => {
    const r = await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      authenticate(t, "sr012@renove.test", SEGREDO),
    );
    expect(r.ok).toBe(true);
    const serializado = JSON.stringify(r);
    expect(serializado).not.toContain(SEGREDO);
    expect(serializado).not.toContain("argon2");
  });

  it("o único caminho é redefinir: o hash novo substitui, não revela o antigo", async () => {
    const [antes] = await h.admin<{ password_hash: string }[]>`
      select password_hash from app_user where id = ${userId}`;
    const novo = await hashPassword("outra-senha-longa-99");
    await h.admin`update app_user set password_hash = ${novo} where id = ${userId}`;
    const [depois] = await h.admin<{ password_hash: string }[]>`
      select password_hash from app_user where id = ${userId}`;

    expect(depois!.password_hash).not.toBe(antes!.password_hash);
    // O segredo anterior deixa de valer imediatamente — não há recuperação.
    const r = await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      authenticate(t, "sr012@renove.test", SEGREDO),
    );
    expect(r.ok).toBe(false);
  });

  it("nenhuma rota declara verbo de recuperação de segredo", () => {
    // A ausência é o ponto: estes nomes não devem existir em lugar nenhum,
    // hoje nem quando a próxima rota nascer.
    const proibido = /revealPassword|getPassword|recoverPassword|password_plain|sendPassword/i;
    for (const f of sourceFiles(join(APP, "app"))) {
      expect(proibido.test(readFileSync(f, "utf8")), `${f} sugere recuperação`).toBe(false);
    }
  });

  it("nenhuma rota devolve campo de senha no corpo da resposta", () => {
    for (const f of sourceFiles(join(APP, "app/api"))) {
      const src = readFileSync(f, "utf8");
      const respostas = [...src.matchAll(/NextResponse\.json\(([\s\S]{0,300}?)\}/g)];
      for (const [, corpo] of respostas) {
        expect(/password/i.test(corpo!), `${f} devolve campo de senha`).toBe(false);
      }
    }
  });
});
