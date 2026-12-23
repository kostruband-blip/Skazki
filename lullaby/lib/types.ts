import type { Language } from './i18n';
export const topics = [
 { id:'dark', icon:'moon', title:'Страх темноты', desc:'Когда темнота кажется пугающей' },
 { id:'habits', icon:'sparkles', title:'Полезные привычки', desc:'Чистить зубы и убирать игрушки' },
 { id:'sleep', icon:'cloud', title:'Сложно уснуть', desc:'Когда сил ещё очень много' },
 { id:'kindergarten', icon:'school', title:'Привыкание к садику', desc:'Про новые места и друзей' },
 { id:'sibling', icon:'heart', title:'Братик или сестрёнка', desc:'Когда хочется больше внимания' },
 { id:'doctor', icon:'heart', title:'Визит к врачу', desc:'Когда встреча с врачом волнует' },
 { id:'emotions', icon:'heart', title:'Большие чувства', desc:'Когда хочется сердиться или плакать' },
 { id:'friends', icon:'stars', title:'Дружба и ссоры', desc:'Как помириться и попросить о помощи' },
 { id:'mistakes', icon:'sparkles', title:'Не получается', desc:'Учимся пробовать без спешки' },
 { id:'kind', icon:'stars', title:'Добрая сказка', desc:'Просто уютная история на ночь' }
] as const;
export const heroes = [
 {id:'boy', emoji:'👦', title:'Мальчик'},
 {id:'girl', emoji:'👧', title:'Девочка'},
 {id:'fox', emoji:'🦊', title:'Лисёнок'},
 {id:'bear', emoji:'🐻', title:'Медвежонок'},
 {id:'bunny', emoji:'🐰', title:'Зайчик'},
 {id:'owl', emoji:'🦉', title:'Совушка'},
] as const;
export const friends = [
 {id:'star', emoji:'⭐', title:'Звёздочка'},
 {id:'fox', emoji:'🦊', title:'Лисёнок'},
 {id:'owl', emoji:'🦉', title:'Совушка'},
 {id:'dolphin', emoji:'🐬', title:'Дельфинёнок'},
 {id:'turtle', emoji:'🐢', title:'Черепашка'},
 {id:'squirrel', emoji:'🐿️', title:'Белочка'},
] as const;
export const adventures = [
 {id:'forest', emoji:'🌲', title:'Волшебный лес'},
 {id:'space', emoji:'🚀', title:'Космос'},
 {id:'sea', emoji:'🌊', title:'Подводный мир'},
 {id:'dinos', emoji:'🦕', title:'Мир динозавров'},
 {id:'kingdom', emoji:'🏰', title:'Сказочные королевства'},
 {id:'animals', emoji:'🐾', title:'О животных'},
 {id:'meadow', emoji:'🌾', title:'Луг светлячков'},
 {id:'winter', emoji:'❄️', title:'Зимний дворец'},
] as const;
export type HeroId = typeof heroes[number]['id'];
export type FriendId = typeof friends[number]['id'];
export type AdventureId = typeof adventures[number]['id'];
export type StoryLength = 'short'|'medium'|'long';
export const lengthLabels: Record<StoryLength,string> = {short:'Короткая · 2–3 мин', medium:'Средняя · 5 мин', long:'Длинная · 8–10 мин'};
export type Topic = typeof topics[number]['id'] | 'custom';
export type Age = '2-3' | '4-5' | '6-8';
export type Profile = {name:string;age:Age;companion:string;hero?:HeroId;friend?:FriendId};
export type Story = {id:string;title:string;text:string;topic:Topic;profile:Profile;createdAt:string;demo:boolean;continuation?:string;customTopic?:string;language?:Language;world?:string;coverUrl?:string};
export const defaultProfile:Profile = {name:'', age:'4-5', companion:''};
export function isProfile(x:unknown): x is Profile {if(!x||typeof x!=='object')return false;const p=x as Profile;return typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=40&&['2-3','4-5','6-8'].includes(p.age)&&typeof p.companion==='string'&&p.companion.length<=60;}
export function isTopic(x:unknown):x is Topic{return x==='custom'||topics.some(t=>t.id===x)}
