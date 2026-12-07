# Roteiro — backup offline RB5009 lab (pré SC-134)

**Tipo**: procedimento manual · **Não executar** até formulário SC-134 arch aprovado  
**Template**: `docs/runbooks/sc134-backup-offline-TEMPLATE.md`  
**T1261**: sem backup evidenciado → escrita bloqueada (P2-10).

---

## Objetivo

Gerar, **no equipamento lab**, cópia restaurável da configuração **antes** do 1º launch SC-134,
com evidência sanitizada (sem versionar dump). Guardas de backup **não** são relaxadas por
`sod_policy=lab_rbac` (ADR-0039).

## Pré-condições (quando a sessão for autorizada)

- [ ] D-C-01 **A** e D-C-07 **A** registrados (ou backup antecipado **explicitamente** autorizado pelo PM).  
- [ ] Operador físico/console no box lab — **não** via NetOps write / AWX.  
- [ ] Confirmar alvo = lab (abortar se dúvida de produção — P2-1).

## Passos (alto nível — sem IPs/segredos)

1. Acessar o RouterOS lab por console/Winbox/CLI **local** acordado pela equipe.  
2. Exportar ou gerar backup binário conforme procedimento MikroTik da versão em uso.  
3. Armazenar o arquivo em mídia/pasta **offline** do lab (não no git NetOps).  
4. Preencher `sc134-backup-offline-TEMPLATE.md` (checksum opcional; sem anexar arquivo).  
5. Confirmar que o formulário **não** contém usuário/senha/IP de gerência.

## Abortar se

- Dúvida de produção; pedido para “backup via API NetOps write”; pedido para commitar o `.backup`.

## Relação com WRITE

Backup **precede** a criação/uso da credencial WRITE em launches (checklist §1 / §3.4).  
RO permanece (D-B-09); backup não substitui revoke no encerramento (B-037).
