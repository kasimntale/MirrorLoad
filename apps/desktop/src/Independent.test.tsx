import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { bridge } from './bridge';
import { defaults } from './contracts';
import { Independent } from './Independent';
import { configSchema, initialConfig, type Snapshot } from './execution';

vi.mock('./bridge', async original => ({ ...await original<typeof import('./bridge')>(), bridge: { test: vi.fn() } }));
const snapshot: Snapshot = { id: 'run-1', sequence: 1, state: 'running', configured: 10, started: 10, active: 10, peakActive: 10, completed: 0, failedUsers: 0, cancelledUsers: 0, elapsedMs: 100, metrics: { total: 10, success: 10, failed: 0, cancelled: 0, status: { '200': 10 }, rps: 10, averageMs: 2, p50Ms: 2, p95Ms: 4, samples: 10, inFlight: 0, peakInFlight: 2 }, sessions: [{ id: 'session-001', state: 'running', path: '/a', requests: 1, error: '' }], sessionOffset: 0 };
beforeEach(() => {
  vi.mocked(bridge.test).mockReset();
  vi.mocked(bridge.test).mockImplementation(async operation => {
    if (operation === 'fixture') return { challenge: 'local', scope: { origin: 'http://127.0.0.1:12345', environment: 'local-fixture', paths: ['/', '/a'], maxUsers: 100, maxRps: 100, expires: Math.floor(Date.now() / 1000) + 3600 } };
    if (operation === 'validate') return { maxUsers: 70, inFlight: 8 };
    if (operation === 'events') return new Promise(() => {});
    if (operation === 'stop') return { ...snapshot, sequence: 2, state: 'cancelled', active: 0, cancelledUsers: 10 };
    return snapshot;
  });
});
it('validates configuration boundaries and pacing', () => {
  expect(configSchema.safeParse({ ...initialConfig, target: 'http://127.0.0.1/' }).success).toBe(true);
  for (const change of [{ users: 0 }, { maxRps: 0 }, { paceMinMs: 900, paceMaxMs: 100 }, { mode: 'browser' }, { target: 'not a url' }]) expect(configSchema.safeParse({ ...initialConfig, target: 'http://127.0.0.1/', ...change }).success).toBe(false);
});
it('requires authorization, starts actual commands, shows sessions and stops across navigation', async () => {
  const user = userEvent.setup(); const view = render(<Independent section="New Test" settings={defaults} />);
  expect(screen.getByRole('button', { name: 'Start test' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Use local fixture' }));
  await user.click(screen.getByRole('button', { name: 'Start test' }));
  expect(await screen.findByTestId('run-state')).toHaveTextContent('running');
  expect(bridge.test).toHaveBeenCalledWith('create', expect.objectContaining({ users: 10, mode: 'independent', target: 'http://127.0.0.1:12345/' }));
  expect(bridge.test).toHaveBeenCalledWith('events', { sequence: 1 });
  view.rerender(<Independent section="Live Sessions" settings={defaults} />);
  expect(screen.getByRole('cell', { name: '/a' })).toBeInTheDocument();
  view.rerender(<Independent section="Settings" settings={defaults} />);
  await user.click(screen.getByRole('button', { name: 'Stop test' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop test' })).not.toBeInTheDocument());
  view.rerender(<Independent section="Performance" settings={defaults} />);
  expect(screen.getByTestId('run-state')).toHaveTextContent('cancelled');
}, 20000);
it('preserves configuration and presents coordinator validation failures', async () => {
  const user = userEvent.setup(); render(<Independent section="New Test" settings={defaults} />);
  await user.click(screen.getByRole('button', { name: 'Use local fixture' }));
  vi.mocked(bridge.test).mockRejectedValueOnce('Requested users exceed hardware budget.');
  await user.click(screen.getByRole('button', { name: 'Start test' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('hardware budget');
  expect(screen.getByRole('spinbutton', { name: 'Virtual users' })).toHaveValue(10);
  expect(bridge.test).not.toHaveBeenCalledWith('start');
}, 20000);

it('cancels preparation before any start command is sent', async () => {
  let release: (() => void) | undefined;
  const original = vi.mocked(bridge.test).getMockImplementation()!;
  vi.mocked(bridge.test).mockImplementation(async (operation, payload) => {
    if (operation === 'validate') return new Promise<void>(resolve => { release = resolve; });
    if (operation === 'stop') throw 'no test created';
    return original(operation, payload);
  });
  const user = userEvent.setup(); render(<Independent section="New Test" settings={defaults} />);
  await user.click(screen.getByRole('button', { name: 'Use local fixture' }));
  await user.click(screen.getByRole('button', { name: 'Start test' }));
  await user.click(screen.getByRole('button', { name: 'Stop test' }));
  release?.();
  await waitFor(() => expect(screen.queryByText('Preparing independent HTTP test…')).not.toBeInTheDocument());
  expect(bridge.test).not.toHaveBeenCalledWith('start');
}, 20000);

it('recovers live state after a lost start response and keeps Stop available', async () => {
  const original = vi.mocked(bridge.test).getMockImplementation()!;
  vi.mocked(bridge.test).mockImplementation(async (operation, payload) => {
    if (operation === 'start') throw 'Response timed out';
    return original(operation, payload);
  });
  const user = userEvent.setup(); render(<Independent section="New Test" settings={defaults} />);
  await user.click(screen.getByRole('button', { name: 'Use local fixture' }));
  await user.click(screen.getByRole('button', { name: 'Start test' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Response timed out');
  expect(screen.getByRole('button', { name: 'Stop test' })).toBeEnabled();
  expect(screen.getByTestId('run-state')).toHaveTextContent('running');
}, 20000);
