import {
  equipmentResponseSchema,
  identificationSchema,
  type TelemetrySnapshot,
} from "@/lib/cco/telemetry";

export const DEFAULT_TELEMETRY_ENDPOINT = "https://187.127.60.38/api/v1/equipment";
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
let authorization = "";
let endpoint = DEFAULT_TELEMETRY_ENDPOINT;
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
    const response = await fetch(endpoint, {
      headers: { Authorization: authorization },
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (epoch !== generation) return;
    if (response.status === 401) {
      authorization = "";
      update({
        status: "ERROR",
        role: null,
        username: null,
        message: "Usuário ou senha inválidos.",
      });
      return;
    }
    if (!response.ok) throw new Error("Não foi possível consultar os equipamentos.");
    const result = equipmentResponseSchema.parse(await response.json());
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
    if (epoch === generation && authorization) timer = setTimeout(() => void poll(epoch), 10000);
  }
}

async function administration(path: string, method = "GET", body?: unknown) {
  if (!authorization) throw new Error("Conecte com um perfil Admin ou Superadmin.");
  const response = await fetch(new URL(path, endpoint), {
    method,
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) update({ role: null, username: null, status: "ERROR" });
    throw new Error(
      typeof result?.error === "string" ? result.error : "Não foi possível salvar o cadastro.",
    );
  }
  return identificationSchema.parse(result);
}

export const telemetryService = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshot,
  connect(password: string, username = "cco-leitura", url = DEFAULT_TELEMETRY_ENDPOINT) {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
      throw new Error("Informe um endereço HTTPS válido.");
    this.disconnect();
    endpoint = parsed.href;
    // Web credentials stay in memory; roles are verified by the backend.
    authorization = `Basic ${btoa(`${username}:${password}`)}`;
    update({ status: "LOADING", message: null });
    void poll(generation);
  },
  disconnect() {
    generation += 1;
    if (timer) clearTimeout(timer);
    activeRequest?.abort();
    authorization = "";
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
