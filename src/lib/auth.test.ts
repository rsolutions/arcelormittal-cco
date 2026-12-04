import assert from "node:assert/strict";
import { test } from "node:test";
import { validPassword, generatePassword, roleSchema } from "./auth.ts";

test("password policy accepts 8 and 21 characters and rejects both outer boundaries", () => {
  assert.equal(validPassword("a".repeat(7)), false);
  assert.equal(validPassword("a".repeat(8)), true);
  assert.equal(validPassword("a".repeat(21)), true);
  assert.equal(validPassword("a".repeat(22)), false);
});
test("generated passwords meet the required length and differ", () => {
  const passwords = new Set(Array.from({ length: 50 }, generatePassword));
  assert.equal(passwords.size, 50);
  assert.ok([...passwords].every((value) => value.length === 20 && validPassword(value)));
});
test("roles are limited to the registered application roles", () => {
  assert.ok(roleSchema.safeParse("VISUALIZADOR").success);
  assert.ok(roleSchema.safeParse("ADMINISTRADOR").success);
  assert.ok(roleSchema.safeParse("SUPERADMIN").success);
  assert.equal(roleSchema.safeParse("ROOT").success, false);
});
