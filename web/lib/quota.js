const crypto=require('node:crypto');
const local=new Map();
// Rolling windows are atomic across instances when Upstash is configured.
const lua=`local now=tonumber(ARGV[1]); local hour=tonumber(ARGV[2]); local day=tonumber(ARGV[3]); local id=ARGV[4]; redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-86400000); local dayn=redis.call('ZCARD',KEYS[1]); local hourn=redis.call('ZCOUNT',KEYS[1],now-3600000,'+inf'); if dayn>=day or (hour>0 and hourn>=hour) then return 0 end; redis.call('ZADD',KEYS[1],now,id); redis.call('PEXPIRE',KEYS[1],86400000); return 1`;
async function check(req,kind){
 const forwarded=req.headers['x-forwarded-for'];const ip=typeof forwarded==='string'?forwarded.split(',')[0].trim():req.socket?.remoteAddress;
 if(!ip||ip.length>100)return {ok:false,reason:'no-ip'};
 const key='fairytale:'+kind+':'+crypto.createHmac('sha256',process.env.RATE_LIMIT_SALT||process.env.GEMINI_API_KEY||'local').update(ip).digest('hex');
 const now=Date.now(),hour=kind==='text'?5:0,day=kind==='text'?15:3;
 const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL,token=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
 if(!!url !== !!token)return {ok:false,reason:'store-unavailable'};
 if(url&&token){try{const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(['EVAL',lua,'1',key,String(now),String(hour),String(day),crypto.randomUUID()]),signal:AbortSignal.timeout(3000)});const json=await r.json();if(!r.ok||json.error)throw new Error();return {ok:json.result===1,scope:'shared'};}catch{return {ok:false,reason:'store-unavailable'};}}
 // Best effort only: cold starts and other instances have separate counters.
 for(const [k,arr] of local) if(!arr.some(ts=>ts>now-86400000))local.delete(k);
 if(local.size>=10000&&!local.has(key))return {ok:false,reason:'capacity'};
 const arr=(local.get(key)||[]).filter(ts=>ts>now-86400000);if(arr.length>=day||(hour&&arr.filter(ts=>ts>now-3600000).length>=hour))return {ok:false,reason:'limit',scope:'instance'};
 arr.push(now);local.set(key,arr);return {ok:true,scope:'instance'};
}
module.exports={check,local};
