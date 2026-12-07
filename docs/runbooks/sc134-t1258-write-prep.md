# Roteiro de preparação — T1258 alias WRITE

**Estado:** D-C-04 **Autorizado (lab)** pela Política de Autonomia de Laboratório.  
WRITE ≠ RO; origem RouterOS só `.81`.  
Este roteiro descreve os passos; executar na sessão SC-134 lab com guardas verdes.

Checklist operacional: `checklist-sessao-sc-134.md` §3.1  
Manual: `routeros-credencial-write-manual.md`

---

## A. Offline no box (operador console)

1. Confirmar SC-134-R verde + alvo RB5009 lab.  
2. Manter RO; origem RO = underlay `.82`/32.  
3. Criar grupo/usuário WRITE mínimo (bridge/VLAN 3000–3010).  
4. Origem WRITE = underlay `.81`/32; recusar origem cruzada.  
5. **Não** anotar senha em git/chat.  
6. Backup offline **antes** do 1º launch.

## B. OpenBao / UI em `.82`

1. Cadastrar alias WRITE exclusivo (`https_basic`) — **não** reutilizar alias RO.  
2. Binding no device lab.  
3. Launch WRITE permanece no AWX `.81`.

## C. O que a preparação documental sozinha **não** faz

- Não cria usuário no RouterOS até a sessão operacional.  
- Não grava alias no OpenBao até a sessão operacional.  
- Não versiona IP/senha.
