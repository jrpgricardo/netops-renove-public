#!/usr/bin/env node
/**
 * Emite claim Opção A (awx_callback) via Transit no OpenBao.
 * Uso (rede data do compose isolado):
 *   BAO_ADDR=http://openbao:8200 BAO_TOKEN=... AWX_CALLBACK_CLAIM_AUDIENCE=... \
 *   EXECUTION_ID=... ORG_ID=... ENV_ID=... node awx-w3-emit-callback-claim.mjs
 */
import { randomUUID } from "node:crypto";

const bao = process.env.BAO_ADDR;
const token = process.env.BAO_TOKEN;
const key = process.env.BAO_CLAIM_KEY || "netops-claim";
const aud = process.env.AWX_CALLBACK_CLAIM_AUDIENCE;
const execId = process.env.EXECUTION_ID;
const org = process.env.ORG_ID;
const env = process.env.ENV_ID;
const sub = process.env.AWX_LAB_SERVICE_NAME || "awx-lab";

for (const [k, v] of Object.entries({ bao, token, aud, execId, org, env })) {
  if (!v) {
    console.error(`faltando env ${k}`);
    process.exit(2);
  }
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const iat = Math.floor(Date.now() / 1000);
const corpo = b64url(
  JSON.stringify({
    iss: "netops-web",
    aud,
    sub,
    actions: ["awx.callback"],
    purpose: "awx_callback",
    execution_id: execId,
    scope: { org_id: org, environment_id: env },
    correlation_id: "corr-w3-live",
    jti: randomUUID(),
    iat,
    nbf: iat - 60,
    exp: iat + 2100,
  }),
);

async function assinar(headerKidVersao) {
  const header = b64url(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: `netops-claim:v${headerKidVersao}` }));
  const assinado = `${header}.${corpo}`;
  const r = await fetch(`${bao}/v1/transit/sign/${key}`, {
    method: "POST",
    headers: { "X-Vault-Token": token, "content-type": "application/json" },
    body: JSON.stringify({
      input: Buffer.from(assinado, "utf8").toString("base64"),
      signature_algorithm: "ed25519",
      prehashed: false,
    }),
  });
  if (!r.ok) throw new Error(`transit sign ${r.status}: ${await r.text()}`);
  const j = await r.json();
  const m = /^vault:v(\d+):(.+)$/.exec(j.data.signature);
  if (!m) throw new Error("formato vault inesperado");
  return { versao: Number(m[1]), bytes: Buffer.from(m[2], "base64"), assinado };
}

const meta = await fetch(`${bao}/v1/transit/keys/${key}`, {
  headers: { "X-Vault-Token": token },
});
if (!meta.ok) throw new Error(`transit keys ${meta.status}`);
const keys = (await meta.json()).data.keys;
const latest = Math.max(...Object.keys(keys).map(Number));
let { versao, bytes, assinado } = await assinar(latest);
if (versao !== latest) {
  ({ versao, bytes, assinado } = await assinar(versao));
}
process.stdout.write(`${assinado}.${b64url(bytes)}`);
