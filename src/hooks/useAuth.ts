import { useSyncExternalStore } from "react";
import { authService } from "@/services/authService";

export const useAuth = () =>
  useSyncExternalStore(authService.subscribe, authService.getSnapshot, authService.getSnapshot);
