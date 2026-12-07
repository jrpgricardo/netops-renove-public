import type postgres from "postgres";

export type AuthMethodCatalogo = "ssh_password" | "ssh_key" | "api_token" | "https_basic";

export type PlataformaCatalogo = {
  id: string;
  defaultPort: number;
  implementationPhase: string;
  authMethods: AuthMethodCatalogo[];
};

export type FabricanteCatalogo = {
  id: string;
  name: string;
  platforms: PlataformaCatalogo[];
};

type Db = postgres.Sql | postgres.TransactionSql;

const METODOS = new Set<string>(["ssh_password", "ssh_key", "api_token", "https_basic"]);

export function normalizarAuthMethods(raw: string[] | null | undefined): AuthMethodCatalogo[] {
  if (!raw?.length) return [];
  return raw.filter((m): m is AuthMethodCatalogo => METODOS.has(m));
}

export function plataformaAceitaMetodo(
  authMethods: readonly string[],
  metodo: string,
): boolean {
  return authMethods.includes(metodo);
}

/** Catálogo global vendor/platform (FR-002) — leitura somente. */
export async function listarCatalogo(tx: Db): Promise<FabricanteCatalogo[]> {
  const linhas = await tx<
    {
      vendor_id: string;
      vendor_name: string;
      platform_id: string;
      default_port: number;
      phase: string;
      auth_methods: string[];
    }[]
  >`
    select v.id as vendor_id, v.name as vendor_name, p.id as platform_id,
           p.default_port, p.implementation_phase as phase, p.auth_methods
      from vendor v
      join platform p on p.vendor_id = v.id
     order by v.name, p.id`;

  const map = new Map<string, FabricanteCatalogo>();
  for (const l of linhas) {
    let f = map.get(l.vendor_id);
    if (!f) {
      f = { id: l.vendor_id, name: l.vendor_name, platforms: [] };
      map.set(l.vendor_id, f);
    }
    f.platforms.push({
      id: l.platform_id,
      defaultPort: l.default_port,
      implementationPhase: l.phase,
      authMethods: normalizarAuthMethods(l.auth_methods),
    });
  }
  return [...map.values()];
}
