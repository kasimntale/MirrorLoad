import { z } from 'zod';
import { locatorSchema } from './contracts.ts';

export const sensitive = /password|token|secret|card|credit|payment|cvv|cvc|iban|ssn|auth|email|phone|address/i;
const path = z.string().max(2048).regex(/^\/(?!\/)[^?#%\\]*$/);
export const stepSchema = z.object({
 id:z.uuid(),type:z.enum(['navigate','link','click','fill','check','select','scroll','wait']),
 page:path, expectedPath:path,target:locatorSchema.optional(),value:z.string().max(256).optional(),
 variable:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/).optional(),checked:z.boolean().optional(),
 x:z.number().min(0).max(1).optional(),y:z.number().min(0).max(1).optional(),timeoutMs:z.number().int().min(500).max(15000)
}).strict().superRefine((s,c)=>{
 if(['navigate','scroll'].includes(s.type)&&s.target)c.addIssue({code:'custom',message:'Navigation and scroll steps cannot carry locators'});
 if(s.variable&&!['fill','select'].includes(s.type))c.addIssue({code:'custom',message:'Variables are supported only on public input and selection steps'});
 if(!['navigate','scroll'].includes(s.type)&&!s.target)c.addIssue({code:'custom',message:'This step requires a locator'});
 if(s.target&&sensitive.test(s.target.value))c.addIssue({code:'custom',message:'Sensitive fields are not supported'});
 if(['fill','select'].includes(s.type)&&s.value===undefined&&!s.variable)c.addIssue({code:'custom',message:'Provide public test data or a variable'});
 if(s.type==='check'&&s.checked===undefined)c.addIssue({code:'custom',message:'Selection state required'});
});
export const validationSchema=z.object({state:z.enum(['unvalidated','validated','failed','cancelled']),at:z.string(),revision:z.number().int().nonnegative(),completed:z.number().int().nonnegative(),failedStep:z.string(),error:z.string().max(256),durationMs:z.number().nonnegative()}).strict();
export const workflowSchema=z.object({
 schemaVersion:z.literal(1),id:z.uuid(),name:z.string().trim().min(1).max(100),description:z.string().max(1000),
 origin:z.url().refine(v=>{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&u.origin===v&&!u.username&&!u.password;}),
 paths:z.array(path).min(1).max(128),createdAt:z.iso.datetime(),updatedAt:z.iso.datetime(),revision:z.number().int().positive(),
 actions:z.array(stepSchema).min(1).max(100),variables:z.array(z.object({name:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/),values:z.array(z.string().max(256)).min(1).max(4096)}).strict()).max(32),
 validation:validationSchema
}).strict().superRefine((w,c)=>{
 const bad=(message:string)=>c.addIssue({code:'custom',message});
 if(w.actions[0]?.type!=='navigate')bad('First step must navigate');
 if(new Set(w.actions.map(s=>s.id)).size!==w.actions.length)bad('Step IDs must be unique');
 if(new Set(w.variables.map(v=>v.name)).size!==w.variables.length)bad('Variable names must be unique');
 for(const v of w.variables)if(sensitive.test(v.name))bad('Credential and sensitive variables are disabled');
 for(const s of w.actions){if(!w.paths.includes(s.page)||!w.paths.includes(s.expectedPath))bad('Step outside workflow paths');if(s.variable&&!w.variables.some(v=>v.name===s.variable))bad('Missing variable: '+s.variable);}
 if(new TextEncoder().encode(JSON.stringify(w)).length>24000)bad('Workflow exceeds 24 KB limit');
});
export type Workflow=z.infer<typeof workflowSchema>;
export type Step=z.infer<typeof stepSchema>;
export const unvalidated=():Workflow['validation']=>({state:'unvalidated',at:'',revision:0,completed:0,failedStep:'',error:'',durationMs:0});
export const guidedSchema=z.object({kind:z.enum(['record','validate','execute']),ids:z.array(z.uuid()).max(16),weights:z.array(z.number().int().min(1).max(1000)).max(16),distribution:z.enum(['single','equal','weighted']),paceMinMs:z.number().int().min(0).max(60000),paceMaxMs:z.number().int().min(0).max(60000),durationSeconds:z.number().int().min(90).max(1800),repeat:z.boolean(),idleMs:z.number().int().min(0).max(60000),seed:z.number().int().min(1).max(2147483647)}).strict().superRefine((g,c)=>{if(new Set(g.ids).size!==g.ids.length)c.addIssue({code:'custom',message:'Workflow assignments must be unique'});if(g.paceMaxMs<g.paceMinMs)c.addIssue({code:'custom',message:'Maximum pacing must be at least minimum'});if(g.kind!=='record'&&(!g.ids.length||(g.distribution==='single'&&g.ids.length!==1)||(g.distribution==='weighted'&&g.weights.length!==g.ids.length)))c.addIssue({code:'custom',message:'Select workflows and valid distribution weights'});});
export type Guided=z.infer<typeof guidedSchema>;
