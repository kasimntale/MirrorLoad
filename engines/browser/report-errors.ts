// Only fixed codes cross IPC. Never return SQLite messages, SQL or native paths.
export function reportErrorCode(error:unknown):string {
  const e=error as {errcode?:unknown;name?:unknown;message?:unknown}|null;
  if(typeof e?.errcode==='number'){
    const codes:Record<number,string>={5:'SQLITE_BUSY',6:'SQLITE_LOCKED',8:'SQLITE_READONLY',10:'SQLITE_IOERR',11:'SQLITE_CORRUPT',13:'SQLITE_FULL',14:'SQLITE_CANTOPEN',19:'SQLITE_CONSTRAINT'};
    return codes[e.errcode&255]??'SQLITE_ERROR';
  }
  if(e?.name==='ZodError'||e?.name==='SyntaxError')return 'REPORT_INVALID_INPUT';
  if(e?.message==='Report history is open in another MirrorLoad instance')return 'REPORT_OWNER_BUSY';
  if(e?.message==='Report storage budget exhausted'||e?.message==='Retention budget cannot retain this report')return 'REPORT_STORAGE_BUDGET';
  if(e?.message==='Response exceeds bound')return 'REPORT_RESPONSE_LIMIT';
  return 'REPORT_OPERATION_FAILED';
}
