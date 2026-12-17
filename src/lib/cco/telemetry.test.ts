import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyTelemetry,
  boardSchema,
  equipmentOnline,
  equipmentSignalState,
  equipmentIndication,
  equipmentIndications,
  signalActuation,
  type Equipment,
  type TelemetrySnapshot,
} from "./telemetry.ts";
import type { CcoState, Signal } from "./types";
import { routeTone } from "./route-state.ts";

const now = Date.parse("2026-12-04T18:00:00Z");
const data = boardSchema.parse({
  protocol: "cco-board-v1",
  token: "FFFFFFFF",
  loraAddress: 101,
  inputs: { "8": 0, "9": 1, "12": 1, "13": 1, "14": 1, "15": 1 },
  outputs: { "1": 1, "2": 0 },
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
  equipmentRole: "PRINCIPAL",
  hasRepeater: true,
  repeaterForToken: null,
  principalForToken: null,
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

test("effective actuation changes only the linked signal; auxiliary inputs and repeater stay independent", () => {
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
test("indefinite feedback remains diagnostic and does not change the output rule", () => {
  const invalid = {
    ...device,
    data: {
      ...data,
      inputs: { ...data.inputs, "8": 1 as const, "9": 1 as const },
      principal: { ...data.principal, aspect: "INDEFINIDO" as const },
    },
  };
  const result = applyTelemetry(state, { ...snapshot, devices: [invalid] }, now);
  assert.equal(result.signals[0]?.status, "ONLINE");
  assert.equal(result.signals[0]?.aspect, "AZUL");
  assert.ok(result.alarms.some((a) => a.type === "RETORNO_INDEFINIDO"));
});
test("all output combinations obey Output 2 priority, including blue feedback during forced red", () => {
  for (const [first, second, effective, aspect] of [
    [0, 0, 0, "VERMELHO"],
    [1, 0, 1, "AZUL"],
    [0, 1, 0, "VERMELHO"],
    [1, 1, 0, "VERMELHO"],
  ] as const) {
    const outputs = { "1": first, "2": second };
    const expected = { effectiveOutput1: effective, forcedRed: second === 1, aspect };
    assert.deepEqual(signalActuation(outputs), expected);
    // Deliberately stale derived values must not override the received bits.
    const parsed = boardSchema.parse({ ...data, outputs, actuation: { aspect: "AZUL" } });
    assert.deepEqual(parsed.actuation, expected);
    assert.deepEqual(parsed.outputs, outputs);
    const current = { ...device, data: parsed };
    const result = applyTelemetry(state, { ...snapshot, devices: [current] }, now);
    assert.equal(result.signals[0]?.aspect, aspect);
    assert.equal(routeTone([result.signals[0]!]), aspect === "AZUL" ? "AZUL" : "BRANCA");
    assert.equal(result.signals[1], state.signals[1]);
    const offline = applyTelemetry(
      state,
      { ...snapshot, devices: [{ ...current, online: false }] },
      now,
    );
    assert.equal(offline.signals[0]?.aspect, "CINZA");
  }
});

test("releasing Output 2 uses current Output 1 without latching the previous red", () => {
  let previous = state;
  for (const [first, second, aspect] of [
    [1, 0, "AZUL"],
    [1, 1, "VERMELHO"],
    [0, 1, "VERMELHO"],
    [0, 0, "VERMELHO"],
    [1, 0, "AZUL"],
  ] as const) {
    const current = { ...device, data: { ...data, outputs: { "1": first, "2": second } } };
    previous = applyTelemetry(previous, { ...snapshot, devices: [current] }, now);
    assert.equal(previous.signals[0]?.aspect, aspect);
  }
});
test("ignored fields are stripped from frontend contract", () => {
  assert.equal("temperature" in data, false);
  assert.equal("angles" in data, false);
  assert.deepEqual(Object.keys(data.inputs), ["8", "9", "10", "11", "12", "13", "14", "15"]);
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

test("without repeater only I8/I9 define color; both outputs and auxiliary/repeater values are irrelevant", () => {
  for (const [red, blue, expected] of [
    [1, 0, "VERMELHO"],
    [0, 1, "AZUL"],
    [0, 0, "INDEFINIDO"],
    [1, 1, "INDEFINIDO"],
  ] as const) {
    for (const first of [0, 1] as const)
      for (const second of [0, 1] as const) {
        const current: Equipment = {
          ...device,
          hasRepeater: false,
          data: {
            ...data,
            inputs: { ...data.inputs, "8": red, "9": blue },
            outputs: { "1": first, "2": second },
          },
        };
        assert.deepEqual(equipmentIndication(current), { source: "INPUTS_8_9", aspect: expected });
        const result = applyTelemetry(state, { ...snapshot, devices: [current] }, now);
        assert.equal(result.signals[0]?.aspect, expected === "AZUL" ? "AZUL" : "VERMELHO");
        assert.equal(result.signals[0]?.status, expected === "INDEFINIDO" ? "FALHA" : "ONLINE");
        assert.equal(routeTone([result.signals[0]!]), expected === "AZUL" ? "AZUL" : "BRANCA");
        assert.ok(!result.alarms.some((alarm) => alarm.type === "REPETIDORA_INDEFINIDA"));
        assert.equal(
          result.alarms.some((alarm) => alarm.type === "RETORNO_INDEFINIDO"),
          expected === "INDEFINIDO",
        );
        const offline = applyTelemetry(
          state,
          { ...snapshot, devices: [{ ...current, online: false }] },
          now,
        );
        assert.equal(offline.signals[0]?.aspect, "CINZA");
      }
  }
});

test("a linked repeater never overwrites principal map data and still generates its own communication alarm", () => {
  const child: Equipment = {
    ...device,
    token: "AAAAAAAA",
    name: "MOKRA · 1E · Repetidora",
    signalLabel: "2E",
    equipmentRole: "REPETIDORA",
    repeaterForToken: device.token,
    hasRepeater: false,
    online: false,
    data: { ...data, token: "AAAAAAAA" },
  };
  const result = applyTelemetry(state, { ...snapshot, devices: [child, device] }, now);
  assert.equal(result.signals[0]?.aspect, "AZUL");
  assert.equal(result.signals[0]?.telemetry?.token, device.token);
  assert.equal(result.signals[1]?.aspect, "AZUL");
  assert.equal(result.signals[1]?.status, "ONLINE");
  assert.ok(result.alarms.some((alarm) => alarm.id === "MQTT-AAAAAAAA-SEM_TELEMETRIA"));
  assert.ok(!result.alarms.some((alarm) => alarm.type === "REPETIDORA_INDEFINIDA"));
});

test("Tropoi 1E repeats the complete signal state of Principal 2E across all views", () => {
  const principal: Equipment = {
    ...device,
    yardId: "PAT-TRO",
    signalLabel: "2E",
    data: { ...data, outputs: { "1": 0, "2": 0 } },
  };
  const repeater: Equipment = {
    ...device,
    token: "CCCCCCCC",
    yardId: "PAT-TRO",
    signalLabel: "1E",
    equipmentRole: "REPETIDORA",
    repeaterForToken: principal.token,
    hasRepeater: false,
    online: false,
    receivedAt: new Date(now - 86400000).toISOString(),
    data: { ...data, token: "CCCCCCCC", inputs: { ...data.inputs, "8": 1, "9": 0 } },
  };
  const source = {
    ...state,
    signals: [
      { ...main, id: "TRO-1E", yardId: "PAT-TRO", label: "1E" },
      { ...main, id: "TRO-2E", yardId: "PAT-TRO", label: "2E" },
    ],
  };
  const cases: [Equipment, string, string][] = [
    [principal, "AZUL", "ONLINE"],
    [
      { ...principal, data: { ...data, inputs: { ...data.inputs, "8": 1, "9": 0 } } },
      "VERMELHO",
      "ONLINE",
    ],
    [
      {
        ...principal,
        data: { ...data, inputs: { ...data.inputs, "8": 0, "9": 0 } },
      },
      "VERMELHO",
      "FALHA",
    ],
    [{ ...principal, online: false }, "CINZA", "OFFLINE"],
    [{ ...principal, receivedAt: new Date(now - 661000).toISOString() }, "CINZA", "OFFLINE"],
    [{ ...principal, data: null }, "CINZA", "OFFLINE"],
  ];
  for (const [parent, aspect, status] of cases) {
    const current = { ...snapshot, devices: [repeater, parent] };
    const parentDisplay = equipmentSignalState(parent, current, now);
    const childDisplay = equipmentSignalState(repeater, current, now);
    assert.equal(childDisplay.reference?.token, principal.token);
    assert.equal(childDisplay.aspect, aspect);
    assert.equal(childDisplay.status, status);
    assert.equal(childDisplay.online, parentDisplay.online);
    assert.equal(childDisplay.lastUpdate, parentDisplay.lastUpdate);
    const result = applyTelemetry(source, current, now);
    for (const signal of result.signals) {
      assert.equal(signal.aspect, aspect);
      assert.equal(signal.status, status);
      assert.equal(signal.lastUpdate, parentDisplay.lastUpdate);
    }
  }
  const unavailable = equipmentSignalState(repeater, { ...snapshot, devices: [repeater] }, now);
  assert.equal(unavailable.aspect, "CINZA");
  assert.equal(unavailable.status, "OFFLINE");
  assert.equal(
    equipmentOnline(repeater, { ...snapshot, devices: [repeater, principal] }, now),
    false,
  );
});

test("a separately linked Repetidora keeps its Principal on the same I8/I9 rule as Yila", () => {
  const repeater: Equipment = {
    ...device,
    token: "CCCCCCCC",
    equipmentRole: "REPETIDORA",
    signalLabel: "2E",
    repeaterForToken: device.token,
    online: false,
    data: null,
  };
  for (const [red, blue, aspect] of [
    [0, 1, "AZUL"],
    [1, 0, "VERMELHO"],
    [0, 0, "INDEFINIDO"],
    [1, 1, "INDEFINIDO"],
  ] as const) {
    for (const first of [0, 1] as const)
      for (const second of [0, 1] as const) {
        const principal: Equipment = {
          ...device,
          hasRepeater: true,
          data: {
            ...data,
            inputs: { ...data.inputs, "8": red, "9": blue },
            outputs: { "1": first, "2": second },
          },
        };
        const yila = equipmentIndication({ ...principal, hasRepeater: false });
        const indications = equipmentIndications([repeater, principal]);
        assert.deepEqual(indications.get(principal.token), yila);
        assert.equal(indications.get(repeater.token)?.aspect, aspect);
        assert.equal(indications.get(repeater.token)?.source, "MIRROR_PRINCIPAL");
        const result = applyTelemetry(state, { ...snapshot, devices: [principal, repeater] }, now);
        for (const signal of result.signals) {
          assert.equal(signal.aspect, aspect === "AZUL" ? "AZUL" : "VERMELHO");
          assert.equal(signal.status, aspect === "INDEFINIDO" ? "FALHA" : "ONLINE");
        }
        // A reference to a different yard must not change the integrated-output rule.
        const foreign = { ...repeater, yardId: "OTHER" };
        assert.deepEqual(
          equipmentIndications([foreign, principal]).get(principal.token),
          equipmentIndication(principal),
        );
      }
  }
});

test("Desvio always uses its own I8/I9 regardless of output values or repeater flag", () => {
  const current: Equipment = {
    ...device,
    equipmentRole: "DESVIO",
    hasRepeater: false,
    data: { ...data, outputs: { "1": 0, "2": 1 } },
  };
  const result = applyTelemetry(state, { ...snapshot, devices: [current] }, now);
  assert.equal(result.signals[0]?.aspect, "AZUL");
  assert.equal(result.signals[0]?.telemetry?.equipmentRole, "DESVIO");
  assert.equal(
    applyTelemetry(state, { ...snapshot, devices: [{ ...current, hasRepeater: true }] }, now)
      .signals[0]?.aspect,
    "AZUL",
  );
});

test("a red Desvio restricts its principal and repeater by I8/I9, independently of I10", () => {
  const principal: Equipment = { ...device, hasRepeater: false };
  const secondary: Equipment = {
    ...device,
    token: "AAAAAAAA",
    equipmentRole: "DESVIO",
    signalLabel: "2E",
    hasRepeater: false,
    principalForToken: device.token,
    data: {
      ...data,
      token: "AAAAAAAA",
      inputs: { ...data.inputs, "10": 1 },
      outputs: { "1": 0, "2": 1 },
    },
  };
  const repeater: Equipment = {
    ...device,
    token: "BBBBBBBB",
    equipmentRole: "REPETIDORA",
    signalLabel: "3E",
    repeaterForToken: device.token,
    hasRepeater: false,
    online: false,
    data: { ...data, token: "BBBBBBBB", inputs: { ...data.inputs, "8": 1, "9": 0 } },
  };
  const source = { ...state, signals: [...state.signals, { ...main, id: "S-103", label: "3E" }] };
  let devices = [repeater, secondary, principal];
  let result = applyTelemetry(source, { ...snapshot, devices }, now);
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["AZUL", "AZUL", "AZUL"],
  );
  assert.equal(equipmentIndications(devices).get(device.token)?.source, "INPUTS_8_9");
  const redSecondary: Equipment = {
    ...secondary,
    data: { ...secondary.data!, inputs: { ...secondary.data!.inputs, "8": 1, "9": 0 } },
  };
  for (const input10 of [0, 1] as const) {
    const child = {
      ...redSecondary,
      data: { ...redSecondary.data!, inputs: { ...redSecondary.data!.inputs, "10": input10 } },
    };
    devices = [repeater, child, principal];
    result = applyTelemetry(source, { ...snapshot, devices }, now);
    assert.deepEqual(
      result.signals.map((s) => s.aspect),
      ["VERMELHO", "VERMELHO", "VERMELHO"],
    );
    assert.equal(equipmentIndications(devices).get(device.token)?.source, "SECONDARY_SIGNAL_RED");
  }
  devices = [repeater, { ...redSecondary, online: false }, principal];
  result = applyTelemetry(source, { ...snapshot, devices }, now);
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["AZUL", "CINZA", "AZUL"],
  );
  const stale = { ...redSecondary, receivedAt: new Date(now - 661000).toISOString() };
  result = applyTelemetry(source, { ...snapshot, devices: [repeater, stale, principal] }, now);
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["AZUL", "CINZA", "AZUL"],
  );
  devices = [repeater, secondary, principal];
  result = applyTelemetry(
    source,
    {
      ...snapshot,
      devices: devices.map((d) => (d.token === principal.token ? { ...d, online: false } : d)),
    },
    now,
  );
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["CINZA", "AZUL", "CINZA"],
  );
  const foreign = { ...redSecondary, yardId: "OTHER" };
  assert.equal(equipmentIndications([principal, foreign]).get(principal.token)?.aspect, "AZUL");
  const ownRed: Equipment = {
    ...principal,
    data: { ...data, inputs: { ...data.inputs, "8": 1, "9": 0 } },
  };
  result = applyTelemetry(source, { ...snapshot, devices: [repeater, secondary, ownRed] }, now);
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["VERMELHO", "AZUL", "VERMELHO"],
  );
  const withRepeater = { ...principal, hasRepeater: true };
  result = applyTelemetry(
    source,
    { ...snapshot, devices: [repeater, secondary, withRepeater] },
    now,
  );
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["AZUL", "AZUL", "AZUL"],
  );
  const conflictingOutputs = {
    ...withRepeater,
    data: { ...data, outputs: { "1": 1 as const, "2": 1 as const } },
  };
  result = applyTelemetry(
    source,
    { ...snapshot, devices: [repeater, secondary, conflictingOutputs] },
    now,
  );
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["AZUL", "AZUL", "AZUL"],
  );
  const undefinedSecondary = {
    ...secondary,
    data: {
      ...secondary.data!,
      inputs: { ...secondary.data!.inputs, "8": 0 as const, "9": 0 as const },
    },
  };
  result = applyTelemetry(
    source,
    { ...snapshot, devices: [repeater, undefinedSecondary, principal] },
    now,
  );
  assert.deepEqual(
    result.signals.map((s) => s.aspect),
    ["VERMELHO", "VERMELHO", "VERMELHO"],
  );
});
