/**
 * Classificação e relevância sobre linhas já mascaradas do diff Oxidized (PRD §3).
 * Não recebe nem devolve configuração bruta.
 */

export type CategoriaMudanca =
  | "interface"
  | "roteamento"
  | "acl_firewall"
  | "vpn"
  | "identidade"
  | "sistema"
  | "desconhecida";

export type LinhaClassificada = {
  linha: string;
  categoria: CategoriaMudanca;
  sensivel: boolean;
  motivoSensivel: string | null;
};

export type ResumoClassificacao = {
  added: LinhaClassificada[];
  removed: LinhaClassificada[];
  categorias: CategoriaMudanca[];
  temSensivel: boolean;
};

const REGRAS: { categoria: CategoriaMudanca; padrao: RegExp }[] = [
  { categoria: "interface", padrao: /\b(interface|shutdown|no shutdown|description|mtu|speed|duplex)\b/i },
  { categoria: "roteamento", padrao: /\b(ip route|ipv6 route|router (ospf|bgp|eigrp|isis)|network\s+\d|redistribute|default-information)\b/i },
  { categoria: "acl_firewall", padrao: /\b(access-list|ip access-list|ipv6 access-list|permit |deny |firewall|policy-map|class-map)\b/i },
  { categoria: "vpn", padrao: /\b(crypto|isakmp|ipsec|tunnel-group|vpn|ikev[12])\b/i },
  { categoria: "identidade", padrao: /\b(username|aaa |tacacs|radius|enable secret|enable password|password |community |snmp-server)\b/i },
  { categoria: "sistema", padrao: /\b(hostname|ntp |clock |logging |banner |boot |version |service )\b/i },
];

const SENSIVEIS: { motivo: string; padrao: RegExp }[] = [
  { motivo: "rota_default", padrao: /\bip route\s+0\.0\.0\.0\s+0\.0\.0\.0\b|\bip route\s+0\.0\.0\.0\/0\b|\bdefault-information originate\b/i },
  { motivo: "politica_acesso", padrao: /\b(access-list|ip access-list|permit |deny )\b/i },
  { motivo: "vlan", padrao: /\b(vlan\s+\d|switchport access vlan|encapsulation dot1q)\b/i },
  { motivo: "bgp", padrao: /\b(router bgp|neighbor\s+\d|bgp )\b/i },
  { motivo: "credenciais", padrao: /\b(password|secret|community|username|enable secret|enable password)\b/i },
  { motivo: "ntp", padrao: /\bntp\s+(server|peer|master|authenticate|trusted-key)\b/i },
];

export function classificarLinha(linha: string): LinhaClassificada {
  const texto = linha.trim();
  let categoria: CategoriaMudanca = "desconhecida";
  for (const regra of REGRAS) {
    if (regra.padrao.test(texto)) {
      categoria = regra.categoria;
      break;
    }
  }
  let sensivel = false;
  let motivoSensivel: string | null = null;
  for (const regra of SENSIVEIS) {
    if (regra.padrao.test(texto)) {
      sensivel = true;
      motivoSensivel = regra.motivo;
      break;
    }
  }
  return { linha, categoria, sensivel, motivoSensivel };
}

export function classificarDiff(added: string[], removed: string[]): ResumoClassificacao {
  const addedC = added.map(classificarLinha);
  const removedC = removed.map(classificarLinha);
  const categorias = [...new Set([...addedC, ...removedC].map((item) => item.categoria))];
  const temSensivel = [...addedC, ...removedC].some((item) => item.sensivel);
  return { added: addedC, removed: removedC, categorias, temSensivel };
}
