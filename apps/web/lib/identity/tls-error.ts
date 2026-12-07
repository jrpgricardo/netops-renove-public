/**
 * T138 · Classificação de falha de TLS e certificado (FR-034, SC-007).
 *
 * **Falha de certificado NUNCA é apresentada como indisponibilidade.** Confundir
 * as duas manda alguém reiniciar um serviço saudável enquanto o problema é uma
 * data de validade — e o serviço volta com a mesma falha, o que faz a pessoa
 * reiniciar de novo.
 *
 * Cada estado carrega a **ação corretiva**. Um erro que diz "falhou" sem dizer o
 * que fazer transfere o diagnóstico para quem menos tem contexto: quem está de
 * plantão às três da manhã.
 */

export type EstadoTls =
  /** Certificado válido, canal estabelecido. */
  | "ok"
  /** Nenhum certificado apresentado — quem chamou não tem identidade. */
  | "certificado_ausente"
  /** Assinado por autoridade que não é a CA interna da instalação. */
  | "autoridade_desconhecida"
  /** Fora da janela de validade. Pode ser o certificado — ou o relógio. */
  | "certificado_expirado"
  /** Ainda não válido. Quase sempre é relógio, não certificado. */
  | "certificado_ainda_nao_valido"
  /** Revogado pela CA interna. Não volta: emita um novo. */
  | "certificado_revogado"
  /** O serviço não respondeu. É o ÚNICO caso que é indisponibilidade. */
  | "servico_indisponivel";

export type DiagnosticoTls = {
  estado: EstadoTls;
  /** Frase acionável para o operador. Nunca contém material do certificado. */
  mensagem: string;
  /** `true` só quando o problema é o serviço, e não a identidade. */
  eIndisponibilidade: boolean;
  /** Identificação do certificado envolvido, quando conhecida. */
  certificado?: string;
};

/** Padrões das bibliotecas de TLS do Node e do OpenSSL. */
const PADROES: ReadonlyArray<[RegExp, EstadoTls]> = [
  [/certificate has expired|CERT_HAS_EXPIRED/i, "certificado_expirado"],
  [/certificate is not yet valid|CERT_NOT_YET_VALID/i, "certificado_ainda_nao_valido"],
  [/certificate revoked|CERT_REVOKED/i, "certificado_revogado"],
  [/unable to verify the first certificate|UNABLE_TO_VERIFY_LEAF_SIGNATURE|self.signed certificate|SELF_SIGNED_CERT_IN_CHAIN|unknown ca/i, "autoridade_desconhecida"],
  [/peer did not return a certificate|sslv3 alert handshake failure|no certificate/i, "certificado_ausente"],
  [/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|socket hang up/i, "servico_indisponivel"],
];

const MENSAGENS: Readonly<Record<EstadoTls, string>> = {
  ok: "canal autenticado estabelecido",
  certificado_ausente:
    "nenhum certificado de cliente foi apresentado; emita um pela CA interna e registre a " +
    "identidade em service_identity — emitir o certificado não basta",
  autoridade_desconhecida:
    "o certificado não foi emitido pela CA interna desta instalação; verifique se o serviço " +
    "está usando o certificado certo, não a CA",
  certificado_expirado:
    "o certificado venceu; rotacione-o pela PKI interna. Se ele NÃO deveria ter vencido, " +
    "verifique o relógio antes de reemitir — deriva de relógio produz este mesmo sintoma",
  certificado_ainda_nao_valido:
    "o certificado ainda não é válido; isto quase sempre é relógio adiantado, não o " +
    "certificado — verifique o NTP antes de reemitir",
  certificado_revogado:
    "o certificado foi revogado e não volta; emita um novo e registre a identidade nova",
  servico_indisponivel:
    "o serviço não respondeu; verifique se o worker está de pé e alcançável na rede interna",
};

/**
 * Classifica uma falha de canal.
 *
 * O erro cru **não** é propagado: mensagem de biblioteca de TLS pode ecoar
 * conteúdo do certificado apresentado, que é dado de origem possivelmente
 * comprometida (o mesmo cuidado de `error_kind` nos webhooks).
 */
export function classificarFalhaTls(erro: unknown, certificado?: string): DiagnosticoTls {
  // Só `Error` e `string` são lidos. Um objeto qualquer viraria
  // "[object Object]" e casaria com padrão nenhum — a classificação passaria a
  // depender de como algo se serializa por acidente.
  const texto =
    erro instanceof Error
      ? `${erro.message} ${String((erro as { code?: string }).code ?? "")}`
      : typeof erro === "string"
        ? erro
        : "";

  const achado = PADROES.find(([padrao]) => padrao.test(texto));
  // Falha de canal não reconhecida NÃO vira indisponibilidade por padrão: o
  // desfecho mais provável de um handshake que falha é problema de identidade,
  // e chutar "serviço fora" mandaria reiniciar o que está de pé.
  const estado: EstadoTls = achado ? achado[1] : "autoridade_desconhecida";

  return {
    estado,
    mensagem: MENSAGENS[estado],
    eIndisponibilidade: estado === "servico_indisponivel",
    ...(certificado ? { certificado } : {}),
  };
}

/** `true` quando o problema é a identidade, e reiniciar o serviço não resolve. */
export function eProblemaDeIdentidade(d: DiagnosticoTls): boolean {
  return d.estado !== "ok" && !d.eIndisponibilidade;
}
