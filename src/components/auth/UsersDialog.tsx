import { RefreshCw, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ROLE_LABELS,
  validPassword,
  type AppRole,
  type AppUser,
  type UserDirectory,
} from "@/lib/auth";
import { usersService } from "@/services/usersService";
import { useAuth } from "@/hooks/useAuth";
import { PasswordField } from "./PasswordField";

const inputClass =
  "w-full rounded border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary";
const date = (value: string | null) =>
  value ? new Date(value).toLocaleString("pt-BR") : "Ainda não entrou";

export function UsersDialog() {
  const { user: actor } = useAuth();
  const [open, setOpen] = useState(false);
  const [directory, setDirectory] = useState<UserDirectory | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<AppUser | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("VISUALIZADOR");
  const [enabled, setEnabled] = useState(true);
  const [password, setPassword] = useState("");
  const [handoff, setHandoff] = useState<{ email: string; password: string } | null>(null);
  const [resetUser, setResetUser] = useState<AppUser | null>(null);
  const [resetSecret, setResetSecret] = useState("");
  const [resetDone, setResetDone] = useState(false);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDirectory(await usersService.list());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar os usuários.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  function select(user: AppUser | null) {
    setEditing(user);
    setName(user?.name ?? "");
    setEmail(user?.email ?? "");
    setRole(user?.role ?? "VISUALIZADOR");
    setEnabled(user?.enabled ?? true);
    setPassword("");
    setError(null);
    setMessage(null);
  }
  if (actor?.role !== "SUPERADMIN") return null;
  const visible =
    directory?.users.filter((user) =>
      `${user.name} ${user.email}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) {
          setPassword("");
          setResetSecret("");
          setHandoff(null);
          setResetUser(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex min-h-9 items-center gap-2 rounded border border-primary/50 px-3 font-mono text-[10px] text-primary"
        >
          <Users className="h-4 w-4" /> Usuários
        </button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%_-_1rem)] flex-col overflow-hidden border-border-strong bg-surface sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase">
            Administração de usuários
          </DialogTitle>
          <DialogDescription>
            Cadastre contas, defina papéis, desative acessos e redefina senhas.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {directory?.users.filter((user) => user.enabled).length ?? 0} usuário(s) ativo(s)
            </span>
            <button
              type="button"
              onClick={() => void load()}
              disabled={busy || loading}
              className="flex items-center gap-1 rounded border border-border px-3 py-1.5 text-xs"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> Atualizar
              usuários
            </button>
          </div>
          {error ? (
            <p role="alert" className="rounded border border-danger/40 p-3 text-xs text-danger">
              {error}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="rounded border border-primary/40 p-3 text-xs text-primary">
              {message}
            </p>
          ) : null}
          {handoff ? (
            <section
              aria-label="Dados do novo acesso"
              className="space-y-3 rounded border border-primary/40 bg-primary/5 p-4"
            >
              <p className="text-sm">Conta criada: {handoff.email}</p>
              <p className="text-xs text-muted-foreground">
                Copie a senha antes de fechar. Ela não será exibida novamente pelo cadastro.
              </p>
              <PasswordField
                id="created-password"
                label="Senha do novo usuário"
                value={handoff.password}
                onChange={() => {}}
                readOnly
              />
              <button
                type="button"
                onClick={() => setHandoff(null)}
                className="text-xs text-primary"
              >
                Fechar dados do acesso
              </button>
            </section>
          ) : null}
          <div className="grid min-w-0 gap-5 md:grid-cols-2">
            <form
              className="min-w-0 space-y-3 rounded border border-border bg-surface-2 p-4"
              onSubmit={async (event) => {
                event.preventDefault();
                setError(null);
                setMessage(null);
                if (!editing && !validPassword(password)) {
                  setError("A senha deve ter entre 8 e 21 caracteres.");
                  return;
                }
                setBusy(true);
                try {
                  if (editing) {
                    const saved = await usersService.update({
                      id: editing.id,
                      expectedVersion: editing.version,
                      name,
                      email,
                      role,
                      enabled,
                    });
                    if (saved.id === actor.id) return;
                  } else {
                    await usersService.create({ name, email, role, enabled, password });
                    setHandoff({ email, password });
                  }
                  select(null);
                  setMessage(
                    editing
                      ? "Usuário atualizado. As sessões anteriores foram encerradas."
                      : "Usuário cadastrado.",
                  );
                  await load();
                } catch (reason) {
                  setError(
                    reason instanceof Error ? reason.message : "Não foi possível salvar o usuário.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-mono text-xs font-semibold uppercase">
                  {editing ? "Editar usuário" : "Novo usuário"}
                </h3>
                {editing ? (
                  <button
                    type="button"
                    onClick={() => select(null)}
                    className="text-xs text-primary"
                  >
                    Novo cadastro
                  </button>
                ) : null}
              </div>
              <label className="block text-xs text-muted-foreground" htmlFor="user-name">
                Nome
              </label>
              <input
                id="user-name"
                required
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={inputClass}
              />
              <label className="block text-xs text-muted-foreground" htmlFor="user-email">
                E-mail do usuário
              </label>
              <input
                id="user-email"
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={inputClass}
              />
              <label className="block text-xs text-muted-foreground" htmlFor="user-role">
                Papel do usuário
              </label>
              <select
                id="user-role"
                value={role}
                onChange={(event) => setRole(event.target.value as AppRole)}
                className={inputClass}
              >
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Visualização consulta o painel. Admin controla as funções disponíveis e edita
                equipamentos. Superadmin também administra os usuários.
              </p>
              {editing ? (
                <>
                  <label className="block text-xs text-muted-foreground" htmlFor="user-enabled">
                    Situação da conta
                  </label>
                  <select
                    id="user-enabled"
                    value={enabled ? "active" : "disabled"}
                    onChange={(event) => setEnabled(event.target.value === "active")}
                    className={inputClass}
                  >
                    <option value="active">Ativa</option>
                    <option value="disabled">Desativada</option>
                  </select>
                  <p className="text-[11px] text-muted-foreground">
                    Salvar alterações encerra as sessões deste usuário. O último Superadmin ativo
                    será preservado.
                  </p>
                </>
              ) : (
                <PasswordField
                  id="user-password"
                  label="Senha inicial"
                  value={password}
                  onChange={setPassword}
                  generator
                />
              )}
              <button
                type="submit"
                disabled={busy || loading}
                className="flex items-center gap-2 rounded bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
              >
                <UserPlus className="h-4 w-4" />
                {busy ? "Salvando…" : editing ? "Salvar usuário" : "Cadastrar usuário"}
              </button>
            </form>
            <section className="min-w-0 space-y-3" aria-label="Usuários cadastrados">
              <label className="block text-xs text-muted-foreground" htmlFor="user-search">
                Buscar usuário
              </label>
              <input
                id="user-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className={inputClass}
                placeholder="Nome ou e-mail"
              />
              {visible.map((user) => (
                <div
                  key={user.id}
                  className="space-y-2 rounded border border-border bg-surface-2 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="break-words text-sm font-semibold">
                      {user.name}
                      {user.id === actor.id ? " · Você" : ""}
                    </p>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {user.enabled ? "ATIVO" : "DESATIVADO"}
                    </span>
                  </div>
                  <p className="break-all font-mono text-[11px] text-muted-foreground">
                    {user.email}
                  </p>
                  <p className="text-xs text-primary">{ROLE_LABELS[user.role]}</p>
                  <p className="text-[10px] text-muted-foreground">
                    Último acesso: {date(user.lastLoginAt)}
                  </p>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => select(user)}
                      className="text-primary"
                    >
                      Editar usuário
                    </button>
                    <button
                      type="button"
                      disabled={busy || user.id === actor.id}
                      title={
                        user.id === actor.id ? "Use Minha senha para alterar sua senha" : undefined
                      }
                      onClick={() => {
                        setResetUser(user);
                        setResetSecret("");
                        setResetDone(false);
                        setError(null);
                      }}
                      className="text-muted-foreground disabled:opacity-40"
                    >
                      Redefinir senha
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </div>
          {resetUser ? (
            <section
              aria-label="Redefinir senha do usuário"
              className="space-y-3 rounded border border-primary/40 bg-surface-2 p-4"
            >
              <p className="text-sm font-semibold">Redefinir senha: {resetUser.email}</p>
              <PasswordField
                id="reset-user-password"
                label="Nova senha do usuário"
                value={resetSecret}
                onChange={setResetSecret}
                generator={!resetDone}
                readOnly={resetDone}
              />
              <p className="text-xs text-muted-foreground">
                A senha anterior deixará de funcionar e as sessões deste usuário serão encerradas.
              </p>
              {resetDone ? (
                <p role="status" className="text-xs text-primary">
                  Senha redefinida. Copie antes de fechar.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (!validPassword(resetSecret)) {
                      setError("A senha deve ter entre 8 e 21 caracteres.");
                      return;
                    }
                    setBusy(true);
                    setError(null);
                    try {
                      await usersService.resetPassword(
                        resetUser.id,
                        resetUser.version,
                        resetSecret,
                      );
                      setResetDone(true);
                      await load();
                    } catch (reason) {
                      setError(
                        reason instanceof Error
                          ? reason.message
                          : "Não foi possível redefinir a senha.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="rounded bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
                >
                  Confirmar redefinição
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setResetUser(null);
                  setResetSecret("");
                }}
                className="ml-3 text-xs text-muted-foreground"
              >
                Fechar redefinição
              </button>
            </section>
          ) : null}
          <details className="rounded border border-border px-3 py-2">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Últimas alterações de usuários
            </summary>
            <ul className="mt-2 space-y-2 text-[11px] text-muted-foreground">
              {directory?.audit.map((event) => (
                <li key={event.id}>
                  {date(event.changedAt)} · {event.actor} ·{" "}
                  {(
                    {
                      USER_CREATED: "Cadastro criado",
                      USER_UPDATED: "Cadastro alterado",
                      PASSWORD_RESET: "Senha redefinida",
                      OWN_PASSWORD_CHANGED: "Senha pessoal alterada",
                    } as Record<string, string>
                  )[event.action] ?? event.action}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  );
}
