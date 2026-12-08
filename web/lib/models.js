const API = 'https://generativelanguage.googleapis.com/v1beta/';
const DEFAULT_FALLBACK = 'gemini-4-hydrogen,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemma-4-31b-it';
const TTL = 6 * 60 * 60 * 1000;
const state = {loadedAt:0, source:'empty', models:[], rings:{text:[],image:[]}, pointers:{text:0,image:0}, cooldowns:new Map(), unsupported:new Map(), loading:null};
const nameOf = m => String(m.name || '').replace(/^models\//, '');
function classify(model) {
  const name=nameOf(model).toLowerCase();
  if (!Array.isArray(model.supportedGenerationMethods) || !model.supportedGenerationMethods.includes('generateContent')) return null;
  if (!/^(gemini|gemma)-[a-z0-9.-]+$/.test(name) || /embedding|embed|tts|live|audio|transcribe|aqa|veo|omni|lyria|genie|robotics|computer-use|customtools/.test(name)) return null;
  return /image|nano-banana/.test(name) ? 'image' : 'text';
}
function canonical(name) {return name.replace(/-latest$/, '').replace(/-(?:\d{2}-\d{4}|\d{4}-\d{2}-\d{2}|\d{3})$/, '');}
function stable(name){return !/(?:preview|experimental|(?:^|-)exp(?:-|$))/.test(name);}
function version(model){const m=nameOf(model).match(/(?:gemini|gemma)-(\d+(?:\.\d+)?)/); return m ? Number(m[1]) : Number.parseFloat(model.version)||0;}
function quality(name){return /hydrogen/.test(name)?4:/flash-lite/.test(name)?2:/flash/.test(name)?3:/^gemma-/.test(name)?1:0;}
function listEnv(name){return (process.env[name]||'').split(',').map(x=>x.trim().replace(/^models\//,'')).filter(Boolean);}
function rank(models, type) {
  const excludes = new Set(listEnv('GEMINI_EXCLUDE')), prefer=listEnv('GEMINI_PREFER');
  const byBase = new Map();
  for(const m of models){
    const name=nameOf(m); if (classify(m)!==type || excludes.has(name)) continue;
    if(process.env.GEMINI_PAID!=='1' && /(?:-pro(?:-|$)|carbon|neon|argon)/i.test(name)) continue;
    const base=canonical(name), old=byBase.get(base);
    // Prefer the stable canonical name; otherwise prefer the newest snapshot.
    if (!old || (name===base && nameOf(old)!==base) || (nameOf(old)!==base && name.localeCompare(nameOf(old),undefined,{numeric:true})>0)) byBase.set(base,m);
  }
  return [...byBase.values()].sort((a,b)=>{
    const an=nameOf(a),bn=nameOf(b), ai=prefer.indexOf(an),bi=prefer.indexOf(bn);
    return (ai<0?1:0)-(bi<0?1:0) || (ai<0?0:ai)-(bi<0?0:bi) || Number(stable(bn))-Number(stable(an)) || version(b)-version(a) || quality(bn)-quality(an) || an.localeCompare(bn);
  });
}
function weight(name) {return /flash-lite/.test(name)||/^gemma-/.test(name)?3:/flash/.test(name)?2:1;}
function makeRing(models){
  if (!models.length) return [];
  const ring=[...models], counts=new Map(models.map(m=>[nameOf(m),1]));
  while(ring.length<10){const last=nameOf(ring[ring.length-1]);const available=models.filter(m=>nameOf(m)!==last);const pool=available.length?available:models;
    const next=pool.reduce((a,b)=>counts.get(nameOf(a))/weight(nameOf(a)) <= counts.get(nameOf(b))/weight(nameOf(b))?a:b);
    ring.push(next);counts.set(nameOf(next),counts.get(nameOf(next))+1);
  }
  // The first and last slots are neighbours too when the ring wraps.
  if (ring.length > 2 && nameOf(ring[0]) === nameOf(ring[ring.length-1])) {
    for (const i of [...Array.from({length:ring.length-2}, (_, n)=>n+1)].sort((a,b) => Number(a<models.length)-Number(b<models.length))) {
      const end=ring.length-1, candidate=ring[i];
      if(nameOf(candidate)===nameOf(ring[0]) || nameOf(candidate)===nameOf(ring[end-1])) continue;
      if(nameOf(ring[end])===nameOf(ring[i-1]) || nameOf(ring[end])===nameOf(ring[i+1])) continue;
      [ring[i],ring[end]]=[ring[end],ring[i]];break;
    }
  }
  return ring;
}
async function getJSON(url, key, deadline){
  const time=Math.min(10000,deadline-Date.now()); if(time<=0) throw new Error('deadline');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),time);
  try{const r=await fetch(url,{headers:{'x-goog-api-key':key},signal:controller.signal});if(r.status===401||r.status===403)throw Object.assign(new Error('auth'),{auth:true});if(!r.ok)throw new Error('list');return await r.json();}finally{clearTimeout(timer);}
}
async function refresh(key, deadline){
  let models=[], source='google';
  try{
    let token='', pages=0; do {if(++pages>30)throw new Error('pagination');const url=new URL(API+'models');url.searchParams.set('pageSize','1000');if(token)url.searchParams.set('pageToken',token);const data=await getJSON(url.toString(),key,deadline);if(!Array.isArray(data.models))throw new Error('invalid list');models.push(...data.models);token=data.nextPageToken||'';}while(token);
  } catch(e){if(e.auth)throw e;source='fallback';models=(process.env.GEMINI_FALLBACK_MODELS===undefined?DEFAULT_FALLBACK:process.env.GEMINI_FALLBACK_MODELS).split(',').map(name=>name.trim()).filter(Boolean).map(name=>({name:'models/'+name.replace(/^models\//,''), supportedGenerationMethods:['generateContent'],thinking:name.startsWith('gemini-')}));}
  state.models=models;state.rings={text:makeRing(rank(models,'text')),image:makeRing(rank(models,'image'))};state.pointers={text:0,image:0};state.loadedAt=Date.now();state.source=source;console.info('Model discovery',source,'text slots',state.rings.text.length,'image slots',state.rings.image.length);
}
async function load(key,deadline){if(state.loadedAt && Date.now()-state.loadedAt<TTL)return state;if(!state.loading)state.loading=refresh(key,deadline).finally(()=>{state.loading=null});await state.loading;return state;}
function invalidate(){state.loadedAt=0;}
module.exports={state,nameOf,classify,canonical,rank,makeRing,load,invalidate};
