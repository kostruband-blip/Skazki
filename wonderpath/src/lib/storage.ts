import type {AdventureId,AdventureProgress,ArchiveEntry,AgeGroup,BranchKey,EndingTrophy,GeneratedScene,Language,Level,StoryChoice,StoryItem,WonderPathState} from '@/lib/types';
import {isAdventureId,isBranchKey,isLevel,PRESET_ADVENTURES} from '@/data/presetAdventures';

export const STORAGE_KEY='wonderpath.progress.v1';
export function createInitialState():WonderPathState{
  return {language:'ru',childName:'',ageGroup:'4-6',unlockedAdventureIds:[PRESET_ADVENTURES[0].id],completedAdventureIds:[],progress:{},archive:[]};
}
const isLanguage=(x:unknown):x is Language=>x==='ru'||x==='uk'||x==='en';
const isAge=(x:unknown):x is AgeGroup=>x==='4-6'||x==='7-9';
const cleanText=(x:unknown,max=240)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,max):'';
function cleanItem(value:unknown):StoryItem|null{
  if(!value||typeof value!=='object')return null;
  const x=value as Record<string,unknown>;
  const id=cleanText(x.id,60),name=cleanText(x.name,80),emoji=cleanText(x.emoji,16);
  return id&&name&&emoji?{id,name,emoji}:null;
}
function cleanTrophy(value:unknown):EndingTrophy|null{
  if(!value||typeof value!=='object')return null;
  const x=value as Record<string,unknown>;
  const title=cleanText(x.title,100),description=cleanText(x.description,240),emoji=cleanText(x.emoji,16);
  return title&&description&&emoji?{title,description,emoji}:null;
}
function cleanChoice(value:unknown):StoryChoice|null{
  if(!value||typeof value!=='object')return null;
  const x=value as Record<string,unknown>;
  const id=x.id;
  const emoji=cleanText(x.emoji,16),text=cleanText(x.text,220),style_tag=cleanText(x.style_tag,48);
  return isBranchKey(id)&&emoji&&text&&style_tag?{id,emoji,text,style_tag}:null;
}
function cleanScene(value:unknown,level:Level):GeneratedScene|null{
  if(!value||typeof value!=='object')return null;
  const x=value as Record<string,unknown>;
  const level_title=cleanText(x.level_title,140),scene_text=cleanText(x.scene_text,1800);
  if(!level_title||scene_text.length<20||typeof x.is_final_level!=='boolean'||!Array.isArray(x.choices))return null;
  const choices=x.choices.slice(0,3).map(cleanChoice);
  if(choices.length<2||choices.some(choice=>!choice))return null;
  const new_item=x.new_item===null?null:cleanItem(x.new_item);
  if(x.new_item!==null&&!new_item)return null;
  const ending_trophy=x.ending_trophy===null?null:cleanTrophy(x.ending_trophy);
  if(x.ending_trophy!==null&&!ending_trophy)return null;
  if(level===4&&(!x.is_final_level||!ending_trophy))return null;
  if(level!==4&&x.is_final_level)return null;
  return {level_title,scene_text,new_item, is_final_level:level===4,ending_trophy:level===4?ending_trophy:null,choices:choices as StoryChoice[],source:x.source==='gemini'?'gemini':'preset'};
}
function cleanProgress(value:unknown):AdventureProgress|null{
  if(!value||typeof value!=='object')return null;
  const x=value as Record<string,unknown>;
  if(!isLevel(x.currentLevel)||!Array.isArray(x.inventory))return null;
  const inventory=x.inventory.slice(0,3).map(cleanItem).filter((item):item is StoryItem=>Boolean(item));
  const scenes:Partial<Record<Level,GeneratedScene>>={};
  if(x.scenes&&typeof x.scenes==='object')for(const [key,scene] of Object.entries(x.scenes)){
    const level=Number(key);if(isLevel(level)){const clean=cleanScene(scene,level);if(clean)scenes[level]=clean;}
  }
  const choices:Partial<Record<Level,StoryChoice>>={};
  if(x.choices&&typeof x.choices==='object')for(const [key,choice] of Object.entries(x.choices)){
    const level=Number(key);const clean=cleanChoice(choice);if(isLevel(level)&&clean)choices[level]=clean;
  }
  const trophy=cleanTrophy(x.trophy);
  return {currentLevel:x.currentLevel,inventory,scenes,choices,summary:cleanText(x.summary,1200),completed:x.completed===true,trophy:trophy??undefined,startedAt:cleanText(x.startedAt,40)||new Date(0).toISOString()};
}
function cleanArchive(value:unknown):ArchiveEntry|null{
  if(!value||typeof value!=='object')return null;
  const x=value as Record<string,unknown>;
  const trophy=cleanTrophy(x.trophy);
  if(!isAdventureId(x.adventureId)||!trophy)return null;
  const title=cleanText(x.title,140),companion=cleanText(x.companion,100),id=cleanText(x.id,100);
  if(!title||!companion||!id)return null;
  return {id,adventureId:x.adventureId,title,companion,trophy,completedAt:cleanText(x.completedAt,40)||new Date(0).toISOString(),summary:cleanText(x.summary,1200)};
}
export function parseSavedState(raw:string|null):WonderPathState{
  if(!raw)return createInitialState();
  try{
    const value=JSON.parse(raw) as unknown;
    if(!value||typeof value!=='object')return createInitialState();
    const x=value as Record<string,unknown>;
    const unlocked=Array.isArray(x.unlockedAdventureIds)?x.unlockedAdventureIds.filter(isAdventureId):[];
    if(!unlocked.includes(PRESET_ADVENTURES[0].id))unlocked.unshift(PRESET_ADVENTURES[0].id);
    const completed=Array.isArray(x.completedAdventureIds)?x.completedAdventureIds.filter(isAdventureId):[];
    const progress:Partial<Record<AdventureId,AdventureProgress>>={};
    if(x.progress&&typeof x.progress==='object')for(const [key,val] of Object.entries(x.progress)){
      if(isAdventureId(key)){const clean=cleanProgress(val);if(clean)progress[key]=clean;}
    }
    const archive=Array.isArray(x.archive)?x.archive.map(cleanArchive).filter((entry):entry is ArchiveEntry=>Boolean(entry)).slice(0,60):[];
    return {language:isLanguage(x.language)?x.language:'ru',childName:cleanText(x.childName,40),ageGroup:isAge(x.ageGroup)?x.ageGroup:'4-6',unlockedAdventureIds:[...new Set(unlocked)],completedAdventureIds:[...new Set(completed)],progress,archive};
  }catch{return createInitialState();}
}
export function createProgress():AdventureProgress{
  return {currentLevel:1,inventory:[],scenes:{},choices:{},summary:'',completed:false,startedAt:new Date().toISOString()};
}
export function getAdventureStartProgress(current:WonderPathState,id:AdventureId,restart=false):AdventureProgress{
  const saved=current.progress[id];
  return saved&&!saved.completed&&!restart?saved:createProgress();
}
export function sceneFromUnknown(value:unknown,level:Level):GeneratedScene|null{return cleanScene(value,level)}
export function choiceFromUnknown(value:unknown):StoryChoice|null{return cleanChoice(value)}
