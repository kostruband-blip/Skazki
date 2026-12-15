import OpenAI from 'openai';
import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
export const maxDuration=60;
// Озвучка длинных сказок: текст режется на куски по границам предложений
// (≤3800 символов — лимит TTS на запрос), mp3-файлы склеиваются в один поток.
const CHUNK=3800;
const MAX_TEXT=12000;
function splitText(text:string):string[]{
 const parts:string[]=[];let rest=text.trim();
 while(rest.length>CHUNK){let cut=-1;for(let i=CHUNK;i>Math.floor(CHUNK*0.4);i--){const c=rest[i];if(c==='.'||c==='!'||c==='?'||c==='…'||c==='…'||c==='\n'){cut=i+1;break}}if(cut<0)cut=CHUNK;parts.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim()}
 if(rest)parts.push(rest);return parts;
}
export async function POST(req:Request){
 try{
  const {text,voice='nova',speed=0.85}=await req.json();
  if(typeof text!=='string'||!text.trim()||text.length>MAX_TEXT||!['nova','shimmer'].includes(voice))return NextResponse.json({error:'Проверьте текст сказки.'},{status:400});
  if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:'Демо-режим: используйте голос браузера.',demo:true},{status:503});
  const allowed=await allowRequest(req,'audio');if(allowed!=='ok')return NextResponse.json({error:allowed==='limit'?'Слишком много запросов. Попробуйте позже.':'Сервис временно недоступен.'},{status:allowed==='limit'?429:503});
  const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:45000,maxRetries:1});
  const rate=typeof speed==='number'&&speed>=0.5&&speed<=1.5?speed:0.85;
  const parts=splitText(text);
  const buffers:Uint8Array[]=[];
  for(const part of parts){
   const audio=await client.audio.speech.create({model:'tts-1',voice,input:part,response_format:'mp3',speed:rate});
   buffers.push(new Uint8Array(await audio.arrayBuffer()));
  }
  const total=buffers.reduce((n,b)=>n+b.length,0);const out=new Uint8Array(total);let off=0;
  for(const b of buffers){out.set(b,off);off+=b.length}
  return new Response(out,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return NextResponse.json({error:'Не удалось озвучить сказку. Попробуйте ещё раз.'},{status:502});}
}
