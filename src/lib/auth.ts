import { z } from "zod";

export const roleSchema = z.enum(["VISUALIZADOR", "ADMINISTRADOR", "SUPERADMIN"]);
export const userSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: roleSchema,
  enabled: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
});
export const usersSchema = z.object({
  users: z.array(userSchema),
  audit: z.array(
    z.object({
      id: z.number(),
      changedAt: z.string(),
      actor: z.string(),
      action: z.string(),
      targetId: z.string().nullable(),
      details: z.unknown(),
    }),
  ),
});
export type AppUser = z.infer<typeof userSchema>;
export type AppRole = z.infer<typeof roleSchema>;
export type UserDirectory = z.infer<typeof usersSchema>;
export const ROLE_LABELS: Record<AppRole, string> = {
  VISUALIZADOR: "Visualização",
  ADMINISTRADOR: "Admin / Controle",
  SUPERADMIN: "Superadmin",
};
export const validPassword = (value: string) =>
  Array.from(value).length >= 8 && Array.from(value).length <= 21;
export function generatePassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*_-";
  let result = "";
  while (result.length < 20) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    for (const byte of bytes) {
      if (byte < 256 - (256 % alphabet.length)) result += alphabet[byte % alphabet.length];
      if (result.length === 20) break;
    }
  }
  return result;
}
