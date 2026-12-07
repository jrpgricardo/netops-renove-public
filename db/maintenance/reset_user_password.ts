/**
 * Redefinição interativa de senha de app_user existente (manutenção .82).
 *
 * O novo segredo NÃO pode aparecer em: variável de ambiente, argv, heredoc,
 * log, arquivo versionado, cookie, stdout ou chat. Lê só de /dev/tty (duas
 * vezes, sem eco), gera Argon2id em memória (`hashPassword`) e envia só o
 * hash ao psql por stdin — socket local do container `postgres`, papel
 * `netops_admin`.
 *
 * Não lê o hash antigo. Não recria volume, org, ambiente ou usuário.
 * Atualiza password_hash, zera failed_attempts, limpa locked_until e revoga
 * sessões do alvo (`reset_user_password.sql`).
 *
 * Uso: ./db/maintenance/reset_user_password.sh
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../../apps/web/lib/auth/authenticate.ts";

/** Alvo fixo desta autorização (lab-a). Não aceita override por argv/env. */
const TARGET_LOGIN = "admin@renove.test";
const SECRET_MAX = 1024;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COMPOSE_DIR = path.join(REPO, "deploy/compose");
const COMPOSE_FILE = path.join(COMPOSE_DIR, "docker-compose.yml");
const SQL_FILE = path.join(REPO, "db/maintenance/reset_user_password.sql");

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

function wipe(buf: Buffer | undefined): void {
  buf?.fill(0);
}

function sanitizeOutput(text: string): string {
  return text
    .replace(/\$argon2id\$[^\s]+/g, "[redacted]")
    .replace(/\b[0-9a-f]{64,}\b/gi, "[redacted]");
}

function dockerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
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

function confirmReset(fd: number): boolean {
  writeTty(
    fd,
    [
      "",
      "Redefinição administrativa de senha (manutenção):",
      `  login alvo  : ${TARGET_LOGIN}`,
      "  efeitos     : novo hash Argon2id; zera falhas; remove bloqueio; revoga sessões",
      "  papel banco : netops_admin via socket do container postgres",
      "  fora        : sem recreate de volume/org/ambiente/usuário; sem OpenBao/firewall",
      "",
      "Digite REDEFINIR para confirmar: ",
    ].join("\n"),
  );
  const buf = readLine(fd, 32);
  try {
    return buf.toString("utf8").trim() === "REDEFINIR";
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

async function runPsql(login: string, hashHex: Buffer): Promise<number> {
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
      `admin_login=${login}`,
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
    process.stderr.write("uso: sem argumentos — o novo segredo só entra pelo TTY\n");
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
    if (!confirmReset(tty)) {
      process.stderr.write("cancelado\n");
      process.exitCode = 1;
      return;
    }

    secret = promptSecret(tty, `novo segredo (mín. ${MIN_PASSWORD_LENGTH}, sem eco): `);
    again = promptSecret(tty, "repita o novo segredo: ");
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

    let hashText = await hashPassword(secret.toString("utf8"));
    wipe(secret);
    secret = undefined;
    hashHex = hexOfUtf8(hashText);
    hashText = "";

    const code = await runPsql(TARGET_LOGIN, hashHex);
    hashHex = undefined;
    if (code !== 0) {
      process.stderr.write("redefinição recusada pelo banco (saída sanitizada)\n");
      process.exitCode = code;
      return;
    }
    writeTty(
      tty,
      [
        "",
        "[OK] senha redefinida para o login alvo neste volume.",
        "Guarde o novo segredo no cofre operacional fora do repositório.",
        "Não cole o valor em chat, git, ticket ou evidência.",
        "",
      ].join("\n"),
    );
  } finally {
    wipe(secret);
    wipe(again);
    wipe(hashHex);
    restore();
    try {
      fs.closeSync(tty);
    } catch {
      /* ignore */
    }
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : "falha na redefinição";
  process.stderr.write(`${sanitizeOutput(String(msg))}\n`);
  process.exitCode = 1;
});
