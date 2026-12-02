import { z } from 'zod';
import { profileName } from './contracts';
const count=z.number().int().nonnegative();
export const browserConfig=z.object({target:z.url(),workers:count.min(1),timeoutMs:count.min(500).max(15000),maxRps:count.min(1).max(500),policy:z.enum(['barrier','independent']),profile:profileName,channel:z.enum(['msedge','chrome','chromium'])});
export const browserSnapshot=z.object({protocol:z.literal(1),id:z.string(),sequence:count,state:z.enum(['starting','running','stopping','stopped','failed']),url:z.string(),loading:z.boolean(),configured:count,contexts:count,observed:count,completed:count,failed:count,timeouts:count,ignored:count,startupMs:z.number().nonnegative(),browserVersion:z.string(),error:z.string().max(256),cleanup:z.string(),pid:count,requests:count,blockedRequests:count,
 guided:z.object({state:z.string(),draft:z.unknown(),error:z.string(),workers:z.array(z.object({id:z.string(),workflow:z.string(),state:z.string(),currentAction:count,completed:count,failed:count,completedWorkflows:count,failedWorkflows:count,elapsedMs:z.number(),error:z.string()}))}).optional(),
 workers:z.array(z.object({id:z.string(),state:z.string(),url:z.string(),completed:count,failed:count,lastSequence:count,error:z.string()})).max(4096),
 actions:z.array(z.object({id:z.string(),sequence:count,type:z.string(),page:z.string(),timestamp:z.string(),timeoutMs:count,state:z.string(),completed:count,failed:count,dispatchMs:z.number().nonnegative(),completionMs:z.number().nonnegative(),error:z.string()})).max(100)});
export type BrowserSnapshot=z.infer<typeof browserSnapshot>;
export const browserStopResult=z.union([browserSnapshot,z.object({cancelledAttempt:count}).strict()]);
export const browserActive=(s:BrowserSnapshot|null)=>!!s&&['starting','running','stopping'].includes(s.state);
