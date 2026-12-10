export type Language='ru'|'uk'|'en';
export type DirectorMood='magic'|'funny'|'epic';
export type AgeGroup='4-6'|'7-9';
export type Level=1|2|3|4;
export type AdventureId='moon-greenhouse'|'cloud-ship'|'clockwood';
export type BranchKey='bravery'|'cleverness'|'kindness';

export interface StoryItem {
  id:string;
  name:string;
  emoji:string;
}

export interface StoryChoice {
  id:BranchKey;
  emoji:string;
  text:string;
  style_tag:string;
}

export interface EndingTrophy {
  title:string;
  description:string;
  emoji:string;
}

export interface GeneratedScene {
  level_title:string;
  scene_text:string;
  new_item:StoryItem|null;
  is_final_level:boolean;
  ending_trophy:EndingTrophy|null;
  choices:StoryChoice[];
  source?:'gemini'|'preset';
}

export interface AdventureProgress {
  currentLevel:Level;
  inventory:StoryItem[];
  scenes:Partial<Record<Level,GeneratedScene>>;
  choices:Partial<Record<Level,StoryChoice>>;
  summary:string;
  completed:boolean;
  trophy?:EndingTrophy;
  startedAt:string;
}

export interface ArchiveEntry {
  id:string;
  adventureId:AdventureId;
  title:string;
  companion:string;
  trophy:EndingTrophy;
  completedAt:string;
  summary:string;
}

export interface WonderPathState {
  language:Language;
  childName:string;
  ageGroup:AgeGroup;
  unlockedAdventureIds:AdventureId[];
  completedAdventureIds:AdventureId[];
  progress:Partial<Record<AdventureId,AdventureProgress>>;
  archive:ArchiveEntry[];
}
