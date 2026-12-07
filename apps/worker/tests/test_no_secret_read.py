"""T130 · Ausência de cofre no worker (SR-008, ADR-0010).

A propriedade mudou em 2026-08-27, e ficou **mais forte**. Antes era "o cliente
de cofre do worker não expõe leitura de valor" — garantia por configuração, que
depende de a política estar certa e continuar certa. Agora é **"o worker não
alcança o cofre"**: sem rota de rede, sem token, sem endereço, sem cliente.

A diferença importa numa madrugada de incidente: política se afrouxa, ausência
de código e de credencial não.
"""

from __future__ import annotations

import importlib.util
import pathlib
import re

RAIZ = pathlib.Path(__file__).resolve().parents[1]

#: Bibliotecas de cofre. Nenhuma pode ser declarada nem instalada.
CLIENTES_PROIBIDOS = ("hvac", "vault", "openbao", "bao")

#: Variáveis que dariam ao worker endereço ou credencial do cofre.
VARIAVEIS_PROIBIDAS = ("BAO_ADDR", "BAO_TOKEN", "VAULT_ADDR", "VAULT_TOKEN", "BAO_CLAIM_KEY")


def _codigo_do_pacote() -> str:
    partes = []
    for arquivo in (RAIZ / "netops_worker").rglob("*.py"):
        texto = arquivo.read_text()
        texto = re.sub(r'"""[\s\S]*?"""', "", texto)
        texto = re.sub(r"'''[\s\S]*?'''", "", texto)
        texto = "\n".join(
            linha for linha in texto.split("\n") if not linha.strip().startswith("#")
        )
        partes.append(texto)
    return "\n".join(partes)


def _dependencias_declaradas() -> str:
    """Só as linhas de dependência, sem comentários.

    O `pyproject` MENCIONA os nomes proibidos em comentário, para explicar por
    que eles não estão lá. Um teste que não distingue mencionar de declarar
    proíbe documentar a garantia — e a documentação é o que impede a próxima
    pessoa de acrescentar a dependência de boa fé.
    """
    texto = (RAIZ / "pyproject.toml").read_text()
    blocos = re.findall(r"dependencies\s*=\s*\[([\s\S]*?)\]", texto)
    linhas = []
    for bloco in blocos:
        for linha in bloco.split("\n"):
            sem_comentario = linha.split("#", 1)[0].strip()
            if sem_comentario:
                linhas.append(sem_comentario)
    return "\n".join(linhas).lower()


def test_pyproject_nao_declara_cliente_de_cofre() -> None:
    declarado = _dependencias_declaradas()
    for cliente in ("hvac", "openbao"):
        assert cliente not in declarado, f"pyproject declara {cliente}"


def test_nenhum_cliente_de_cofre_esta_instalado() -> None:
    assert importlib.util.find_spec("hvac") is None, "hvac instalado no worker"


def test_o_codigo_nao_recebe_endereco_nem_token_do_cofre() -> None:
    codigo = _codigo_do_pacote()
    for variavel in VARIAVEIS_PROIBIDAS:
        assert variavel not in codigo, f"o worker lê {variavel}"


def test_o_codigo_nao_monta_caminho_de_cofre() -> None:
    codigo = _codigo_do_pacote().lower()
    for caminho in ("secret/data", "transit/sign", "transit/export", "/v1/sys/", ":8200"):
        assert caminho not in codigo, f"o worker constrói caminho de cofre ({caminho})"


def test_nao_existe_funcao_de_leitura_de_segredo() -> None:
    codigo = _codigo_do_pacote().lower()
    # A ausência espelha `lib/vault/client.ts` da aplicação: um caminho de
    # leitura que exista mas não seja chamado ainda é um caminho.
    for nome in ("read_secret", "get_secret", "readsecret", "unwrap"):
        assert nome not in codigo, f"o worker expõe {nome}"


def test_o_worker_verifica_a_claim_mas_nunca_assina() -> None:
    """Só o lado PÚBLICO da criptografia. Assinar exigiria a chave privada, que
    não sai do cofre — e o worker sequer alcança o cofre para pedi-la."""
    codigo = _codigo_do_pacote()
    for proibido in ("Ed25519PrivateKey", "private_bytes", "generate()"):
        assert proibido not in codigo, f"o worker contém {proibido}: ele verifica, não assina"
    # E o que ele PRECISA ter, para o teste não passar por um pacote vazio.
    assert "Ed25519PublicKey" in codigo, "o worker precisa verificar assinatura"


def test_a_ausencia_esta_documentada_no_pyproject() -> None:
    texto = (RAIZ / "pyproject.toml").read_text()
    assert "ADR-0010" in texto or "cofre" in texto.lower(), (
        "o pyproject precisa dizer POR QUE não há cliente de cofre"
    )
