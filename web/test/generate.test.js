const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/generate');
const helpers = handler._test;
const env = process.env;
const good = {candidates:[{content:{parts:[{text:'```json\n{"title":"Звезда","story":"Добрая сказка."}\n```'}]},finishReason:'STOP'}]};
function response(status, data) { return {status, json:async()=>data}; }
function req() {return {method:'POST',body:{prompt:'лес',character:'лисёнок',length:'short',parents:false,language:'ru'}};}
async function invoke() {let out; await handler(req(),{status(status){this.code=status;return this},json(data){out={status:this.code,data};return out}}); return out;}
function setup(t, models='gemini-4-hydrogen,gemini-3.8-flash,gemma-4-31b-it') {
  const prevFetch=global.fetch, prevKey=env.GEMINI_API_KEY, prevModels=env.GEMINI_MODELS;
  env.GEMINI_API_KEY='test-secret'; env.GEMINI_MODELS=models;helpers.cooldowns.clear();
  t.after(()=>{global.fetch=prevFetch; if(prevKey===undefined) delete env.GEMINI_API_KEY;else env.GEMINI_API_KEY=prevKey;if(prevModels===undefined)delete env.GEMINI_MODELS;else env.GEMINI_MODELS=prevModels;helpers.cooldowns.clear()});
}
test('429 with RetryInfo moves on and skips cooling model on next request', async t=>{
 setup(t); const calls=[];
 global.fetch=async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body),headers:opts.headers});return calls.length===1?response(429,{error:{status:'RESOURCE_EXHAUSTED',details:[{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'37s'}]}}):response(200,good)};
 let a=await invoke();assert.equal(a.status,200);assert.equal(calls.length,2);assert.ok(helpers.cooldowns.get('gemini-4-hydrogen')>Date.now()+35000);assert.equal(calls[1].body.generationConfig.thinkingConfig.thinkingLevel,'low');assert.equal(calls[1].headers['x-goog-api-key'],'test-secret');assert.ok(!calls[1].url.includes('test-secret'));
 a=await invoke();assert.equal(a.status,200);assert.equal(calls.length,3);assert.match(calls[2].url,/gemini-3\.8-flash/);
});
test('daily limits reset at Los Angeles midnight, including DST transitions',()=>{
 for(const [now,expected] of [['2026-03-08T08:00:00Z','2026-03-09T07:00:00.000Z'],['2026-11-01T07:00:00Z','2026-11-02T08:00:00.000Z'],['2026-12-08T22:00:00Z','2026-12-09T08:00:00.000Z']]) {
  const ms=Date.parse(now);assert.equal(new Date(helpers.quotaPause({error:{details:[{violations:[{quotaId:'RequestsPerDay'}]}]}},ms)).toISOString(),expected);
 }
 assert.equal(helpers.quotaPause({error:{}},0),60000);
});
test('unsupported parameters retry the same model once without them',async t=>{
 setup(t);let calls=[];global.fetch=async(u,o)=>{calls.push(JSON.parse(o.body));return calls.length===1?response(400,{error:{status:'INVALID_ARGUMENT',message:'Unknown name thinkingConfig'}}):response(200,good)};
 assert.equal((await invoke()).status,200);assert.equal(calls.length,2);assert.equal(calls[1].generationConfig.responseMimeType,undefined);assert.equal(calls[1].generationConfig.thinkingConfig,undefined);
});
test('Gemma uses plain JSON prompt and no structured output options',async t=>{
 setup(t,'gemma-4-31b-it');let body;global.fetch=async(u,o)=>{body=JSON.parse(o.body);return response(200,good)};
 assert.equal((await invoke()).status,200);assert.equal(body.generationConfig.responseMimeType,undefined);assert.equal(body.generationConfig.thinkingConfig,undefined);assert.match(body.contents[0].parts[0].text,/ТОЛЬКО JSON/);
});
test('safety stops iteration; authentication failures stop iteration',async t=>{
 setup(t);let calls=0;global.fetch=async()=>{calls++;return response(200,{promptFeedback:{blockReason:'SAFETY'}})};let out=await invoke();assert.equal(out.status,422);assert.equal(out.data.code,'SAFETY');assert.equal(calls,1);
 global.fetch=async()=>{calls++;return response(403,{error:{status:'PERMISSION_DENIED'}})};out=await invoke();assert.equal(out.status,503);assert.equal(out.data.code,'UNCONFIGURED');assert.equal(calls,2);
});
test('404, 500 and invalid JSON advance with appropriate pauses',async t=>{
 setup(t,'gemini-4-hydrogen,gemini-3.8-flash,gemini-3.6-flash,gemma-4-31b-it');let n=0;global.fetch=async()=>[response(404,{}),response(500,{}),response(200,{candidates:[{content:{parts:[{text:'not json'}]}}]}),response(200,good)][n++];
 assert.equal((await invoke()).status,200);assert.equal(n,4);assert.ok(helpers.cooldowns.get('gemini-4-hydrogen')>Date.now()+86_000_000);assert.ok(helpers.cooldowns.get('gemini-3.8-flash')>Date.now()+29000);assert.equal(helpers.cooldowns.has('gemini-3.6-flash'),false);
});
test('model config excludes forbidden and malformed names',t=>{
 setup(t,'gemini-2.5-flash,gemini-4-carbon,gemini-4-neon,gemini-4-argon,gemini-3-pro-preview,../../anything,gemini-3.5-flash-lite');assert.deepEqual(helpers.modelList(),['gemini-3.5-flash-lite']);
});
test('timeout and unavailable models cool down and try next',async t=>{
 setup(t);let n=0;global.fetch=async()=>{n++; if(n===1)throw new Error('timeout');return n===2?response(503,{error:{status:'UNAVAILABLE'}}):response(200,good)};
 assert.equal((await invoke()).status,200);assert.equal(n,3);for(const name of ['gemini-4-hydrogen','gemini-3.8-flash'])assert.ok(helpers.cooldowns.get(name)>Date.now()+29000);
});
test('empty or malformed output advances and filter block does not retry',async t=>{
 setup(t);let n=0;global.fetch=async()=>{n++;return n===1?response(200,{candidates:[{content:{parts:[{text:'{"title":"x","story":""}'}]}}]}):response(200,{candidates:[{finishReason:'SAFETY'}]})};
 const result=await invoke();assert.equal(result.status,422);assert.equal(n,2);assert.equal(helpers.cooldowns.size,0);
});
test('deadline stops attempts even with models remaining',async t=>{
 setup(t);let now=100000;let n=0;const original=Date.now;Date.now=()=>now;t.after(()=>{Date.now=original});global.fetch=async()=>{n++;now+=51000;return response(200,{})};
 assert.equal((await invoke()).status,503);assert.equal(n,1);
});
test('default list matches documented models',t=>{
 setup(t);delete env.GEMINI_MODELS;assert.deepEqual(helpers.modelList(),['gemini-4-hydrogen','gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemma-4-31b-it']);
});
