/**
 * T059 · Catálogo de tipos de autenticação (FR-026) + B-034 `https_basic`.
 *
 * Os identificadores repetem o CHECK de `credential.auth_method` na migração.
 * A duplicação é deliberada: o banco é a garantia, este catálogo é a mensagem
 * útil ao operador antes de a garantia precisar agir.
 *
 * `https_basic` grava **username + password** no cofre (dois campos). Os demais
 * métodos continuam com um único campo (`secretField`).
 */
export const AUTH_METHODS = ["ssh_password", "ssh_key", "api_token", "https_basic"] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

export type MethodSpec = {
  /** Rótulo textual — Princípio VII: nunca só um ícone ou uma cor. */
  label: string;
  description: string;
  /**
   * Campo principal no cofre. Para `https_basic`, o cofre também recebe
   * `username` (ver `isMultiFieldMethod` / `assertSecretShape`).
   */
  secretField: string;
  minLength: number;
};

export const METHODS: Readonly<Record<AuthMethod, MethodSpec>> = {
  ssh_password: {
    label: "Usuário e segredo por linha de comando remota",
    description: "Autenticação por senha em sessão SSH.",
    secretField: "password",
    minLength: 8,
  },
  ssh_key: {
    label: "Chave privada por linha de comando remota",
    description: "Chave privada usada em sessão SSH. A frase-senha, se houver, faz parte do segredo.",
    secretField: "private_key",
    minLength: 200,
  },
  api_token: {
    label: "Token de acesso por interface de programação sobre canal cifrado",
    description: "Token para API do fabricante, sempre sobre TLS. Não usar em RouterOS REST.",
    secretField: "token",
    minLength: 16,
  },
  https_basic: {
    label: "Usuário e senha por HTTPS (Basic Auth) — RouterOS REST",
    description:
      "HTTP Basic Auth sobre HTTPS, como na documentação oficial MikroTik REST. Usuário e senha de console.",
    secretField: "password",
    minLength: 8,
  },
};

export type HttpsBasicSecret = { username: string; password: string };
export type SecretPayload = string | HttpsBasicSecret;

export function isAuthMethod(v: unknown): v is AuthMethod {
  return typeof v === "string" && (AUTH_METHODS as readonly string[]).includes(v);
}

export function isHttpsBasicSecret(v: unknown): v is HttpsBasicSecret {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.username === "string" && typeof o.password === "string";
}

export function isMultiFieldMethod(method: AuthMethod): boolean {
  return method === "https_basic";
}

/** Monta o objeto gravado no cofre — nunca inclui campos além do contrato do método. */
export function vaultDataForMethod(method: AuthMethod, secret: SecretPayload): Record<string, string> {
  if (method === "https_basic") {
    if (!isHttpsBasicSecret(secret)) {
      throw new InvalidSecretError(method);
    }
    return { username: secret.username, password: secret.password };
  }
  if (typeof secret !== "string") throw new InvalidSecretError(method);
  return { [METHODS[method].secretField]: secret };
}

export class InvalidSecretError extends Error {
  constructor(public readonly method: AuthMethod) {
    super(`segredo inválido para o tipo ${method}`);
    this.name = "InvalidSecretError";
  }
}

/**
 * Valida a FORMA do segredo, nunca o conteúdo, e não o devolve nem o registra.
 */
export function assertSecretShape(method: AuthMethod, secret: SecretPayload): void {
  const spec = METHODS[method];
  if (method === "https_basic") {
    if (!isHttpsBasicSecret(secret)) throw new InvalidSecretError(method);
    if (secret.username.trim().length < 1 || secret.username.length > 128) {
      throw new InvalidSecretError(method);
    }
    if (secret.password.length < spec.minLength) throw new InvalidSecretError(method);
    return;
  }
  if (typeof secret !== "string") throw new InvalidSecretError(method);
  if (secret.length < spec.minLength) throw new InvalidSecretError(method);
  if (method === "ssh_key" && !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(secret)) {
    throw new InvalidSecretError(method);
  }
}
