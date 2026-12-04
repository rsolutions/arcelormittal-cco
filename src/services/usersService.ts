import { z } from "zod";
import { usersSchema, userSchema, type AppRole } from "@/lib/auth";
import { apiRequest } from "./api";

export interface UserProfile {
  email: string;
  name: string;
  role: AppRole;
  enabled: boolean;
}
const userResult = z.object({ user: userSchema });
export const usersService = {
  list: async () => usersSchema.parse(await apiRequest("users")),
  create: async (body: UserProfile & { password: string }) =>
    userResult.parse(await apiRequest("users", { method: "POST", body })).user,
  update: async (body: UserProfile & { id: string; expectedVersion: number }) =>
    userResult.parse(await apiRequest("users", { method: "PUT", body })).user,
  resetPassword: async (id: string, expectedVersion: number, password: string) =>
    userResult.parse(
      await apiRequest("users/reset-password", {
        method: "POST",
        body: { id, expectedVersion, password },
      }),
    ).user,
};
