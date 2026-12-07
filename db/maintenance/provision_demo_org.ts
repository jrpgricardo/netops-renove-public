/**
 * Provisionamento interativo do primeiro tenant (FR-001).
 *
 * O segredo de acesso NÃO pode aparecer em: variável de ambiente, argv,
 * heredoc, log, arquivo versionado, cookie ou stdout. Lê só de /dev/tty,
 * gera Argon2id em memória (`hashPassword`) e manda o hash ao psql por
 * stdin — socket local do container `postgres`, papel `netops_admin`.
 *
 * A trilha grava `org.update` / `provisionamento` com o slug, sem senha
 * nem hash (`administer_organization.sql`).
 *
 * Uso: ./db/maintenance/provision_demo_org.sh
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../../apps/web/lib/auth/authenticate.ts";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const LOGIN_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const NOME_MAX = 120;
const SECRET_MAX = 1024;

const DEFAULTS = {
  nome: "Renove Tecnologia",
  slug: "renove",
  retencao: "90",
  frescor: "24",
  ambiente: "producao",
  login: "admin@renove.test",
} as const;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COMPOSE_DIR = path.join(REPO, "deploy/compose");
const COMPOSE_FILE = path.join(COMPOSE_DIR, "docker-compose.yml");
const SQL_FILE = path.join(REPO, "db/maintenance/administer_organization.sql");

const ALLOWED_ENV = [
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "USER",
  "LOGNAME",
  "TERM",
  "DOCKER_HOST",
  "XDG_RUNTIME_DIR",
] as const;

type Campos = {
  nome: string;
  slug: string;
  retencao: number;
  frescor: number;
  ambiente: string;
  login: string;
};

class CampoInvalido extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CampoInvalido";
  }
}

export function validarCampos(raw: {
  nome: string;
  slug: string;
  retencao: string;
  frescor: string;
  ambiente: string;
  login: string;
}): Campos {
  const nome = raw.nome.trim();
  if (nome.length < 1 || nome.length > NOME_MAX) {
    throw new CampoInvalido(`nome deve ter entre 1 e ${NOME_MAX} caracteres`);
  }
  const slug = raw.slug.trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new CampoInvalido("slug inválido (3–40, [a-z0-9-], começa e termina alfanumérico)");
  }
  const ambiente = raw.ambiente.trim().toLowerCase();
  if (!SLUG_RE.test(ambiente)) {
    throw new CampoInvalido("ambiente inválido (mesma regra de slug)");
  }
  const login = raw.login.trim().toLowerCase();
  if (login.length < 3 || login.length > 120 || !LOGIN_RE.test(login)) {
    throw new CampoInvalido("login inválido (minúsculas, forma local@dominio)");
  }
  const retencao = Number.parseInt(raw.retencao, 10);
  const frescor = Number.parseInt(raw.frescor, 10);
  if (!Number.isInteger(retencao) || retencao <= 0 || String(retencao) !== raw.retencao.trim()) {
    throw new CampoInvalido("retenção deve ser inteiro positivo (dias)");
  }
  if (!Number.isInteger(frescor) || frescor <= 0 || String(frescor) !== raw.frescor.trim()) {
    throw new CampoInvalido("frescor deve ser inteiro positivo (horas)");
  }
  return { nome, slug, retencao, frescor, ambiente, login };
}

function wipe(buf: Buffer | undefined): void {
  buf?.fill(0);
}

function sanitizeOutput(text: string): string {
  return text
    .replace(/\$argon2id\$[^\s]+/g, "[redacted]")
    .replace(/\b[0-9a-f]{64,}\b/gi, "[redacted]");
}

function dockerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ALLOWED_ENV) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

function openTty(): number {
  try {
    return fs.openSync("/dev/tty", "r+");
  } catch {
    throw new Error("este script exige um TTY (/dev/tty); recusado stdin piped");
  }
}

function restoreEcho(fd: number): void {
  spawnSync("stty", ["echo", "icanon"], { stdio: [fd, fd, fd] });
}

function writeTty(fd: number, text: string): void {
  fs.writeSync(fd, text);
}

function readLine(fd: number, max: number): Buffer {
  const tmp = Buffer.alloc(1);
  const acc = Buffer.alloc(max);
  let n = 0;
  try {
    while (n < max) {
      const got = fs.readSync(fd, tmp, 0, 1, null);
      if (got === 0) break;
      const b = tmp[0]!;
      if (b === 10 || b === 13) break;
      acc[n++] = b;
    }
    return Buffer.from(acc.subarray(0, n));
  } finally {
    acc.fill(0);
    tmp.fill(0);
  }
}

function promptLine(fd: number, label: string, fallback: string): string {
  writeTty(fd, `${label} [${fallback}]: `);
  const buf = readLine(fd, NOME_MAX);
  try {
    const typed = buf.toString("utf8").trim();
    return typed.length === 0 ? fallback : typed;
  } finally {
    wipe(buf);
  }
}

function promptSecret(fd: number, label: string): Buffer {
  writeTty(fd, label);
  spawnSync("stty", ["-echo", "icanon"], { stdio: [fd, fd, fd] });
  try {
    const buf = readLine(fd, SECRET_MAX);
    writeTty(fd, "\n");
    return buf;
  } finally {
    restoreEcho(fd);
  }
}

function secretsMatch(a: Buffer, b: Buffer): boolean {
  const n = Math.max(a.length, b.length, 1);
  const aa = Buffer.alloc(n);
  const bb = Buffer.alloc(n);
  a.copy(aa);
  b.copy(bb);
  const same = timingSafeEqual(aa, bb) && a.length === b.length;
  aa.fill(0);
  bb.fill(0);
  return same;
}

function confirmCreate(fd: number, campos: Campos): boolean {
  writeTty(
    fd,
    [
      "",
      "Confira os campos públicos (o segredo não é exibido):",
      `  organização : ${campos.nome}`,
      `  slug        : ${campos.slug}`,
      `  retenção    : ${campos.retencao} dias`,
      `  frescor     : ${campos.frescor} h`,
      `  ambiente    : ${campos.ambiente} (kind=producao)`,
      `  login       : ${campos.login}`,
      `  perfil      : admin_plataforma`,
      `  papel banco : netops_admin via socket do container postgres`,
      "",
      "Digite CRIAR para confirmar: ",
    ].join("\n"),
  );
  const buf = readLine(fd, 32);
  try {
    return buf.toString("utf8").trim() === "CRIAR";
  } finally {
    wipe(buf);
  }
}

function hexOfUtf8(text: string): Buffer {
  return Buffer.from(Buffer.from(text, "utf8").toString("hex"), "ascii");
}

function writeAll(stream: NodeJS.WritableStream, data: Buffer | string): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.write(data, (err) => (err ? reject(err) : resolve()));
  });
}

async function runPsql(campos: Campos, hashHex: Buffer): Promise<number> {
  const sql = fs.readFileSync(SQL_FILE);
  const child: ChildProcessWithoutNullStreams = spawn(
    "docker",
    [
      "compose",
      "-f",
      COMPOSE_FILE,
      "exec",
      "-T",
      "-i",
      "postgres",
      "psql",
      "-U",
      "netops_admin",
      "-d",
      "netops",
      "-v",
      "ON_ERROR_STOP=on",
      "-v",
      "acao=criar",
      "-v",
      `nome=${campos.nome}`,
      "-v",
      `slug=${campos.slug}`,
      "-v",
      `retencao=${campos.retencao}`,
      "-v",
      `frescor=${campos.frescor}`,
      "-v",
      `ambiente=${campos.ambiente}`,
      "-v",
      `admin_login=${campos.login}`,
      "-v",
      "org_id=",
    ],
    { cwd: COMPOSE_DIR, env: dockerEnv(), stdio: ["pipe", "pipe", "pipe"] },
  );

  const chunks: Buffer[] = [];
  child.stdout.on("data", (data: Buffer) => chunks.push(data));
  child.stderr.on("data", (data: Buffer) => chunks.push(data));

  const closed = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      const raw = Buffer.concat(chunks).toString("utf8");
      chunks.forEach((c) => c.fill(0));
      const visible = sanitizeOutput(raw);
      if (visible.trim()) process.stderr.write(visible.endsWith("\n") ? visible : `${visible}\n`);
      resolve(code ?? 1);
    });
  });

  try {
    await writeAll(child.stdin, "SELECT convert_from(decode('");
    await writeAll(child.stdin, hashHex);
    await writeAll(child.stdin, "','hex'), 'UTF8') AS admin_hash\n\\gset\n");
  } finally {
    hashHex.fill(0);
  }
  await writeAll(child.stdin, sql);
  child.stdin.end();
  return closed;
}

async function main(): Promise<void> {
  if (process.argv.length > 2) {
    process.stderr.write("uso: sem argumentos — o segredo só entra pelo TTY\n");
    process.exitCode = 2;
    return;
  }
  if (!fs.existsSync(COMPOSE_FILE) || !fs.existsSync(SQL_FILE)) {
    process.stderr.write("repositório incompleto: compose ou SQL de manutenção ausente\n");
    process.exitCode = 2;
    return;
  }

  const tty = openTty();
  const restore = () => {
    try {
      restoreEcho(tty);
    } catch {
      /* ignore */
    }
  };
  process.on("SIGINT", () => {
    restore();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    restore();
    process.exit(143);
  });

  let secret: Buffer | undefined;
  let again: Buffer | undefined;
  let hashHex: Buffer | undefined;

  try {
    const campos = validarCampos({
      nome: promptLine(tty, "nome", DEFAULTS.nome),
      slug: promptLine(tty, "slug", DEFAULTS.slug),
      retencao: promptLine(tty, "retenção (dias)", DEFAULTS.retencao),
      frescor: promptLine(tty, "frescor (horas)", DEFAULTS.frescor),
      ambiente: promptLine(tty, "ambiente", DEFAULTS.ambiente),
      login: promptLine(tty, "login", DEFAULTS.login),
    });

    secret = promptSecret(tty, `segredo de acesso (mín. ${MIN_PASSWORD_LENGTH}, sem eco): `);
    again = promptSecret(tty, "repita o segredo: ");
    if (!secretsMatch(secret, again)) {
      process.stderr.write("segredos não coincidem\n");
      process.exitCode = 1;
      return;
    }
    wipe(again);
    again = undefined;

    if (secret.length < MIN_PASSWORD_LENGTH) {
      process.stderr.write(`o segredo precisa de ao menos ${MIN_PASSWORD_LENGTH} caracteres\n`);
      process.exitCode = 1;
      return;
    }

    if (!confirmCreate(tty, campos)) {
      process.stderr.write("cancelado\n");
      process.exitCode = 1;
      return;
    }

    let hashText = await hashPassword(secret.toString("utf8"));
    wipe(secret);
    secret = undefined;
    hashHex = hexOfUtf8(hashText);
    hashText = "";

    const code = await runPsql(campos, hashHex);
    hashHex = undefined;
    if (code !== 0) {
      process.stderr.write("provisionamento recusado pelo banco (saída sanitizada)\n");
      process.exitCode = code;
      return;
    }
    writeTty(
      tty,
      `criado. identificador: ${campos.login}\n` +
        "URL local: http://127.0.0.1:3000/login  e  http://127.0.0.1:3000/saude\n",
    );
  } finally {
    wipe(secret);
    wipe(again);
    wipe(hashHex);
    restore();
    fs.closeSync(tty);
  }
}

main().catch((err: unknown) => {
  const text = err instanceof Error ? err.message : "falha no provisionador";
  process.stderr.write(`${sanitizeOutput(text)}\n`);
  process.exitCode = 1;
});
