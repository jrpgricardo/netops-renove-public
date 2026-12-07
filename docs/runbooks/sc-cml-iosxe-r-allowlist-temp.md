# Allowlist temporária — SC-CML-IOSXE-R (nó IOS-XE, SSH RO)

**Gate**: `SC-CML-IOSXE-R` · **Incremento**: `0046-lab-cml-iosxe-leitura`  
**Host apply**: `lab-a` (`.82`) — onde roda worker/Compose NetOps  
**Lab**: `netops-cml-free` (`.85`) — controller CML **≠** destino SSH do nó  
**Estado (2026-09-22)**: **PENDING_INFRA_ACCESS** — CIDR proposto sem conflito em `.82`,
mas bridge/VLAN lab + anexo `.82` + conector dedicado **não** observáveis/aplicáveis
(`docs/ops/evidence/cml-iosxe-mgmt-network-agente-a-20260922.md`).  
Day-0 anterior: `PENDING_NETWORK_PLAN`. **Nenhum apply neste artefato.**

> **SC-CML-IOSXE-R ≠ SC-CML-R** (controller) **≠ SC-134 / SC-134-R / SC-119 / SC-FTG-R.**  
> Somente leitura RO (`show version`). Zero mutação CML/nó. Zero F2.

---

## 1. Objetivo

Durante a sessão **SC-CML-IOSXE-R**, após existir endereço de gestão L3 **inequívoco**
(aprovado fora do Git), permitir **somente**:

| Origem | Destino | Porta | Protocolo |
|--------|---------|-------|-----------|
| Worker NetOps em `.82` (bridge edge) | Host **exato** do nó IOS-XE (`iosxe-ro`) | **22** | TCP SSH |

Proibido: CIDR amplo (incl. `172.20.85.0/24` como destino de regra), `0.0.0.0/0`, HTTPS
443 “por comodidade”, controller `.85` como proxy do validate SSH do nó, overlap com sessão
SC-134 WRITE ou SC-FTG-R autenticado.

---

## 2. Duas camadas (ADR-0020)

| Camada | Mecanismo | Escopo |
|--------|-----------|--------|
| **L1 host** | `deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh` | iptables `DOCKER-USER` + `INPUT` (edge), destino `/32:22` |
| **L1 app** | `DEVICE_INSTALLATION_ALLOWLIST` no `.env` Compose | Host **exato** (mesma regra que `installation-allowlist.ts`) |

As duas camadas são **independentes** e **ambas** necessárias para o pacote sair da bridge
com guarda 7 satisfeita. Não misturar com `CONNECTOR_ALLOWLIST`.

Referência código app:

```16:36:apps/web/lib/devices/installation-allowlist.ts
export function lerAllowlistDeInstalacao(
  env: Partial<Record<string, string>> = process.env,
): string[] {
  return (env.DEVICE_INSTALLATION_ALLOWLIST ?? env.CONNECTOR_ALLOWLIST ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}
// … validarDestinoDeInstalacao — host exact ou sufixo com ponto inicial
```

---

## 3. Tags iptables (exclusivas)

Prefixo de sessão: **`netops-cml-iosxe-r:`** — **sem** colisão com `netops-sc134*`:

| Tag SC-134 (não usar neste gate) | Tags SC-CML-IOSXE-R |
|----------------------------------|---------------------|
| `netops-sc134-w:*` | `netops-cml-iosxe-r:permite-22` |
| `netops-sc134-cbx:*` | `netops-cml-iosxe-r:nega-outros` |
| `netops-sc134-awx:*` | `netops-cml-iosxe-r:host-permite-22` |
| | `netops-cml-iosxe-r:host-nega-outros` |

Verificação pós-cleanup: contagem **0** para `netops-cml-iosxe-r:` em `DOCKER-USER` e `INPUT`;
tags `netops-sc134*` permanecem inalteradas (não remover na mesma operação).

---

## 4. Pré-condições (bloquear apply se falhar)

1. Plano Day-0 aprovado: interface, `/32` do nó, gateway (se aplicável), link/conector CML
   documentado **fora do Git** — ver evidência day0.
2. Alias `cml-iosxe-lab-ro` ativo (metadata) — **≠** `cml-controller-ro`.
3. Device NetOps: `cisco` / `ios-xe`, destino tenant = IP/hostname do **nó**, não controller.
4. Pin SSH confirmado (T1320) **antes** de validate autenticado.
5. Sem overlap: SC-134 WRITE, SC-FTG-R I/O autenticado, Forti na mesma janela.
6. Decisão PM **nomeada** para apply (elevar **D-CML-05** / allowlist F1 nó).
7. Rota `.82` → rede de gestão do nó **validada** (ping/tracepath fora deste runbook — sem
   versionar IP).

**Agent A `PENDING_INFRA_ACCESS`**: enquanto L3 não existir, usar apenas `dry-run` e `status`.

---

## 5. Script host — uso (dry-run default)

Arquivo: `deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh`

```bash
# Preparação / prova (esta sessão Agent C — só estes)
bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh selftest
bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh dry-run
bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh status

# Apply (NÃO executar sem PM + plano L3 + trap — fora desta sessão)
# export NETOPS_CML_IOSXE_DEST_HOST='<host-exact-ou-ipv4>'
# sudo NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1 bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh prepare
# sudo NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1 bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh apply
# sudo bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh remove
```

Guarda apply: `NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1` (distinto de `NETOPS_SC134_ALLOWLIST_APPLY`).

Sessão local (sem IP em stdout): `/run/netops/cml-iosxe-r-82/`.

---

## 6. Camada Compose (quando PM autorizar apply)

1. Editar `.env` Compose em `.82` (mode 600, **não** commitar):

   `DEVICE_INSTALLATION_ALLOWLIST=<mesmo-host-exact-do-nó>`

2. Recreate **somente** `web` + `worker` (padrão evidência controller F1).

3. Ao cleanup: limpar variável, recreate, confirmar allowlist vazia na app.

---

## 7. TTL, trap e verificação de remoção

| Item | Regra |
|------|--------|
| TTL sugerido | Máx. **4 h** UTC ou fim do ensaio (o que vier primeiro) |
| Trap | `EXIT` / `INT` / `TERM` → `remove` host + cleanup Compose |
| Sucesso | `remove` + `status` (tags 0) + `cleanup_confirmed` na evidência |
| Falha | Idem — fail-closed: não deixar `/32:22` overnight |
| Interrupt | Operador Ctrl+C dispara trap se shell registrou trap |

Exemplo de orquestração (operador — **não** rodar apply nesta preparação):

```bash
cleanup_iosxe_allowlist() {
  sudo bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh remove || true
  # + limpar DEVICE_INSTALLATION_ALLOWLIST e recreate web/worker
}
trap cleanup_iosxe_allowlist EXIT INT TERM
# … apply autorizado + validate …
```

Verificação obrigatória pós-sessão:

```bash
bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh status
# Esperado: DOCKER-USER tags: 0 · INPUT tags: 0 · session_dir=absent
```

Registrar na evidência sanitizada: `allowlist_status=removed` · `cleanup_confirmed=sim`
· contagem tags (número apenas, sem IPs).

---

## 8. Rede de gestão — opinião de segurança (fail-closed)

Contexto tentativo: **`172.20.85.0/24`** como plano de mgmt dedicado no lab CML.

| Opção | Postura | Motivo |
|-------|---------|--------|
| **Rede dedicada `/24` (ou /29) + link CML explícito** | **Preferida** | SoT claro; allowlist host `/32:22` na `.82`; isolamento do LAN admin `.85`; auditoria simples |
| **System Bridge (LAN do host `.85`)** | **Evitar** | Nó exposto à mesma superfície que o hypervisor; blast radius maior; `operational` null hoje — sem CIDR SoT |
| **NAT CML (`ip_networks` vazio)** | **Evitar para SoT** | Mapeamento dinâmico; difícil pinar `/32` estável para allowlist; risco de drift entre sessões |

Requisitos adicionais fail-closed:

- Rota estática ou conhecida `.82` → segmento mgmt — **sem** default route lab amplo.
- **Não** abrir `172.20.85.0/24` inteiro no iptables; só `/32` do nó após PM.
- Firewall **na `.82`**, nunca na appliance CML como substituto de isolamento NetOps.
- Controller continua em allowlist **separada** (443, gate controller) — não reutilizar tags deste script.

Até **D-CML-05** + plano L3: manter `DEVICE_INSTALLATION_ALLOWLIST` vazia e tags `netops-cml-iosxe-r:*` em **0**.

---

## 9. Abortos

- Apply sem plano L3 / destino ambíguo
- Misturar controller e nó no mesmo host allowlist
- Qualquer regra `netops-sc134*` na mesma janela (serializar SC-134)
- Segredo ou IP sensível em evidência/git
- `status` pós-cleanup ≠ 0 tags

---

## 10. Referências

- `docs/runbooks/sc-cml-r-iosxe-node-checklist.md` §E
- `docs/ops/evidence/b038-f1-cml-iosxe-20260922.md`
- `deploy/host-firewall/sc134-write-egress.sh` (padrão mecânico — porta 443 / gate SC-134)
- `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md` §5
