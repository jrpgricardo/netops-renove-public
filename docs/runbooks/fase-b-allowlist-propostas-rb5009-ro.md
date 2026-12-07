# Propostas de allowlist — leitura HTTPS RB5009 (SC-134-R)

**Estado:** `PROPOSTA — NÃO APLICADA`  
**VM alvo (quando autorizar apply):** `lab-a`  
**Decisões:** D-B-05 **A** (placeholders até D-7-11) · ADR-0020  
**Escopo:** somente leitura HTTPS REST (`https_basic`, porta **443** por padrão)  
**Proibido neste arquivo:** IP/FQDN reais de bancada, tokens, `.env`, dumps

> Este documento **lista** regras para revisão. **Não** edita `DEVICE_INSTALLATION_ALLOWLIST`,
> **não** altera `authorized_destination`, **não** aplica nftables, **não** conecta à RB5009.

---

## Placeholders (preencher offline na revisão — nunca commitados com valor real)

| Placeholder | Significado |
|-------------|-------------|
| `<RB5009_LAB_MGMT_HOST>` | Hostname ou IP **literal** de gerência HTTPS (mesmo valor usado no cadastro do device) |
| `<RB5009_LAB_MGMT_CIDR>` | Prefixo CIDR mínimo que cobre esse host (ex.: `/32` ou faixa lab acordada) |
| `<ORG_LAB>` / `<ENV_LAB>` | Par org+ambiente de **lab** (não produção) |

Porta de leitura: **443** (catálogo RouterOS pós-0045; sobrescrevível por
`managementPort` no device ou `NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT`).

---

## 1. Camada tenant — `authorized_destination` (ADR-0020 L2)

API típica (quando autorizada): `POST /api/authorized-destinations` com
`destination.manage`.

### Regra proposta (única, host exact)

```json
{
  "kind": "host",
  "value": "<RB5009_LAB_MGMT_HOST>",
  "priority": 100
}
```

### Alternativa (prefixo) — só se a política lab exigir CIDR

```json
{
  "kind": "prefix",
  "value": "<RB5009_LAB_MGMT_CIDR>",
  "priority": 50
}
```

**Notas**

- Lista vazia hoje = cadastro/validate negados (`destino_nao_autorizado`).
- Preferir `kind=host` exact para o menor blast radius na leitura.
- Não propor `0.0.0.0/0` nem domínio curinga amplo.

---

## 2. Camada instalação — `DEVICE_INSTALLATION_ALLOWLIST` (ADR-0020 L1 / guarda 7)

Variável de ambiente do serviço **web** (e coerência com worker de validate).  
Formato: hosts separados por vírgula (match exact ou sufixo `.dominio`).

### Regra proposta

```bash
DEVICE_INSTALLATION_ALLOWLIST=<RB5009_LAB_MGMT_HOST>
```

Se o host for FQDN e a política lab usar sufixo:

```bash
DEVICE_INSTALLATION_ALLOWLIST=.<RB5009_LAB_SUFFIX>
```

**Não** reutilizar `CONNECTOR_ALLOWLIST` de Nautobot/Oxidized para misturar perguntas
(ADR-0020). Em runtime atual, allowlist vazia → `allowlist_vazia` no secret-bridge.

---

## 3. Camada host firewall — nftables / `destino` (ADR-0018 / ADR-0020 L1 rede)

Arquivo de política (ex.: fragmento a mesclar em allowlist de dispositivos quando D-7-11
autorizar). Formato canônico:

```
destino <cidr> <porta>
```

### Regra proposta (somente HTTPS REST de leitura)

```
destino <RB5009_LAB_MGMT_CIDR> 443
```

Se a porta HTTPS do box não for 443 (lab custom):

```
destino <RB5009_LAB_MGMT_CIDR> <PORTA_HTTPS_LAB>
```

**Fora desta proposta (leitura):** SSH 22, Winbox, APIs de escrita, faixas de simulador AWX.

---

## 4. Coerência entre camadas (checklist de revisão)

| # | Verificação |
|---|-------------|
| C1 | Valor em `authorized_destination` = host declarado no device |
| C2 | Mesmo host (normalizado) em `DEVICE_INSTALLATION_ALLOWLIST` |
| C3 | CIDR+443 no host firewall cobre o IP efetivo após DNS (camada 3 / fixação) |
| C4 | Porta do device = 443 (ou a porta HTTPS lab documentada) |
| C5 | Credencial `https_basic` RO; alias distinto de escrita (D-B-02) |
| C6 | Apply **só** após autorização nomeada D-7-11 / sessão |

---

## 5. O que esta proposta **não** faz

- Não aplica nftables / `netops-isolation.sh`
- Não grava `authorized_destination`
- Não altera `.env` / Compose
- Não executa T1250 / T1251 / I/O RB5009
- Não inclui endereço real neste repositório

---

## Referências

- ADR-0020 · ADR-0018 · D-B-05 · `docs/runbooks/fase-b-leitura-rb5009.md` §7  
- Catálogo: migração `0046_routeros_https_basic.sql` (`https_basic` + `default_port=443`)
