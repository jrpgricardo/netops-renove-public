# Checklist operacional — sessão SC-134 (escrita bridge VLAN RB5009 lab)

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: **SC-134** (≠ SC-134-R)  
**Meta**: **3 idas verdes + 1 rollback** humano catalogado — só escrita HW conta.  
**Arquitetura:** ver `sc134-formulario-autorizacao-operacional.md`.

> **Autorizado pela Política de Autonomia de Laboratório** (`CLAUDE.md`), desde que o alvo
> esteja declarado como **RB5009 de laboratório** e os **guardas técnicos** abaixo estejam verdes.  
> Não exige formulário PM repetitivo.  
> **Guardas:** allowlist temporária **independente** em `.82` **e** `.81` (`/32` + TCP 443);
> callback `.81`→web:`3443` + launch web→AWX `:18500` (T1282) + cleanup (`netops-sc134-cbx:*`, `netops-sc134-awx:*`, `netops-sc134-w:*`);
> playbook **HW** (HTTPS 443 + `extra_vars.target`);
> WRITE ≠ RO; backup offline; janela UTC; sessão T1265 **após** pré-voo; 3+1; evidência
> sanitizada; trap de allowlist.  
> **Não** colar IP, senha, token ou dump. **Não** marcar feito sem evidência.

---

## 0. Decisões D-C (lab)

| ID | Estado sob Autonomia de Laboratório | Guarda técnico |
|----|-------------------------------------|----------------|
| D-C-01 | **Autorizado (lab)** | Sessão escrita ≠ SC-134-R; sessão server-side |
| D-C-02 | **Autorizado (lab)** | Dual allowlist `.82`+`.81` `/32:443` + callback + trap |
| D-C-03 | **Autorizado (lab)** | `.82` web/OpenBao/secret-bridge/worker; `.81` AWX único writer |
| D-C-04 | **Autorizado (lab)** | WRITE ≠ RO; origem WRITE só `.81` |
| D-C-05 | **A** | GETs transitórios no worker `.82` |
| D-C-06 | **Autorizado (lab)** | Playbook HW (T1271); HTTPS 443; ≠ HTTP:8490 |
| D-C-07 | **Autorizado (lab)** | Janela + backup + operador(es) na evidência |
| D-C-08 | **A** | Abortos P2 |
| T1265 | **código feito** | Criar sessão API após pré-voo; revogar no trap |

**Pré-requisito duro:** SC-134-R verde.  
**Proibidas nesta sessão:** produção, hosts **não** declarados como lab, CIDR amplo.  
Labs `.80`/`.83`–`.86` fora do caminho dual-VM desta sessão (não usar em paralelo pesado `.80`+`.81`).

| Artefato | Path |
|----------|------|
| Checklist de guardas | `docs/runbooks/sc134-formulario-autorizacao-operacional.md` |
| Registro de sessão | `docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md` |
| Allowlist dual (canônico SC-134) | `docs/runbooks/sc134-allowlist-dual-vm-proposta.md` |
| Allowlist RO só-leitura (SC-134-R) | `docs/runbooks/fase-b-allowlist-propostas-rb5009-ro.md` — **não** substitui dual WRITE |
| Abortos | `docs/runbooks/sc134-abortos-p2-checklist.md` |
| Evidência | `docs/ops/evidence/sc134-escrita-lab-TEMPLATE.md` |

---

## 1. Auth / papéis / backup (D-C-01 · D-C-07)

- [ ] Alvo declarado **RB5009 lab** + Autonomia de Laboratório ack.
- [ ] Janela UTC nomeada na evidência (início efetivo só pós pré-voo + sessão T1265).
- [ ] Backup offline evidenciado (ref sanitizada; sem dump/IP).
- [ ] Operador com create+approve+execute **ou** alternativos.
- [ ] `sod_policy` esperado compreendido (ADR-0039).
- [ ] Abortos P2-1…P2-10 ack.

---

## 2. VMs (D-C-03)

| VM | Papel | Autorizada? |
|----|-------|-------------|
| `lab-a` `.82` | web, OpenBao, secret-bridge, **worker** GET pré/pós | **Sim (lab)** |
| `netops-e2e-lab` `.81` | AWX Lab — **único** HTTPS escrita | **Sim (lab)** |
| produção / hosts não declarados | — | **Não** |

- [ ] Declaração VMs autorizadas/proibidas antes de qualquer nft/Compose.
- [ ] Sem copiar `.env`/PKI entre VMs.
- [ ] Sem paralelo pesado `.80`+`.81`.

---

## 3. Pré-voo técnico *(sem launch até verde)*

### 3.1 Credenciais (box + OpenBao UI)

- [ ] RO retida; origem RouterOS **somente `.82`**/32 (underlay).
- [ ] WRITE criada offline + alias OpenBao; origem RouterOS **somente `.81`**/32.
- [ ] Origem cruzada recusada offline (RO≠`.81`, WRITE≠`.82`).
- [ ] Binding WRITE no device; `https_basic`.
- [ ] UI/cofre em `.82`; ack: launch WRITE só via AWX `.81`.

### 3.2 Baseline lab (T1285 — antes da sessão T1265)

- [ ] RO confirma `bridge-lab` + `ether2` tagged na box (pré-condição homologada).
- [ ] Se ausente → **aborto**; plataforma **não** cria infraestrutura (409 fail-closed).
- [ ] Exceção histórica: prep manual na sessão 2026-09-19 — **não** repetir; futuras sessões abortam.

### 3.3 Pré/pós-check (worker `.82`)

- [ ] Live precheck ligado só com sessão + env (T1257).
- [ ] Host identity / fingerprint alinhados (sem FP completo no git).

### 3.4 Playbook HW (D-C-06)

- [ ] Catálogo homologado com hashes T1271 (≠ simulador `:8490`).
- [ ] `extra_vars.target` só em runtime.

### 3.5 Allowlist dual (D-C-02)

- [ ] Dry-run `sc134-dual-vm.sh` verde.
- [ ] Apply temporário `/32:443` em `.82` e `.81` + callback + awx-api (T1282) + **trap** cleanup (incl. tags `netops-sc134-awx:*`).

### 3.6 Sessão T1265

- [ ] `POST` sessão após pré-voo verde; validar ativa antes do 1º launch.
- [ ] Revogar sessão no trap (sucesso/falha/interrupt).

---

## 4. Execução 3+1

- [ ] Três idas verdes + um rollback catalogado.
- [ ] Evidência sanitizada em `docs/ops/evidence/`.
- [ ] Cleanup allowlists + sessão confirmado.

---

## 5. Fora de autonomia (parar e pedir decisão)

- Produção / cliente / equipamento não lab.
- Exposição pública / Internet.
- Prune, `down -v`, reset, reboot de host/VM, apagar volumes/bancos persistentes.
- Revelar ou versionar segredos.
- Merge/push sem pedido explícito.
