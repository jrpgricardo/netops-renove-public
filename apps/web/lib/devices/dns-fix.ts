import { resolve4 } from "node:dns/promises";
import { isIP } from "node:net";

/** FR-018 · Resolve DNS uma vez e fixa conjunto de IPs para camada 3. */
export async function resolverEnderecosFixos(
  host: string,
): Promise<{ addresses: string[]; failed: boolean }> {
  if (isIP(host)) return { addresses: [host], failed: false };
  try {
    const ips = await resolve4(host, { ttl: false });
    const enderecos = ips.map(String);
    if (enderecos.length === 0) return { addresses: [], failed: true };
    return { addresses: enderecos, failed: false };
  } catch {
    return { addresses: [], failed: true };
  }
}
