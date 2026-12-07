# Scripts F1 — preflight RO fail-closed (SC-CML-R / SC-FTG-R)

Automação de **metadados** de pré-voo para sessões de somente leitura CML/Forti.
Default: **dry-run**. Sem autenticação em `.85`/`.86`, sem leitura de segredo, sem
impressão de host/IP/token/FP completo, sem tocar iptables/nftables.

## Entrada

```bash
bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R|SC-FTG-R <ação> [--apply]
```

| Ação | Comportamento |
|------|----------------|
| `status` | Metadados sanitizados + veredicto |
| `prepare` | Materializa sessão a partir de fixture ou stub `PENDING_AUTH` |
| `verify` | Fail-closed se alias / destino / fingerprint metadata ausentes |
| `remove` | Apaga dir de sessão (só metadados) |
| `dry-run` | `prepare` + avaliação; `iptables_touched=false` |
| `apply` | Stub: exige `--apply` **e** `NETOPS_F1_ALLOW_APPLY=1`; recusa se `PENDING_AUTH`; mesmo `READY` mantém allowlist `PROPOSED` |

## Fixtures sintéticas

Ver `fixtures/README.md`. Usar com `--fixture` ou `NETOPS_F1_FIXTURE=…`.

## Testes

```bash
bash scripts/f1/tests/test-f1-ro-preflight-dry-run.sh
```

## Relação com allowlist real

Apply de firewall **não** é responsabilidade deste script. Allowlist F1 permanece
`PROPOSED` até decisão PM nomeada + script `deploy/host-firewall/` dedicado (fora
do default deste preflight).

## Runbooks

- `docs/runbooks/sc-cml-r-leitura.md`
- `docs/runbooks/sc-ftg-r-leitura.md`
- Template: `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md`
