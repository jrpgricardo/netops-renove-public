/**
 * T327/T328 · Apresentação dos estados de conector (FR-044, Princípio VII).
 *
 * **O rótulo carrega o estado sozinho.** Cor nunca é o único meio: quem lê a
 * tela num terminal, num leitor de tela ou com daltonismo precisa do mesmo dado
 * que quem vê o verde. Por isso o rótulo é textual e explícito, e não um ponto
 * colorido com um `title` escondido.
 *
 * **A ação sugerida vem junto do estado, e não num link para outro lugar.** Um
 * painel que diz "falhou" e obriga o operador a adivinhar o próximo passo é o
 * que faz alguém renovar um certificado válido porque a tela dizia apenas "fora
 * do ar" (ADR-0017).
 */

export const ROTULO_DE_ESTADO: Readonly<Record<string, string>> = {
  disponivel: "[DISPONÍVEL]",
  indisponivel: "[INDISPONÍVEL]",
  erro_tls: "[CERTIFICADO]",
  falha_autenticacao: "[CREDENCIAL RECUSADA]",
  autorizacao_insuficiente: "[SEM PERMISSÃO NO CLIENTE]",
  resposta_invalida: "[RESPOSTA INESPERADA]",
  tempo_limite: "[TEMPO LIMITE]",
  desconhecido: "[NUNCA VERIFICADO]",
};

export const ACAO_SUGERIDA: Readonly<Record<string, string>> = {
  disponivel: "Nada a fazer.",
  indisponivel:
    "Verifique se o serviço está de pé e se existe rota entre o worker e a rede do cliente.",
  erro_tls:
    "Renove ou corrija o certificado do conector — vencido, cadeia incompleta ou nome divergente. " +
    "Não é indisponibilidade: o serviço pode estar perfeito.",
  falha_autenticacao:
    "Rotacione a credencial: ela expirou ou foi revogada do lado do cliente.",
  autorizacao_insuficiente:
    "Ajuste o perfil da credencial no sistema do cliente. Não rotacione — a credencial está boa.",
  resposta_invalida:
    "Confira o endereço e a versão do serviço: respondeu algo que não é o que se espera.",
  tempo_limite:
    "O serviço demorou além do limite. Verifique a carga do lado do cliente ou o tempo configurado.",
  desconhecido: "Dispare uma verificação para saber o estado.",
};
