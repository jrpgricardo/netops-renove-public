import type { Principal } from "@/lib/rbac/engine.js";
import type { AuthMethod } from "@/lib/vault/methods.js";

/**
 * Tipos compartilhados do fluxo de verificação.
 *
 * **Existem separados de `secret-bridge.ts` por uma razão de segurança, não de
 * organização.** O teste de chamador único (T314) reprova qualquer módulo que
 * importe a ponte. Se os tipos morassem lá, o cliente do worker e os testes
 * precisariam importá-la só para nomear um parâmetro — e cada uma dessas
 * importações inocentes tornaria o teste inútil ao obrigá-lo a manter uma lista
 * de exceções que só cresce. Com os tipos aqui, **importar a ponte significa
 * exatamente uma coisa: pretender resolver um segredo.**
 */

export type SegredoResolvido = {
  readonly valor: string;
  readonly authMethod: AuthMethod;
};

/**
 * Quem pediu. `userId` acompanha o perfil porque a trilha responde "quem", e o
 * `Principal` do RBAC responde "o que pode" — perguntas diferentes, e uni-las
 * num tipo só faria o motor de permissão depender de identidade que não usa.
 */
export type Ator = { userId: string; principal: Principal };

export type Alvo = {
  connectorId: string;
  kind: string;
  baseUrl: string;
  timeoutMs: number;
  credentialId: string;
  segredo: SegredoResolvido;
};

export type MotivoNegado =
  | "sem_permissao"
  | "conector_inexistente"
  | "conector_arquivado"
  | "credencial_inexistente"
  | "credencial_revogada"
  | "credencial_de_outro_ambiente"
  | "destino_nao_autorizado"
  | "conector_tipo_errado"
  | "cofre_indisponivel"
  | "segredo_inexistente";

/**
 * O desfecho da ponte. **Recusa é valor devolvido, nunca exceção.**
 *
 * A diferença não é estilo. A negativa é evento de segurança e precisa
 * sobreviver à resposta: lançar de dentro da transação levaria o registro junto
 * no rollback, e a investigação não teria como saber que alguém tentou — que é
 * a regra que a Constitution escreve com todas as letras.
 */
export type DesfechoDaPonte = { ok: true; alvo: Alvo } | { ok: false; motivo: MotivoNegado };
