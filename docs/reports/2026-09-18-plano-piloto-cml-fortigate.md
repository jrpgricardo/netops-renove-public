# Plano de piloto futuro — Cisco CML (`netops-cml-free`) e FortiGate-VM (`netops-fortigate-lab`)

**Data**: 2026-09-18 · **Tipo**: planejamento  
**Status:** labs `.85` / `.86` sob **Autonomia de Laboratório** quando declarados na tarefa.  
FortiGate (`.86`): **appliance FortiOS** (não Linux); validate via `.82`/`.81` (D-F-04).  
Prioridade produto: preferir **B-037** antes de F1 pesado (D-F-11). Ver
`docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md`.  
**Auditoria RO + F1/F2**: `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`.

---

## 1. Objetivo

Preparar trilha **pós-piloto RouterOS (0045)** para validar automação governada (padrões **Corte B**) contra:

- topologias simuladas **Cisco** via CML Free na VM dedicada;
- políticas **FortiOS** via FortiGate-VM na VM dedicada;

sem equipamento de produção, sem credencial real de cliente, sem copiar ambiente entre VMs.

---

## 2. Gate de entrada (obrigatório)

| Gate | Critério |
|------|----------|
| Escopo PM | Incremento/spec próprio ou emenda 004x **aprovada** nomeando `.85` e/ou `.86` |
| RouterOS lab | Encerramento ou pausa documentada do piloto 0045 (**B-037**) — evitar dois pilotos HW/lab competindo por atenção operacional |
| Corte B maduro | Mock + AWX Real lab (0044) estáveis; matriz `automation.plan.*` / execução conhecidos |
| VM explícita | Toda tarefa declara VMs autorizadas vs proibidas (modelo abaixo) |

**Proibido por padrão**: usar `.84` (services), `.85`, `.86` “para testar” sem linha no backlog/spec aprovada.

---

## 3. Pré-requisitos técnicos (when available)

### 3.1 Infraestrutura por VM

Cada **VM Linux NetOps** mantém clone Git, `.env`, Compose, volumes, PKI e bancos próprios.  
**Exceção**: `netops-fortigate-lab` (`.86`) é **FortiGate-VM** (appliance) — sem Git/Compose/OpenBao locais.

| Pré-requisito | CML (`.85`) | FortiGate-VM (`.86`) |
|---------------|-------------|----------------------|
| Natureza | VM Linux lab CML | **Appliance FortiOS** (não host Ubuntu) |
| Ligada / acessível | SSH Linux quando autorizado | Console/GUI Forti quando autorizado; ICMP histórico |
| Escopo | CML no título | FortiGate no título (lab Autonomia) |
| OpenBao / web | Local na VM CML se PM exigir | Em **`.82`/`.81`** (D-F-04) — **nunca** na appliance |
| AWX Lab | Preferência **`.81`** — serializar vs `.80` | Idem |
| Allowlist | Proposta antes de apply | **D-F-03 B** — só proposta |
| Credencial | Cofre da instalação Linux | Cofre NetOps (`.82`/`.81`); token lab efêmero |
| SSH `ubuntu@…86` | N/A | **Não aplicável** |

### 3.2 Padrão VMs autorizadas / proibidas (template)

Copiar para spec/tasks de cada piloto:

```text
Piloto CML (exemplo — ajustar quando PM aprovar):
  VMs autorizadas: netops-cml-free (10.0.2.85); netops-e2e-lab (10.0.2.81) se AWX;
                   lab-a (10.0.2.82) só se PM nomear desenvolvimento conjunto
  VMs proibidas: netops-integration (.80) em paralelo com .81;
                 lab-b (.83), netops-services (.84), netops-fortigate-lab (.86),
                 hardware RB5009 / produção

Piloto FortiGate-VM (exemplo):
  VMs autorizadas: netops-fortigate-lab (10.0.2.86); netops-e2e-lab (.81) se AWX;
                   lab-a (.82) se PM nomear UI/dev
  VMs proibidas: .80 paralelo .81; .83, .84, .85, RB5009/produção
```

### 3.3 Reuso dos padrões Corte B

Reutilizar **sem reinventar**:

| Padrão Corte B | Aplicação CML / Forti |
|----------------|------------------------|
| Pipeline plano → preview → 4 olhos → execução | Mesmo fluxo UI/API |
| Playbooks homologados + hash pinado | Novos slugs `lab_class` dedicados |
| Timeout / evidência 90d | Copiar política 0043 |
| Worker sem PostgreSQL/OpenBao | Invariante |
| mTLS + claim interna | Launches via `.81` |
| Mock → AWX Real | FortiOS já no piloto mock Corte B; CML via 0044/novos playbooks |

Referências: `specs/0043-automacao-governada-corte-b/`, `specs/0044-automacao-governada-awx-real/`, ADRs 0029–0036.

### 3.4 Isolamento e segredos

- **Nunca** copiar `.env`, volumes, certificados ou aliases OpenBao entre VMs (regenerar no destino).
- Segredos só no cofre da instalação alvo; secret-bridge segue ADR-0016.
- Evidências: IDs de plano/execução — sem IP de lab interno se política local proibir versionar.

---

## 4. Escopo funcional sugerido (rascunho — PM spec)

### 4.1 CML (`.85`)

- Dispositivos simulados IOS/XE ou equivalente CML Free conforme licença.
- Leitura/discovery primeiro (mirror SC-134-R); escrita limitada depois (mirror SC-134) com auth de sessão **distinta**.
- Catálogo: reutilizar slugs `cisco_ios_xe` onde aplicável; topologia via inventário AWX lab.

### 4.2 FortiGate-VM (`.86`)

- Appliance FortiOS em `10.0.2.86` — **não** Linux nested.
- Alinhar a `fortios` + `firewall_policy` (Corte B mock / SC-119 simulador).
- Allowlist em camadas (B-018); leitura API **antes** de escrita.
- **Estado 2026-09-18 (emenda Autonomia):** D-F-01/02 **Autorizados (lab)** quando `.86`
  declarado; D-F-03 allowlist mínima + trap; D-F-11 prioridade B-037 recomendada.
  Detalhe: `docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md`.

---

## 5. Sequência de planejamento (sem execução)

1. PM aprova incremento ou pacote W* com `.85` / `.86` no título.
2. Spec + plan + tasks + matriz RBAC (rota morta = negada).
3. Decisões D-* espelhando 0045 (auth sessão leitura/escrita separadas, retenção credencial, SOP offline se aplicável).
4. Runbooks de planejamento de instalação (§7) + allowlist **proposta** antes de nftables apply.
5. Gates: unidade/contrato local; integração `.80`; E2E/AWX `.81`; **nunca** `.80` + `.81` simultâneos pesados.
6. Evidência sanitizada + backlog atualizado.

---

## 6. Dependências e backlog

| Item | Relação |
|------|---------|
| **B-037** | Encerramento piloto RouterOS |
| **B-038** | Este plano — pilotos CML/Forti |
| **B-029** | Hardware real produção — continua fora |
| **0044 AWX Real** | Base de execução real em simuladores |

---

## 7. Referências

- `docs/runbooks/topologia-vms-netops.md`
- `docs/runbooks/instalacao-cml-free-planejamento.md` — pré-instalação CML (`.85`), checklist e gates
- `docs/runbooks/instalacao-fortigate-lab-planejamento.md` — pré-instalação FortiGate-VM (`.86`), checklist e gates
- `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md` — auditoria RO sanitizada + planos F1/F2
- `docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md` — auditoria passiva `.86` + plano F1/F2 FortiOS
- `docs/reports/2026-09-11-corte-b-plano-final-pos-d5b.md`
- `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md`
- `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md`
