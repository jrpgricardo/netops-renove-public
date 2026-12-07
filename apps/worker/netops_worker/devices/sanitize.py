"""Sanitização de saída de equipamento (T432, R9)."""

from __future__ import annotations

import re
from typing import Final

# Cada padrão remove o trecho sensível INTEIRO (não só o rótulo).
# Authorization cobre header textual e forma JSON ("Authorization": "...").
_MARCAS: Final[tuple[str, ...]] = (
    r"password\s+\S+(?:\s+\S+)*",
    r"enable\s+secret(?:\s+\S+)*",
    r"api-key\s*[:=]?\s*\S+",
    r"Bearer\s+\S+",
    r"Basic\s+[A-Za-z0-9+/=]+",
    r"""["']?Authorization["']?\s*[:=]\s*["']?[^\s"',}\\]+["']?""",
    r"-----BEGIN\s+(?:RSA\s+)?PRIVATE KEY-----[\s\S]*?-----END\s+(?:RSA\s+)?PRIVATE KEY-----",
)

_SUBSTITUICAO: Final = "[redigido]"


def sanitizar(texto: str) -> str:
    saida = texto
    for padrao in _MARCAS:
        saida = re.sub(padrao, _SUBSTITUICAO, saida, flags=re.IGNORECASE)
    return saida


def mensagem_padrao(veredito: str) -> str:
    return f"validação terminou em {veredito}; consulte docs/runbooks/dispositivo-indisponivel.md"
