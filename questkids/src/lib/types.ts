export type Language='ru'|'uk'|'en';export type Mentor='space_captain'|'forest_elf'|'inventor';export type Age='4-6'|'7-10';
export type Task={id:string;title:string;questAlias:string;actionHint:string;icon:string;rewardStars:number;isCompleted:boolean;enabled:boolean};
export type Reward={id:string;title:string;costStars:number;icon:string};
export type Quest={questTitle:string;storyIntro:string;storyOutro:string;bonusRiddle:{question:string;answer:string};missions:{id:string;questAlias:string;actionHint:string;icon:string}[];source:'ai'|'template'};
export type AppState={language:Language;profile:{isOnboarded:boolean;isDemoName?:boolean;childName:string;ageGroup:Age;mentorId:Mentor;starsBalance:number;streakDays:number;lastCompletedDate:string|null};dailyState:{date:string;questTitle:string;storyIntro:string;storyOutro:string;bonusRiddle:{question:string;answer:string};isChestOpened:boolean;generationsUsedToday:number;source:'ai'|'template'};tasks:Task[];rewards:Reward[];purchasedCoupons:{id:string;rewardTitle:string;purchasedAt:string;isRedeemed:boolean}[];unlockedStickers:string[]};
export const localDate=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const yesterday=()=>{const d=new Date();d.setDate(d.getDate()-1);return localDate(d)};

// Older Windows fonts may not include the toothbrush emoji.
export const safeIcon=(icon:string)=>icon.replace(/🪥/gu,'✨');
