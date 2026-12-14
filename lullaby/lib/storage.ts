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
