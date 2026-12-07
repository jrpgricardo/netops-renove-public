import { afterEach, describe, expect, it, vi } from "vitest";
import {
  batfishAnalyzeUrl,
  executarMotorBatfish,
  executarMotorBatfishAsync,
  motorSelecionado,
  LIMITACAO_LAB_FIXTURE,
  LIMITACAO_REAL_SEM_PONTE,
  LIMITACAO_REAL_SEM_SNAPSHOT,
} from "@/lib/ops/batfish-motor.js";

describe("0063 Batfish motor lab", () => {
  const prevMotor = process.env.NETOPS_BATFISH_MOTOR;
  const prevUrl = process.env.NETOPS_BATFISH_ANALYZE_URL;
  const prevHost = process.env.NETOPS_BATFISH_HOST;

  afterEach(() => {
    if (prevMotor === undefined) delete process.env.NETOPS_BATFISH_MOTOR;
    else process.env.NETOPS_BATFISH_MOTOR = prevMotor;
    if (prevUrl === undefined) delete process.env.NETOPS_BATFISH_ANALYZE_URL;
    else process.env.NETOPS_BATFISH_ANALYZE_URL = prevUrl;
    if (prevHost === undefined) delete process.env.NETOPS_BATFISH_HOST;
    else process.env.NETOPS_BATFISH_HOST = prevHost;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ausente sem env", () => {
    delete process.env.NETOPS_BATFISH_MOTOR;
    expect(motorSelecionado()).toBe("ausente");
    const r = executarMotorBatfish("reachability", { src: "lab-a", dst: "lab-c" });
    expect(r.outcome).toBe("motor_ausente");
  });

  it("lab_fixture reachability A→C sucesso e C→A falha", () => {
    process.env.NETOPS_BATFISH_MOTOR = "lab_fixture";
    expect(motorSelecionado()).toBe("lab_fixture");
    const ok = executarMotorBatfish("reachability", { src: "lab-a", dst: "lab-c" });
    expect(ok.outcome).toBe("sucesso");
    expect(ok.limitations).toBe(LIMITACAO_LAB_FIXTURE);
    const fail = executarMotorBatfish("reachability", { src: "lab-c", dst: "lab-a" });
    expect(fail.outcome).toBe("falha");
  });

  it("lab_fixture sem params → limitacao", () => {
    process.env.NETOPS_BATFISH_MOTOR = "lab_fixture";
    const r = executarMotorBatfish("rota", {});
    expect(r.outcome).toBe("limitacao");
  });

  it("interface crítica do fixture", () => {
    process.env.NETOPS_BATFISH_MOTOR = "lab_fixture";
    expect(executarMotorBatfish("interface_critica", { interface: "wan1" }).outcome).toBe(
      "falha",
    );
    expect(
      executarMotorBatfish("interface_critica", { interface: "Loopback0" }).outcome,
    ).toBe("sucesso");
  });

  it("real sync não inventa sucesso", () => {
    process.env.NETOPS_BATFISH_MOTOR = "real";
    expect(motorSelecionado()).toBe("real");
    const r = executarMotorBatfish("reachability", { src: "a", dst: "b" });
    expect(r.outcome).toBe("limitacao");
    expect(r.summary).toMatch(/snapshot|async/i);
  });

  it("real async sem configTexts → LIMITACAO_REAL_SEM_SNAPSHOT", async () => {
    process.env.NETOPS_BATFISH_MOTOR = "real";
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("ok", { status: 200 }))),
    );
    const r = await executarMotorBatfishAsync("reachability", { src: "a", dst: "b" });
    expect(r.outcome).toBe("limitacao");
    expect(r.limitations).toBe(LIMITACAO_REAL_SEM_SNAPSHOT);
  });

  it("real async com configs sem ponte → LIMITACAO_REAL_SEM_PONTE", async () => {
    process.env.NETOPS_BATFISH_MOTOR = "real";
    delete process.env.NETOPS_BATFISH_ANALYZE_URL;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("ok", { status: 200 }))),
    );
    const r = await executarMotorBatfishAsync(
      "reachability",
      { src: "a", dst: "b" },
      { "lab-a": "hostname lab-a\n" },
    );
    expect(r.outcome).toBe("limitacao");
    expect(r.limitations).toBe(LIMITACAO_REAL_SEM_PONTE);
  });

  it("real async com configs + ponte POST /v3/batfish-analyze", async () => {
    process.env.NETOPS_BATFISH_MOTOR = "real";
    process.env.NETOPS_BATFISH_ANALYZE_URL = "https://worker.test/v3/batfish-analyze";
    expect(batfishAnalyzeUrl()).toBe("https://worker.test/v3/batfish-analyze");

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url.includes(":9997") || url.includes(":8888")) {
        return Promise.resolve(new Response("up", { status: 200 }));
      }
      expect(url).toBe("https://worker.test/v3/batfish-analyze");
      expect(init?.method).toBe("POST");
      const raw =
        typeof init?.body === "string"
          ? init.body
          : init?.body instanceof Buffer
            ? init.body.toString("utf8")
            : "{}";
      const body = JSON.parse(raw) as {
        case_kind: string;
        config_texts: Record<string, string>;
      };
      expect(body.case_kind).toBe("reachability");
      expect(body.config_texts["lab-a"]).toContain("hostname");
      return Promise.resolve(
        Response.json({
          outcome: "sucesso",
          limitations: "Análise via pybatfish.",
          summary: "reachability: caminho observado.",
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const r = await executarMotorBatfishAsync(
      "reachability",
      { src: "lab-a", dst: "10.0.0.2" },
      { "lab-a": "hostname lab-a\n" },
    );
    expect(r.outcome).toBe("sucesso");
    expect(r.summary).toMatch(/caminho/i);
  });
});
