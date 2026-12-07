"""Conectores simulados, um por estado de FR-029 (T317, SC-014).

Existe porque os sete estados precisam ser produzidos por um SERVIÇO que se
comporta assim — não por injeção de erro no código da verificação. Injetar erro
provaria o `if`; um simulado prova o comportamento diante do serviço.

Cada estado tem um caminho próprio, e o servidor é deliberadamente burro: ele
não sabe o que a plataforma espera, só devolve o que o nome do caminho diz.

Uso:  python servidor.py [porta] [--tls cert.pem chave.pem]
"""

from __future__ import annotations

import http.server
import json
import ssl
import sys
import time

#: Acima do tempo limite de 5 s de FR-046, com folga para o teste não competir
#: com a máquina.
DEMORA_S = 8.0

# noqa abaixo: a regra procura segredo em código, e aqui não há segredo nenhum.
# Este é o valor que um servidor FALSO espera receber, dentro do estágio de teste
# da imagem — não existe em produção, não abre nada, e trocá-lo por leitura de
# ambiente só esconderia do leitor o que o simulado faz.
TOKEN_ESPERADO = "token-do-simulado"  # noqa: S105


class Simulado(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args: object) -> None:
        """Silencia o log padrão: ele vai para stderr e polui a saída do teste."""

    def _responder(self, status: int, corpo: dict[str, object]) -> None:
        dados = json.dumps(corpo).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_GET(self) -> None:  # noqa: N802 - assinatura da biblioteca
        caminho = self.path.split("?")[0]
        autorizado = self.headers.get("authorization") == f"Token {TOKEN_ESPERADO}"

        # --- disponível: autentica e responde no formato esperado
        if caminho.startswith("/ok"):
            if not autorizado:
                self._responder(401, {"detail": "credencial inválida"})
                return
            self._responder(200, {"status": "ok", "version": "2.1.0"})
            return

        # --- falha de autenticação: sempre recusa a credencial
        if caminho.startswith("/401"):
            # O corpo carrega ruído de propósito: é o que a sanitização precisa
            # remover antes de o texto deixar o worker.
            self._responder(401, {
                "detail": "invalid token",
                "token_recebido": self.headers.get("authorization", ""),
                "arquivo": "/opt/nautobot/settings.py",
            })
            return

        # --- autorização insuficiente: identidade aceita, permissão não
        if caminho.startswith("/403"):
            self._responder(403, {"detail": "sem permissão para /api/status"})
            return

        # --- resposta inválida: está de pé, e devolve o que não se reconhece
        if caminho.startswith("/lixo"):
            corpo = b"<html>portal de login</html>"
            self.send_response(200)
            self.send_header("content-type", "text/html")
            self.send_header("content-length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)
            return

        # --- versão incompatível: formato certo, versão que não se atende
        if caminho.startswith("/antigo"):
            self._responder(200, {"status": "ok", "version": "0.9.1"})
            return

        # --- tempo limite: demora mais que o limite e responde depois
        if caminho.startswith("/lento"):
            time.sleep(DEMORA_S)
            self._responder(200, {"status": "ok", "version": "2.1.0"})
            return

        self._responder(404, {"detail": "caminho de simulado desconhecido"})


def main() -> int:
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    servidor = http.server.ThreadingHTTPServer(("0.0.0.0", porta), Simulado)  # noqa: S104

    if "--tls" in sys.argv:
        i = sys.argv.index("--tls")
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=sys.argv[i + 1], keyfile=sys.argv[i + 2])
        servidor.socket = ctx.wrap_socket(servidor.socket, server_side=True)

    print(f"simulado ouvindo em {porta}", flush=True)
    servidor.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
