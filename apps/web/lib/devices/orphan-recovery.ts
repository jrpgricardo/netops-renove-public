import type postgres from "postgres";

/**
 * D12 · Recuperação de validações órfãs.
 */

export async function recuperarValidacoesOrfas(
  tx: postgres.TransactionSql,
  agora: Date = new Date(),
): Promise<number> {
  const candidatos = await tx<
    { device_id: string; attempt_id: string; timeout_ms: number; started_at: Date }[]
  >`
    select d.id as device_id, va.id as attempt_id,
           coalesce(e.connector_timeout_ms, 5000) as timeout_ms,
           va.started_at
      from device d
      join environment e on e.id = d.environment_id
      join validation_attempt va on va.device_id = d.id
     where d.validation_state = 'validating'
       and d.archived_at is null
       and va.finished_at is null`;

  let count = 0;
  for (const c of candidatos) {
    const limiteMs = c.timeout_ms * 2;
    if (agora.getTime() - new Date(c.started_at).getTime() < limiteMs) continue;

    await tx`
      update validation_attempt set
        verdict = 'interrupted',
        finished_at = now(),
        sanitized_error = 'validação interrompida — recuperação de órfão'
      where id = ${c.attempt_id}`;

    await tx`
      update device set validation_state = 'not_validated', updated_at = now()
      where id = ${c.device_id}`;
    count++;
  }
  return count;
}
