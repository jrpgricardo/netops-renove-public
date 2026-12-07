/**
 * T635 · Ação assistida: prepara navegação/POST pré-preenchido **sem executar**.
 * Nunca devolve botão de mutação; só deep-link para telas existentes.
 */

export type AcaoAssistidaPrep = {
  href: string;
  label: string;
};

export function prepararAcaoAssistida(recomendacao: string): AcaoAssistidaPrep | null {
  const t = recomendacao.toLowerCase();
  if (/vlan|firewall|playbook|plano|automação|automacao|aprov/.test(t)) {
    const intencao = recomendacao.slice(0, 500);
    return {
      href: `/automacao?intencao=${encodeURIComponent(intencao)}`,
      label: "Preparar rascunho de plano (sem submeter)",
    };
  }
  if (/conector|nautobot|oxidized|awx/.test(t) && /verific|saúde|saude|status|sync/.test(t)) {
    return { href: "/conectores", label: "Preparar em Conectores (somente leitura)" };
  }
  if (/credencial|senha|rotação|rotacao|cofre/.test(t)) {
    return { href: "/credenciais", label: "Preparar em Credenciais (sem ler segredo)" };
  }
  if (/validar|fingerprint|identidade|dispositivo|roteador|switch/.test(t)) {
    return { href: "/dispositivos", label: "Preparar em Dispositivos (somente leitura)" };
  }
  if (/alerta/.test(t)) {
    return { href: "/alertas", label: "Abrir Alertas (somente leitura)" };
  }
  if (/incidente|ticket|evidência|evidencia/.test(t)) {
    return { href: "/incidentes", label: "Preparar em Incidentes (anexar evidência)" };
  }
  if (/auditoria|trilha/.test(t)) {
    return { href: "/auditoria", label: "Abrir Auditoria (somente leitura)" };
  }
  if (/batfish|reachability|pré-mudança|pre-mudanca/.test(t)) {
    return { href: "/batfish", label: "Preparar validação Batfish (sem escrita)" };
  }
  return null;
}
