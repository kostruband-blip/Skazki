import type {Profile,Story} from './types';
const STORY_KEY='lullaby.stories.v1',PROFILE_KEY='lullaby.profile.v1';
export function readStories():Story[]{try{const x=JSON.parse(localStorage.getItem(STORY_KEY)||'[]');return Array.isArray(x)?x.filter(s=>s&&typeof s.text==='string'&&typeof s.title==='string').slice(0,30):[]}catch{return []}}
export function saveStory(story:Story){const stories=[story,...readStories().filter(s=>s.id!==story.id)].slice(0,30);localStorage.setItem(STORY_KEY,JSON.stringify(stories));return stories}
export function deleteStory(id:string){const stories=readStories().filter(s=>s.id!==id);localStorage.setItem(STORY_KEY,JSON.stringify(stories));return stories}
export function readProfile():Profile|null{try{return JSON.parse(localStorage.getItem(PROFILE_KEY)||'null')}catch{return null}}
export function saveProfile(p:Profile){localStorage.setItem(PROFILE_KEY,JSON.stringify(p))}
const ADV_KEY='lullaby.adventures.v1';
const LEGACY_WORLDS:Record<string,string>={stars:'space',town:'kingdom'};
export function readDoneAdventures():string[]{try{const x=JSON.parse(localStorage.getItem(ADV_KEY)||'[]');const out:string[]=[];for(const v of Array.isArray(x)?x:[]){if(typeof v!=='string')continue;const id=LEGACY_WORLDS[v]||v;if(id==='rainbow'||out.includes(id))continue;out.push(id)}return out.slice(0,20)}catch{return []}}
export function markAdventure(id:string){const done=[...readDoneAdventures()];if(!done.includes(id))done.push(id);localStorage.setItem(ADV_KEY,JSON.stringify(done));return done}

// Фаза 5 (§7.4/«продолжение с позиции»): позиция прослушивания по каждой сказке.
// Хранится локально, не покидает браузер. storage параметризован для тестов.
const PROGRESS_KEY='lullaby.progress.v1';
type Store={getItem(key:string):string|null;setItem(key:string,value:string):void};
function readProgressMap(store:Store):Record<string,number>{try{const x=JSON.parse(store.getItem(PROGRESS_KEY)||'{}');if(!x||typeof x!=='object'||Array.isArray(x))return {};const out:Record<string,number>={};for(const [id,v] of Object.entries(x)){if(typeof v==='number'&&Number.isFinite(v)&&v>=0)out[id]=v}return out}catch{return {}}}
export function readProgress(storyId:string,store:Store=globalThis.localStorage):number{if(!storyId)return 0;try{return readProgressMap(store)[storyId]||0}catch{return 0}}
export function saveProgress(storyId:string,seconds:number,store:Store=globalThis.localStorage):void{if(!storyId)return;try{const map=readProgressMap(store);if(seconds>5)map[storyId]=Math.floor(seconds);else delete map[storyId];const ids=Object.keys(map);if(ids.length>30){for(const id of ids.slice(0,ids.length-30))delete map[id]}store.setItem(PROGRESS_KEY,JSON.stringify(map))}catch{}}
export function clearProgress(storyId:string,store:Store=globalThis.localStorage):void{saveProgress(storyId,0,store)}

// Фаза 6 («Мои сказки»): избранное и недавние. Всё локально, не покидает браузер.
const FAV_KEY='lullaby.favorites.v1',RECENT_KEY='lullaby.recent.v1';
export function readFavorites(store:Store=globalThis.localStorage):string[]{try{const x=JSON.parse(store.getItem(FAV_KEY)||'[]');return Array.isArray(x)?x.filter(v=>typeof v==='string').slice(0,100):[]}catch{return []}}
export function toggleFavorite(storyId:string,store:Store=globalThis.localStorage):string[]{const favs=readFavorites(store);const next=favs.includes(storyId)?favs.filter(id=>id!==storyId):[storyId,...favs].slice(0,100);try{store.setItem(FAV_KEY,JSON.stringify(next))}catch{};return next}
export function readRecent(store:Store=globalThis.localStorage):string[]{try{const x=JSON.parse(store.getItem(RECENT_KEY)||'[]');return Array.isArray(x)?x.filter(v=>typeof v==='string').slice(0,20):[]}catch{return []}}
export function touchRecent(storyId:string,store:Store=globalThis.localStorage):string[]{if(!storyId)return readRecent(store);const next=[storyId,...readRecent(store).filter(id=>id!==storyId)].slice(0,20);try{store.setItem(RECENT_KEY,JSON.stringify(next))}catch{};return next}
