# Fixtures sintéticas — F1 RO preflight

Somente metadados booleanos/enums. **Proibido** colocar host, IP, token, JWT, PEM ou FP completo nestes ficheiros.

| Fixture | Gate | Esperado |
|---------|------|----------|
| `ready-cml` | SC-CML-R | verify OK / apply stub ainda recusa allowlist |
| `ready-ftg` | SC-FTG-R | idem |
| `pending-auth-cml` | SC-CML-R | PENDING_AUTH |
| `pending-auth-ftg` | SC-FTG-R | PENDING_AUTH |
| `missing-dest-cml` | SC-CML-R | MISSING_DEST |
| `missing-fp-ftg` | SC-FTG-R | MISSING_FINGERPRINT |
