import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { project, reportSchema, terminal, type Report } from './report-model.ts';

export const retentionSchema=z.object({maxRuns:z.number().int().min(2).max(1000),maxBytes:z.number().int().min(500000).max(100000000),days:z.number().int().min(1).max(3650)}).strict();
export class ReportStore {
  private db!:DatabaseSync;
  private owner:DatabaseSync;
  private closed=false;
  constructor(directory:string){
    if(!isAbsolute(directory))throw new Error('Native report directory unavailable');
    mkdirSync(directory,{recursive:true});
    // A separate SQLite transaction owns recovery for this adapter's lifetime.
    // OS locks are released on crashes; no stale PID files or machine identity.
    this.owner=new DatabaseSync(join(directory,'report-owner.sqlite'),{timeout:0});
    try{this.owner.exec('BEGIN IMMEDIATE');}catch{this.owner.close();throw new Error('Report history is open in another MirrorLoad instance');}
    try {
      this.db=new DatabaseSync(join(directory,'reports.sqlite'),{timeout:1000});
      const version=this.db.prepare('PRAGMA user_version').get()!['user_version'];
      if(version!==0&&version!==1)throw new Error('Unsupported report database version');
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA journal_size_limit=1048576;');
      if(version===0)this.db.exec("BEGIN IMMEDIATE; CREATE TABLE runs(id TEXT PRIMARY KEY, started TEXT NOT NULL, mode TEXT NOT NULL, state TEXT NOT NULL, target TEXT NOT NULL, document TEXT NOT NULL); CREATE INDEX runs_date ON runs(started DESC); CREATE TABLE policy(id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL); INSERT INTO policy VALUES(1,'{\"maxRuns\":100,\"maxBytes\":10000000,\"days\":30}'); PRAGMA user_version=1; COMMIT;");
    }catch(e){this.db?.close();this.owner.close();throw e;}
  }
  close(){if(this.closed)return;this.closed=true;try{this.db.close();}finally{this.owner.close();}}
  private transaction<T>(f:()=>T):T{this.db.exec('BEGIN IMMEDIATE');try{const result=f();this.db.exec('COMMIT');return result;}catch(e){try{if(this.db.isTransaction)this.db.exec('ROLLBACK');}catch{/* Keep the original transaction failure, not a secondary rollback error. */}throw e;}}
  policy(){return retentionSchema.parse(JSON.parse(String(this.db.prepare('SELECT document FROM policy WHERE id=1').get()!['document'])));}
  setPolicy(input:unknown){const p=retentionSchema.parse(input);this.transaction(()=>{this.db.prepare('UPDATE policy SET document=? WHERE id=1').run(JSON.stringify(p));this.prune();});return p;}
  private prune(){
    const p=this.policy(),date=new Date(Date.now()-p.days*86400000).toISOString();
    this.db.prepare("DELETE FROM runs WHERE state IN ('completed','failed','cancelled','interrupted') AND started<?").run(date);
    // Never evict an active run. Bounded count means this loop cannot scan unbounded history.
    for(;;){const row=this.db.prepare('SELECT count(*) AS n, coalesce(sum(length(CAST(document AS BLOB))),0) AS bytes FROM runs').get()!;
      if(Number(row['n'])<=p.maxRuns&&Number(row['bytes'])<=p.maxBytes)break;
      const old=this.db.prepare("SELECT id FROM runs WHERE state IN ('completed','failed','cancelled','interrupted') ORDER BY started LIMIT 1").get();
      if(!old)throw new Error('Report storage budget exhausted');
      this.db.prepare('DELETE FROM runs WHERE id=?').run(String(old['id']));
    }
  }
  get(id:string):Report{
    const row=this.db.prepare('SELECT CASE WHEN length(CAST(document AS BLOB))<=180000 THEN document ELSE NULL END AS document FROM runs WHERE id=?').get(id);
    if(!row)throw new Error('Report not found');
    const report=reportSchema.parse(JSON.parse(String(row['document'])));if(report.id!==id)throw new Error('Corrupt report identity');return report;
  }
  private write(r:Report){const json=JSON.stringify(reportSchema.parse(r));if(Buffer.byteLength(json)>180000)throw new Error('Report exceeds storage bound');this.db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET started=excluded.started, state=excluded.state, document=excluded.document').run(r.id,r.startedAt,r.mode,r.state,r.targetOrigin,json);}
  observe(input:unknown){return this.transaction(()=>{const id=String((input as {snapshot?:{id?:unknown}})?.snapshot?.id??'');let previous:Report|undefined;
    if(this.db.prepare('SELECT id FROM runs WHERE id=?').get(id))previous=this.get(id);
    if(previous&&terminal(previous.state))return {saved:true,id};
    const r=project(input,previous);
    if(previous){
      if(r.elapsedMs<previous.elapsedMs)throw new Error('Stale report observation');
      const transitions:Record<string,string[]>={preparing:['preparing','running','stopping','completed','failed','cancelled'],running:['running','stopping','completed','failed','cancelled'],stopping:['stopping','completed','failed','cancelled']};
      if(!transitions[previous.state]?.includes(r.state))throw new Error('Invalid report lifecycle transition');
    }
    this.write(r);this.prune();
    if(!this.db.prepare('SELECT id FROM runs WHERE id=?').get(id))throw new Error('Retention budget cannot retain this report');
    return {saved:true,id};
  });}
  recover(){return this.transaction(()=>{let recovered=0;const invalid:string[]=[];
    for(const row of this.db.prepare("SELECT id FROM runs WHERE state IN ('preparing','running','stopping') LIMIT 1001").all()){
      const id=String(row['id']);try{const r=this.get(id);r.state='interrupted';r.stopReason='Previous coordinator ended without finalization';r.endedAt=null;r.savedAt=new Date().toISOString();r.errors.push('Final counters unavailable after interruption.');this.write(r);recovered++;}catch{invalid.push(id);this.db.prepare("UPDATE runs SET state='interrupted' WHERE id=?").run(id);}
    }return {recovered,invalid};
  });}
  list(input:unknown){const q=z.object({offset:z.number().int().min(0).max(1000).default(0),mode:z.enum(['','independent','mirror','guided']).default(''),state:z.string().max(20).default(''),target:z.string().max(200).default(''),from:z.string().max(32).default(''),to:z.string().max(32).default('')}).parse(input);
    const rows=this.db.prepare('SELECT id FROM runs WHERE (?=\'\' OR mode=?) AND (?=\'\' OR state=?) AND instr(target,?)>0 AND (?=\'\' OR started>=?) AND (?=\'\' OR started<=?) ORDER BY started DESC LIMIT 21 OFFSET ?').all(q.mode,q.mode,q.state,q.state,q.target,q.from,q.from,q.to,q.to,q.offset);
    const reports:unknown[]=[],invalid:string[]=[];for(const row of rows.slice(0,20)){const id=String(row['id']);try{const r=this.get(id);reports.push({id:r.id,mode:r.mode,state:r.state,targetOrigin:r.targetOrigin,startedAt:r.startedAt,elapsedMs:r.elapsedMs});}catch{invalid.push(id);}}
    return {reports,invalid,hasMore:rows.length>20,policy:this.policy()};
  }
  delete(ids:string[],all=false){return this.transaction(()=>{if(all)this.db.exec("DELETE FROM runs WHERE state IN ('completed','failed','cancelled','interrupted')");else for(const id of ids)this.db.prepare("DELETE FROM runs WHERE id=? AND state NOT IN ('preparing','running','stopping')").run(id);return {deleted:true};});}
}
