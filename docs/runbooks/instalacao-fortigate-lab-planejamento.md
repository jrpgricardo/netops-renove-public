# Runbook — planejamento FortiGate-VM (`netops-fortigate-lab`)

**Tipo**: planejamento — **sem execução neste documento**  
**Alvo**: `netops-fortigate-lab` · `10.0.2.86` = **o próprio FortiGate-VM** (appliance FortiOS)  
**Status**: **Autorizado pela Política de Autonomia de Laboratório** quando `.86` declarado;
preferir B-037 antes de F1 pesado (D-F-11). Appliance FortiOS — sem SSH Ubuntu / sem OpenBao na `.86`.
**Corrigido 2026-09-18**: `.86` **não** é host Linux; **não** há SSH Ubuntu a `.86`; NetOps **não** instala Compose/Git nessa VM.

Plano detalhado + decisões:  
[`2026-09-18-plano-integracao-fortios-lab-86.md`](../reports/2026-09-18-plano-integracao-fortios-lab-86.md)

Não substitui documentação oficial Fortinet. Não autoriza download irregular, alteração Proxmox, HTTPS/API/SSH/console automatizado ao FortiGate sem tarefa aprovada.

**Referências**

- [`topologia-vms-netops.md`](./topologia-vms-netops.md)
- [`2026-09-18-plano-piloto-cml-fortigate.md`](../reports/2026-09-18-plano-piloto-cml-fortigate.md)
- [`2026-09-18-plano-integracao-fortios-lab-86.md`](../reports/2026-09-18-plano-integracao-fortios-lab-86.md)
- `CLAUDE.md`

---

## 1. Gate de entrada (PM)

| Gate | Critério |
|------|----------|
| Escopo | Incremento/spec **aprovada** nomeando `.86` (hoje **D-F-01 B** — não abrir) |
| Concorrência | **B-037** RouterOS primeiro (**D-F-11 A**); sem overlap CML (`.85`) sem PM |
| Corte B | Mock `fortios`/`firewall_policy` + AWX Real (0044) como base futura |
| Confirmação | Usuário confirma appliance pronto **antes** de qualquer I/O FortiOS ou allowlist apply |

**Proibido por padrão**: smoke test, API, SSH admin, console automatizado, allowlist apply em `.86` sem linha no backlog/spec.

---

## 2. Modelo do lab

### 2.1 Appliance FortiGate-VM

| Área | Orientação |
|------|------------|
| Natureza | VM Proxmox com imagem **FortiGate-VM** — IP `10.0.2.86` = gestão FortiOS |
| vCPU / RAM / disco | Conforme SKU/licença Fortinet + data sheet da versão alvo |
| Rede | Mgmt no lab `/24`; interfaces data-plane lab **isoladas** da LAN prod |
| Acesso humano | Console Proxmox e/ou GUI/HTTPS FortiOS **lab** — credenciais só no cofre NetOps (VM Linux) |
| SSH Linux a `.86` | **Não existe** neste desenho |

### 2.2 Stack NetOps (fora de `.86`)

- Web / OpenBao / worker: **`lab-a` (`.82`)** e/ou **`netops-e2e-lab` (`.81`)** conforme D-F-04 — **nunca** na appliance Forti.
- AWX Lab: preferência **`.81`** — serializar com `.80`.
- Allowlist: proposta documentada antes de apply (D-F-03 **B** agora).

### 2.3 Integração Corte B (futuro — pós B-037 e D-F-01 **A**)

- Leitura API FortiOS **antes** de escrita `firewall_policy`.
- Allowlist worker + destino tenant (B-018 / ADR-0020).
- Playbooks homologados + hash pinado.

---

## 3. Licenciamento (Fortinet)

Somente canais oficiais. Serial/licença **não** versionar; cofre na instalação NetOps (`.82`/`.81`), não “cofre em `.86`”.

| Tópico | Notas |
|--------|--------|
| Eval / BYOL | PM define conta e SKU |
| Versão FortiOS | Pinada aos playbooks/mock Corte B |
| API token lab | Efêmero; nunca em log/chat/git |

---

## 4. Topologia isolada (conceitual)

```text
                    LAN lab (10.0.2.0/24)
                              |
                    +---------+---------+
                    |     Proxmox       |
                    +---------+---------+
                              |
              FortiGate-VM (netops-fortigate-lab)
                    10.0.2.86  ← mgmt FortiOS
                         |
              lab segments (DMZ / internal sim)
                         |
    NetOps (.82) / AWX (.81) --allowlist--> API :443 (futuro)
```

- **Não** copiar `.env`/volumes/certs entre VMs Linux NetOps.
- Políticas de teste: objetos lab apenas.

---

## 5. Recursos Proxmox (placeholders)

| Recurso | Notas |
|---------|--------|
| Pool / vCPU / RAM / disco | Conforme licença FortiGate-VM |
| NICs | Mgmt `.86` + ports lab; sem bridge indevida para prod |
| Nested KVM / Linux guest em `.86` | **Fora do modelo** — appliance direto |

---

## 6. Segurança

1. PKI e OpenBao na VM **NetOps** que validar o device — não na FortiGate-VM.  
2. Perfis lab mínimo privilégio; sem segredo de cliente.  
3. Allowlist documentada **antes** de nftables (D-F-03 **B** = só proposta).  
4. Auditoria fail-closed; worker sem Postgres/OpenBao.  
5. Evidências sanitizadas; sem export Forti com segredos no git.

---

## 7. Template VMs (quando piloto abrir)

```text
VMs autorizadas:
  netops-fortigate-lab (10.0.2.86) — alvo FortiGate-VM (appliance)
  netops-e2e-lab (10.0.2.81) — AWX Lab / mTLS / E2E se nomeado
  lab-a (10.0.2.82) — UI / OpenBao / validate se nomeado

VMs proibidas:
  .80 em paralelo pesado com .81; .83; .84; .85;
  RB5009 / hardware real / produção;
  SSH Linux a .86 (não aplicável)
```

---

## 8. Checklist (não marcar até execução aprovada)

### 8.1 Governança

- [ ] Spec/incremento aprovado (hoje **D-F-01 B** — aguardar)
- [ ] **B-037** concluído (**D-F-11 A**)
- [ ] D-F-02/03/08/09/04 fechados conforme necessário
- [ ] Conta Fortinet / licença confirmadas

### 8.2 Appliance / Proxmox

- [ ] FortiGate-VM `.86` existe e liga (console Proxmox)
- [ ] IP mgmt `10.0.2.86` estável
- [ ] NICs lab sem rota a CIDR prod (D-F-09)
- [ ] **Não** exigir SSH Linux

### 8.3 Inventário somente leitura (D-F-12 — futuro)

- [ ] Operador humano: console/GUI FortiGate **RO** — versão, licença/eval, interfaces
- [ ] **Sem** API/HTTPS/SSH automatizado pelo agente até auth explícita
- [ ] Evidência sanitizada (sem credenciais)

### 8.4 Segurança NetOps

- [ ] Allowlist **proposta** redigida (D-F-03 **B** — sem apply)
- [ ] Alias RO planejado no OpenBao de `.82`/`.81` (não em `.86`)
- [ ] Política de evidências acordada

### 8.5 Integração (só após gates)

- [ ] Validate API leitura (F1) a partir de NetOps Linux autorizado
- [ ] Casos leitura antes de `firewall_policy` (F2)
- [ ] `.81` para AWX; serializar vs `.80`

---

## 9. Próximos documentos (futuro)

Allowlist proposta Forti, cadastro device, validação B-018 — **após** D-F-01 **A** e B-037.

---

## 10. Referências

- [`topologia-vms-netops.md`](./topologia-vms-netops.md)
- [`2026-09-18-plano-piloto-cml-fortigate.md`](../reports/2026-09-18-plano-piloto-cml-fortigate.md)
- [`2026-09-18-plano-integracao-fortios-lab-86.md`](../reports/2026-09-18-plano-integracao-fortios-lab-86.md)
- [`instalacao-cml-free-planejamento.md`](./instalacao-cml-free-planejamento.md)
- `specs/0043-automacao-governada-corte-b/`, `specs/0044-automacao-governada-awx-real/`
