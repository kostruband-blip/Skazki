import crypto from 'node:crypto';
const requests=new Map<string,number[]>();
const globalDay=new Map<string,number>();
const lua=`local now=tonumber(ARGV[1]); redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-3600000); if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[2]) then return 0 end; redis.call('ZADD',KEYS[1],now,ARGV[3]); redis.call('PEXPIRE',KEYS[1],3600000); return 1`;
// Per-IP hourly limits plus a global daily budget, so one client cannot burn
// the paid quota alone and IP spoofing cannot open unlimited access.
// Use shared Redis in production; the fallback is only per warm instance.
export async function allowRequest(req:Request,kind:'story'|'audio'):Promise<'ok'|'limit'|'unavailable'>{
 const fwd=req.headers.get('x-forwarded-for');const ip=(fwd?fwd.split(',')[0]?.trim():'')||req.headers.get('x-real-ip')?.trim()||'local';
 if(ip.length>100||/[\s,;"]/.test(ip))return 'limit';
 const day=new Date().toISOString().slice(0,10);
 const key='sleepy:'+kind+':'+crypto.createHmac('sha256',process.env.RATE_LIMIT_SALT||process.env.OPENAI_API_KEY||'demo').update(ip).digest('hex'),now=Date.now(),limit=kind==='story'?8:12;
 const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL,token=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
 if(Boolean(url)!==Boolean(token))return 'unavailable';
 if(url&&token){try{const res=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(['EVAL',lua,'1',key,String(now),String(limit),crypto.randomUUID()]),signal:AbortSignal.timeout(3000)});const data=await res.json();if(!(res.ok&&!data.error))return 'unavailable';if(data.result!==1)return 'limit'}catch{return 'unavailable'}}
 else{
  for(const [k,arr] of requests)if(!arr.some(t=>t>now-3600000))requests.delete(k);
  if(requests.size>=10000&&!requests.has(key))return 'unavailable';
  const arr=(requests.get(key)||[]).filter(t=>t>now-3600000);if(arr.length>=limit)return 'limit';arr.push(now);requests.set(key,arr);
 }
 // Глобальный дневной бюджет (fail-open при сбое Redis): story 80/день, audio 150/день.
 try{
  const gkey='sleepy:global:'+kind+':'+day,glimit=kind==='story'?80:150;
  if(url&&token){
   const res=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(['INCR',gkey]),signal:AbortSignal.timeout(3000)});
   const data=await res.json();const count=Number(data.result)||0;
   if(count===1)await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(['EXPIRE',gkey,'172800']),signal:AbortSignal.timeout(3000)}).catch(()=>{});
   if(count>glimit)return 'limit';
  }else{
   for(const k of globalDay.keys())if(!k.endsWith(day))globalDay.delete(k);
   const g=globalDay.get(gkey)||0;if(g>=glimit)return 'limit';globalDay.set(gkey,g+1);
  }
 }catch{/* fail-open: бюджет не должен останавливать сервис */}
 return 'ok';
}
