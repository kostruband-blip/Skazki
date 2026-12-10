import {describe,expect,it} from 'vitest';
import {PRESET_ADVENTURES,makePresetScene} from '@/data/presetAdventures';
import {t} from '@/data/i18n';
import {parseSavedState,createInitialState} from '@/lib/storage';
import type {AdventureId,Language,Level} from '@/lib/types';

const languages:Language[]=['ru','uk','en'];
const levels:Level[]=[1,2,3,4];

describe('ready-made story library',()=>{
  it('contains three complete four-chapter adventures in all three languages',()=>{
    expect(PRESET_ADVENTURES).toHaveLength(3);
    for(const adventure of PRESET_ADVENTURES){
      for(const language of languages){
        for(const level of levels){
          const scene=makePresetScene({adventureId:adventure.id,language,ageGroup:'4-6',childName:'Маша',currentLevel:level,inventory:[]});
          expect(scene.level_title.length).toBeGreaterThan(5);
          expect(scene.scene_text.length).toBeGreaterThan(80);
          expect(scene.choices).toHaveLength(3);
          if(level===1)expect(scene.scene_text).toContain('Маша');
          expect(scene.is_final_level).toBe(level===4);
          expect(level===4?scene.ending_trophy:scene.ending_trophy===null).toBeTruthy();
        }
      }
    }
  });
  it('capitalizes the default hero name on the welcome screen and in opening scenes',()=>{
    expect(t('ru','heroFallback')).toBe('Герой');
    const scene=makePresetScene({adventureId:'moon-greenhouse',language:'ru',ageGroup:'4-6',childName:'',currentLevel:1,inventory:[]});
    expect(scene.scene_text).toMatch(/^Герой,/);
  });
  it('keeps the first magical item in the backpack and never gives it twice',()=>{
    for(const adventure of PRESET_ADVENTURES){
      const first=makePresetScene({adventureId:adventure.id,language:'ru',ageGroup:'7-9',childName:'',currentLevel:1,inventory:[]});
      expect(first.new_item?.id).toBeTruthy();
      const second=makePresetScene({adventureId:adventure.id,language:'ru',ageGroup:'7-9',childName:'',currentLevel:1,inventory:first.new_item?[first.new_item]:[]});
      expect(second.new_item).toBeNull();
    }
  });
  it('lets the director’s level-three choice select a distinct finale trophy',()=>{
    const base={adventureId:'moon-greenhouse' as AdventureId,language:'en' as Language,ageGroup:'7-9' as const,childName:'Sam',currentLevel:4 as Level,inventory:[]};
    const brave=makePresetScene({...base,chosenChoiceId:'bravery'});
    const kind=makePresetScene({...base,chosenChoiceId:'kindness'});
    expect(brave.ending_trophy?.title).not.toBe(kind.ending_trophy?.title);
  });
  it('uses different incoming choices to branch the next chapter',()=>{
    const base={adventureId:'clockwood' as AdventureId,language:'en' as Language,ageGroup:'4-6' as const,childName:'Sam',currentLevel:2 as Level,inventory:[]};
    const brave=makePresetScene({...base,chosenChoiceId:'bravery'});
    const kind=makePresetScene({...base,chosenChoiceId:'kindness'});
    expect(brave.scene_text).not.toBe(kind.scene_text);
  });
  it('clearly separates the previous chapter result from the new level-three choice',()=>{
    const previousChapterMarkers:Record<Language,RegExp>={ru:/прошл/i,uk:/(поперед|минул)/i,en:/previous/i};
    const newChoiceMarkers:Record<Language,string>={ru:'новый выбор',uk:'новий вибір',en:'new choice'};
    for(const adventure of PRESET_ADVENTURES){
      for(const language of languages){
        for(const chosenChoiceId of ['bravery','cleverness','kindness'] as const){
          const scene=makePresetScene({adventureId:adventure.id,language,ageGroup:'4-6',childName:'',currentLevel:3,inventory:[],chosenChoiceId});
          expect(scene.scene_text).toMatch(previousChapterMarkers[language]);
          expect(scene.scene_text.toLocaleLowerCase()).toContain(newChoiceMarkers[language]);
          expect(scene.choices).toHaveLength(3);
        }
      }
    }
  });
});

describe('local progress migration',()=>{
  it('starts with the first adventure unlocked when storage is empty or invalid',()=>{
    expect(parseSavedState(null)).toEqual(createInitialState());
    expect(parseSavedState('{broken')).toEqual(createInitialState());
  });
  it('repairs an older or partial save without losing valid profile settings',()=>{
    const state=parseSavedState(JSON.stringify({language:'uk',childName:'Оля',ageGroup:'7-9',unlockedAdventureIds:['clockwood','unknown'],archive:[]}));
    expect(state.language).toBe('uk');
    expect(state.childName).toBe('Оля');
    expect(state.ageGroup).toBe('7-9');
    expect(state.unlockedAdventureIds).toContain('moon-greenhouse');
    expect(state.unlockedAdventureIds).toContain('clockwood');
    expect(state.unlockedAdventureIds).not.toContain('unknown');
  });
});
