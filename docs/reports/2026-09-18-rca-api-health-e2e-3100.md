# RCA — `/api/health` 500 / falha de readiness E2E em lab-a (.82)

**Data**: 2026-09-18 · **Escopo**: diagnóstico local · **Sem** RB5009 / firewall / outras VMs

## Sintoma reportado

Probe Playwright `http://127.0.0.1:3100/api/health` falhava (timeout / 5xx) ao tentar E2E B-036; tentativa manual com `next dev` também observou health degradado.

## Causa raiz (inequívoca)

1. **Handler público** `GET /api/health` (`apps/web/app/api/health/route.ts`) **não tem caminho de 500**: sempre `{ status: "vivo" }` sem DB/cofre.
2. O E2E usa `next start` (produção) em `:3100` após Testcontainers. **Sem** `.next/BUILD_ID` (`pnpm --filter web build`), o `next start` não sobe corretamente → o probe do Playwright falha (recusa/timeout/página de erro do framework), interpretado como “health 500”.
3. Tentativas ad hoc com `next dev` + env incompleto confundem o diagnóstico; o caminho homologado é **build + `next start` + harness E2E**.

Compose `:3000` na mesma VM respondia `200 {"status":"vivo"}` durante o diagnóstico.

## Correção aplicada

- Pré-checagem em `playwright.config.ts`: falha cedo e com mensagem clara se `.next/BUILD_ID` ausente.
- Build de produção validado com placeholders CI.
- E2E B-036 + SC-134 UX reexecutados com sucesso (readiness OK).

## Não foi

Alteração de banco, `.env`, OpenBao, firewall, Compose persistente novo, ou conteúdo da rota `/api/health`.
