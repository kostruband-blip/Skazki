import type {DirectorMood} from '@/lib/types';

type SoundEffect='item'|'page'|'victory'|'tap';
let context:AudioContext|null=null;
let ambientChannel:GainNode|null=null;
let effectChannel:GainNode|null=null;
let timer:ReturnType<typeof setTimeout>|null=null;
let active=false;
let currentMood:DirectorMood='magic';
let noteIndex=0;

const scales:Record<DirectorMood,{notes:number[];tempo:number;wave:OscillatorType;volume:number}>= {
  magic:{notes:[261.63,329.63,392,493.88,523.25,392],tempo:680,wave:'sine',volume:0.055},
  funny:{notes:[392,493.88,587.33,659.25,523.25,783.99],tempo:410,wave:'triangle',volume:0.045},
  epic:{notes:[196,246.94,293.66,392,293.66,246.94],tempo:760,wave:'sine',volume:0.06},
};

function getContext():AudioContext|null{
  if(typeof window==='undefined')return null;
  try{
    if(!context){
      const Constructor=window.AudioContext||(window as Window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(!Constructor)return null;
      context=new Constructor();
      ambientChannel=context.createGain();
      effectChannel=context.createGain();
      ambientChannel.gain.value=0;
      effectChannel.gain.value=0.8;
      ambientChannel.connect(context.destination);
      effectChannel.connect(context.destination);
    }
    return context;
  }catch{return null;}
}

function playNote(frequency:number,duration:number,wave:OscillatorType,volume:number,detune=0,channel:'ambient'|'effect'='ambient'){
  const ctx=getContext();
  const destination=channel==='effect'?effectChannel:ambientChannel;
  if(!ctx||!destination)return;
  try{
    const oscillator=ctx.createOscillator();
    const gain=ctx.createGain();
    oscillator.type=wave;oscillator.frequency.value=frequency;oscillator.detune.value=detune;
    const now=ctx.currentTime;
    gain.gain.setValueAtTime(0.0001,now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001,volume),now+0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001,now+duration);
    oscillator.connect(gain);gain.connect(destination);
    oscillator.start(now);oscillator.stop(now+duration+0.03);
    oscillator.onended=()=>{try{oscillator.disconnect();gain.disconnect()}catch{}};
  }catch{/* Audio is an optional enhancement; unsupported devices remain silent. */}
}

function tick(){
  if(!active)return;
  const scale=scales[currentMood];
  const note=scale.notes[noteIndex%scale.notes.length];
  noteIndex++;
  playNote(note,currentMood==='funny'?0.48:0.9,scale.wave,scale.volume);
  if(currentMood==='magic'&&noteIndex%3===0)playNote(note/2,1.25,'sine',0.018,-4);
  if(currentMood==='epic'&&noteIndex%2===0)playNote(note/2,1.1,'triangle',0.021,3);
  timer=setTimeout(tick,scale.tempo);
}

export async function startAmbient(mood:DirectorMood=currentMood):Promise<boolean>{
  const ctx=getContext();if(!ctx||!ambientChannel)return false;
  currentMood=mood;
  try{
    if(ctx.state==='suspended')await ctx.resume();
    active=true;
    ambientChannel.gain.cancelScheduledValues(ctx.currentTime);
    ambientChannel.gain.setTargetAtTime(0.8,ctx.currentTime,0.55);
    if(timer)clearTimeout(timer);
    tick();
    return true;
  }catch{return false;}
}

export function setAmbientMood(mood:DirectorMood){
  currentMood=mood;
  if(!active)return;
  if(timer)clearTimeout(timer);
  const ctx=getContext();
  if(ctx&&ambientChannel)ambientChannel.gain.setTargetAtTime(0.8,ctx.currentTime,0.75);
  timer=setTimeout(tick,160);
}

export function stopAmbient(){
  active=false;
  if(timer){clearTimeout(timer);timer=null;}
  const ctx=getContext();
  if(ctx&&ambientChannel)ambientChannel.gain.setTargetAtTime(0.0001,ctx.currentTime,0.3);
}

export function playEffect(effect:SoundEffect){
  const ctx=getContext();if(!ctx)return;
  if(ctx.state==='suspended')void ctx.resume().catch(()=>{});
  const tunes:Record<SoundEffect,{notes:number[];wave:OscillatorType;duration:number;volume:number}>={
    item:{notes:[523.25,659.25,783.99,1046.5],wave:'sine',duration:0.32,volume:0.09},
    page:{notes:[392,493.88],wave:'triangle',duration:0.18,volume:0.045},
    victory:{notes:[392,493.88,587.33,783.99,1046.5],wave:'sine',duration:0.42,volume:0.12},
    tap:{notes:[440],wave:'sine',duration:0.12,volume:0.025},
  };
  const tune=tunes[effect];
  tune.notes.forEach((frequency,index)=>setTimeout(()=>playNote(frequency,tune.duration,tune.wave,tune.volume,0,'effect'),index*(effect==='tap'?0:115)));
}

export function isAudioAvailable(){return typeof window!=='undefined'&&Boolean(window.AudioContext||(window as Window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext)}
