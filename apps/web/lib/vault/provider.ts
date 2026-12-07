import { vaultFromEnv, type Vault } from "./client.js";

/**
 * Ponto único de obtenção do cofre pelas rotas.
 *
 * Por que um provedor em vez de injetar por parâmetro: o Next valida a
 * assinatura dos route handlers e recusa argumentos além dos que ele mesmo
 * passa. Um terceiro parâmetro `deps` compilava em `tsc` e quebrava em
 * `next build` — o tipo de divergência que só aparece na hora de empacotar.
 *
 * A substituição existe SÓ para teste, e é explícita no nome. A rota nunca
 * decide qual cofre usar; ela pergunta.
 */
let override: Vault | null = null;

export function getVault(): Vault {
  return override ?? vaultFromEnv();
}

/** Apenas para teste: instala um duplo ou um cliente apontando ao contêiner. */
export function setVaultForTests(v: Vault | null): void {
  override = v;
}
