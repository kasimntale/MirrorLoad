import { render,screen,waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach,expect,it,vi } from 'vitest';
import { GuidedPanel } from './Guided';
import { bridge } from './bridge';
import { unvalidated,type Workflow } from '../../../engines/browser/workflow';
vi.mock('./bridge',async original=>({...await original<typeof import('./bridge')>(),bridge:{test:vi.fn()}}));
const workflow:Workflow={id:'b4c6cf10-16e1-49a3-8bad-e7bcbb98bc4e',schemaVersion:1,name:'Products',description:'',origin:'http://127.0.0.1:8000',paths:['/mirror'],revision:1,createdAt:'2026-11-01T00:00:00.000Z',updatedAt:'2026-11-01T00:00:00.000Z',variables:[],actions:[{id:'b4c6cf10-16e1-49a3-8bad-e7bcbb98bc4f',type:'navigate',page:'/mirror',expectedPath:'/mirror',timeoutMs:5000}],validation:{...unvalidated(),state:'validated',revision:1}};
beforeEach(()=>{vi.mocked(bridge.test).mockReset();vi.mocked(bridge.test).mockImplementation(async(_op,payload)=>{const p=payload as {operation:string;workflow:Workflow};if(p.operation==='list')return {workflows:[workflow],invalid:[]};if(p.operation==='save')return {...p.workflow,revision:2,validation:unvalidated()};return {deleted:workflow.id};});});
it('lists persisted workflows, handles unsaved edits, saves then requires validation',async()=>{
 const user=userEvent.setup();render(<GuidedPanel snapshot={null} busy={false} authorized origin={workflow.origin} launch={vi.fn()} stop={vi.fn()} command={vi.fn()}/>);
 await user.click(await screen.findByRole('button',{name:'Edit Products'}));await user.type(screen.getByLabelText('Workflow name'),' edited');expect(screen.getByRole('button',{name:'Validate workflow'})).toBeDisabled();expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
 await user.click(screen.getByRole('button',{name:'Save Workflow'}));await waitFor(()=>expect(bridge.test).toHaveBeenCalledWith('workflow-storage',expect.objectContaining({operation:'save'})));expect(await screen.findByText(/Workflow saved/)).toBeInTheDocument();
},20000);
it('requires selected validated workflows and passes pacing configuration',async()=>{
 const user=userEvent.setup(),launch=vi.fn();render(<GuidedPanel snapshot={null} busy={false} authorized origin={workflow.origin} launch={launch} stop={vi.fn()} command={vi.fn()}/>);
 expect(screen.getByRole('button',{name:'Start independent execution'})).toBeDisabled();await user.click(await screen.findByRole('checkbox',{name:/Products/}));await user.click(screen.getByRole('button',{name:'Start independent execution'}));expect(launch).toHaveBeenCalledWith(expect.objectContaining({kind:'execute',ids:[workflow.id],durationSeconds:90}));
},20000);
it('requires confirmation for deletion and displays storage errors',async()=>{
 const user=userEvent.setup();render(<GuidedPanel snapshot={null} busy={false} authorized origin={workflow.origin} launch={vi.fn()} stop={vi.fn()} command={vi.fn()}/>);
 await user.click(await screen.findByRole('button',{name:'Edit Products'}));await user.click(screen.getByRole('button',{name:'Delete workflow'}));expect(bridge.test).not.toHaveBeenCalledWith('workflow-storage',expect.objectContaining({operation:'delete'}));
 vi.mocked(bridge.test).mockRejectedValue(new Error('Database unavailable'));await user.click(screen.getByRole('button',{name:'Confirm delete'}));expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
},20000);
it('edits captured steps while preserving the initial navigation',async()=>{
 const withInput={...workflow,actions:[...workflow.actions,{id:'b4c6cf10-16e1-49a3-8bad-e7bcbb98bc50',type:'fill',page:'/mirror',expectedPath:'/mirror',target:{kind:'id',value:'public-value'},value:'search',timeoutMs:5000}]};
 vi.mocked(bridge.test).mockResolvedValue({workflows:[withInput],invalid:[]});const user=userEvent.setup();render(<GuidedPanel snapshot={null} busy={false} authorized origin={workflow.origin} launch={vi.fn()} stop={vi.fn()} command={vi.fn()}/>);
 await user.click(await screen.findByRole('button',{name:'Edit Products'}));expect(screen.getByRole('button',{name:'Remove step 1'})).toBeDisabled();await user.clear(screen.getByLabelText('Locator for step 2 (id)'));await user.type(screen.getByLabelText('Locator for step 2 (id)'),'search-field');expect(screen.getByRole('button',{name:'Validate workflow'})).toBeDisabled();await user.click(screen.getByRole('button',{name:'Remove step 2'}));expect(screen.queryByLabelText('Locator for step 2 (id)')).not.toBeInTheDocument();
},20000);
