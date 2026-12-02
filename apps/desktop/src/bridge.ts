import { invoke, isTauri } from '@tauri-apps/api/core';
import { z } from 'zod';
import { hardwareSchema, healthSchema, settingsSchema, type Settings } from './contracts';

/** Only the native host accesses settings, telemetry, and coordinator credentials. */
async function call(command: string, args?: Record<string, unknown>): Promise<unknown> {
  if (!isTauri()) throw new Error('Native services are unavailable in browser preview. Launch the desktop application.');
  return invoke<unknown>(command, args);
}
export const bridge = {
  async browserDiscovery(){return z.array(z.object({channel:z.enum(['msedge','chrome','chromium']),status:z.enum(['detected','unavailable','unsupported'])})).length(3).parse(await call('test_command',{operation:'browser-discovery',payload:{}}));},
  async exportReport(id:string,format:'json'|'csv'|'html'){return z.boolean().parse(await call('export_report',{id,format}));},
  async browserResources() { return z.object({memoryBytes:z.number().nonnegative(),cpuPercent:z.number().nonnegative(),processes:z.number().int().nonnegative()}).parse(await call('browser_resources')); },
  async test(operation: string, payload: unknown = {}) { return call('test_command', { operation, payload }); },
  async settings() { return settingsSchema.parse(await call('load_settings')); },
  async save(settings: Settings) { return settingsSchema.parse(await call('save_settings', { settings: settingsSchema.parse(settings) })); },
  async hardware() { return hardwareSchema.parse(await call('hardware_info')); },
  async health() { return healthSchema.parse(await call('coordinator_health')); },
};

/** Present a safe native error or an actionable generic error for unknown failures. */
export function errorMessage(error: unknown): string {
  return typeof error === 'string' ? error : error instanceof Error ? error.message : 'The operation failed. Please try again.';
}
