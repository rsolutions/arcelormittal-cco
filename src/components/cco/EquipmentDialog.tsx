import { Cable, Cpu, LogOut, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTelemetry } from "@/hooks/useTelemetry";
import { equipmentOnline } from "@/lib/cco/telemetry";
import { telemetryService } from "@/services/telemetryService";
import type { SelectedObject, Signal } from "@/lib/cco/types";
import { EquipmentIdentificationDialog } from "./EquipmentIdentificationDialog";

export function EquipmentDialog({
  signals,
  onSelect,
}: {
  signals: Signal[];
  onSelect: (selection: SelectedObject) => void;
}) {
  const snapshot = useTelemetry();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("cco-leitura");
  const [error, setError] = useState<string | null>(null);
  const devices = snapshot.devices;
  const connected = snapshot.status === "CONNECTED";
  const online = devices.filter((device) => equipmentOnline(device, snapshot)).length;
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <button
            type="button"
            className="flex min-h-9 items-center gap-2 rounded border border-border-strong px-3 font-mono text-[10px] tracking-wider hover:border-primary"
          >
            <Cpu className="h-4 w-4 text-primary" /> Equipamentos
            <span className="rounded bg-surface-2 px-1.5 py-0.5 tabular-nums">
              {snapshot.role ? `${online}/${devices.length}` : "Consultar"}
            </span>
          </button>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto border-border-strong bg-surface sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-mono text-sm uppercase">
              <Cpu className="h-4 w-4 text-primary" /> Equipamentos recebidos
            </DialogTitle>
            <DialogDescription>
              Dados das controladoras vinculadas às estações e sinaleiros do mapa.
            </DialogDescription>
          </DialogHeader>
          {!connected ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                try {
                  telemetryService.connect(password, username);
                  setPassword("");
                  setError(null);
                } catch {
                  setError("Não foi possível iniciar a conexão.");
                }
              }}
              className="space-y-3 rounded border border-border bg-surface-2 p-4"
            >
              <p className="text-sm">Conectar aos equipamentos</p>
              <label className="block text-xs text-muted-foreground" htmlFor="telemetry-profile">
                Perfil de acesso
              </label>
              <select
                id="telemetry-profile"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="w-full rounded border border-border bg-background px-3 py-2 text-xs"
              >
                <option value="cco-leitura">Consulta / Operador</option>
                <option value="painel-admin">Admin</option>
                <option value="painel-superadmin">Superadmin</option>
              </select>
              <label className="block text-xs text-muted-foreground" htmlFor="telemetry-password">
                Senha de acesso
              </label>
              <input
                id="telemetry-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded border border-border bg-background px-3 py-2 font-mono text-sm outline-none focus:border-primary"
              />
              <button
                type="submit"
                disabled={snapshot.status === "LOADING"}
                className="flex items-center gap-2 rounded bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {snapshot.status === "LOADING" ? (
                  <RefreshCw className="h-3 w-3 animate-spin" />
                ) : (
                  <Cable className="h-3 w-3" />
                )}{" "}
                Conectar dados
              </button>
              <p className="text-[11px] text-muted-foreground">
                A senha não é salva pelo painel. Admin e Superadmin podem editar os vínculos.
              </p>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-primary">
                Leitura conectada ·{" "}
                {snapshot.role === "SUPERADMIN"
                  ? "Superadmin"
                  : snapshot.role === "ADMINISTRADOR"
                    ? "Admin"
                    : "Consulta"}{" "}
                · atualização a cada 10 segundos
              </span>
              <button
                type="button"
                className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => telemetryService.disconnect()}
              >
                <LogOut className="h-3 w-3" /> Desconectar
              </button>
            </div>
          )}
          {snapshot.message || error ? (
            <p
              role="alert"
              className="rounded border border-caution/40 bg-caution/5 p-3 text-xs text-caution"
            >
              {error ?? snapshot.message}
            </p>
          ) : null}
          <div className="space-y-2">
            {connected && !devices.length ? (
              <p className="py-3 text-xs text-muted-foreground">
                Nenhum token vinculado. Um Admin ou Superadmin pode cadastrar os equipamentos
                recebidos.
              </p>
            ) : null}
            {devices.map((device) => {
              const signal = signals.find(
                (s) => s.yardId === device.yardId && s.label === device.signalLabel,
              );
              return (
                <button
                  type="button"
                  key={device.token}
                  disabled={!signal}
                  onClick={() => {
                    if (signal) {
                      onSelect({ kind: "SINAL", id: signal.id });
                      setOpen(false);
                    }
                  }}
                  className="block w-full rounded border border-border bg-surface-2 p-4 text-left hover:border-primary"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-lg font-bold tracking-widest text-primary">
                      {device.token}
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground">
                      {equipmentOnline(device, snapshot)
                        ? "EM COMUNICAÇÃO"
                        : connected
                          ? "SEM ATUALIZAÇÃO RECENTE"
                          : "NÃO CONECTADO"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm">{device.name}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    LoRa {device.data?.loraAddress ?? "—"} ·{" "}
                    {device.receivedAt
                      ? new Date(device.receivedAt).toLocaleString("pt-BR")
                      : "Aguardando consulta"}
                  </p>
                  <p className="mt-2 font-mono text-[10px] text-primary">
                    Abrir detalhes no mapa →
                  </p>
                </button>
              );
            })}
          </div>
          {snapshot.pendingDecodes > 0 ? (
            <p className="text-xs text-muted-foreground">
              Processando {snapshot.pendingDecodes} mensagens recebidas.
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
      {snapshot.role === "ADMINISTRADOR" || snapshot.role === "SUPERADMIN" ? (
        <EquipmentIdentificationDialog signals={signals} onSelect={onSelect} />
      ) : null}
    </>
  );
}
