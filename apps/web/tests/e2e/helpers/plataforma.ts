import { expect, type Page } from "@playwright/test";

/**
 * Seleciona plataforma por `value` (id do catálogo), não pelo rótulo "id (fase X)".
 * Falha com diagnóstico claro se a opção estiver ausente — típico de harness
 * sem migration 0050 (`cml`) ou `.next`/prepare desatualizados.
 */
export async function selecionarPlataforma(
  page: Page,
  platformId: string,
): Promise<void> {
  const sel = page.getByRole("combobox", { name: "Plataforma", exact: true });
  await expect(sel).toBeVisible();
  const option = sel.locator(`option[value="${platformId}"]`);
  await expect(
    option,
    `plataforma "${platformId}" ausente no catálogo — reaplique migrations (0050=cml) e rebuild .next`,
  ).toBeAttached({ timeout: 5_000 });
  await sel.selectOption(platformId);
}
