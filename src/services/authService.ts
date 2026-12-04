import { z } from "zod";
import { userSchema, type AppUser } from "@/lib/auth";
import { apiRequest, onSessionExpired, setSessionToken } from "./api";
import { telemetryService } from "./telemetryService";

interface AuthSnapshot {
  user: AppUser | null;
  message: string | null;
}
let snapshot: AuthSnapshot = { user: null, message: null };
const listeners = new Set<() => void>();
function update(user: AppUser | null, message: string | null = null) {
  snapshot = { user, message };
  listeners.forEach((listener) => listener());
}
function clear(message: string | null = null) {
  setSessionToken("");
  telemetryService.stop();
  update(null, message);
}
onSessionExpired(clear);

export const authService = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshot,
  async login(email: string, password: string) {
    const result = z
      .object({ accessToken: z.string(), expiresAt: z.string(), user: userSchema })
      .parse(
        await apiRequest("auth/login", {
          method: "POST",
          anonymous: true,
          body: { email, password },
        }),
      );
    setSessionToken(result.accessToken);
    update(result.user);
    telemetryService.start();
  },
  async logout() {
    const request = apiRequest("auth/logout", { method: "POST", body: {} }).catch(() => {});
    clear();
    await request;
  },
  changePassword: (currentPassword: string, password: string) =>
    apiRequest("auth/password", {
      method: "PUT",
      body: { currentPassword, password },
    }),
};
