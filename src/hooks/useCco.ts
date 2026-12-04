import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTelemetry } from "./useTelemetry";
import { applyTelemetry } from "@/lib/cco/telemetry";
import { ccoStore, simulationService } from "@/services";
import type { CcoState } from "@/lib/cco/types";

/** Subscribes the UI to the operational snapshot (mock today, gateway tomorrow). */
export function useCco(): CcoState {
  useEffect(() => {
    simulationService.ensureStarted();
  }, []);
  const state = useSyncExternalStore(
    ccoStore.subscribe,
    ccoStore.getSnapshot,
    ccoStore.getSnapshot,
  );
  const telemetry = useTelemetry();
  return useMemo(() => applyTelemetry(state, telemetry), [state, telemetry]);
}

/** True only after hydration — used for clock rendering to avoid SSR mismatch. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}
