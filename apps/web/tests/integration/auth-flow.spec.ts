import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { authenticate } from "../../lib/auth/authenticate.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T030 no banco: mensagem idêntica para identificador inexistente e segredo
 * incorreto (SR-010), e bloqueio progressivo gravado.
 */
describe("autenticação contra o banco", () => {
  let h: Harness;
  let org: string, env: string;

  const tx = <T>(fn: (t: import("postgres").TransactionSql) => Promise<T>) =>
    h.app.begin(fn);

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org','org') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;
    void env; // a autenticação não consulta escopo
    void org;
    await tx(async (t) =>
      t`insert into app_user (login, password_hash)
        values ('ana', ${await hashPassword("12-caracteres-ok")})`,
    );
  }, 180_000);

  afterAll(async () => h?.stop());

  it("acerto autentica", async () => {
    await expect(tx((t) => authenticate(t, "ana", "12-caracteres-ok"))).resolves.toMatchObject({
      ok: true,
    });
  });

  it("identificador inexistente e segredo incorreto produzem o MESMO desfecho", async () => {
    const inexistente = await tx((t) => authenticate(t, "ninguem", "12-caracteres-ok"));
    const segredoErrado = await tx((t) => authenticate(t, "ana", "errada-senha-123"));

    // O desfecho OBSERVÁVEL — o que a rota converte em resposta — é idêntico.
    const observavel = (r: unknown) => {
      const copia = { ...(r as Record<string, unknown>) };
      delete copia.auditSubject;
      return copia;
    };
    expect(observavel(inexistente)).toEqual(observavel(segredoErrado));
    expect((segredoErrado as { reason?: string }).reason).toBe("credenciais_invalidas");

    // A ÚNICA diferença é `auditSubject`, que existe para dar ator à trilha
    // (FR-012) e nunca sai em resposta. A indistinguibilidade externa é
    // verificada de ponta a ponta em `auth-routes.spec.ts`; aqui fica
    // registrado que a diferença é exatamente esta, e só esta.
    const chaves = (r: unknown) => Object.keys(r as object).sort();
    expect(chaves(inexistente)).toEqual(["auditSubject", "ok", "reason"]);
    expect(chaves(segredoErrado)).toEqual(["auditSubject", "ok", "reason"]);
    expect((inexistente as { auditSubject?: string }).auditSubject).toBeUndefined();
    expect((segredoErrado as { auditSubject?: string }).auditSubject).toBeTruthy();
  });

  it("desativado é indistinguível de credencial errada", async () => {
    await h.admin`update app_user set status='desativado' where login='ana'`;
    const desativado = await tx((t) => authenticate(t, "ana", "12-caracteres-ok"));
    expect(desativado).toMatchObject({ ok: false, reason: "credenciais_invalidas" });
    await h.admin`update app_user set status='ativo' where login='ana'`;
  });

  it("bloqueia na 5ª falha e informa apenas quando repetir", async () => {
    for (let i = 0; i < 4; i++) {
      await tx((t) => authenticate(t, "ana", `errada-${i}-senha`));
      // limpa para não acumular: o teste do backoff puro é unitário (T030)
      await h.admin`update app_user set failed_attempts=${i + 1} where login='ana'`;
    }
    // 5ª falha → bloqueio de 1 minuto.
    await h.admin`update app_user set failed_attempts=4 where login='ana'`;
    const quinto = await tx((t) => authenticate(t, "ana", "errada-5-senha"));
    expect(quinto).toMatchObject({ ok: false, reason: "credenciais_invalidas" });

    const [u] = await h.admin<{ locked_until: Date | null; failed_attempts: number }[]>`
      select locked_until, failed_attempts from app_user where login='ana'`;
    expect(u?.failed_attempts).toBe(5);
    expect(u?.locked_until).not.toBeNull();

    // Agora qualquer tentativa — mesmo com segredo certo — recebe bloqueio com prazo.
    const rejeicao = await tx((t) => authenticate(t, "ana", "12-caracteres-ok"));
    expect(rejeicao).toMatchObject({ ok: false, reason: "bloqueio_temporario" });
    if (!rejeicao.ok && rejeicao.reason === "bloqueio_temporario") {
      expect(rejeicao.retryAfterMinutes).toBeGreaterThan(0);
      expect(rejeicao.retryAfterMinutes).toBeLessThanOrEqual(1);
    }
  });
});
