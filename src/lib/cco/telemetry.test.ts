import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyTelemetry,
  boardSchema,
  equipmentOnline,
  type Equipment,
  type TelemetrySnapshot,
} from "./telemetry.ts";
import type { CcoState, Signal } from "./types";

const now = Date.parse("2026-12-04T18:00:00Z");
const data = boardSchema.parse({
  protocol: "cco-board-v1",
  token: "FFFFFFFF",
  loraAddress: 101,
  inputs: { "8": 0, "9": 1, "12": 1, "13": 1, "14": 1, "15": 1 },
  outputs: { "1": 1, "2": 1 },
  analog: [0.5, 0.5, 0.5, 0.5, 35.5, 10.5, 29.5, 12.1],
  principal: {
    aspect: "AZUL",
    red: 0,
    blue: 1,
    requestedAspect: "AZUL",
    auxiliaryRed: 1,
    auxiliaryBlue: 1,
  },
  repeater: { aspect: "INDEFINIDO", red: 1, blue: 1, requestedAspect: "AZUL" },
  errorCode: 255,
  deviceTimestamp: now / 1000,
  deviceTime: new Date(now).toISOString(),
  temperature: 27.5,
});
const device: Equipment = {
  token: "FFFFFFFF",
  name: "MOKRA · 1E",
  yardId: "PAT-MOK",
  signalLabel: "1E",
  receivedAt: new Date(now - 1000).toISOString(),
  topic: "cco/testes/placa-001/telemetria",
  qos: 1,
  retained: true,
  online: true,
  ageSeconds: 1,
  data,
};
const snapshot: TelemetrySnapshot = {
  status: "CONNECTED",
  devices: [device],
  updatedAt: now,
  message: null,
  pendingDecodes: 0,
  role: "OPERADOR",
  username: "cco-leitura",
};
const main: Signal = {
  id: "S-101",
  yardId: "PAT-MOK",
  label: "1E",
  km: 25,
  direction: "LESTE",
  line: "L1",
  aspect: "VERMELHO",
  status: "ONLINE",
  segmentId: "T-1",
  protects: "T-1",
  position: { x: 0, y: 0 },
  lastUpdate: 0,
  lastEvent: "Simulado",
};
const state = {
  signals: [main, { ...main, id: "S-102", label: "2E" }],
  alarms: [],
  kpis: { criticalAlarms: 0 },
  connectivity: {
    overall: "ONLINE",
    server: "ONLINE",
    database: "ONLINE",
    comms: "ONLINE",
    devices: "ONLINE",
    sync: "SINCRONIZADOS",
  },
} as unknown as CcoState;

test("principal feedback wins over auxiliary inputs and repeater; only linked signal changes", () => {
  const result = applyTelemetry(state, snapshot, now);
  assert.equal(result.signals[0]?.aspect, "AZUL");
  assert.equal(result.signals[1], state.signals[1]);
  assert.equal(result.signals[0]?.telemetry?.token, "FFFFFFFF");
  assert.equal(result.alarms.find((a) => a.type === "CODIGO_EQUIPAMENTO")?.severity, "INFO");
});
test("old, missing or unreachable data cannot look online", () => {
  const replayed = { ...device, data: { ...data, deviceTimestamp: (now - 86400000) / 1000 } };
  assert.equal(equipmentOnline(replayed, snapshot, now), false);
  const old = { ...device, receivedAt: new Date(now - 661000).toISOString() };
  assert.equal(equipmentOnline(old, snapshot, now), false);
  assert.equal(
    applyTelemetry(state, { ...snapshot, devices: [old] }, now).signals[0]?.aspect,
    "CINZA",
  );
  assert.equal(
    applyTelemetry(state, { ...snapshot, status: "ERROR" }, now).signals[0]?.status,
    "OFFLINE",
  );
  assert.equal(equipmentOnline(device, { ...snapshot, updatedAt: now - 31000 }, now), false);
});
test("indefinite primary is never presented as blue; requested relay does not overrule feedback", () => {
  const invalid = {
    ...device,
    data: { ...data, principal: { ...data.principal, aspect: "INDEFINIDO" as const } },
  };
  const result = applyTelemetry(state, { ...snapshot, devices: [invalid] }, now);
  assert.equal(result.signals[0]?.status, "FALHA");
  assert.equal(result.signals[0]?.aspect, "VERMELHO");
  assert.ok(result.alarms.some((a) => a.type === "RETORNO_INDEFINIDO"));
});
test("ignored fields are stripped from frontend contract", () => {
  assert.equal("temperature" in data, false);
  assert.equal("angles" in data, false);
  assert.deepEqual(Object.keys(data.inputs), ["8", "9", "12", "13", "14", "15"]);
});

test("a changed registry binding moves telemetry to the selected station and signal", () => {
  const other = {
    ...main,
    id: "S-103",
    yardId: "PAT-GPT",
    label: "1E",
    aspect: "VERMELHO" as const,
  };
  const source = { ...state, signals: [...state.signals, other] };
  const moved = { ...device, yardId: "PAT-GPT", signalLabel: "1E" };
  const result = applyTelemetry(source, { ...snapshot, devices: [moved] }, now);
  assert.equal(result.signals[0], source.signals[0]);
  assert.equal(result.signals[2]?.aspect, "AZUL");
  assert.equal(result.signals[2]?.telemetry?.token, "FFFFFFFF");
});
test("removing all bindings leaves no hardcoded token attached to the map", () => {
  const result = applyTelemetry(state, { ...snapshot, devices: [] }, now);
  assert.ok(result.signals.every((signal) => !signal.telemetry));
});
