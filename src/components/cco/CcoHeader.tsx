import { Link } from "@tanstack/react-router";
import { Radio, ServerCog, Database, Cpu, TrainFront, LogOut } from "lucide-react";
import { formatClock, formatDate } from "@/lib/cco/geometry";
import type { Alarm, Connectivity, SelectedObject, Signal } from "@/lib/cco/types";
import { useHydrated } from "@/hooks/useCco";
import { AlertsDialog } from "./AlertsDialog";
import { EquipmentDialog } from "./EquipmentDialog";
import { useTelemetry } from "@/hooks/useTelemetry";
import { useAuth } from "@/hooks/useAuth";
import { ROLE_LABELS } from "@/lib/auth";
import { authService } from "@/services/authService";
import { UsersDialog } from "@/components/auth/UsersDialog";
import { PasswordDialog } from "@/components/auth/PasswordDialog";

const statusColor: Record<string, string> = {
  ONLINE: "var(--state-clear)",
  SINCRONIZADOS: "var(--state-clear)",
  DEGRADADO: "var(--state-caution)",
  SINCRONIZANDO: "var(--state-caution)",
  OFFLINE: "var(--state-danger)",
  DESATUALIZADOS: "var(--state-danger)",
};

export function CcoHeader({
  connectivity,
  clock,
  criticalAlarms,
  alarms,
  onSelectAlert,
  signals,
}: {
  connectivity: Connectivity;
  clock: number;
  criticalAlarms: number;
  alarms: Alarm[];
  onSelectAlert: (selection: SelectedObject) => void;
  signals: Signal[];
}) {
  const hydrated = useHydrated();
  const telemetry = useTelemetry();
  const { user } = useAuth();
  const operationStatus =
    criticalAlarms > 0
      ? { label: "OPERAÇÃO EM ATENÇÃO", color: "var(--state-danger)" }
      : connectivity.overall === "DEGRADADO"
        ? { label: "OPERAÇÃO DEGRADADA", color: "var(--state-caution)" }
        : { label: "OPERAÇÃO NORMAL", color: "var(--state-clear)" };

  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-surface px-4 py-2">
      <div className="flex items-center gap-3">
        <TrainFront className="h-6 w-6 text-primary" />
        <div>
          <p className="font-mono text-sm font-bold tracking-[0.18em] text-foreground">
            CCO CENTRAL
          </p>
          <p className="tech-label">ArcelorMittal Libéria</p>
          <p className="mt-1 font-mono text-[8px] text-muted-foreground">
            {telemetry.role
              ? `SIMULAÇÃO + ${telemetry.devices.length} SINAL(IS) COM TELEMETRIA`
              : "MALHA EM SIMULAÇÃO · LEITURA NÃO CONECTADA"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded border border-border bg-surface-2 px-3 py-1">
        <span
          className="h-2.5 w-2.5 rounded-full lamp"
          style={{ backgroundColor: operationStatus.color, color: operationStatus.color }}
        />
        <span className="font-mono text-[11px] font-semibold tracking-widest">
          {operationStatus.label}
        </span>
      </div>

      <div className="font-mono text-sm tabular-nums">
        <span className="text-muted-foreground">{hydrated ? formatDate(clock) : "--/--/----"}</span>
        <span className="mx-2 text-border-strong">—</span>
        <span className="text-foreground">{hydrated ? formatClock(clock) : "--:--:--"}</span>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <StatusChip
          icon={<Radio className="h-3.5 w-3.5" />}
          label="Comunicação"
          value={connectivity.comms}
        />
        <StatusChip
          icon={<ServerCog className="h-3.5 w-3.5" />}
          label="Servidor"
          value={connectivity.server}
        />
        <StatusChip
          icon={<Database className="h-3.5 w-3.5" />}
          label="Banco"
          value={connectivity.database}
        />
        <StatusChip
          icon={<Cpu className="h-3.5 w-3.5" />}
          label="Dispositivos"
          value={connectivity.devices}
        />
        <StatusChip label="Dados" value={connectivity.sync} />
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-2 xl:ml-auto xl:w-auto xl:gap-4">
        <EquipmentDialog signals={signals} onSelect={onSelectAlert} />
        <UsersDialog />
        <AlertsDialog alarms={alarms} onSelect={onSelectAlert} />
        <Link
          to="/historico"
          className="rounded border border-border-strong px-2.5 py-1 font-mono text-[10px] tracking-widest text-muted-foreground uppercase transition-colors hover:text-foreground"
        >
          Histórico (F4)
        </Link>
        <div className="text-right">
          <p
            className="max-w-56 truncate font-mono text-[11px] text-foreground"
            title={user?.email}
          >
            {user?.name}
          </p>
          <p className="font-mono text-[9px] text-muted-foreground">
            {user ? ROLE_LABELS[user.role] : ""}
          </p>
          <div className="mt-1 flex flex-wrap justify-end gap-2">
            <PasswordDialog />
            <button
              type="button"
              onClick={() => void authService.logout()}
              className="flex items-center gap-1 rounded border border-border px-2 py-1 text-[10px] text-muted-foreground"
            >
              <LogOut className="h-3 w-3" /> Sair
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

function StatusChip({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: statusColor[value] ?? "var(--state-offline)" }}
      />
      {icon ? <span className="text-muted-foreground">{icon}</span> : null}
      <span className="tech-label">{label}:</span>
      <span className="font-mono text-[10px] tracking-wider text-foreground">{value}</span>
    </span>
  );
}
