import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { bridge } from './bridge';
import { defaults } from './contracts';

vi.mock('./bridge', async (original) => {
  const actual = await original<typeof import('./bridge')>();
  return { ...actual, bridge: { settings: vi.fn(), save: vi.fn(), hardware: vi.fn(), health: vi.fn(),test:vi.fn(),browserDiscovery:vi.fn(async()=>[{channel:'msedge',status:'detected'},{channel:'chrome',status:'unavailable'},{channel:'chromium',status:'unavailable'}]) } };
});
beforeEach(() => {
  vi.mocked(bridge.test).mockImplementation(async (_operation,payload)=>{const op=(payload as {operation?:string}).operation;return op==='list'?{reports:[],invalid:[],hasMore:false,policy:{maxRuns:100,maxBytes:10000000,days:30}}:op==='status'?{error:''}:{};});
  vi.mocked(bridge.settings).mockResolvedValue(structuredClone(defaults));
  vi.mocked(bridge.hardware).mockResolvedValue({ os: 'Fixture OS', arch: 'x64', logicalProcessors: 4, totalMemory: 8 * 1024 ** 3, availableMemory: 3 * 1024 ** 3, applicationMemory: 128 * 1024 ** 2, sampledAt: 1 });
  vi.mocked(bridge.health).mockResolvedValue({ protocol: 1, status: 'ready', service: 'mirrorload-coordinator', loadGeneration: false });
  vi.mocked(bridge.save).mockImplementation(async (s) => s);
});

it('navigates reports and shows an honest empty history', async () => {
  const user = userEvent.setup(); render(<App />);
  expect(await screen.findByText('Fixture OS')).toBeInTheDocument();
  for (const name of ['Reports']) {
    await user.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('heading', { name, level: 1 })).toHaveFocus();
    expect(await screen.findByText(/No saved runs match/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start test' })).not.toBeInTheDocument();
  }
});

it('saves edited profile budgets and appearance through native persistence', async () => {
  const user = userEvent.setup(); render(<App />); await screen.findByText('Fixture OS');
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.click(screen.getByRole('radio', { name: /custom/i }));
  const cpu = screen.getByRole('spinbutton', { name: /CPU budget/ });
  await user.clear(cpu); await user.type(cpu, '60');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Theme' }), 'dark');
  await user.click(screen.getByRole('button', { name: 'Save settings' }));
  expect(await screen.findByText('Settings saved on this device.')).toBeInTheDocument();
  expect(bridge.save).toHaveBeenCalledWith(expect.objectContaining({ profile: 'custom', appearance: 'dark', budgets: expect.objectContaining({ custom: expect.objectContaining({ cpuPercent: 60 }) }) }));
});

it('preserves edited values after a save failure', async () => {
  vi.mocked(bridge.save).mockRejectedValue(new Error('Disk is full.'));
  const user = userEvent.setup(); render(<App />); await screen.findByText('Fixture OS');
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.selectOptions(screen.getByRole('combobox', { name: 'Theme' }), 'light');
  await user.click(screen.getByRole('button', { name: 'Save settings' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Disk is full.');
  expect(screen.getByRole('combobox', { name: 'Theme' })).toHaveValue('light');
});

it('shows loading and errors without substituting fake hardware or overwriting settings', async () => {
  vi.mocked(bridge.hardware).mockRejectedValue(new Error('Telemetry unavailable.'));
  vi.mocked(bridge.settings).mockRejectedValue(new Error('Invalid settings file.'));
  vi.mocked(bridge.health).mockRejectedValue(new Error('Coordinator stopped.'));
  const user = userEvent.setup(); render(<App />);
  expect(screen.getByRole('status')).toHaveTextContent('Reading local services');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Telemetry unavailable.'));
  expect(screen.queryByText('Fixture OS')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.getByRole('heading', { name: 'Settings could not be loaded' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
});
