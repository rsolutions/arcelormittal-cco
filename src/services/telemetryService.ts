import {
  equipmentResponseSchema,
  identificationSchema,
  type TelemetrySnapshot,
} from "@/lib/cco/telemetry";
import { apiRequest } from "./api";

let snapshot: TelemetrySnapshot = {
  status: "DISCONNECTED",
  devices: [],
  updatedAt: null,
  message: null,
  pendingDecodes: 0,
  role: null,
  username: null,
};
const listeners = new Set<() => void>();
let running = false;
let generation = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let activeRequest: AbortController | null = null;

function update(next: Partial<TelemetrySnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

async function poll(epoch: number) {
  const controller = new AbortController();
  activeRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const result = equipmentResponseSchema.parse(
      await apiRequest("equipment", { signal: controller.signal }),
    );
    if (epoch !== generation) return;
    update({
      status: "CONNECTED",
      devices: result.devices,
      updatedAt: Date.now(),
      pendingDecodes: result.pendingDecodes,
      message: null,
      role: result.user.role,
      username: result.user.username,
    });
  } catch {
    if (epoch === generation)
      update({
        status: "ERROR",
        message:
          "Conexão indisponível. Os dados anteriores permanecem identificados como desatualizados.",
      });
  } finally {
    clearTimeout(timeout);
    if (epoch === generation && running) timer = setTimeout(() => void poll(epoch), 10000);
  }
}

async function administration(path: string, method = "GET", body?: unknown) {
  return identificationSchema.parse(await apiRequest(path, { method, ...(body ? { body } : {}) }));
}

export const telemetryService = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshot,
  start() {
    if (running) return;
    running = true;
    update({ status: "LOADING", message: null });
    void poll(generation);
  },
  stop() {
    running = false;
    generation += 1;
    if (timer) clearTimeout(timer);
    activeRequest?.abort();
    update({
      status: "DISCONNECTED",
      devices: [],
      updatedAt: null,
      message: null,
      pendingDecodes: 0,
      role: null,
      username: null,
    });
  },
  async refresh() {
    if (!running) return;
    generation += 1;
    if (timer) clearTimeout(timer);
    activeRequest?.abort();
    await poll(generation);
  },
  identification: () => administration("/api/v1/identification"),
  async saveBinding(body: {
    token: string;
    yardId: string;
    signalLabel: string;
    expectedRevision: number;
    equipmentRole: "PRINCIPAL" | "DESVIO" | "REPETIDORA";
    hasRepeater: boolean;
    repeaterForToken: string | null;
    principalForToken: string | null;
  }) {
    const result = await administration("/api/v1/bindings", "PUT", body);
    await this.refresh();
    return result;
  },
  async removeBinding(token: string, expectedRevision: number) {
    const result = await administration("/api/v1/bindings", "DELETE", { token, expectedRevision });
    await this.refresh();
    return result;
  },
};
