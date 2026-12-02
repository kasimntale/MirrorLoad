import { z } from 'zod';
import { profileName } from './contracts';

export const configSchema = z.object({
	 rampUpMs: z.number().int().min(50).max(60000).optional(),
  target: z.url(), mode: z.literal('independent'), users: z.number().int().min(1),
  durationSeconds: z.number().int().min(1).max(1800), paceMinMs: z.number().int().min(10).max(60000),
  paceMaxMs: z.number().int().min(10).max(60000), timeoutMs: z.number().int().min(50).max(30000),
  maxRps: z.number().int().min(1).max(500), maxNavigations: z.number().int().min(1).max(10000),
  navigation: z.enum(['start', 'discover']), profile: profileName,
}).refine(c => c.paceMaxMs >= c.paceMinMs, { message: 'Maximum think time must be at least the minimum.' });
export type TestConfig = z.infer<typeof configSchema>;
export const initialConfig: TestConfig = { target: '', mode: 'independent', users: 10, durationSeconds: 30, paceMinMs: 250, paceMaxMs: 750, timeoutMs: 5000, maxRps: 20, navigation: 'discover', maxNavigations: 100, profile: 'balanced' };
const count = z.number().int().nonnegative();
export const snapshotSchema = z.object({
	profile:profileName.optional(),
	admissionPaused: z.boolean().optional(), resourceWarning: z.string().optional(),
	resources: z.object({availableMiB: count, applicationMiB: count, cpuPercent: z.number().min(0).max(100)}).optional(),
  id: z.string(), sequence: count, state: z.enum(['ready', 'running', 'stopping', 'completed', 'cancelled']),
  configured: count, started: count, active: count, peakActive: count, completed: count, failedUsers: count, cancelledUsers: count, elapsedMs: count,
  metrics: z.object({ httpErrors:count.optional(),networkFailures:count.optional(),timeouts:count.optional(),bodyFailures:count.optional(),p99Ms:z.number().nonnegative().optional(),total: count, success: count, failed: count, cancelled: count, status: z.record(z.string(), count), rps: z.number().nonnegative(), averageMs: z.number().nonnegative(), p50Ms: z.number().nonnegative(), p95Ms: z.number().nonnegative(), samples: count, inFlight: count, peakInFlight: count }),
  sessions: z.array(z.object({ id: z.string(), state: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']), path: z.string(), requests: count, error: z.string() })).max(100), sessionOffset: count,
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export const proofSchema = z.object({ challenge: z.string(), scope: z.object({ origin: z.url(), environment: z.string(), paths: z.array(z.string()), maxUsers: count, maxRps: count, expires: count }) });
export type Proof = z.infer<typeof proofSchema>;
export const running = (s: Snapshot | null) => s?.state === 'running' || s?.state === 'stopping';
