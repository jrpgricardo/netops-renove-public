# OpenBao em modo file (OPENBAO_MODE=file) — sem -dev, sem root token em log.
# Inicialização/unseal é operacional (runbook); este arquivo só define listener e storage.

ui = true

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = 1
}

storage "file" {
  path = "/openbao/data"
}

api_addr     = "http://0.0.0.0:8200"
disable_mlock = true
