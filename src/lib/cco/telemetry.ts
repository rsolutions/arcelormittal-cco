import { z } from "zod";
import type { Alarm, CcoState, DeviceStatus, SignalAspect } from "./types";

const bit = z.union([z.literal(0), z.literal(1)]);
const aspect = z.enum(["AZUL", "VERMELHO", "INDEFINIDO"]);
const indication = z.object({
  aspect,
  red: bit,
  blue: bit,
});
const equipmentConfiguration = {
  equipmentRole: z.enum(["PRINCIPAL", "DESVIO", "REPETIDORA"]).default("PRINCIPAL"),
  hasRepeater: z.boolean().default(true),
  repeaterForToken: z.string().length(8).nullable().default(null),
  principalForToken: z.string().length(8).nullable().default(null),
};
export function signalActuation(outputs: { "1": 0 | 1; "2": 0 | 1 }) {
  const forcedRed = outputs["2"] === 1;
  const effectiveOutput1 = forcedRed ? 0 : outputs["1"];
  return {
    effectiveOutput1,
    forcedRed,
    aspect: effectiveOutput1 === 1 ? ("AZUL" as const) : ("VERMELHO" as const),
  };
}
export const boardSchema = z
  .object({
    protocol: z.literal("cco-board-v1"),
    token: z.string().length(8),
    loraAddress: z.number().int().min(0).max(65535),
    inputs: z.object({
      "8": bit,
      "9": bit,
      "10": bit.nullable().default(null),
      "11": bit.nullable().default(null),
      "12": bit,
      "13": bit,
      "14": bit,
      "15": bit,
    }),
    outputs: z.object({ "1": bit, "2": bit }),
    analog: z.array(z.number().finite()).length(8),
    principal: indication.extend({ auxiliaryRed: bit, auxiliaryBlue: bit }),
    repeater: indication,
    errorCode: z.number().int().min(0).max(255),
    deviceTimestamp: z.number().int().nonnegative(),
    deviceTime: z.string().datetime({ offset: true }),
  })
  .transform((data) => ({ ...data, actuation: signalActuation(data.outputs) }));
export const equipmentSchema = z
  .object({
    token: z.string().length(8),
    name: z.string(),
    yardId: z.string(),
    signalLabel: z.string(),
    ...equipmentConfiguration,
    receivedAt: z.string().datetime({ offset: true }).nullable(),
    topic: z.string().nullable(),
    qos: z.number().int().nullable(),
    retained: z.boolean().nullable(),
    online: z.boolean(),
    ageSeconds: z.number().nullable(),
    data: boardSchema.nullable(),
  })
  .refine((device) => !device.data || device.data.token === device.token, "Token divergente");
export const equipmentResponseSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string().datetime({ offset: true }),
  devices: z.array(equipmentSchema).max(1000),
  pendingDecodes: z.number().int().nonnegative(),
  latestRejection: z.object({ received_at: z.string(), reason: z.string() }).nullable(),
  user: z.object({
    username: z.string(),
    role: z.enum(["VISUALIZADOR", "OPERADOR", "ADMINISTRADOR", "SUPERADMIN"]),
  }),
});
export const identificationSchema = z.object({
  revision: z.number().int().nonnegative(),
  locations: z.array(
    z.object({
      yardId: z.string(),
      yardName: z.string(),
      signalLabel: z.string(),
      signalId: z.string(),
    }),
  ),
  bindings: z.array(
    z.object({
      token: z.string().length(8),
      name: z.string(),
      yardId: z.string(),
      signalLabel: z.string(),
      ...equipmentConfiguration,
    }),
  ),
  observedTokens: z.array(
    z.object({
      token: z.string().length(8),
      loraAddress: z.number().int(),
      receivedAt: z.string().datetime({ offset: true }),
      deviceTime: z.string().datetime({ offset: true }),
      principalAspect: aspect,
      ...equipmentConfiguration,
    }),
  ),
  audit: z.array(
    z.object({
      id: z.number(),
      changedAt: z.string(),
      actor: z.string(),
      role: z.string(),
      action: z.string(),
      token: z.string(),
      beforeState: z.unknown(),
      afterState: z.unknown(),
    }),
  ),
});
export type Identification = z.infer<typeof identificationSchema>;
export type Equipment = z.infer<typeof equipmentSchema>;
export type BoardData = z.infer<typeof boardSchema>;
export function equipmentIndication(
  device: Pick<Equipment, "data" | "hasRepeater"> & Partial<Pick<Equipment, "equipmentRole">>,
) {
  if (!device.data) return null;
  if (device.hasRepeater && device.equipmentRole !== "DESVIO") {
    return { source: "OUTPUTS_1_2" as const, aspect: signalActuation(device.data.outputs).aspect };
  }
  const red = device.data.inputs["8"];
  const blue = device.data.inputs["9"];
  return {
    source: "INPUTS_8_9" as const,
    aspect:
      red === blue
        ? ("INDEFINIDO" as const)
        : red === 1
          ? ("VERMELHO" as const)
          : ("AZUL" as const),
  };
}
export interface ResolvedIndication {
  source: "INPUTS_8_9" | "OUTPUTS_1_2" | "SECONDARY_SIGNAL_RED" | "MIRROR_PRINCIPAL";
  aspect: "AZUL" | "VERMELHO" | "INDEFINIDO";
  referenceToken?: string;
  blockers?: string[];
}
export function equipmentIndications(
  devices: Equipment[],
  isOnline: (device: Equipment) => boolean = (device) => device.online,
) {
  const result = new Map<string, ResolvedIndication | null>();
  // A separate linked Repetidora mirrors feedback; it is not an integrated output channel.
  const feedbackPrincipals = new Set(
    devices
      .filter((device) => device.equipmentRole === "REPETIDORA")
      .flatMap((repeater) =>
        devices
          .filter(
            (principal) =>
              principal.equipmentRole === "PRINCIPAL" &&
              principal.token === repeater.repeaterForToken &&
              principal.yardId === repeater.yardId,
          )
          .map((principal) => principal.token),
      ),
  );
  for (const device of devices)
    if (device.equipmentRole !== "REPETIDORA")
      result.set(
        device.token,
        equipmentIndication(
          feedbackPrincipals.has(device.token) ? { ...device, hasRepeater: false } : device,
        ),
      );
  for (const principal of devices.filter((device) => device.equipmentRole === "PRINCIPAL")) {
    const blockers = devices
      .filter(
        (device) =>
          device.equipmentRole === "DESVIO" &&
          device.principalForToken === principal.token &&
          device.yardId === principal.yardId &&
          isOnline(device) &&
          ["VERMELHO", "INDEFINIDO"].includes(result.get(device.token)?.aspect ?? ""),
      )
      .map((device) => device.token)
      .sort();
    if (blockers.length)
      result.set(principal.token, { source: "SECONDARY_SIGNAL_RED", aspect: "VERMELHO", blockers });
  }
  for (const device of devices.filter((item) => item.equipmentRole === "REPETIDORA")) {
    const principal = devices.find(
      (item) =>
        item.equipmentRole === "PRINCIPAL" &&
        item.token === device.repeaterForToken &&
        item.yardId === device.yardId,
    );
    const indication = principal ? result.get(principal.token) : null;
    result.set(
      device.token,
      indication && principal
        ? { ...indication, source: "MIRROR_PRINCIPAL", referenceToken: principal.token }
        : null,
    );
  }
  return result;
}
export interface TelemetrySnapshot {
  status: "DISCONNECTED" | "LOADING" | "CONNECTED" | "ERROR";
  devices: Equipment[];
  updatedAt: number | null;
  message: string | null;
  pendingDecodes: number;
  role: "VISUALIZADOR" | "OPERADOR" | "ADMINISTRADOR" | "SUPERADMIN" | null;
  username: string | null;
}

export function equipmentOnline(device: Equipment, snapshot: TelemetrySnapshot, now = Date.now()) {
  if (snapshot.status !== "CONNECTED" || !snapshot.updatedAt || now - snapshot.updatedAt > 30000)
    return false;
  if (!device.receivedAt || !device.data) return false;
  const age = now - Date.parse(device.receivedAt);
  const sourceAge = now - device.data.deviceTimestamp * 1000;
  return (
    device.online && age >= -60000 && age <= 660000 && sourceAge >= -60000 && sourceAge <= 660000
  );
}

/** All signal views use the Principal's final state for a linked Repetidora. */
export function equipmentSignalState(
  device: Equipment,
  snapshot: TelemetrySnapshot,
  now = Date.now(),
  indications = equipmentIndications(snapshot.devices, (other) =>
    equipmentOnline(other, snapshot, now),
  ),
) {
  const reference =
    device.equipmentRole === "REPETIDORA"
      ? snapshot.devices.find(
          (other) =>
            other.equipmentRole === "PRINCIPAL" &&
            other.token === device.repeaterForToken &&
            other.yardId === device.yardId,
        )
      : device;
  const online = !!reference && equipmentOnline(reference, snapshot, now);
  const indication = indications.get(device.token);
  const aspect: SignalAspect = !online
    ? "CINZA"
    : indication?.aspect === "AZUL"
      ? "AZUL"
      : "VERMELHO";
  const status: DeviceStatus = !online
    ? "OFFLINE"
    : indication?.aspect === "INDEFINIDO"
      ? "FALHA"
      : "ONLINE";
  return {
    reference,
    online,
    indication,
    aspect,
    status,
    lastUpdate: reference?.receivedAt ? Date.parse(reference.receivedAt) : 0,
  };
}

/** Principal equipment controls the map; a linked repeater cannot overwrite it. */
export function applyTelemetry(
  state: CcoState,
  snapshot: TelemetrySnapshot,
  now = Date.now(),
): CcoState {
  const devices = snapshot.devices;
  const indications = equipmentIndications(devices, (device) =>
    equipmentOnline(device, snapshot, now),
  );
  const signals = state.signals.map((signal) => {
    const device = devices.find(
      (d) => d.yardId === signal.yardId && d.signalLabel === signal.label,
    );
    if (!device) return signal;
    const display = equipmentSignalState(device, snapshot, now, indications);
    const { online, indication } = display;
    return {
      ...signal,
      telemetry: device,
      aspect: display.aspect,
      status: display.status,
      lastUpdate: display.lastUpdate,
      lastEvent: !online
        ? "Sem telemetria recente"
        : indication?.source === "MIRROR_PRINCIPAL"
          ? `Espelhando Principal ${indication.referenceToken}: ${indication.aspect}`
          : indication?.source === "SECONDARY_SIGNAL_RED"
            ? `Vermelho pelo sinal do Desvio: ${indication.blockers?.join(", ")}`
            : indication?.source === "INPUTS_8_9"
              ? `Retorno I8/I9: ${indication.aspect}`
              : device.data?.outputs["2"] === 1
                ? "Vermelho prioritário: Saída 2 = 1"
                : `Acionamento pela Saída 1: ${indication?.aspect}`,
    };
  });
  const alarms: Alarm[] = [];
  if (snapshot.status === "CONNECTED")
    for (const device of devices) {
      const signal =
        signals.find((s) => s.telemetry?.token === device.token) ??
        signals.find(
          (s) =>
            s.telemetry?.token === device.token ||
            (device.repeaterForToken && s.telemetry?.token === device.repeaterForToken),
        );
      if (!signal) continue;
      const timestamp = device.receivedAt ? Date.parse(device.receivedAt) : now;
      const add = (type: string, description: string, severity: Alarm["severity"]) =>
        alarms.push({
          id: `MQTT-${device.token}-${type}`,
          type,
          description,
          severity,
          objectKind: "SINAL",
          objectId: signal.id,
          timestamp,
          acknowledged: false,
          resolved: false,
          muted: false,
        });
      if (!equipmentOnline(device, snapshot, now))
        add("SEM_TELEMETRIA", `${device.name}: sem atualização recente`, "ALTO");
      else {
        if (
          device.equipmentRole !== "REPETIDORA" &&
          equipmentIndication({ ...device, hasRepeater: false })?.aspect === "INDEFINIDO"
        )
          add("RETORNO_INDEFINIDO", `${device.name}: retorno I8/I9 indefinido`, "ALTO");
        if (
          device.hasRepeater &&
          !devices.some((other) => other.repeaterForToken === device.token) &&
          device.data?.repeater.aspect === "INDEFINIDO"
        )
          add("REPETIDORA_INDEFINIDA", `${device.name}: retorno da repetidora indefinido`, "MEDIO");
      }
      if (device.data?.errorCode)
        add(
          "CODIGO_EQUIPAMENTO",
          `${device.name}: código ${device.data.errorCode} recebido; descrição ainda não cadastrada`,
          "INFO",
        );
    }
  const combinedAlarms = [...alarms, ...state.alarms];
  const allOnline = devices.every((device) => equipmentOnline(device, snapshot, now));
  return {
    ...state,
    signals,
    alarms: combinedAlarms,
    kpis: {
      ...state.kpis,
      criticalAlarms: combinedAlarms.filter(
        (alarm) => !alarm.resolved && alarm.severity === "CRITICO",
      ).length,
    },
    connectivity:
      snapshot.status === "CONNECTED"
        ? {
            ...state.connectivity,
            server: "ONLINE",
            database: "ONLINE",
            comms: allOnline ? "ONLINE" : "DEGRADADO",
            devices: allOnline ? "ONLINE" : "DEGRADADO",
            sync: allOnline ? "SINCRONIZADOS" : "DESATUALIZADOS",
            overall: allOnline ? state.connectivity.overall : "DEGRADADO",
          }
        : state.connectivity,
  };
}
