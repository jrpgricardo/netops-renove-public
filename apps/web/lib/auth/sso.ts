export type ProvedorSso = "google" | "microsoft";

/**
 * SSO só existe quando o par id+segredo está no ambiente do processo.
 * Os valores não saem daqui: a UI recebe só o booleano.
 */
export function ssoLigado(
  env: Partial<Record<string, string | undefined>>,
): { google: boolean; microsoft: boolean } {
  const preenchido = (id: string | undefined, segredo: string | undefined) =>
    Boolean(id?.trim()) && Boolean(segredo?.trim());
  return {
    google: preenchido(env.NETOPS_SSO_GOOGLE_CLIENT_ID, env.NETOPS_SSO_GOOGLE_CLIENT_SECRET),
    microsoft: preenchido(
      env.NETOPS_SSO_MICROSOFT_CLIENT_ID,
      env.NETOPS_SSO_MICROSOFT_CLIENT_SECRET,
    ),
  };
}
