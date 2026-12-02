import { z } from 'zod';
import { WorkflowStore } from './workflow-store.ts';
let text='';for await(const chunk of process.stdin){text+=String(chunk);if(text.length>32768)throw new Error('Storage command too large');}
let store:WorkflowStore|undefined;
try{const q=z.object({directory:z.string().max(4096),operation:z.enum(['list','save','duplicate','delete']),id:z.uuid().optional(),workflow:z.unknown().optional()}).strict().parse(JSON.parse(text));store=new WorkflowStore(q.directory);
 const result=q.operation==='list'?store.list():q.operation==='save'?store.save(q.workflow):q.operation==='duplicate'?store.duplicate(q.id??''):store.delete(q.id??'');
 process.stdout.write(JSON.stringify(result));
}catch(e){process.stdout.write(JSON.stringify({error:e instanceof Error&&!(e instanceof z.ZodError)?e.message:'Invalid workflow schema or storage command'}));process.exitCode=1;}finally{store?.close();}
