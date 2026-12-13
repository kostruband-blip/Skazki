import OpenAI from 'openai';
import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
export const maxDuration=60;
export async function POST(req:Request){
 try{
  const {text,voice='nova',speed=0.85}=await req.json();
  if(typeof text!=='string'||!text.trim()||text.length>4096||!['nova','shimmer'].includes(voice))return NextResponse.json({error:'Проверьте текст сказки.'},{status:400});
  if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:'Демо-режим: используйте голос браузера.',demo:true},{status:503});
  const allowed=await allowRequest(req,'audio');if(allowed!=='ok')return NextResponse.json({error:allowed==='limit'?'Слишком много запросов. Попробуйте позже.':'Сервис временно недоступен.'},{status:allowed==='limit'?429:503});
  const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:45000,maxRetries:1});
  const rate=typeof speed==='number'&&speed>=0.5&&speed<=1.5?speed:0.85;const audio=await client.audio.speech.create({model:'tts-1',voice,input:text,response_format:'mp3',speed:rate});
  return new Response(audio.body,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return NextResponse.json({error:'Не удалось озвучить сказку. Попробуйте ещё раз.'},{status:502});}
}
