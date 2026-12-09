import crypto from 'node:crypto';
const requests=new Map<string,number[]>();
const lua=`local now=tonumber(ARGV[1]); redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-3600000); if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[2]) then return 0 end; redis.call('ZADD',KEYS[1],now,ARGV[3]); redis.call('PEXPIRE',KEYS[1],3600000); return 1`;
// Use shared Redis in production; the fallback is only per warm instance.
export async function allowRequest(req:Request,kind:'story'|'audio'):Promise<'ok'|'limit'|'unavailable'>{
 const ip=req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'local';
 if(ip.length>100)return 'limit';
 const key='sleepy:'+kind+':'+crypto.createHmac('sha256',process.env.RATE_LIMIT_SALT||process.env.OPENAI_API_KEY||'demo').update(ip).digest('hex'),now=Date.now(),limit=kind==='story'?10:20;
 const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL,token=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
 if(Boolean(url)!==Boolean(token))return 'unavailable';
 if(url&&token){try{const res=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(['EVAL',lua,'1',key,String(now),String(limit),crypto.randomUUID()]),signal:AbortSignal.timeout(3000)});const data=await res.json();return res.ok&&!data.error?(data.result===1?'ok':'limit'):'unavailable'}catch{return 'unavailable'}}
 for(const [k,arr] of requests)if(!arr.some(t=>t>now-3600000))requests.delete(k);
 if(requests.size>=10000&&!requests.has(key))return 'unavailable';
 const arr=(requests.get(key)||[]).filter(t=>t>now-3600000);if(arr.length>=limit)return 'limit';arr.push(now);requests.set(key,arr);return 'ok';
}
