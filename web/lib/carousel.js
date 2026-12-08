const models = require('./models');
const {state,nameOf}=models;
const API='https://generativelanguage.googleapis.com/v1beta/';
const ATTEMPT_MS=20_000, TOTAL_MS=50_000, MAX_ATTEMPTS=8;
function nextPacificMidnight(now){const f=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}), today=f.format(new Date(now));let l=now,r=now+27*3600000;while(r-l>1){const m=Math.floor((l+r)/2);if(f.format(new Date(m))===today)l=m;else r=m;}return r;}
function pause429(data, now){
 const error=data?.error||{}, details=Array.isArray(error.details)?error.details:[], text=JSON.stringify({message:error.message,details});
 if(/(?:limit|quotaLimitValue|limitValue)["']?\s*[:=]\s*["']?0(?:\D|$)/i.test(text))return {until:now+86400000,reason:'limit-zero'};
 if(/per.?day|daily/i.test(text))return {until:nextPacificMidnight(now),reason:'daily'};
 const d=details.find(x=>x['@type']==='type.googleapis.com/google.rpc.RetryInfo');const match=typeof d?.retryDelay==='string'&&d.retryDelay.match(/^(\d+(?:\.\d+)?)s$/);
 return {until:now+Math.max(1000,Math.min(match?Number(match[1])*1000:60000,7*86400000)),reason:'quota'};
}
function blocked(data){return !!data?.promptFeedback?.blockReason || (data?.candidates||[]).some(x=>x.finishReason==='SAFETY');}
function story(data){const txt=(data?.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('');const a=txt.indexOf('{'),b=txt.lastIndexOf('}');if(a<0||b<a)return null;try{const v=JSON.parse(txt.slice(a,b+1));return typeof v.title==='string'&&v.title.trim()&&typeof v.story==='string'&&v.story.trim()?{title:v.title.trim().slice(0,200),story:v.story.trim().slice(0,12000)}:null}catch{return null}}
function image(data){const part=(data?.candidates?.[0]?.content?.parts||[]).find(p=>p.inlineData && /^image\/(?:png|jpeg|webp)$/.test(p.inlineData.mimeType) && typeof p.inlineData.data==='string' && p.inlineData.data.length<=2_800_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(p.inlineData.data));return part?{mimeType:part.inlineData.mimeType,data:part.inlineData.data}:null;}
function unsupported(data,config){const text=JSON.stringify(data?.error||{});for(const [param,re] of [['responseMimeType',/response.?mime.?type/i],['thinkingConfig',/thinking.?config|thinking.?level/i],['responseModalities',/response.?modalities/i]])if(config[param]&&re.test(text))return param;return null;}
async function attempt(model,type,prompt,key,deadline){
 const remaining=deadline-Date.now();if(remaining<=0)return {deadline:true};const name=nameOf(model),disabled=state.unsupported.get(name)||new Set();
 const config=type==='image'?{responseModalities:['IMAGE','TEXT']}:{maxOutputTokens:8192,temperature:0.9};
 if(type==='text'&&name.startsWith('gemini-')){if(!disabled.has('responseMimeType'))config.responseMimeType='application/json';if((model.thinking===true || (model.thinking===undefined && /^gemini-[34](?:\.\d+)?-/.test(name)))&&!disabled.has('thinkingConfig'))config.thinkingConfig={thinkingLevel:'low'};}
 if(type==='image'&&disabled.has('responseModalities'))delete config.responseModalities;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(remaining,ATTEMPT_MS));
 try {const r=await fetch(API+'models/'+encodeURIComponent(name)+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:config}),signal:controller.signal});let data={};try{data=await r.json()}catch(e){if(controller.signal.aborted)throw e}return {status:r.status,data,config};}catch{return {timeout:true}}finally{clearTimeout(timer)}
}
async function run(type,prompt,key,deadline=Date.now()+TOTAL_MS){
 const start=Date.now();
 try{await models.load(key,deadline)}catch{return {kind:'config'}}
 const ring=state.rings[type];if(!ring.length)return {kind:'limit'};
 const begin=state.pointers[type]%ring.length;let attempts=0, available=false;
 for(let i=0;i<ring.length&&attempts<MAX_ATTEMPTS&&Date.now()<deadline;i++){
  const index=(begin+i)%ring.length,model=ring[index],name=nameOf(model),pause=state.cooldowns.get(name);
  if(pause&&pause.until>Date.now())continue;state.cooldowns.delete(name);available=true;
  let r=await attempt(model,type,prompt,key,deadline);attempts++;console.info('Model attempt',type,name,r.timeout?'timeout':r.deadline?'deadline':r.status);
  if(r.status===400){const param=unsupported(r.data,r.config);if(param&&attempts<MAX_ATTEMPTS&&Date.now()<deadline){const disabled=state.unsupported.get(name)||new Set();disabled.add(param);state.unsupported.set(name,disabled);r=await attempt(model,type,prompt,key,deadline);attempts++;console.info('Model retry',type,name,r.timeout?'timeout':r.deadline?'deadline':r.status);}}
  if(r.deadline)break;
  if(r.timeout){state.cooldowns.set(name,{until:Date.now()+30000,reason:'timeout'});continue;}
  if(blocked(r.data))return {kind:'safety'};
  if(r.status===401||r.status===403)return {kind:'config'};
  if(r.status===429||r.data?.error?.status==='RESOURCE_EXHAUSTED'){state.cooldowns.set(name,pause429(r.data,Date.now()));continue;}
  if(r.status===404||r.data?.error?.status==='NOT_FOUND'||/model.{0,40}not available/i.test(r.data?.error?.message||'')){state.cooldowns.set(name,{until:Date.now()+86400000,reason:'not-found'});models.invalidate();continue;}
  if(r.status===500||r.status===503||r.data?.error?.status==='UNAVAILABLE'){state.cooldowns.set(name,{until:Date.now()+30000,reason:'unavailable'});continue;}
  if(r.status===200){const value=type==='text'?story(r.data):image(r.data);if(value){state.pointers[type]=(index+1)%ring.length;console.info('Generated',type,'with model',name,'in',Date.now()-start,'ms');return {kind:'ok',value};}}
 }
 return {kind:!available || [...ring].every(m=>(state.cooldowns.get(nameOf(m))?.until||0)>Date.now())?'limit':'unavailable'};
}
module.exports={run,nextPacificMidnight,pause429,blocked,story,image,unsupported};
