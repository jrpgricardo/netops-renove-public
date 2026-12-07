# Roteiro de preparação — sessão API T1265 e T1261

**Estado:** D-C-01 **Autorizado (lab)** pela Política de Autonomia de Laboratório.  
**T1265 código:** gate `409 sessao_escrita_nao_autorizada` **já no repo** (migração 0048).  
Criar sessão real **após** pré-voo verde e **antes** do 1º launch HW.

---

## Ordem (pré-voo verde → sessão → T1261)

1. Backup evidenciado · WRITE cadastrada (T1258) · playbook HW homologado (T1271) · dual-allowlist **aplicada** com trap.  
2. `POST /api/automacao/sc134-write-sessions` (RBAC `automation.window.manage`) — janela ≤ 2h ou acordada.  
3. Confirmar `GET` lista a sessão; HW sem sessão continua 409.  
4. Só então T1261: 3 idas + 1 rollback via playbook **HW** no AWX `.81`.  
5. Revogar sessão no trap; cleanup dual-VM; **não** revoke RO/WRITE (B-037).

## Corpo ilustrativo (placeholders)

```http
POST /api/automacao/sc134-write-sessions
```

Campos: janela UTC, device_id, nota de política/lab. **Sem** IP, senha, cookie como auth.

T1261 fecha com evidência sanitizada 3+1 ou aborto P2.
