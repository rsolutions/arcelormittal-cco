import { Cpu, RefreshCw } from "lucide-react";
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
import { useAuth } from "@/hooks/useAuth";
import { equipmentIndications, equipmentOnline, equipmentSignalState } from "@/lib/cco/telemetry";
import { telemetryService } from "@/services/telemetryService";
import type { SelectedObject, Signal } from "@/lib/cco/types";
import { EquipmentIdentificationDialog } from "./EquipmentIdentificationDialog";
import { aspectColor } from "./map/palette";

export function EquipmentDialog({
  signals,
  onSelect,
}: {
  signals: Signal[];
  onSelect: (selection: SelectedObject) => void;
}) {
  const snapshot = useTelemetry();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const devices = snapshot.devices;
  const online = devices.filter((device) => equipmentOnline(device, snapshot)).length;
  const indications = equipmentIndications(devices, (device) => equipmentOnline(device, snapshot));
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
              {online}/{devices.length}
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
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">
              {snapshot.status === "CONNECTED"
                ? "Atualização a cada 10 segundos"
                : "Consultando equipamentos"}
            </span>
            <button
              type="button"
              onClick={() => void telemetryService.refresh()}
              className="flex items-center gap-1 text-primary"
            >
              <RefreshCw className="h-3 w-3" /> Atualizar dados
            </button>
          </div>
          {snapshot.message ? (
            <p
              role="alert"
              className="rounded border border-caution/40 bg-caution/5 p-3 text-xs text-caution"
            >
              {snapshot.message}
            </p>
          ) : null}
          <div className="space-y-2">
            {snapshot.status === "CONNECTED" && !devices.length ? (
              <p className="py-3 text-xs text-muted-foreground">
                Nenhum token vinculado. Um Admin ou Superadmin pode cadastrar os equipamentos
                recebidos.
              </p>
            ) : null}
            {devices.map((device) => {
              const display = equipmentSignalState(device, snapshot, Date.now(), indications);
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
                    <span
                      className="font-mono text-[9px]"
                      style={{ color: aspectColor[display.aspect] }}
                    >
                      {display.aspect} · {display.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm">{device.name}</p>
                  {device.equipmentRole === "REPETIDORA" ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Espelho da Principal {display.reference?.signalLabel ?? "indisponível"} ·{" "}
                      {device.repeaterForToken}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    Comunicação da placa:{" "}
                    {equipmentOnline(device, snapshot)
                      ? "Em comunicação"
                      : "Sem atualização recente"}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    LoRa {device.data?.loraAddress ?? "—"} ·{" "}
                    {device.receivedAt
                      ? new Date(device.receivedAt).toLocaleString("pt-BR")
                      : "Aguardando dados"}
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
      {user?.role === "ADMINISTRADOR" || user?.role === "SUPERADMIN" ? (
        <EquipmentIdentificationDialog signals={signals} onSelect={onSelect} />
      ) : null}
    </>
  );
}
