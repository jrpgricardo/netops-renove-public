"""Sanitização do erro de conector, NA ORIGEM (T320, FR-030, SR-016).

Sanitizar na apresentação protegeria apenas a tela, deixando o valor em claro em
log, retentativa e exportação. Por isso o texto é limpo aqui, antes de deixar o
processo do worker — e o que atravessa a fronteira mTLS já não tem o que
esconder.

**Lista de PERMISSÃO, não de proibição.** O que pode sair é declarado; o que não
foi declarado é omitido. Esquecer de declarar omite, nunca vaza — e uma lista de
proibições precisaria antecipar o que ainda não existe.
"""

from __future__ import annotations

from typing import Final

from .classify import Estado

#: Frase acionável por estado. É ela que o operador lê, e é tudo que ele lê
#: além do detalhe declarado abaixo.
ACAO_POR_ESTADO: Final[dict[str, str]] = {
    "indisponivel": (
        "não foi possível alcançar o serviço; verifique rota, filtro de rede e "
        "se o serviço está de pé"
    ),
    "erro_tls": (
        "o certificado do serviço não foi aceito; renove-o ou confie a autoridade "
        "que o emitiu — NÃO é indisponibilidade do serviço"
    ),
    "falha_autenticacao": (
        "o serviço recusou a credencial; rotacione-a pelo ciclo de credenciais"
    ),
    "autorizacao_insuficiente": (
        "a credencial é válida mas não tem permissão; ajuste o perfil dela no "
        "próprio serviço"
    ),
    "resposta_invalida": (
        "o serviço respondeu de forma inesperada; confira o endereço e a versão"
    ),
    "tempo_limite": (
        "o serviço não respondeu dentro do tempo limite; investigue latência e carga"
    ),
}

#: DETALHES que podem acompanhar a ação — a lista de permissão. Cada um é uma
#: frase que a classificação produz, e nenhuma delas carrega conteúdo vindo do
#: conector além da versão observada, que é dado público.
#: Note que 401 e 403 NÃO aparecem: a ação já diz tudo, e um detalhe que a
#: repete faz o operador ler a mesma frase duas vezes.
DETALHES_PERMITIDOS: Final[tuple[str, ...]] = (
    "o serviço respondeu com erro interno",
    "resposta inesperada do serviço",
    "o endereço não respondeu no formato da API",
    "a resposta não declara a versão do serviço",
    "versão",
)


def sanitizar(estado: Estado, detalhe: str | None) -> str | None:
    """Monta o erro que pode deixar o worker. `None` quando o estado é sucesso.

    O detalhe só sobrevive se começar por uma das frases declaradas. Qualquer
    outra coisa — corpo do conector, cabeçalho, caminho de arquivo, mensagem de
    biblioteca — é **descartada**, e sobra a ação, que é o que o operador precisa.
    """
    if estado == "disponivel":
        return None

    acao = ACAO_POR_ESTADO.get(estado, "verifique a configuração do conector")

    if detalhe and any(detalhe.startswith(p) for p in DETALHES_PERMITIDOS):
        # Segunda tranca contra a repetição: um detalhe futuro que comece pela
        # própria ação viraria eco. Barato de checar, e o custo de errar é uma
        # mensagem que o operador aprende a não ler.
        if acao.startswith(detalhe) or detalhe.startswith(acao):
            return acao
        return f"{detalhe}; {acao}"

    return acao
