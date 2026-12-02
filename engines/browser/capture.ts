import type { Start } from './contracts.ts';

// Serialized into the master page only. Never imports node code or exposes host credentials.
export function installCapture(options:{scope:Start['scope'];fixture:boolean}) {
 const binding=(window as unknown as {__mirrorloadCapture:(payload:unknown)=>Promise<void>}).__mirrorloadCapture;
 let inputTimer:ReturnType<typeof setTimeout>|undefined,scrollTimer:ReturnType<typeof setTimeout>|undefined;
 let pending:Record<string,unknown>|null=null,scrollIntent=Number.NEGATIVE_INFINITY;
 const emit=(data:Record<string,unknown>)=>{void binding({...data,page:location.href}).catch(()=>{});};
 const flush=()=>{clearTimeout(inputTimer);if(pending){emit(pending);pending=null;}};
 addEventListener('__mirrorloadFlush',flush);
 const allowed=(raw:string)=>{try{const u=new URL(raw,location.href);return u.origin===options.scope.origin&&!u.search&&!u.hash&&options.scope.paths.includes(u.pathname)&&!u.username&&!u.password;}catch{return false;}};
 const locator=(element:Element)=>{
  const testid=element.getAttribute('data-testid');if(testid && testid.length<=160)return {kind:'testid',value:testid};
  if(element.id && element.id.length<=160)return {kind:'id',value:element.id};
  const label=element.getAttribute('aria-label');if(label&&label.length<=160)return {kind:'label',value:label};
  const role=element.tagName==='BUTTON'?'button':element.tagName==='A'?'link':null;
  const value=(element.textContent??'').trim();if(role&&value&&value.length<=160)return {kind:'role',role,value};return null;
 };
 const publicInput=(e:Element)=>e.hasAttribute('data-mirrorload-public')&&!/password|token|secret|card|credit|payment|cvv|cvc|iban|ssn|auth|email|phone|address/i.test([e.getAttribute('type'),e.getAttribute('name'),e.id,e.getAttribute('autocomplete')].join(' '));
 document.addEventListener('submit',event=>{event.preventDefault();event.stopImmediatePropagation();emit({type:'ignored'});},true);
 document.addEventListener('click',event=>{
  if(!event.isTrusted || !(event.target instanceof Element))return;flush();
  const a=event.target.closest('a');
  if(a){const href=a.getAttribute('href')??'';if(!allowed(href)||a.hasAttribute('download')||a.target&&a.target!=='_self'){event.preventDefault();event.stopImmediatePropagation();emit({type:'ignored'});return;}
   const target=locator(a);if(target)emit({type:'link',target,url:new URL(href,location.href).href});else emit({type:'ignored'});return;}
  const button=event.target.closest('button,input[type=submit],input[type=button],input[type=reset]');
  if(button){if(!options.fixture||!button.hasAttribute('data-mirrorload-safe')||button.getAttribute('type')!=='button'){event.preventDefault();event.stopImmediatePropagation();emit({type:'ignored'});return;}
   const target=locator(button);if(target)emit({type:'click',target});else emit({type:'ignored'});}
 },true);
 document.addEventListener('input',event=>{
  if(!event.isTrusted||(!(event.target instanceof HTMLInputElement)&&!(event.target instanceof HTMLTextAreaElement)))return;
  const element=event.target;if(element instanceof HTMLInputElement && ['checkbox','radio'].includes(element.type))return;
  if(!publicInput(element)){emit({type:'ignored'});return;}
  const target=locator(element);if(!target||element.value.length>256){emit({type:'ignored'});return;}
  if(pending&&JSON.stringify(pending['target'])!==JSON.stringify(target))flush();
  pending={type:'fill',target,value:element.value};clearTimeout(inputTimer);inputTimer=setTimeout(flush,250);
 },true);
 document.addEventListener('change',event=>{
  if(!event.isTrusted||!(event.target instanceof Element))return;
  const element=event.target;if(!publicInput(element)){emit({type:'ignored'});return;}
  const target=locator(element);if(!target)return;
  if(element instanceof HTMLSelectElement)emit({type:'select',target,value:element.value});
  else if(element instanceof HTMLInputElement&&['checkbox','radio'].includes(element.type))emit({type:'check',target,checked:element.checked});
 },true);
 addEventListener('wheel',event=>{if(event.isTrusted)scrollIntent=performance.now();},{capture:true,passive:true});
 addEventListener('keydown',event=>{if(event.target instanceof Element&&event.target.closest('input,textarea,select,button,[contenteditable]'))return;if(event.isTrusted&&['PageDown','PageUp','ArrowDown','ArrowUp','Home','End',' '].includes(event.key))scrollIntent=performance.now();},true);
 addEventListener('scroll',()=>{if(performance.now()-scrollIntent>1000)return;clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>emit({type:'scroll',x:scrollX/Math.max(1,document.documentElement.scrollWidth-innerWidth),y:scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)}),150);},{passive:true});
}
