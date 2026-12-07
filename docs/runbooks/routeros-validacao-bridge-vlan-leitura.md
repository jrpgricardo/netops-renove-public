# Roteiro — validação bridge/VLAN **somente leitura** (pré-escrita)

**Tipo**: planejamento / procedimento futuro · **Sem escrita** nesta fase  
**Hoje**: D-C-01 **B** — **não** ligar live precheck de sessão escrita; **não** I/O WRITE.  
**Relacionados**: SC-134-R (`docs/runbooks/fase-b-leitura-rb5009.md`); GETs prep W4-C (D-C-05 **A**); ADR-0038.

---

## Objetivo

Confirmar estado de bridge / portas / VLANs lab por **GET** (ou UI de discovery já autorizada
na leitura), **sem** PUT/PATCH/POST de config e **sem** launch AWX de escrita.

## O que já existe no produto (prep)

- Worker: leituras transientes bridge/port/vlan para pré-check (default OFF até sessão + env).  
- Simulador AWX Lab: permitido; **não** conta como SC-134 hardware.  
- SC-134-R: validate/discovery RO — pré-requisito duro já verde.

## Quando executar (futuro)

Somente com auth de **leitura** vigente ou, na janela SC-134, como pré-check **antes** do launch
— ainda assim **sem** mutação até o playbook de ida autorizado.

## Passos planejados (sem executar agora)

1. Device lab + alias **RO** (`https_basic`); fingerprint confirmado.  
2. Destino allowlist tenant conforme política (apply só se autorizado — hoje D-C-02 **B** = proposta).  
3. `device.validate` / discovery RO se necessário.  
4. Pré-check estrutural UI (VLAN ∈ 3000–3010, conflito, lab_class).  
5. Se live GET autorizado na sessão: bridge + tagged/untagged + conflito — **transiente**.  
6. Registrar vereditos sanitizados (kind/código); **sem** dump REST.

## Proibido neste roteiro

- Criar usuário/token WRITE; AWX `lab-routeros-vlan` no hardware; rollback; nftables apply;  
- Persistir inventário discovery além do pré-check (D-C-05 **A** / D-B-06 **B**).

## Abortos

Espelhar P2-1…P2-3 e regras A1–A8 da Fase B leitura quando aplicáveis.
