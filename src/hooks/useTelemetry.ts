import { useSyncExternalStore } from "react";
import { telemetryService } from "@/services/telemetryService";

export function useTelemetry() {
  return useSyncExternalStore(
    telemetryService.subscribe,
    telemetryService.getSnapshot,
    telemetryService.getSnapshot,
  );
}
