# ADR-0019 · Token exclusivo da ponte de dispositivo.
#
# O papel `netops-app` continua sem `read` em `secret/data/*` (SR-008, SC-009).
# Este papel só existe para `lib/devices/secret-bridge.ts`: lê o valor da
# versão pedida e nada mais. Não escreve, não lista, não alcança outro caminho.

path "secret/data/org/+/env/+/credential/*" {
  capabilities = ["read"]
}
