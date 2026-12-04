import { Eye, EyeOff, LockKeyhole, TrainFront } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { authService } from "@/services/authService";
import { validPassword } from "@/lib/auth";

export function AuthGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  return auth.user ? children : <LoginPage />;
}

function LoginPage() {
  const auth = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <TrainFront className="h-9 w-9 text-primary" />
          <div>
            <p className="font-mono text-xl font-bold tracking-[0.16em]">CCO CENTRAL</p>
            <p className="tech-label">ArcelorMittal Libéria</p>
          </div>
        </div>
        <section className="rounded-lg border border-border-strong bg-surface p-6 shadow-2xl sm:p-8">
          <LockKeyhole className="mb-5 h-7 w-7 text-primary" />
          <h1 className="text-2xl font-semibold">Acessar o painel</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Entre com seu e-mail e senha cadastrados.
          </p>
          <form
            className="mt-7 space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              setError(null);
              if (!validPassword(password)) {
                setError("A senha deve ter entre 8 e 21 caracteres.");
                return;
              }
              setBusy(true);
              try {
                await authService.login(email, password);
                setPassword("");
              } catch (reason) {
                setError(
                  reason instanceof Error
                    ? reason.message
                    : "Não foi possível entrar. Tente novamente.",
                );
                setPassword("");
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block text-sm" htmlFor="login-email">
              E-mail
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded border border-border bg-background px-3 py-3 text-sm outline-none focus:border-primary"
            />
            <label className="block text-sm" htmlFor="login-password">
              Senha
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                disabled={busy}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded border border-border bg-background py-3 pl-3 pr-11 text-sm outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setVisible(!visible)}
                aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
                className="absolute inset-y-0 right-0 px-3 text-muted-foreground"
              >
                {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {error || auth.message ? (
              <p
                role="alert"
                className="rounded border border-danger/30 bg-danger/5 p-3 text-sm text-danger"
              >
                {error ?? auth.message}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded bg-primary py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {busy ? "Entrando…" : "Entrar"}
            </button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Esqueceu a senha ou precisa de acesso? Solicite ao Superadmin.
            </p>
          </form>
        </section>
        <p className="mt-5 text-center font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
          Monitoramento ferroviário · Acesso restrito
        </p>
      </div>
    </main>
  );
}
