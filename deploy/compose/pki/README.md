# PKI interna da instalação

Autoridade certificadora da instalação, para o mTLS entre aplicação e worker (FR-032, ADR-0010).

**Rode antes do `docker compose up`.** Nenhum contêiner emite a própria identidade, e os certificados
entram nos serviços montados em **somente leitura**.

```bash
./issue.sh          # emite CA + certificados de app e worker (idempotente)
./issue.sh rotate   # re-emite as folhas, preservando a CA
./issue.sh verify   # valida cada folha contra a CA
```

**Nada deste diretório é versionado.** O caminho está no `.gitignore` e fora da varredura de segredos,
excluído **por caminho de artefato** — nunca por padrão de segredo, porque enfraquecer a varredura para
sempre em troca de conveniência agora é troca ruim.

Emitir o certificado **não basta**: cada identidade precisa ser registrada em `service_identity` pelo
script administrativo (T119). Sem a linha, a fronteira recusa tudo — corretamente, e sem que ninguém
entenda por quê.
