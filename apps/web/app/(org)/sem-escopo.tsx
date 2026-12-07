/**
 * Estado vazio explícito das telas administrativas (Princípio VII).
 *
 * Uma tabela vazia é ambígua: pode significar "não há ambientes" ou "sua
 * sessão caiu". Sob RLS as duas produzem exatamente o mesmo conjunto vazio,
 * então a tela precisa dizer qual é — o operador em turno não pode ficar
 * adivinhando por que a lista sumiu.
 *
 * `sem_escopo` (Inc 4.1 / D2): sessão válida, nenhum par org+ambiente.
 * Não menciona outras organizações.
 */
export function SemEscopo({
  reason,
}: {
  reason: "sem_sessao" | "sem_acesso" | "sem_escopo";
}) {
  const texto =
    reason === "sem_sessao"
      ? {
          rotulo: "[SESSÃO ENCERRADA]",
          detalhe: "Entre novamente para retomar o escopo de trabalho.",
        }
      : reason === "sem_escopo"
        ? {
            rotulo: "[SEM ESCOPO]",
            detalhe:
              "Sua conta está autenticada, mas não há par organização e ambiente autorizado. Peça vínculo ao Administrador.",
          }
        : {
            rotulo: "[SEM ACESSO NESTE ESCOPO]",
            detalhe:
              "Seu perfil não vale para o par organização e ambiente ativo, ou a organização está suspensa. Troque o escopo ativo.",
          };

  return (
    <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
      <p className="font-mono text-sm">{texto.rotulo}</p>
      <p className="mt-2 text-sm text-[var(--netops-muted)]">{texto.detalhe}</p>
      {reason === "sem_escopo" ? (
        <p className="mt-4">
          <a href="/login" className="netops-link text-sm">
            Voltar ao login
          </a>
        </p>
      ) : null}
    </main>
  );
}
