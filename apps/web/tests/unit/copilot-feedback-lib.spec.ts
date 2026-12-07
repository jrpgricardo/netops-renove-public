import { describe, it, expect, vi, beforeEach } from "vitest";
import type postgres from "postgres";

vi.mock("@/lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "@/lib/audit/writer.js";
import { registrarFeedbackCopiloto } from "@/lib/copilot/feedback.js";

const audit = vi.mocked(recordAudit);
const escopo = { orgId: "org-1", environmentId: "env-1" };

type Estado = {
  role: string;
  encontrada: boolean;
  feedbackId: string;
};

function tx(estado: Estado): postgres.TransactionSql {
  return ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    if (q.includes("from copilot_message")) {
      if (!estado.encontrada) return Promise.resolve([]);
      return Promise.resolve([{
        id: values[0] ?? "msg-1",
        role: estado.role,
        conversation_id: "conv-1",
      }]);
    }
    if (q.includes("insert into copilot_feedback")) {
      return Promise.resolve([{ id: estado.feedbackId }]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
}

describe("registrarFeedbackCopiloto", () => {
  beforeEach(() => {
    audit.mockClear();
  });

  it("persiste feedback e audita sucesso", async () => {
    const r = await registrarFeedbackCopiloto(
      tx({ role: "assistant", encontrada: true, feedbackId: "fb-1" }),
      escopo,
      "user-1",
      "corr-1",
      {
        conversationId: "conv-1",
        messageId: "msg-1",
        rating: "util",
        note: "  texto curto  ",
      },
    );
    expect(r).toEqual({ id: "fb-1" });
    expect(audit).toHaveBeenCalled();
    const eventoOk = audit.mock.calls.at(-1)?.[2] as {
      action?: string;
      outcome?: string;
      actorId?: string;
      params?: { rating?: string; has_note?: boolean };
    };
    expect(eventoOk.action).toBe("copilot.feedback");
    expect(eventoOk.outcome).toBe("sucesso");
    expect(eventoOk.actorId).toBe("user-1");
    expect(eventoOk.params?.rating).toBe("util");
    expect(eventoOk.params?.has_note).toBe(true);
  });

  it("note vazia vira null e has_note false", async () => {
    await registrarFeedbackCopiloto(
      tx({ role: "assistant", encontrada: true, feedbackId: "fb-2" }),
      escopo,
      "user-1",
      "corr-1",
      {
        conversationId: "conv-1",
        messageId: "msg-1",
        rating: "nao_util",
        note: "   ",
      },
    );
    expect(audit).toHaveBeenCalled();
    const eventoVazio = audit.mock.calls.at(-1)?.[2] as { params?: { has_note?: boolean } };
    expect(eventoVazio.params?.has_note).toBe(false);
  });

  it("rejeita mensagem ausente ou não-assistente", async () => {
    await expect(
      registrarFeedbackCopiloto(
        tx({ role: "assistant", encontrada: false, feedbackId: "x" }),
        escopo,
        "user-1",
        "corr-1",
        {
          conversationId: "conv-1",
          messageId: "msg-x",
          rating: "util",
        },
      ),
    ).rejects.toThrow("mensagem_invalida");

    await expect(
      registrarFeedbackCopiloto(
        tx({ role: "user", encontrada: true, feedbackId: "x" }),
        escopo,
        "user-1",
        "corr-1",
        {
          conversationId: "conv-1",
          messageId: "msg-1",
          rating: "util",
        },
      ),
    ).rejects.toThrow("mensagem_invalida");
    expect(audit).not.toHaveBeenCalled();
  });
});