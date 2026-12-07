import { LoginForm } from "./login-form";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { ssoLigado } from "@/lib/auth/sso.js";

/**
 * Login NetworkAI (Fase 1) — hero à esquerda + formulário (mockups 02/03).
 */
export default function LoginPage() {
  const sso = ssoLigado(process.env);
  return (
    <main className="relative flex min-h-screen flex-col bg-[var(--netops-bg)] lg:flex-row">
      <div className="absolute right-3 top-3 z-20">
        <ThemeToggle />
      </div>

      <section
        className="relative flex min-h-[42vh] flex-1 items-end overflow-hidden lg:min-h-screen lg:items-center"
        aria-label="Apresentação NetworkAI"
      >
        <img
          src="/brand/login-hero.png"
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{ background: "var(--netops-hero-overlay)" }}
          aria-hidden
        />
        <div className="relative z-10 w-full max-w-xl space-y-4 p-8 text-white lg:p-12">
          <img
            src="/brand/logo-horizontal.png"
            alt="NetworkAI"
            className="h-10 w-auto max-w-[240px] object-contain drop-shadow"
          />
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            NetworkAI
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-white/85 sm:text-base">
            A plataforma inteligente de operações de rede — Inteligência Artificial +
            NetOps + Segurança.
          </p>
        </div>
      </section>

      <section className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 px-4 py-10 lg:px-8">
        <LoginForm />
        <p className="max-w-md text-center text-xs text-[var(--netops-muted)]" data-testid="sso-status">
          {sso.google || sso.microsoft
            ? "SSO está marcado no ambiente, mas o retorno do provedor ainda não entra na sessão."
            : "SSO Microsoft e Google estão desligados nesta instalação."}
        </p>
      </section>
    </main>
  );
}
