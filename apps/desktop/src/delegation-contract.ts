import { z } from "zod";
import { amuxCardKey } from "../../../lib/desktopAmuxDelegation";

const sshOperations = z.object({ write: z.boolean(), command: z.boolean() }).strict();
const duration = z.union([z.literal(15), z.literal(30), z.literal(60)]);
const sshAccount = z.string().trim().regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,62}$/);
export const delegationRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ssh"), host: z.string().trim().min(1).max(253), account: sshAccount,
    folder: z.string().trim().min(1).max(1024), port: z.string().trim().max(5).optional(), operations: sshOperations, minutes: duration }).strict(),
  z.object({ kind: z.literal("amux"), card: amuxCardKey, minutes: duration }).strict(),
]);

export const delegationAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("grant"), request: delegationRequest }).strict(),
  z.object({ action: z.literal("revoke"), kind: z.enum(["ssh", "amux"]) }).strict(),
]);

export const sshDelegation = z.object({
  kind: z.literal("ssh"), id: z.uuid(), destination: z.string(), folder: z.string(), port: z.number().optional(),
  operations: sshOperations, expiresAt: z.number().int(),
}).strict();
export type SshDelegation = z.infer<typeof sshDelegation>;
export type CodeDelegation = SshDelegation | { kind: "amux"; card: string; expiresAt: number };
export type DelegationResult = "granted" | "revoked" | "cancelled" | "unavailable";
