# Runbook — planejamento de instalação Cisco CML Free (`netops-cml-free`)

**Tipo**: planejamento / pré-instalação — **sem execução neste documento**  
**Host alvo**: `netops-cml-free` · `10.0.2.85` (lab)  
**Status**: **Autorizado pela Política de Autonomia de Laboratório** quando `.85` declarado
na tarefa; guardas técnicos e isolamento por VM permanecem.

Este runbook descreve **requisitos e checklist** para instalação do laboratório CML na VM
dedicada. Não substitui a documentação oficial da Cisco. Não autoriza produção nem copiar
`.env`/PKI entre VMs.

**Referências obrigatórias**

- [`topologia-vms-netops.md`](./topologia-vms-netops.md) — inventário e regras de isolamento
- [`2026-09-18-plano-piloto-cml-fortigate.md`](../reports/2026-09-18-plano-piloto-cml-fortigate.md) — trilha Corte B
- `CLAUDE.md` — Autonomia de Laboratório, segredos, paradas fora de lab

---

## 1. Gate de entrada (lab)

| Gate | Critério |
|------|----------|
| Escopo | Tarefa **declara** `netops-cml-free` (`.85`) — Autonomia de Laboratório |
| Concorrência | Preferir B-037 antes de F1 pesado; serializar labs pesados |
| Corte B | Mock + AWX Real (0043/0044) estáveis antes de amarrar execução real |
| Declaração | VMs autorizadas (lab) vs proibidas (produção) no relatório |

**Proibido**: produção, revelar segredos, copiar `.env` entre VMs.

---

## 2. Requisitos de instalação (alto nível)

### 2.1 VM Linux (`netops-cml-free`)

Alinhar sizing final ao **guia de instalação CML vigente na Cisco** no momento da execução (versão e
edição Free mudam requisitos).

| Área | Orientação de planejamento |
|------|----------------------------|
| SO guest | Ubuntu 22.04+ ou Debian 12+ (padrão NetOps nas demais VMs) |
| vCPU | Reservar folga para **CML + nós simulados**; validar no sizing Cisco antes do commit de recursos |
| RAM | CML é sensível a memória; dimensionar control node + pelo menos um nó lab mínimo conforme doc oficial |
| Disco | Imagem CML + snapshots de topologia; prever crescimento (evidências locais, não versionadas) |
| Rede | IP estável `10.0.2.85`; rotas LAN documentadas; **sem** colidir com bridges NetOps em outras VMs |
| Acesso | SSH por chave (`ubuntu@10.0.2.85`); recuperação via **console Proxmox** |
| Nested virt | Se CML rodar como appliance/VM aninhada no host, confirmar suporte no hipervisor **antes** da compra de licença |

### 2.2 Stack NetOps na mesma VM (quando piloto exigir UI/gates locais)

Conforme [`2026-09-18-plano-piloto-cml-fortigate.md`](../reports/2026-09-18-plano-piloto-cml-fortigate.md):

- Git clone, Compose, PostgreSQL/OpenBao **locais** em `.85` se o piloto exigir — **não** reutilizar `.82` sem decisão PM.
- Launches AWX: preferência **`netops-e2e-lab` (`.81`)** — **serializar** com `.80`.

### 2.3 Integração Corte B (pós-instalação funcional)

- Playbooks/slugs `lab_class` dedicados; hash pinado (0043/0044).
- Allowlist host: **proposta documentada** antes de `nftables` apply (mirror D-B-05 / D-C-02).
- Worker **sem** PostgreSQL/OpenBao; mTLS + claim interna via `.81`.

---

## 3. Licenciamento e avaliação (Cisco CML)

**Somente canais oficiais.** Este projeto **não** documenta bypass, crack, imagens não obtidas na Cisco
nem compartilhamento de licenças fora dos termos do fabricante.

| Tópico | Notas |
|--------|--------|
| CML Free | Edição gratuita com **limites de nós/recursos** definidos pela Cisco; confirmar limites atuais no portal/documentação oficial antes do piloto |
| Conta Cisco | CML 2.x costuma exigir identidade Cisco válida para download/registro — PM define titularidade (lab corporativo vs. pessoal) |
| Chave/registro | Armazenar **somente** no cofre da instalação `.85` após provisionamento; **nunca** versionar no Git |
| Expiração | Tratar renovação/avaliação como item de backlog; lab indisponível ≠ descartar VM NetOps |
| Imagens IOS/XE | Usar apenas imagens **licenciadas** para simulação CML; catálogo alinhado ao escopo PM (leitura primeiro, SC-134-R) |

**PM**: confirmar se CML Free cobre topologias IOS/XE necessárias ao piloto ou se será necessário
Personal/CML pay‑per‑use — decisão **fora** deste runbook.

---

## 4. Topologia isolada (conceitual)

Objetivo: lab Cisco **sem** vazar para produção, **sem** compartilhar estado com outras VMs NetOps.

```text
                    LAN interna (10.0.2.0/24)
                              |
                    +---------+---------+
                    |  Proxmox host     |
                    |  netops-cml-free  |
                    |  10.0.2.85     |
                    +---------+---------+
                              |
              +---------------+---------------+
              | CML control / topologias    |
              | (mgmt apenas lab)           |
              +---------------+---------------+
                              |
              [ nós simulados — rede lab CML, não roteada para prod ]

  netops-e2e-lab (.81) ---- mTLS / AWX launches ----> alvos allowlisted
  netops-integration (.80) --- NÃO em paralelo pesado com .81 ---
```

- Credenciais de dispositivos simulados: **lab efêmeras**, cofre local `.85`.
- Evidências de automação: IDs de plano/execução; evitar versionar IPs internos de topologia se política local proibir.
- **Não** copiar `.env`, volumes, certificados ou aliases OpenBao de `.82`, `.81` ou `.80`.

---

## 5. Recursos Proxmox (planejamento)

Preencher com valores **aprovados pela infra** antes da instalação. Tabela inicial para decisão PM:

| Recurso | VM `netops-cml-free` (Linux) | Notas |
|---------|------------------------------|--------|
| Pool/cluster | _A definir_ | Mesmo cluster das VMs NetOps existentes |
| vCPU | _A definir_ | Incluir folga para CML + simulados |
| RAM | _A definir_ | Validar contra doc Cisco CML |
| Disco (virtio/scsi) | _A definir_ | Separar OS NetOps vs. dados CML se PM preferir volume dedicado |
| Rede | bridge LAN → `.85` | Sem NAT cruzado com lab RouterOS em `.82` |
| Backup/snapshot | Política _A definir_ | Snapshots CML podem ser grandes — não versionar no Git |
| Nested KVM | _Sim/Não — confirmar_ | Obrigatório se CML for VM dentro da VM |

**Ação futura (fora deste doc)**: ticket infra com hostname, sizing e janela de manutenção.

---

## 6. Segurança e isolamento NetOps

1. **PKI própria** em `.85`: gerar certificados mTLS/callback no destino; não importar `app.crt`/`worker.crt` de outra VM.
2. **OpenBao/cofre local**: segredos CML e credenciais simuladas só na instalação alvo; secret-bridge conforme ADR-0016.
3. **Sem segredo real de cliente**; sem RB5009/hardware real sem autorização explícita.
4. **Firewall**: allowlist documentada (`docs/runbooks/awx-lab-allowlist-proposta.md` como modelo) antes de apply.
5. **Auditoria**: operações críticas na plataforma seguem fail-closed (`CLAUDE.md`); negativa de auth persiste na trilha.
6. **Git**: apenas clone; `.env` e material PKI **ignorados** — nunca commitar.

---

## 7. VMs autorizadas / proibidas (template — piloto CML)

Copiar para spec/tasks quando PM aprovar:

```text
VMs autorizadas:
  netops-cml-free (10.0.2.85) — instalação CML e gates locais do piloto
  netops-e2e-lab (10.0.2.81) — AWX Lab, mTLS, E2E quando nomeado na task
  lab-a (10.0.2.82) — somente se PM nomear desenvolvimento conjunto UI/playbooks

VMs proibidas:
  netops-integration (10.0.2.80) em paralelo com carga pesada em .81
  lab-b (10.0.2.83)
  netops-services (10.0.2.84)
  netops-fortigate-lab (10.0.2.86)
  RB5009 / hardware real / produção
  Qualquer host não listado em "autorizadas"
```

Declaração padrão: [`topologia-vms-netops.md`](./topologia-vms-netops.md#declaração-padrão-em-tarefa).

---

## 8. Checklist pré-instalação (não marcar até execução aprovada)

Confirmação explícita do usuário recebida para **`netops-cml-free` / 10.0.2.85**.

### 8.1 Governança

- [ ] Spec/incremento aprovado nomeando `.85` e escopo funcional (leitura/escrita)
- [ ] **B-037** (RouterOS) encerrado ou pausado conforme PM
- [ ] VMs autorizadas/proibidas copiadas para tasks da sessão
- [ ] Titularidade conta Cisco e tipo de licença CML Free confirmados

### 8.2 Infra Proxmox e VM guest

- [ ] VM `.85` existe, liga e responde SSH por chave
- [ ] Console Proxmox testado (recuperação sem SSH)
- [ ] vCPU/RAM/disco alocados conforme tabela §5 aprovada
- [ ] Nested virtualization habilitado no host **se** necessário para CML
- [ ] IP `10.0.2.85` estável; sem conflito DHCP/DNS interno

### 8.3 Segurança e isolamento

- [ ] Nenhum `.env`, volume Docker, certificado ou alias OpenBao copiado de outra VM
- [ ] Plano de PKI local documentado (geração no destino)
- [ ] Proposta de allowlist redigida; **não** aplicada sem revisão
- [ ] Política de evidências (sem IP interno no Git) acordada com PM

### 8.4 Software CML (somente após gates acima)

- [ ] Requisitos da versão CML alvo relidos na documentação **oficial** Cisco
- [ ] Imagem/obtainer CML obtida por canal autorizado (sem bypass)
- [ ] Chave/registro pronta para cofre local (não repositório)
- [ ] Espaço em disco verificado pós-download (`df -h`)
- [ ] Topologia lab mínima definida (quantos nós, qual IOS/XE)

### 8.5 NetOps / automação (quando aplicável ao incremento)

- [ ] Clone Git em `.85` na branch aprovada
- [ ] Compose/OpenBao local planejado se necessário — decisão PM registrada
- [ ] `.81` disponível para AWX; **`.80` não** agendado em paralelo pesado
- [ ] Slugs/playbooks `lab_class` rascunhados no spec

---

## 9. Próximos documentos (futuro)

Quando a instalação for autorizada, criar runbooks **operacionais** separados (allowlist apply, bootstrap
OpenBao, catálogo AWX CML) — **não** antecipar neste arquivo de planejamento.

---

## 10. Referências cruzadas

- [`topologia-vms-netops.md`](./topologia-vms-netops.md)
- [`2026-09-18-plano-piloto-cml-fortigate.md`](../reports/2026-09-18-plano-piloto-cml-fortigate.md)
- [`instalacao-fortigate-lab-planejamento.md`](./instalacao-fortigate-lab-planejamento.md) — lab irmão em `.86`
- [`ambiente-validacao-linux.md`](./ambiente-validacao-linux.md) — padrão checklist pré-execução
- `specs/0043-automacao-governada-corte-b/`, `specs/0044-automacao-governada-awx-real/`
