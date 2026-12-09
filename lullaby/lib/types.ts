export const topics = [
 { id:'dark', icon:'moon', title:'Страх темноты', desc:'Когда темнота кажется пугающей' },
 { id:'habits', icon:'sparkles', title:'Полезные привычки', desc:'Чистить зубы и убирать игрушки' },
 { id:'sleep', icon:'cloud', title:'Сложно уснуть', desc:'Когда сил ещё очень много' },
 { id:'kindergarten', icon:'school', title:'Привыкание к садику', desc:'Про новые места и друзей' },
 { id:'sibling', icon:'heart', title:'Братик или сестрёнка', desc:'Когда хочется больше внимания' },
 { id:'kind', icon:'stars', title:'Добрая сказка', desc:'Просто уютная история на ночь' }
] as const;
export type Topic = typeof topics[number]['id'];
export type Age = '2-3' | '4-5' | '6-8';
export type Profile = {name:string;age:Age;companion:string};
export type Story = {id:string;title:string;text:string;topic:Topic;profile:Profile;createdAt:string;demo:boolean;continuation?:string};
export const defaultProfile:Profile = {name:'', age:'4-5', companion:''};
export function isProfile(x:unknown): x is Profile {if(!x||typeof x!=='object')return false;const p=x as Profile;return typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=40&&['2-3','4-5','6-8'].includes(p.age)&&typeof p.companion==='string'&&p.companion.length<=60;}
export function isTopic(x:unknown):x is Topic{return topics.some(t=>t.id===x)}
