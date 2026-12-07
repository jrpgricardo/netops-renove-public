import { readFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";
import type postgres from "postgres";
import { avaliarVencimento, pendentes, type AvisoVencimento } from "./cert-expiry.js";
import { emitirAlerta } from "@/lib/alerting/emit.js";

/**
 * T213 · Vigilância do vencimento dos certificados de serviço (FR-034, US1/AC6).
 *
 * `cert-expiry.ts` sabia avaliar e não tinha chamador: a plataforma só
 * descobria o vencimento quando a fronteira parava de aceitar. FR-034 pede
 * alerta a **30 dias** e nível crítico a **7** — e alerta que ninguém emite não
 * é alerta.
 *
 * Lê as folhas montadas em disco, somente leitura, como o resto do material de
 * identidade. **Não** consulta o cofre: validade de certificado é dado público
 * do próprio arquivo, e ir ao cofre para lê-la criaria dependência onde não há.
 */

/** Folhas que a instalação monta, e o nome pelo qual o operador as conhece. */
export const FOLHAS: ReadonlyArray<{ arquivo: string; nome: string }> = [
  { arquivo: "app.crt", nome: "aplicação (web)" },
  { arquivo: "worker.crt", nome: "worker" },
  { arquivo: "ca.crt", nome: "autoridade interna" },
];

export type Vigilancia = {
  avisos: AvisoVencimento[];
  /** Os que exigem ação, do mais urgente ao menos. */
  pendentes: AvisoVencimento[];
};

/**
 * Avalia as folhas do diretório. Arquivo ausente ou ilegível **não** vira
 * silêncio: entra como `vencido`, porque um certificado que não se consegue ler
 * é indistinguível, para a fronteira, de um que não vale.
 */
export function avaliarFolhas(
  diretorio: string,
  agora: Date = new Date(),
  ler: (caminho: string) => Buffer = readFileSync,
): Vigilancia {
  const avisos = FOLHAS.map(({ arquivo, nome }) => {
    try {
      const cert = new X509Certificate(ler(`${diretorio}/${arquivo}`));
      return avaliarVencimento(nome, new Date(cert.validTo), agora);
    } catch {
      return {
        severidade: "vencido" as const,
        diasRestantes: -1,
        certificado: nome,
        mensagem:
          `não foi possível ler o certificado de ${nome}; ` +
          "confirme a montagem da PKI antes que a fronteira recuse",
      };
    }
  });

  return { avisos, pendentes: pendentes(avisos) };
}

/**
 * Emite alerta para cada folha que exige ação.
 *
 * Escopo de SISTEMA: a PKI é da instalação, não de um tenant. Atribuir o
 * vencimento a uma organização diria a ela que o problema é dela.
 *
 * `atencao` vira severidade `atencao`; `critico` e `vencido` viram `critico`. A
 * desduplicação de `emitirAlerta` cuida da repetição: um certificado que vence
 * em 20 dias gera UM alerta, não um por ciclo de sondagem.
 */
export async function alertarVencimentos(
  tx: postgres.TransactionSql,
  vigilancia: Vigilancia,
): Promise<number> {
  for (const aviso of vigilancia.pendentes) {
    await emitirAlerta(tx, {
      // O componente é `worker` quando a folha é dele, e `trilha` — a
      // instalação — nos demais: `alert.component` é domínio fechado (0013), e
      // inventar um valor exigiria migração para dizer o que a mensagem já diz.
      componente: aviso.certificado.includes("worker") ? "worker" : "trilha",
      severidade: aviso.severidade === "atencao" ? "atencao" : "critico",
      escopo: null,
      correlationId: `pki-${aviso.certificado}-${aviso.severidade}`,
      // A trilha está de pé quando a PKI vence: o evento não precisa esperar.
      auditPendente: false,
    });
  }
  return vigilancia.pendentes.length;
}
