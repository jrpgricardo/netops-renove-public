# Correção de planejamento — auth REST RouterOS = HTTPS Basic Auth

**Data:** 2026-09-18  
**Incremento:** `0045-piloto-lab-routeros-vlan` · Fase B (SC-134-R)  
**Status:** **IMPLEMENTADO (código)** — gates locais `.82`, `coverage:gate` `.80` e E2E/axe `.81` verdes (2026-09-18); **sem merge/commit automático**  
**VM:** análise/implementação em `lab-a` (`.82`) · **sem** I/O à RB5009 neste documento  
**Backlog:** B-034

---

## Veredito (oficial MikroTik)

Fonte canônica: [REST API — RouterOS (help.mikrotik.com)](https://help.mikrotik.com/docs/spaces/ROS/pages/47579162/REST+API)
(atualizada em 2025-08-12).

| Pergunta | Resposta oficial |
|----------|------------------|
| Bearer token / `Authorization: Bearer …`? | **Não documentado** e **não suportado** como esquema REST |
| Autenticação REST? | **HTTP Basic Auth** — usuário e senha do usuário de console RouterOS |
| Desde quando existe REST? | RouterOS **v7.1beta4+** (`www-ssl` / `www` ≥ 7.9) |
| Exemplo oficial | `curl -k -u <user>:<password> https://…/rest/system/resource` |
| Política de grupo | `rest-api` (+ `read` para RO; sem `write` no grupo RO) |

**Versão na RB5009:** não confirmada nesta sessão (proibido conectar). Qualquer RouterOS 7.x
com REST habilitado segue o mesmo modelo Basic Auth da documentação oficial. O operador
confirma **offline** no box: versão ≥ 7.1beta4, `www-ssl` ativo, usuário RO com política
`rest-api`+`read` e **sem** `write`.

---

## Implementação (B-034)

| Camada | Entrega |
|--------|---------|
| Método `https_basic` | CHECK + cofre `username`/`password`; Basic Auth no secret-bridge |
| Catálogo RouterOS | `https_basic`; porta `443` (migração `0046_routeros_https_basic.sql`) |
| Worker `routeros.py` | Ramo `https_basic`; sem Bearer para RouterOS REST |
| UI `/credenciais` | Usuário + senha (HTTPS Basic Auth — RouterOS REST) |

Artefatos de doc/runbook/ADR atualizados nesta data. **T1250** permanece bloqueado até operador
cadastrar alias RO com `https_basic` e gates verdes.

---

## Critérios de aceite

1. Doc oficial citada; testes unitários do worker montam Basic e **nunca** Bearer para
   `https_basic`.
2. Catálogo RouterOS lista `https_basic`; UI permite cadastrar username+password uma vez.
3. Runbooks Fase B falam em usuário REST RO + Basic Auth, sem “token Bearer”.
4. ADR-0038 emendada (2026-09-18) antes do merge do código.
5. Nenhum valor de senha/usuário de bancada em git, chat ou evidência.
