import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { workflowSchema, unvalidated, type Workflow } from './workflow.ts';

/** Local adapter. No workflow-provided paths or arbitrary SQL. Version zero is the empty database. */
export class WorkflowStore {
 private db:DatabaseSync;
 constructor(directory:string){
  if(!isAbsolute(directory))throw new Error('Native workflow directory unavailable');
  mkdirSync(directory,{recursive:true});this.db=new DatabaseSync(join(directory,'workflows.sqlite'),{timeout:2000});
  const version=this.db.prepare('PRAGMA user_version').get()!['user_version'];
  if(version!==0&&version!==1){this.db.close();throw new Error('Unsupported workflow database version');}
  this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  if(version===0)this.db.exec('BEGIN IMMEDIATE; CREATE TABLE workflows(id TEXT PRIMARY KEY, document TEXT NOT NULL); PRAGMA user_version=1; COMMIT;');
 }
 close(){this.db.close();}
 list(){const workflows:Workflow[]=[],invalid:string[]=[];for(const row of this.db.prepare('SELECT substr(id,1,64) AS id, CASE WHEN length(CAST(document AS BLOB))<=24000 THEN document ELSE NULL END AS document FROM workflows ORDER BY id LIMIT 101').all()){try{const w=workflowSchema.parse(JSON.parse(String(row['document'])));if(w.id!==row['id'])throw new Error('Record identity mismatch');workflows.push(w);}catch{invalid.push(String(row['id']));}}return {workflows,invalid};}
 get(id:string){const row=this.db.prepare('SELECT CASE WHEN length(CAST(document AS BLOB))<=24000 THEN document ELSE NULL END AS document FROM workflows WHERE id=?').get(id);if(!row)throw new Error('Workflow not found');return workflowSchema.parse(JSON.parse(String(row['document'])));}
 save(input:unknown){const w=workflowSchema.parse(input);this.db.exec('BEGIN IMMEDIATE');try{
  const row=this.db.prepare('SELECT document FROM workflows WHERE id=?').get(w.id);
  if(row){const old=workflowSchema.parse(JSON.parse(String(row['document'])));if(w.revision!==old.revision)throw new Error('Workflow changed; reload before saving');w.createdAt=old.createdAt;w.revision++;}
  else if(Number(this.db.prepare('SELECT COUNT(*) AS n FROM workflows').get()!['n'])>=100)throw new Error('Workflow library limit reached (100)');
  w.updatedAt=new Date().toISOString();w.validation=unvalidated();
  const bytes=Number(this.db.prepare('SELECT COALESCE(SUM(length(CAST(document AS BLOB))),0) AS n FROM workflows WHERE id<>?').get(w.id)!['n']);if(bytes+Buffer.byteLength(JSON.stringify(w))>200000)throw new Error('Workflow library storage budget reached; remove unused workflows');
  this.db.prepare('INSERT INTO workflows VALUES(?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document').run(w.id,JSON.stringify(w));this.db.exec('COMMIT');return w;
 }catch(e){this.db.exec('ROLLBACK');throw e;}}
 duplicate(id:string){const w=this.get(id);w.id=randomUUID();w.name=w.name.slice(0,90)+' copy';w.revision=1;w.createdAt=new Date().toISOString();return this.save(w);}
 delete(id:string){if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error('Invalid workflow ID');this.db.prepare('DELETE FROM workflows WHERE id=?').run(id);return {deleted:id};}
 validation(w:Workflow,result:Workflow['validation']){const updated={...w,validation:result};workflowSchema.parse(updated);const outcome=this.db.prepare('UPDATE workflows SET document=? WHERE id=? AND document=?').run(JSON.stringify(updated),w.id,JSON.stringify(w));if(!outcome.changes)throw new Error('Workflow changed during validation; validate the saved revision again');return updated;}
}
