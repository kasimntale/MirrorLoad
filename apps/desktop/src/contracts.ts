import { z } from 'zod';

export const profileName = z.enum(['eco', 'balanced', 'performance', 'custom']);
export const budgetSchema = z.object({
  cpuPercent: z.number().int().min(10).max(90),
  memoryPercent: z.number().int().min(10).max(70),
  reserveMiB: z.number().int().min(256).max(65536),
}).strict();
export const settingsSchema = z.object({
  version: z.literal(1),
  appearance: z.enum(['system', 'light', 'dark']),
  profile: profileName,
  budgets: z.object({ eco: budgetSchema, balanced: budgetSchema, performance: budgetSchema, custom: budgetSchema }).strict(),
}).strict();
export type Settings = z.infer<typeof settingsSchema>;
export type Profile = z.infer<typeof profileName>;
export const defaults: Settings = {
  version: 1, appearance: 'system', profile: 'balanced',
  budgets: {
    eco: { cpuPercent: 35, memoryPercent: 20, reserveMiB: 2048 },
    balanced: { cpuPercent: 55, memoryPercent: 30, reserveMiB: 2048 },
    performance: { cpuPercent: 75, memoryPercent: 50, reserveMiB: 2048 },
    custom: { cpuPercent: 55, memoryPercent: 30, reserveMiB: 2048 },
  },
};
const bytes = z.number().int().nonnegative().nullable();
export const hardwareSchema = z.object({
  os: z.string(), arch: z.string(), logicalProcessors: z.number().int().positive(),
  totalMemory: bytes, availableMemory: bytes, applicationMemory: bytes,
  sampledAt: z.number().nonnegative(),
});
export type Hardware = z.infer<typeof hardwareSchema>;
export const healthSchema = z.object({
  protocol: z.literal(1), status: z.literal('ready'),
  service: z.literal('mirrorload-coordinator'), loadGeneration: z.boolean(),
});
export type Health = z.infer<typeof healthSchema>;

/** Describe a measured byte value without converting missing telemetry to zero. */
export function memoryLabel(value: number | null): string {
  return value === null ? 'Unavailable' : `${(value / 1024 ** 3).toFixed(2)} GiB`;
}

/** Estimate a budget, not a virtual-user capacity or a scheduling decision. */
export function memoryBudget(settings: Settings, hardware: Hardware): number | null {
  if (hardware.totalMemory === null || hardware.availableMemory === null) return null;
  const budget = settings.budgets[settings.profile];
  return Math.max(0, Math.min(hardware.totalMemory * budget.memoryPercent / 100,
    hardware.availableMemory - budget.reserveMiB * 1024 ** 2));
}
