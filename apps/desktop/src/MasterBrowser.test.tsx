import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { bridge } from './bridge';
import { defaults } from './contracts';
import { MasterBrowser } from './MasterBrowser';
import { browserConfig, type BrowserSnapshot } from './browser';

vi.mock('./bridge',async original=>({...await original<typeof import('./bridge')>(),bridge:{test:vi.fn(),browserDiscovery:vi.fn(async()=>[{channel:'msedge',status:'detected'},{channel:'chrome',status:'unavailable'},{channel:'chromium',status:'unavailable'}])}}));
const state:BrowserSnapshot={protocol:1,id:'browser-1',sequence:1,state:'running',url:'http://127.0.0.1:12345/mirror',loading:false,configured:1,contexts:2,observed:1,completed:1,failed:0,timeouts:0,ignored:0,startupMs:1200,browserVersion:'test',error:'',cleanup:'pending',pid:1,requests:2,blockedRequests:0,workers:[{id:'worker-one',state:'ready',url:'/mirror',completed:1,failed:0,lastSequence:1,error:''}],actions:[]};
it('labels detection separately and disables unavailable browser channels',async()=>{
 render(<MasterBrowser section="Master Browser" settings={defaults}/>);
 expect(await screen.findByRole('option',{name:'Google Chrome — unavailable'})).toBeDisabled();
 expect(screen.getByRole('option',{name:'Microsoft Edge — detected'})).not.toBeDisabled();
 expect(screen.getByText(/Detection checks the executable only/)).toBeInTheDocument();
});
beforeEach(()=>{vi.mocked(bridge.test).mockReset();vi.mocked(bridge.test).mockImplementation(async op=>{if(op==='fixture')return {challenge:'owned',scope:{origin:'http://127.0.0.1:12345',environment:'local-fixture',paths:['/mirror'],maxUsers:3,maxRps:20,expires:Math.floor(Date.now()/1000)+300}};if(op==='browser-events')return new Promise(()=>{});if(op==='browser-stop')return {...state,sequence:2,state:'stopped',contexts:0,cleanup:'complete'};return state;});});
it('requires authorization and validates real browser configuration',()=>{
 render(<MasterBrowser section="Master Browser" settings={defaults}/>);expect(screen.getByRole('button',{name:'Start mirroring'})).toBeDisabled();
 const c={target:'http://127.0.0.1/mirror',workers:1,timeoutMs:1000,maxRps:10,policy:'barrier',profile:'balanced',channel:'msedge'};
 expect(browserConfig.safeParse(c).success).toBe(true);for(const change of [{workers:0},{maxRps:0},{policy:'unbounded'},{timeoutMs:0}])expect(browserConfig.safeParse({...c,...change}).success).toBe(false);
});
it('starts, subscribes, shows actual worker status and keeps Stop across sections',async()=>{
 const user=userEvent.setup(),view=render(<MasterBrowser section="Master Browser" settings={defaults}/>);
 await user.click(screen.getByRole('button',{name:'Use browser fixture'}));await user.click(screen.getByRole('button',{name:'Start mirroring'}));
 expect(await screen.findByTestId('browser-state')).toHaveTextContent('running');expect(screen.getByRole('cell',{name:'worker-one'})).toBeInTheDocument();
 expect(bridge.test).toHaveBeenCalledWith('browser-start',expect.objectContaining({workers:1,target:'http://127.0.0.1:12345/mirror'}));
 expect(bridge.test).toHaveBeenCalledWith('browser-events',{sequence:1});view.rerender(<MasterBrowser section="Settings" settings={defaults}/>);
 await user.click(screen.getByRole('button',{name:'Stop mirroring'}));await waitFor(()=>expect(screen.queryByRole('button',{name:'Stop mirroring'})).not.toBeInTheDocument());
 view.rerender(<MasterBrowser section="Master Browser" settings={defaults}/>);expect(screen.getByTestId('browser-state')).toHaveTextContent('stopped');
},20000);
it('activates Guided Emergency Stop from the keyboard', async () => {
  const user = userEvent.setup();
  render(<MasterBrowser section="Master Browser" settings={defaults} requestedMode="guided" />);
  await user.click(screen.getByRole('button', { name: 'Use browser fixture' }));
  await user.click(screen.getByRole('button', { name: 'Open managed recorder' }));

  const stop = await screen.findByRole('button', { name: 'Emergency Stop' });
  stop.focus();
  expect(stop).toHaveFocus();
  await user.keyboard('{Enter}');

  expect(bridge.test).toHaveBeenCalledWith('browser-stop', expect.objectContaining({ attempt: expect.any(Number) }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Emergency Stop' })).not.toBeInTheDocument());
}, 20000);
it('reports admission failure and preserves worker configuration',async()=>{
 const user=userEvent.setup();render(<MasterBrowser section="Master Browser" settings={defaults}/>);await user.click(screen.getByRole('button',{name:'Use browser fixture'}));
 vi.mocked(bridge.test).mockRejectedValue(new Error('Insufficient browser resource budget'));
 await user.click(screen.getByRole('button',{name:'Start mirroring'}));expect(await screen.findByRole('alert')).toHaveTextContent('resource budget');expect(screen.getByRole('spinbutton',{name:'Worker contexts'})).toHaveValue(1);
},20000);
it('keeps a pending launch bounded when Stop precedes its response',async()=>{
 const original=vi.mocked(bridge.test).getMockImplementation()!;let release:((value:unknown)=>void)|undefined;
 vi.mocked(bridge.test).mockImplementation(async(op,payload)=>op==='browser-start'?new Promise(resolve=>{release=resolve;}):original(op,payload));
 const user=userEvent.setup();render(<MasterBrowser section="Master Browser" settings={defaults}/>);await user.click(screen.getByRole('button',{name:'Use browser fixture'}));await user.click(screen.getByRole('button',{name:'Start mirroring'}));
 await user.click(screen.getByRole('button',{name:'Stop mirroring'}));expect(screen.getByRole('button',{name:'Start mirroring'})).toBeDisabled();release?.(state);
 await waitFor(()=>expect(screen.getByTestId('browser-state')).toHaveTextContent('stopped'));expect(vi.mocked(bridge.test).mock.calls.filter(c=>c[0]==='browser-start')).toHaveLength(1);
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Stop mirroring'})).not.toBeInTheDocument());
},20000);
it('accepts cancellation before a browser exists and suppresses the cancelled launch error',async()=>{
 const original=vi.mocked(bridge.test).getMockImplementation()!;let rejectLaunch:((reason:unknown)=>void)|undefined;
 vi.mocked(bridge.test).mockImplementation(async(op,payload)=>{
  if(op==='browser-start')return new Promise((_,reject)=>{rejectLaunch=reject;});
  if(op==='browser-stop')return {cancelledAttempt:(payload as {attempt:number}).attempt};
  if(op==='browser-status')throw new Error('no browser run exists');
  return original(op,payload);
 });
 const user=userEvent.setup();render(<MasterBrowser section="Master Browser" settings={defaults}/>);await user.click(screen.getByRole('button',{name:'Use browser fixture'}));await user.click(screen.getByRole('button',{name:'Start mirroring'}));await user.click(screen.getByRole('button',{name:'Stop mirroring'}));
 rejectLaunch?.(new Error('browser launch was cancelled before execution'));
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Stop mirroring'})).not.toBeInTheDocument());expect(screen.queryByRole('alert')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Start mirroring'})).toBeEnabled();
},20000);
