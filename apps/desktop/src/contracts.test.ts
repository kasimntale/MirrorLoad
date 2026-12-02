import { describe, expect, it } from 'vitest';
import { defaults, settingsSchema, hardwareSchema, healthSchema, memoryBudget, memoryLabel } from './contracts';

describe('configuration and resource profiles', () => {
  it('validates every default profile without predicting a user capacity', () => {
    for (const profile of ['eco', 'balanced', 'performance', 'custom']) expect(settingsSchema.safeParse({ ...defaults, profile }).success).toBe(true);
  });
  it('rejects unsupported versions, unknown settings, invalid profiles and limits', () => {
    for (const input of [{ ...defaults, version: 2 }, { ...defaults, token: 'no' }, { ...defaults, profile: 'unbounded' }, { ...defaults, budgets: { ...defaults.budgets, eco: { cpuPercent: 99, memoryPercent: 10, reserveMiB: 256 } } }]) expect(settingsSchema.safeParse(input).success).toBe(false);
  });
  it('does not treat unknown memory as zero and respects available headroom', () => {
    const hardware = hardwareSchema.parse({ os: 'test fixture', arch: 'x64', logicalProcessors: 4, totalMemory: 8 * 1024 ** 3, availableMemory: 3 * 1024 ** 3, applicationMemory: null, sampledAt: 1 });
    expect(memoryBudget(defaults, hardware)).toBe(1024 ** 3);
    expect(memoryBudget(defaults, { ...hardware, availableMemory: 1024 })).toBe(0);
    expect(memoryBudget(defaults, { ...hardware, totalMemory: null })).toBeNull();
    expect(memoryLabel(null)).toBe('Unavailable');
  });
  it('rejects incompatible coordinator capabilities', () => {
    expect(healthSchema.safeParse({ protocol: 2, status: 'ready', service: 'mirrorload-coordinator', loadGeneration: false }).success).toBe(false);
  });
});
