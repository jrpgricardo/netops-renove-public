import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { classificarLote, respostaAceita } from "@/lib/audit/ingest-dedupe.js";

/**
 * T143 · Idempotência da ingestão (FR-021, ADR-0013).
 *
 * O reenvio é o caso NORMAL: o worker só remove da fila depois do 202, então
 * qualquer falha de rede entre a gravação e a resposta produz reenvio. Se ele
 * fosse tratado como erro, a fila travaria no primeiro soluço de rede.
 */
describe("ingestão: reenvio é reconhecido, não duplicado", () => {
  let h: Harness;
  let org: string;
  let env: string;

  const idBase = "01a04da9-0000-7000-8000-";
  const evento = (n: number, hash: string, versao = 1) => ({
    event_id: `${idBase}${String(n).padStart(12, "0")}`,
    payload_hash: hash,
    payload_schema_version: versao,
  });
  const h64 = (c: string) => c.repeat(64);

  const gravar = (e: { event_id: string; payload_hash: string; payload_schema_version: number }) =>
    h.admin`
      insert into audit_log
        (org_id, environment_id, action, outcome, correlation_id, retention_until,
         event_id, payload_hash, payload_schema_version)
      values
        (${org}, ${env}, 'worker.identity_rejected', 'negado', ${`c-${e.event_id}`}, 'infinity',
         ${e.event_id}, ${e.payload_hash}, ${String(e.payload_schema_version)})`;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org T143', ${`org-t143-${Date.now()}`})
      returning id`;
    org = o!.id;
    // Par completo (0016): a trilha não aceita meio escopo.
    const [amb] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod')
      returning id`;
    env = amb!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("lote inédito é inteiramente novo", async () => {
    const lote = [evento(1, h64("a")), evento(2, h64("b"))];
    const c = await h.admin.begin((tx) => classificarLote(tx, lote));
    expect(c.novos).toHaveLength(2);
    expect(c.duplicados).toHaveLength(0);
    expect(c.conflitos).toHaveLength(0);
  });

  it("reenvio idêntico é duplicata — e a resposta o reconhece", async () => {
    const e = evento(10, h64("c"));
    await gravar(e);
    const c = await h.admin.begin((tx) => classificarLote(tx, [e]));
    expect(c.duplicados).toHaveLength(1);
    expect(c.novos).toHaveLength(0);
    expect(respostaAceita(c)).toEqual({ accepted: 0, duplicates: 1 });
  });

  it("lote misto separa inéditos de reenviados", async () => {
    const antigo = evento(20, h64("d"));
    await gravar(antigo);
    const c = await h.admin.begin((tx) => classificarLote(tx, [antigo, evento(21, h64("e"))]));
    expect(c.novos.map((n) => n.event_id)).toEqual([evento(21, h64("e")).event_id]);
    expect(c.duplicados).toHaveLength(1);
  });

  it("mesmo id com hash diferente é CONFLITO, jamais duplicata", async () => {
    const gravado = evento(30, h64("1"));
    await gravar(gravado);
    const c = await h.admin.begin((tx) => classificarLote(tx, [evento(30, h64("2"))]));
    expect(c.duplicados).toHaveLength(0);
    expect(c.novos).toHaveLength(0);
    expect(c.conflitos).toEqual([
      { event_id: gravado.event_id, received_hash: h64("2"), stored_hash: h64("1") },
    ]);
  });

  it("versão canônica diferente NÃO é conflito — hashes de versões distintas não são comparáveis", async () => {
    const gravado = evento(40, h64("3"), 1);
    await gravar(gravado);
    const c = await h.admin.begin((tx) => classificarLote(tx, [evento(40, h64("4"), 2)]));
    expect(c.conflitos).toHaveLength(0);
    expect(c.duplicados).toHaveLength(1);
  });

  it("a segunda gravação do mesmo id é barrada pelo índice único", async () => {
    const e = evento(50, h64("5"));
    await gravar(e);
    await expect(gravar(e)).rejects.toThrow(/duplicate key|unique/i);
  });
});
