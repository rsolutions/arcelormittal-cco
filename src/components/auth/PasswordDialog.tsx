import { KeyRound } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PasswordField } from "./PasswordField";
import { authService } from "@/services/authService";
import { validPassword } from "@/lib/auth";

export function PasswordDialog() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) {
          setCurrent("");
          setPassword("");
          setConfirmation("");
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1 rounded border border-border px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground"
        >
          <KeyRound className="h-3 w-3" /> Minha senha
        </button>
      </DialogTrigger>
      <DialogContent className="border-border-strong bg-surface sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Alterar minha senha</DialogTitle>
          <DialogDescription>
            Use de 8 a 21 caracteres. Ao salvar, entre novamente com a nova senha.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setError(null);
            if (!validPassword(password)) {
              setError("A nova senha deve ter entre 8 e 21 caracteres.");
              return;
            }
            if (password !== confirmation) {
              setError("A confirmação está diferente da nova senha.");
              return;
            }
            setBusy(true);
            try {
              await authService.changePassword(current, password);
            } catch (reason) {
              setError(
                reason instanceof Error ? reason.message : "Não foi possível alterar a senha.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <PasswordField
            id="current-password"
            label="Senha atual"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
          />
          <PasswordField
            id="new-own-password"
            label="Nova senha"
            value={password}
            onChange={setPassword}
          />
          <PasswordField
            id="confirm-own-password"
            label="Confirmar nova senha"
            value={confirmation}
            onChange={setConfirmation}
          />
          {error ? (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Salvando…" : "Salvar nova senha"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
