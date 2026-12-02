import { createInterface } from 'node:readline';
import { z } from 'zod';
import { ReportStore } from './report-store.ts';
import { exportReport } from './report-model.ts';
import { reportErrorCode } from './report-errors.ts';
let store:ReportStore|undefined;
const command=z.object({operation:z.enum(['init','observe','list','get','delete','clear','policy','export']),directory:z.string().max(4096).optional(),input:z.unknown().optional(),id:z.string().regex(/^[a-f0-9]{32}$/).optional(),format:z.enum(['json','csv','html']).optional(),confirmed:z.boolean().optional()}).strict();
try{
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  try{
    if(Buffer.byteLength(line)>262144)throw new Error('Command too large');
    const q=command.parse(JSON.parse(line));let result:unknown;
    if(q.operation==='init'){if(!store){store=new ReportStore(q.directory??'');result=store.recover();}else result={ready:true};}
    else {if(!store)throw new Error('Reporting not initialized');
      switch(q.operation){
        case 'observe':result=store.observe(q.input);break;
        case 'list':result=store.list(q.input??{});break;
        case 'get':result=store.get(q.id??'');break;
        case 'policy':result=store.setPolicy(q.input);break;
        case 'delete':case 'clear':if(!q.confirmed)throw new Error('Deletion requires confirmation');result=store.delete(q.id?[q.id]:[],q.operation==='clear');break;
        case 'export':result={content:exportReport(store.get(q.id??''),q.format??'json')};break;
      }
    }
    const output=JSON.stringify({result});if(Buffer.byteLength(output)>240000)throw new Error('Response exceeds bound');process.stdout.write(output+'\n');
  }catch(error){process.stdout.write(JSON.stringify({code:reportErrorCode(error),error:'Report operation failed. Results are not confirmed saved.'})+'\n');}
}
}finally{store?.close();}
