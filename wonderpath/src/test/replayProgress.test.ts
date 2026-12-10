import {describe,expect,it} from 'vitest';
import {createInitialState,createProgress,getAdventureStartProgress} from '@/lib/storage';

describe('adventure replay progress',()=>{
  it('starts a completed adventure from chapter one even if its saved completion flag is stale',()=>{
    const state=createInitialState();
    const saved={...createProgress(),currentLevel:4 as const};
    state.progress['moon-greenhouse']=saved;
    state.completedAdventureIds.push('moon-greenhouse');

    const replay=getAdventureStartProgress(state,'moon-greenhouse',true);

    expect(replay.currentLevel).toBe(1);
    expect(replay.scenes).toEqual({});
    expect(replay.choices).toEqual({});
    expect(replay.completed).toBe(false);
  });

  it('continues a regular unfinished adventure without resetting it',()=>{
    const state=createInitialState();
    const saved={...createProgress(),currentLevel:3 as const};
    state.progress['moon-greenhouse']=saved;

    expect(getAdventureStartProgress(state,'moon-greenhouse')).toBe(saved);
  });

  it('resets a progress record already marked complete',()=>{
    const state=createInitialState();
    state.progress['moon-greenhouse']={...createProgress(),currentLevel:4,completed:true};

    expect(getAdventureStartProgress(state,'moon-greenhouse').currentLevel).toBe(1);
  });
});
