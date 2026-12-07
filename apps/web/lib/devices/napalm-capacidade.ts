/**
 * Disponibilidade de getters NAPALM por plataforma (PRD §4).
 * Catálogo do produto — não consulta o equipamento.
 */

export type GetterNapalm =
  | "get_facts"
  | "get_interfaces"
  | "get_route_to"
  | "get_bgp_neighbors";

export type CapacidadeGetter = {
  getter: GetterNapalm;
  disponivel: boolean;
  driver: string | null;
  exigePrefixoIpv4: boolean;
  nota: string | null;
};

export type CapacidadePlataforma = {
  platformId: string;
  napalmDriver: string | null;
  suportada: boolean;
  getters: CapacidadeGetter[];
};

/** Mapa plataforma NetOps → driver NAPALM oficial (ou community ros). */
export const DRIVER_POR_PLATAFORMA: Readonly<Record<string, string>> = {
  "ios-xe": "ios",
  eos: "eos",
  junos: "junos",
  fortios: "fortios",
  /** napalm-ros / community; sem driver → capacidade marcada com nota. */
  routeros: "ros",
};

function gettersPara(driver: string): CapacidadeGetter[] {
  return [
    {
      getter: "get_facts",
      disponivel: true,
      driver,
      exigePrefixoIpv4: false,
      nota: null,
    },
    {
      getter: "get_interfaces",
      disponivel: true,
      driver,
      exigePrefixoIpv4: false,
      nota: null,
    },
    {
      getter: "get_route_to",
      disponivel: true,
      driver,
      exigePrefixoIpv4: true,
      nota: "Prefixo IPv4 canônico obrigatório; longer não é pedido.",
    },
    {
      getter: "get_bgp_neighbors",
      disponivel: driver !== "ros",
      driver: driver !== "ros" ? driver : null,
      exigePrefixoIpv4: false,
      nota:
        driver === "ros"
          ? "BGP neighbors não homologado no driver ros nesta versão."
          : "Pares BGP. LLDP não é oferecido como vizinho de roteamento.",
    },
  ];
}

const VAZIO: CapacidadeGetter[] = [
  { getter: "get_facts", disponivel: false, driver: null, exigePrefixoIpv4: false, nota: null },
  { getter: "get_interfaces", disponivel: false, driver: null, exigePrefixoIpv4: false, nota: null },
  { getter: "get_route_to", disponivel: false, driver: null, exigePrefixoIpv4: false, nota: null },
  { getter: "get_bgp_neighbors", disponivel: false, driver: null, exigePrefixoIpv4: false, nota: null },
];

export function capacidadePorPlataforma(platformId: string): CapacidadePlataforma {
  const napalmDriver = DRIVER_POR_PLATAFORMA[platformId] ?? null;
  if (!napalmDriver) {
    return {
      platformId,
      napalmDriver: null,
      suportada: false,
      getters: VAZIO,
    };
  }
  return {
    platformId,
    napalmDriver,
    suportada: true,
    getters: gettersPara(napalmDriver),
  };
}
