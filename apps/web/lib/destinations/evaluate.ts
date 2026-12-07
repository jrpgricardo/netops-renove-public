/**
 * T418 · Avaliação determinística de destinos autorizados (FR-025–FR-026, ADR-0020).
 */

export type EntradaDestino = {
  id: string;
  kind: "host" | "prefix" | "domain";
  value: string;
  priority: number;
};

export type ResultadoAvaliacao =
  | {
      covered: true;
      matchedEntry: string;
      resolvedAddresses: string[];
      policyConflict: false;
    }
  | {
      covered: false;
      matchedEntry: null;
      resolvedAddresses: string[];
      policyConflict: false;
    }
  | {
      covered: false;
      matchedEntry: null;
      resolvedAddresses: string[];
      policyConflict: true;
    }
  | {
      covered: "indeterminate";
      matchedEntry: null;
      resolvedAddresses: [];
      policyConflict: false;
    };

function ipv4ParaInt(ip: string): number | null {
  const partes = ip.split(".");
  if (partes.length !== 4) return null;
  let n = 0;
  for (const p of partes) {
    const v = Number(p);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = (n << 8) + v;
  }
  return n >>> 0;
}

function casaPrefixo(ip: string, cidr: string): boolean {
  const [rede, bitsStr] = cidr.split("/");
  if (!rede || !bitsStr) return false;
  const bits = Number(bitsStr);
  const ipN = ipv4ParaInt(ip);
  const redeN = ipv4ParaInt(rede);
  if (ipN === null || redeN === null || !Number.isInteger(bits) || bits < 0 || bits > 32) {
    return false;
  }
  const mascara = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipN & mascara) === (redeN & mascara);
}

function especificidade(entrada: EntradaDestino): number {
  if (entrada.kind === "host") return 128;
  if (entrada.kind === "prefix") {
    const bits = Number(entrada.value.split("/")[1] ?? 0);
    return Number.isInteger(bits) ? bits : 0;
  }
  // domínio: exato > curinga
  return entrada.value.startsWith("*.") ? 1 : 64;
}

function casaDominio(host: string, padrao: string): boolean {
  const h = host.toLowerCase();
  const p = padrao.toLowerCase();
  if (p.startsWith("*.")) {
    const sufixo = p.slice(1);
    return h.endsWith(sufixo) || h === p.slice(2);
  }
  return h === p;
}

function casaHost(host: string, valor: string): boolean {
  return host.toLowerCase() === valor.toLowerCase();
}

function entradasQueCasam(
  entradas: EntradaDestino[],
  host: string,
  ips: string[],
): EntradaDestino[] {
  const casadas: EntradaDestino[] = [];
  for (const e of entradas) {
    if (e.kind === "host" && casaHost(host, e.value)) casadas.push(e);
    else if (e.kind === "prefix" && ips.some((ip) => casaPrefixo(ip, e.value))) casadas.push(e);
    else if (e.kind === "domain" && casaDominio(host, e.value)) casadas.push(e);
  }
  return casadas;
}

/**
 * Avalia cobertura. `resolvedAddresses` vazio com kind domain → indeterminate se resolver falhou.
 */
export function avaliarDestino(
  entradas: EntradaDestino[],
  host: string,
  opcoes: { resolvedAddresses?: string[]; resolutionFailed?: boolean } = {},
): ResultadoAvaliacao {
  if (entradas.length === 0) {
    return {
      covered: false,
      matchedEntry: null,
      resolvedAddresses: opcoes.resolvedAddresses ?? [],
      policyConflict: false,
    };
  }

  if (opcoes.resolutionFailed) {
    return { covered: "indeterminate", matchedEntry: null, resolvedAddresses: [], policyConflict: false };
  }

  const ips = opcoes.resolvedAddresses ?? [];
  const casadas = entradasQueCasam(entradas, host, ips.length > 0 ? ips : [host]);

  if (casadas.length === 0) {
    // Nome de domínio: se há entradas domain mas IPs resolvidos estão fora
    if (ips.length > 0) {
      const alguma = ips.some((ip) => entradasQueCasam(entradas, host, [ip]).length > 0);
      if (!alguma) {
        return {
          covered: false,
          matchedEntry: null,
          resolvedAddresses: ips,
          policyConflict: false,
        };
      }
    }
    return {
      covered: false,
      matchedEntry: null,
      resolvedAddresses: ips,
      policyConflict: false,
    };
  }

  const maxSpec = Math.max(...casadas.map(especificidade));
  const melhores = casadas.filter((e) => especificidade(e) === maxSpec);
  if (melhores.length > 1) {
    return {
      covered: false,
      matchedEntry: null,
      resolvedAddresses: ips,
      policyConflict: true,
    };
  }

  const vencedora = melhores[0]!;
  return {
    covered: true,
    matchedEntry: vencedora.id,
    resolvedAddresses: ips.length > 0 ? ips : [host],
    policyConflict: false,
  };
}
