import { Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { generatePassword } from "@/lib/auth";

export function PasswordField({
  id,
  label,
  value,
  onChange,
  generator = false,
  readOnly = false,
  autoComplete = "new-password",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  generator?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          required
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          readOnly={readOnly}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded border border-border bg-background py-2 pl-3 pr-11 font-mono text-sm outline-none focus:border-primary"
        />
        <button
          type="button"
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-0 right-0 px-3 text-muted-foreground"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
        {!readOnly ? <span>8 a 21 caracteres · {Array.from(value).length}/21</span> : null}
        {generator && !readOnly ? (
          <button
            type="button"
            onClick={() => {
              onChange(generatePassword());
              setCopied(false);
            }}
            className="flex items-center gap-1 text-primary"
          >
            <RefreshCw className="h-3 w-3" /> Gerar senha
          </button>
        ) : null}
        {generator || readOnly ? (
          <button
            type="button"
            disabled={!value}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
                setCopied(true);
              } catch {
                setVisible(true);
              }
            }}
            className="flex items-center gap-1 disabled:opacity-40"
          >
            <Copy className="h-3 w-3" /> {copied ? "Copiada" : "Copiar senha"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
