# Proposta UX — jornada visual de leitura RouterOS (Fase B)

**Data**: 2026-09-17 · **Status**: proposta (sem alteração de UI nesta wave)  
**Escopo**: Inventário → dispositivos · SC-134-R  
**Base**: ADR-0021 + painel atual (`dispositivos-painel.tsx`) · D-B-08 **A**

> Não implementar sem aprovação PM. Lacunas abaixo são dependências reportadas.

---

## Estados da jornada (leitura)

| Estado | Sinal UI proposto | Ações permitidas | Proibido | Lacuna vs código atual |
|--------|-------------------|------------------|----------|-------------------------|
| **Não validado** (`not_validated`) | Badge neutro “Não validado” + ação sugerida “Validar conectividade” | Validar (se `device.validate` + credencial) | Write AWX; confirm sem pending | Já há `rotuloEstado` / `acaoSugerida` |
| **Validação necessária** (`validation_required`) | Badge âmbar “Validação necessária” | Validar de novo | TOFU / auto-confirm | Distinguir visualmente de `not_validated` (ADR-0021 exige rótulos diferentes — verificar contraste) |
| **Identidade pendente** | Painel dedicado “Identidade observada” + botão **Confirmar** só com `podeConfirmarIdentidade` | Confirm (`host_identity.confirm`); recusar = abort A2 | Carona validate/update; commit de FP | **D-B-08 OK**: botão gated por `podeConfirmarIdentidade`. **Risco**: UI exibe `managementAddress` + fingerprint pendente em claro — ok para operador no console; **nunca** copiar para evidência git |
| **Identidade confirmada / Validado** (`validated`) | Badge verde “Validado” + discovery kinds | Re-validar; ler discovery | Write | Discovery bridge = deferred (D-B-06 **B**) — mostrar “adiado W4-C” se ausente |
| **Indisponível** (`unreachable` / `timeout` / `protocol_unavailable`) | Badge vermelho com veredito ADR-0021 | Retry após rede; sem abrir firewall | Apply nftables (A4) | Mapear veredito → copy operador (já parcial em `device-erros-ui`) |
| **Falha de autenticação** (`auth_failure` / `insufficient_authorization`) | Badge vermelho; mensagem **uniforme** (sem detalhe de token) | Corrigir alias/versão/grupo RO offline | Rotacionar às cegas; upgrade para token write | Garantir copy: “revisar alias RO / grupo no box” |

---

## Regras transversais

1. Confirm **nunca** TOFU; botão ausente se sem `device.host_identity.confirm`.
2. Fase B: sem CTA de Automação / playbook no fluxo de leitura.
3. Evidência sanitizada ≠ espelho da UI (UI pode mostrar FP para comparação local).

## Decisões que pedem aprovação PM

- Implementar badges/jornada acima no painel (escopo UX produto)?
- Redigir fingerprint na UI (mostrar só prefixo) vs manter completo para comparação?
- Exibir hint “bridge/vlan discovery adiado (W4-C)” na área de discovery?
- Itens UX-R1…R7 (abaixo) como pacote de polish?

## Backlog UX sugerido (sem implementar)

| ID | Item | Prioridade |
|----|------|------------|
| UX-R1 | Badge por estado + último veredito no cartão (não só toast) | Alta |
| UX-R2 | Separar feedback sucesso/erro (`role="alert"`) | Alta |
| UX-R3 | Cabeçalho “Identidade pendente” enquanto há fingerprint pendente | Alta |
| UX-R4 | Sinal “Identidade confirmada” distinto de “Validado” | Média |
| UX-R5 | Contexto READ: rebaixar Editar/Adotar/Arquivar | Média |
| UX-R6 | Renomear “Indisponível” em célula de discovery → “Campo não coletado” | Baixa |
| UX-R7 | Copy se há pending e `!podeConfirmarIdentidade` | Baixa |

**D-B-08:** gate verificado — botão só com `podeConfirmarIdentidade`.
