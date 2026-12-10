import {afterEach,describe,expect,it,vi} from 'vitest';
import {POST} from '@/app/api/generate-scene/route';

const input={
  adventureId:'moon-greenhouse',language:'ru',childName:'Маша',ageGroup:'4-6',
  world:'Сад на Луне',companion:'светлячок Луми',currentLevel:1,directorMood:'magic',
  inventory:[],previousSummary:'',chosenAction:'',chosenChoiceId:null,
};
function request(body:unknown,ip='192.0.2.10'){
  return new Request('http://localhost/api/generate-scene',{method:'POST',headers:{'content-type':'application/json','x-forwarded-for':ip},body:JSON.stringify(body)});
}

afterEach(()=>vi.unstubAllEnvs());

describe('POST /api/generate-scene',()=>{
  it('returns a complete preset chapter when there is no Gemini key',async()=>{
    vi.stubEnv('GEMINI_API_KEYS','');
    const response=await POST(request(input));
    const scene=await response.json();
    expect(response.status).toBe(200);
    expect(scene.source).toBe('preset');
    expect(scene.level_title).toContain('Уровень 1');
    expect(scene.new_item.name).toBe('Звёздное семечко');
    expect(scene.choices).toHaveLength(3);
  });
  it('rejects malformed input instead of calling a model',async()=>{
    vi.stubEnv('GEMINI_API_KEYS','');
    const response=await POST(request({...input,currentLevel:8}));
    expect(response.status).toBe(400);
  });
  it('returns a localized ending trophy for the final chapter',async()=>{
    vi.stubEnv('GEMINI_API_KEYS','');
    const response=await POST(request({...input,currentLevel:4,language:'en',ageGroup:'7-9',chosenChoiceId:'kindness',inventory:[{id:'moon-seed',name:'Starlight seed',emoji:'🌟'}]},'192.0.2.11'));
    const scene=await response.json();
    expect(scene.is_final_level).toBe(true);
    expect(scene.ending_trophy.title).toBe('Friend of Night Flowers');
    expect(scene.ending_trophy.description).toContain('caring');
  });
});
