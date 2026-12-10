'use client';

import Image from 'next/image';
import {useCallback,useEffect,useRef,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Archive,ArrowLeft,ArrowRight,Backpack as BackpackIcon,BookOpen,Check,ChevronRight,Clock3,Compass,Crown,Feather,
  Heart,Lightbulb,LockKeyhole,Map as MapIcon,Music2,Pause,ShieldCheck,Sparkles,Star,Sun,
  Trophy,Volume2,WandSparkles,Zap,
} from 'lucide-react';
import {PRESET_ADVENTURES,fallbackTrophy,getAdventureCard,makePresetScene} from '@/data/presetAdventures';
import {languageNames,moodMeta,t,t as translate} from '@/data/i18n';
import {createInitialState,createProgress,getAdventureStartProgress,parseSavedState,sceneFromUnknown,STORAGE_KEY} from '@/lib/storage';
import {playEffect,setAmbientMood,startAmbient,stopAmbient} from '@/lib/audioEngine';
import type {AdventureId,ArchiveEntry,BranchKey,DirectorMood,GeneratedScene,Language,Level,StoryChoice,StoryItem,WonderPathState} from '@/lib/types';

const levelIcons=[Sparkles,Compass,ShieldCheck,Crown];
const levelKeys=['level1','level2','level3','level4'] as const;
const moods:DirectorMood[]=['magic','funny','epic'];
const moodIconComponents={magic:WandSparkles,funny:Sun,epic:Zap};
const itemIllustrations:Record<string,string>={
  'moon-seed':'/images/items/moon-seed.jpg',
  'wind-compass':'/images/items/wind-compass.jpg',
  'leaf-key':'/images/items/leaf-key.jpg',
};
const choiceIllustrations:Record<Level,Record<BranchKey,string>>={
  1:{bravery:'/images/actions/level-1-bravery.jpg',cleverness:'/images/actions/level-1-cleverness.jpg',kindness:'/images/actions/level-1-kindness.jpg'},
  2:{bravery:'/images/actions/level-2-bravery.jpg',cleverness:'/images/actions/level-2-cleverness.jpg',kindness:'/images/actions/level-2-kindness.jpg'},
  3:{bravery:'/images/actions/level-3-bravery.jpg',cleverness:'/images/actions/level-3-cleverness.jpg',kindness:'/images/actions/level-3-kindness.svg'},
  4:{bravery:'/images/actions/level-4-bravery.jpg',cleverness:'/images/actions/level-4-cleverness.svg',kindness:'/images/actions/level-4-kindness.svg'},
};
const chapterIllustrations:Record<AdventureId,Partial<Record<Level,string>>>={
  'moon-greenhouse':{2:'/images/scenes/moon-greenhouse-2.jpg',3:'/images/scenes/moon-greenhouse-3.jpg',4:'/images/scenes/moon-greenhouse-4.jpg'},
  'cloud-ship':{2:'/images/scenes/cloud-ship-2.jpg',3:'/images/scenes/cloud-ship-3.jpg',4:'/images/scenes/cloud-ship-4.jpg'},
  clockwood:{2:'/images/scenes/clockwood-2.jpg',3:'/images/scenes/clockwood-3.jpg',4:'/images/scenes/clockwood-4.jpg'},
};
type View='home'|'game'|'trophies'|'archive';

function appendSummary(previous:string,scene:GeneratedScene,choice:StoryChoice){
  return `${previous} ${scene.level_title}: ${scene.scene_text} Выбор: ${choice.text}.`.trim().slice(-1300);
}
function addNewItem(inventory:StoryItem[],item:StoryItem|null){
  if(!item||inventory.some(existing=>existing.id===item.id)||inventory.length>=3)return inventory;
  return [...inventory,item];
}
function MoodGlyph({mood,size=16}:{mood:DirectorMood;size?:number}){
  const Icon=moodIconComponents[mood];
  return <Icon size={size} aria-hidden="true"/>;
}
function ItemArtwork({item,className}:{item:StoryItem;className:string}){
  const src=itemIllustrations[item.id];
  if(!src)return <span className={className}>{item.emoji}</span>;
  return <span className={`${className} item-art-frame`} aria-hidden="true"><Image src={src} alt="" fill sizes="64px" className="item-art-image"/></span>;
}
export default function WonderPathApp(){
  const [state,setState]=useState<WonderPathState>(()=>createInitialState());
  const [hydrated,setHydrated]=useState(false);
  const stateRef=useRef(state);
  const [view,setView]=useState<View>('home');
  const [activeAdventureId,setActiveAdventureId]=useState<AdventureId|null>(null);
  const [mood,setMood]=useState<DirectorMood>('magic');
  const moodRef=useRef(mood);
  const [musicOn,setMusicOn]=useState(false);
  const [loading,setLoading]=useState(false);
  const [speaking,setSpeaking]=useState(false);
  const [unlockMessage,setUnlockMessage]=useState(false);
  const requestNumber=useRef(0);
  const abortController=useRef<AbortController|null>(null);
  const appText=t(state.language,'brand');

  const updateState=useCallback((change:(current:WonderPathState)=>WonderPathState)=>{
    const next=change(stateRef.current);
    stateRef.current=next;
    setState(next);
  },[]);

  useEffect(()=>{
    try{
      const saved=parseSavedState(window.localStorage.getItem(STORAGE_KEY));
      stateRef.current=saved;setState(saved);
    }catch{/* Private browsing may disable storage; the game remains playable in memory. */}
    setHydrated(true);
  },[]);
  useEffect(()=>{
    if(!hydrated)return;
    try{window.localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}catch{/* Storage is optional; keep current play session in React state. */}
  },[hydrated,state]);
  useEffect(()=>{stateRef.current=state;},[state]);
  useEffect(()=>{moodRef.current=mood;setAmbientMood(mood);document.documentElement.dataset.mood=mood;},[mood]);
  useEffect(()=>{document.documentElement.lang=state.language;},[state.language]);
  useEffect(()=>()=>{
    stopAmbient();
    if(typeof window!=='undefined'&&'speechSynthesis' in window)window.speechSynthesis.cancel();
  },[]);

  const openScene=useCallback(async(
    adventureId:AdventureId,
    level:Level,
    chosenChoiceId?:BranchKey,
    chosenAction?:StoryChoice,
    previousSummary?:string,
    inventoryOverride?:StoryItem[],
  )=>{
    abortController.current?.abort();
    const controller=new AbortController();
    abortController.current=controller;
    const ticket=++requestNumber.current;
    const timeout=setTimeout(()=>controller.abort(),50_000);
    const current=stateRef.current;
    const progress=current.progress[adventureId]??createProgress();
    const inventory=inventoryOverride??progress.inventory;
    const summary=previousSummary??progress.summary;
    const card=getAdventureCard(adventureId,current.language);
    const preset=makePresetScene({
      adventureId,language:current.language,ageGroup:current.ageGroup,childName:current.childName,
      currentLevel:level,inventory,chosenChoiceId,chosenAction:chosenAction?`${chosenAction.id}|${chosenAction.text}`:'',
    });
    const fallbackInventory=addNewItem(inventory,preset.new_item);
    updateState(latest=>{
      const old=latest.progress[adventureId]??createProgress();
      return {...latest,progress:{...latest.progress,[adventureId]:{
        ...old,currentLevel:level,inventory:fallbackInventory,scenes:{...old.scenes,[level]:preset},
      }}};
    });
    if(preset.new_item)playEffect('item');
    setLoading(true);
    try{
      const response=await fetch('/api/generate-scene',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          adventureId,language:current.language,childName:current.childName,ageGroup:current.ageGroup,
          world:card.world,companion:card.companion,currentLevel:level,directorMood:moodRef.current,
          inventory,previousSummary:summary,chosenAction:chosenAction?`${chosenAction.id}|${chosenAction.text}`:'',
          chosenChoiceId:chosenChoiceId??null,
        }),
        signal:controller.signal,
      });
      if(!response.ok)return;
      const data=await response.json() as unknown;
      const scene=sceneFromUnknown(data,level);
      if(!scene||scene.source!=='gemini'||ticket!==requestNumber.current)return;
      if(scene.new_item&&!preset.new_item&&!inventory.some(item=>item.id===scene.new_item?.id))playEffect('item');
      updateState(latest=>{
        const old=latest.progress[adventureId];
        if(!old||old.currentLevel!==level)return latest;
        const previousItem=old.scenes[level]?.new_item;
        const withoutFallback=previousItem?old.inventory.filter(item=>item.id!==previousItem.id):old.inventory;
        const nextInventory=addNewItem(withoutFallback,scene.new_item);
        return {...latest,progress:{...latest.progress,[adventureId]:{
          ...old,inventory:nextInventory,scenes:{...old.scenes,[level]:scene},
        }}};
      });
    }catch{/* A ready-made scene is already on screen; network and API errors are harmless. */}
    finally{
      clearTimeout(timeout);
      if(ticket===requestNumber.current){abortController.current=null;setLoading(false);}
    }
  },[updateState]);

  const cancelSpeech=useCallback(()=>{
    if(typeof window!=='undefined'&&'speechSynthesis' in window)window.speechSynthesis.cancel();
    setSpeaking(false);
  },[]);
  const goHome=()=>{requestNumber.current++;abortController.current?.abort();abortController.current=null;setLoading(false);cancelSpeech();setView('home');};
  const openAdventure=useCallback((id:AdventureId,restart=false)=>{
    requestNumber.current++;abortController.current?.abort();abortController.current=null;setLoading(false);
    cancelSpeech();
    const current=stateRef.current;
    const progress=getAdventureStartProgress(current,id,restart);
    if(restart||current.progress[id]?.completed||!current.progress[id])updateState(latest=>({...latest,progress:{...latest.progress,[id]:progress}}));
    setActiveAdventureId(id);setView('game');
    const savedScene=progress.scenes[progress.currentLevel];
    if(savedScene)return;
    const previous=progress.choices[(progress.currentLevel-1) as Level];
    void openScene(id,progress.currentLevel,previous?.id,previous,progress.summary,progress.inventory);
  },[cancelSpeech,openScene,updateState]);

  const changeLanguage=(language:Language)=>{
    cancelSpeech();
    updateState(current=>({...current,language}));
    if(view==='game'&&activeAdventureId){
      const progress=stateRef.current.progress[activeAdventureId];
      if(progress){
        const previous=progress.choices[(progress.currentLevel-1) as Level];
        void openScene(activeAdventureId,progress.currentLevel,previous?.id,previous,progress.summary,progress.inventory);
      }
    }
  };
  const changeMood=(next:DirectorMood)=>{
    moodRef.current=next;setMood(next);playEffect('tap');
    if(loading&&view==='game'&&activeAdventureId){
      const progress=stateRef.current.progress[activeAdventureId];
      if(progress){
        const previous=progress.choices[(progress.currentLevel-1) as Level];
        void openScene(activeAdventureId,progress.currentLevel,previous?.id,previous,progress.summary,progress.inventory);
      }
    }
  };
  const toggleMusic=async()=>{
    if(musicOn){stopAmbient();setMusicOn(false);return;}
    const started=await startAmbient(moodRef.current);
    setMusicOn(started);
  };
  const toggleSpeech=(text:string)=>{
    if(typeof window==='undefined'||!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined')return;
    if(speaking){cancelSpeech();return;}
    window.speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang=state.language==='ru'?'ru-RU':state.language==='uk'?'uk-UA':'en-US';
    utterance.rate=state.ageGroup==='4-6'?0.88:0.96;
    utterance.pitch=1.05;
    utterance.onstart=()=>setSpeaking(true);
    utterance.onend=()=>setSpeaking(false);
    utterance.onerror=()=>setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const chooseAction=(choice:StoryChoice)=>{
    if(!activeAdventureId)return;
    const current=stateRef.current;
    const progress=current.progress[activeAdventureId];
    const level=progress?.currentLevel;
    const scene=level?progress?.scenes[level]:undefined;
    if(!progress||!scene||!level)return;
    cancelSpeech();
    if(level===4)return;
    const nextLevel=(level+1) as Level;
    const summary=appendSummary(progress.summary,scene,choice);
    const inventory=addNewItem(progress.inventory,scene.new_item);
    updateState(latest=>{
      const old=latest.progress[activeAdventureId];if(!old)return latest;
      return {...latest,progress:{...latest.progress,[activeAdventureId]:{
        ...old,currentLevel:nextLevel,inventory,summary,
        choices:{...old.choices,[level]:choice},
      }}};
    });
    playEffect('page');
    void openScene(activeAdventureId,nextLevel,choice.id,choice,summary,inventory);
  };

  const finishAdventure=()=>{
    if(!activeAdventureId)return;
    const current=stateRef.current;
    const progress=current.progress[activeAdventureId];
    const scene=progress?.scenes[4];
    if(!progress||!scene)return;
    const incoming=progress.choices[3]?.id??'cleverness';
    const card=getAdventureCard(activeAdventureId,current.language);
    const trophy=scene.ending_trophy??fallbackTrophy(activeAdventureId,incoming,current.language);
    const completedAt=new Date().toISOString();
    const entry:ArchiveEntry={
      id:`${activeAdventureId}-${Date.now()}`,adventureId:activeAdventureId,title:card.title,companion:card.companion,
      trophy,completedAt,summary:`${progress.summary} ${scene.scene_text}`.trim().slice(-1200),
    };
    const order=PRESET_ADVENTURES.map(adventure=>adventure.id);
    const nextId=order[order.indexOf(activeAdventureId)+1];
    updateState(latest=>{
      const old=latest.progress[activeAdventureId]??progress;
      const unlocked=nextId&&!latest.unlockedAdventureIds.includes(nextId)?[...latest.unlockedAdventureIds,nextId]:latest.unlockedAdventureIds;
      const completed=latest.completedAdventureIds.includes(activeAdventureId)?latest.completedAdventureIds:[...latest.completedAdventureIds,activeAdventureId];
      return {...latest,unlockedAdventureIds:unlocked,completedAdventureIds:completed,
        progress:{...latest.progress,[activeAdventureId]:{...old,completed:true,trophy}},
        archive:[entry,...latest.archive].slice(0,60),
      };
    });
    setView('trophies');setUnlockMessage(Boolean(nextId&&!current.unlockedAdventureIds.includes(nextId)));playEffect('victory');
    confetti({particleCount:110,spread:76,origin:{y:0.68},colors:['#e9b95c','#8e78d6','#83ba9c','#f5a48b','#fff1c4'],disableForReducedMotion:true});
  };

  const activeProgress=activeAdventureId?state.progress[activeAdventureId]:undefined;
  const scene=activeProgress?activeProgress.scenes[activeProgress.currentLevel]:undefined;
  const activeCard=activeAdventureId?getAdventureCard(activeAdventureId,state.language):null;

  if(!hydrated)return <div className="app-loading"><div className="loading-book">✦</div><p>{translate(state.language,'loading')}</p></div>;

  return <main className="wonder-app" data-mood={mood}>
    <div className="ambient-layer" aria-hidden="true"><span className="orb orb-one"/><span className="orb orb-two"/><span className="orb orb-three"/></div>
    <div className="app-frame">
      <header className="topbar">
        <button className="brand-lockup" onClick={goHome} aria-label={appText}>
          <span className="brand-mark">✦</span><span className="brand-copy"><strong>{translate(state.language,'brand')}</strong><small>{translate(state.language,'tagline')}</small></span>
        </button>
        <nav className="primary-nav" aria-label={translate(state.language,'mainNavigation')}>
          <button className={view==='home'||view==='game'?'nav-active':''} onClick={goHome}><BookOpen size={16}/>{translate(state.language,'home')}</button>
          <button className={view==='archive'?'nav-active':''} onClick={()=>{cancelSpeech();setView('archive')}}><Archive size={16}/>{translate(state.language,'archive')}</button>
          <button className={view==='trophies'?'nav-active':''} onClick={()=>{cancelSpeech();setView('trophies')}}><Trophy size={16}/>{translate(state.language,'trophyHall')}{state.archive.length>0&&<span className="nav-count">{state.archive.length}</span>}</button>
        </nav>
        <div className="topbar-right">
          <div className="language-picker" aria-label={translate(state.language,'languageSelector')}>
            {(['ru','uk','en'] as Language[]).map(language=><button key={language} className={state.language===language?'language-active':''} onClick={()=>changeLanguage(language)}>{languageNames[language]}</button>)}
          </div>
          <span className="profile-chip"><span>✧</span>{state.childName||translate(state.language,'heroFallback')}</span>
        </div>
      </header>

      <AnimatePresence mode="wait" initial={false}>
        {view==='home'&&<motion.section key="home" className="page-content home-page" initial={{opacity:0,y:14}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-10}} transition={{duration:.28}}>
          <section className="welcome-hero">
            <div className="welcome-copy">
              <span className="eyebrow"><Sparkles size={14}/>{translate(state.language,'tagline')}</span>
              <h1>{translate(state.language,'greeting')} <em>{state.childName||translate(state.language,'heroFallback')}</em></h1>
              <p>{translate(state.language,'lead')}</p>
              <div className="hero-settings">
                <label className="name-field"><span>{translate(state.language,'childName')}</span><input value={state.childName} onChange={event=>updateState(current=>({...current,childName:event.target.value.slice(0,40)}))} placeholder={translate(state.language,'namePlaceholder')} maxLength={40}/></label>
                <div className="age-picker"><span>{translate(state.language,'age')}</span><div><button className={state.ageGroup==='4-6'?'age-active':''} onClick={()=>updateState(current=>({...current,ageGroup:'4-6'}))}>{translate(state.language,'age46')}</button><button className={state.ageGroup==='7-9'?'age-active':''} onClick={()=>updateState(current=>({...current,ageGroup:'7-9'}))}>{translate(state.language,'age79')}</button></div></div>
              </div>
            </div>
            <div className="hero-illustration" aria-hidden="true">
              <span className="hero-art-glow"/>
              <div className="hero-art-window"><Image src="/images/moon-greenhouse.jpg" alt="" fill priority sizes="(max-width: 620px) 190px, 360px" className="hero-art-image"/></div>
              <span className="float-star star-a">✦</span><span className="float-star star-b">✧</span><span className="float-star star-c">✦</span>
              <div className="hero-ribbon">{translate(state.language,'chapterCount')}</div>
            </div>
            <div className="hero-bottom-note"><span className="note-dot"/><span>{translate(state.language,'demoNote')}</span><span className="note-divider"/><span>{translate(state.language,'worlds')}: {state.unlockedAdventureIds.length}/3</span></div>
          </section>

          <div className="section-heading adventures-heading"><div><span className="eyebrow eyebrow-amber">01 / {translate(state.language,'worlds')}</span><h2>{translate(state.language,'chooseAdventure')}</h2><p>{translate(state.language,'chooseSubtitle')}</p></div><span className="season-pill"><Star size={15}/>{state.completedAdventureIds.length}/3</span></div>
          <div className="adventure-grid">
            {PRESET_ADVENTURES.map((adventure,index)=>{
              const card=getAdventureCard(adventure.id,state.language);
              const isUnlocked=state.unlockedAdventureIds.includes(adventure.id);
              const isCompleted=state.completedAdventureIds.includes(adventure.id);
              const progress=state.progress[adventure.id];
              const currentChapter=progress?.completed?4:progress?.currentLevel??0;
              const actionLabel=isCompleted?translate(state.language,'replay'):progress&&!progress.completed?translate(state.language,'resume'):translate(state.language,'start');
              return <motion.article key={adventure.id} className={`adventure-card ${!isUnlocked?'adventure-locked':''}`} style={{'--card-accent':adventure.card.accent} as React.CSSProperties} initial={{opacity:0,y:15}} animate={{opacity:1,y:0}} transition={{delay:index*.07,duration:.35}} whileHover={isUnlocked?{y:-5}:undefined}>
                <div className={`adventure-cover cover-${index+1}`}>
                  <Image src={`/images/${adventure.id}.jpg`} alt="" fill sizes="(max-width: 620px) 100vw, (max-width: 1080px) 50vw, 420px" className="adventure-cover-image"/>
                  <div className="cover-halo"/><span className="cover-mini-star">✦</span><span className="cover-world-number">{translate(state.language,'world').toLocaleUpperCase()} 0{index+1}</span>
                  {!isUnlocked&&<span className="cover-lock"><LockKeyhole size={17}/></span>}
                </div>
                <div className="adventure-body">
                  <div className="adventure-status-row"><span className={`status-pill ${isCompleted?'status-complete':isUnlocked?'status-open':'status-locked'}`}>{isCompleted?<Check size={12}/>:isUnlocked?<Sparkles size={12}/>:<LockKeyhole size={12}/>} {isCompleted?translate(state.language,'completed'):isUnlocked?translate(state.language,'unlocked'):translate(state.language,'locked')}</span><span className="chapter-count">{translate(state.language,'chapterCount')}</span></div>
                  <h3>{card.title}</h3><p className="adventure-description">{card.description}</p>
                  <div className="card-meta"><span><MapIcon size={14}/>{card.world}</span><span><Sparkles size={14}/>{card.companion}</span></div>
                  <div className="card-progress" aria-label={`${currentChapter} / 4`}><div className="progress-dots">{[1,2,3,4].map(n=><span key={n} className={n<=currentChapter?'progress-dot-on':''}/>)}</div><span>{currentChapter?`${currentChapter}/4`:translate(state.language,'newChapter')}</span></div>
                  <button className="card-action" disabled={!isUnlocked} onClick={()=>openAdventure(adventure.id,isCompleted)}>{isUnlocked?actionLabel:translate(state.language,'locked')}<ArrowRight size={16}/></button>
                </div>
              </motion.article>;
            })}
          </div>
          <section className="home-footer-note"><span className="footer-note-icon"><Heart size={19}/></span><div><strong>{translate(state.language,'privacyNote')}</strong><span>{translate(state.language,'storageNote')}</span></div><Sparkles className="footer-spark" size={22}/></section>
        </motion.section>}

        {view==='game'&&activeAdventureId&&activeCard&&activeProgress&&<motion.section key="game" className="page-content game-page" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-10}} transition={{duration:.25}}>
          <div className="game-topline"><button className="back-link" onClick={goHome}><ArrowLeft size={16}/>{translate(state.language,'mapReturn')}</button><div className="game-world-pill"><Image src={`/images/${activeAdventureId}.jpg`} alt="" width={36} height={25} className="world-pill-thumb"/>{activeCard.title}</div><span className="reading-age"><Feather size={14}/>{state.ageGroup==='4-6'?translate(state.language,'ageSmall'):translate(state.language,'ageBig')}</span></div>
          <ChapterMap language={state.language} currentLevel={activeProgress.currentLevel} scenes={activeProgress.scenes}/>
          <div className="game-layout">
            <div className="book-column">
              {scene?<SceneBook
                scene={scene} adventureId={activeAdventureId} level={activeProgress.currentLevel} language={state.language} mood={mood} loading={loading} speaking={speaking}
                onChoice={chooseAction} onSpeak={()=>toggleSpeech(`${scene.level_title}. ${scene.scene_text}`)} onFinish={finishAdventure}
              />:<div className="scene-skeleton"><div className="loading-book">✦</div><p>{translate(state.language,'loading')}</p></div>}
            </div>
            <aside className="director-sidebar">
              <DirectorPanel language={state.language} mood={mood} musicOn={musicOn} onMood={changeMood} onMusic={toggleMusic}/>
              <Backpack language={state.language} inventory={activeProgress.inventory}/>
              <div className="director-tip"><span className="tip-icon"><Lightbulb size={17}/></span><div><strong>{translate(state.language,'tip')}</strong><p>{translate(state.language,'tipText')}</p></div></div>
            </aside>
          </div>
          <footer className="game-privacy"><LockKeyhole size={13}/>{translate(state.language,'privacyNote')}</footer>
        </motion.section>}

        {view==='trophies'&&<motion.section key="trophies" className="page-content collection-page" initial={{opacity:0,y:14}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-10}}>
          <CollectionHeader language={state.language} eyebrow={translate(state.language,'trophyEyebrow')} title={translate(state.language,'trophyHall')} subtitle={translate(state.language,'archiveTitle')} icon={<Trophy size={22}/>}/>
          {unlockMessage&&<motion.div className="unlock-banner" initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}}><Sparkles size={18}/><span>{translate(state.language,'nextUnlocked')}</span><button onClick={()=>setUnlockMessage(false)} aria-label={translate(state.language,'closeLabel')}><span>×</span></button></motion.div>}
          {state.archive.length?<div className="trophy-grid">{state.archive.map((entry,index)=><motion.article key={entry.id} className="trophy-card" initial={{opacity:0,scale:.96}} animate={{opacity:1,scale:1}} transition={{delay:index*.05}}><div className="trophy-art"><Image src={`/images/${entry.adventureId}.jpg`} alt="" fill sizes="104px" className="trophy-art-image"/><span className="trophy-art-medal"><Trophy size={24}/></span><i>✦</i><b>✧</b></div><div className="trophy-copy"><span className="eyebrow eyebrow-amber">{entry.title}</span><h3>{entry.trophy.title}</h3><p>{entry.trophy.description}</p><small><Clock3 size={13}/>{new Date(entry.completedAt).toLocaleDateString(state.language==='ru'?'ru-RU':state.language==='uk'?'uk-UA':'en-US')}</small></div></motion.article>)}</div>:<EmptyCollection icon={<Crown size={26}/>} title={translate(state.language,'emptyTrophies')} detail={translate(state.language,'emptyTrophiesHint')} onClick={goHome} action={translate(state.language,'chooseAdventure')}/>}
          <div className="collection-actions"><button className="secondary-button" onClick={goHome}><ArrowLeft size={16}/>{translate(state.language,'backToMap')}</button><button className="text-button" onClick={()=>setView('archive')}><Archive size={15}/>{translate(state.language,'archive')}</button></div>
        </motion.section>}

        {view==='archive'&&<motion.section key="archive" className="page-content collection-page" initial={{opacity:0,y:14}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-10}}>
          <CollectionHeader language={state.language} eyebrow={translate(state.language,'archiveEyebrow')} title={translate(state.language,'archive')} subtitle={translate(state.language,'archiveTitle')} icon={<Archive size={22}/>}/>
          {state.archive.length?<div className="archive-list">{state.archive.map((entry,index)=><motion.article key={entry.id} className="archive-entry" initial={{opacity:0,x:12}} animate={{opacity:1,x:0}} transition={{delay:index*.04}}><div className="archive-entry-icon"><Image src={`/images/${entry.adventureId}.jpg`} alt="" fill sizes="50px" className="archive-entry-art"/></div><div className="archive-entry-main"><span>{entry.title} · {entry.companion}</span><h3>{entry.trophy.title}</h3><p>{entry.summary}</p><small>{translate(state.language,'archiveDate')} · {new Date(entry.completedAt).toLocaleDateString(state.language==='ru'?'ru-RU':state.language==='uk'?'uk-UA':'en-US')}</small></div><span className="archive-check"><Check size={17}/></span></motion.article>)}</div>:<EmptyCollection icon={<BookOpen size={26}/>} title={translate(state.language,'emptyArchive')} detail={translate(state.language,'emptyArchiveHint')} onClick={goHome} action={translate(state.language,'chooseAdventure')}/>}
          <div className="collection-actions"><button className="secondary-button" onClick={goHome}><ArrowLeft size={16}/>{translate(state.language,'backToMap')}</button><button className="text-button" onClick={()=>setView('trophies')}><Trophy size={15}/>{translate(state.language,'trophyHall')}</button></div>
        </motion.section>}
      </AnimatePresence>
      <footer className="site-footer"><span>✦ WONDERPATH</span><span>{translate(state.language,'storageNote')}</span></footer>
    </div>
  </main>;
}

function ChapterMap({language,currentLevel,scenes}:{language:Language;currentLevel:Level;scenes:Partial<Record<Level,GeneratedScene>>}){
  return <section className="chapter-map-card" aria-label={translate(language,'map')}>
    <div className="chapter-map-header"><div><span className="eyebrow eyebrow-amber">{translate(language,'storyRoute')} / 04</span><h2>{translate(language,'map')}</h2></div><span className="map-progress-pill"><Sparkles size={14}/>{currentLevel}/4</span></div>
    <div className="chapter-track"><div className="track-line"><span style={{width:`${(currentLevel-1)/3*100}%`}}/></div>
      {([1,2,3,4] as Level[]).map((level,index)=>{
        const Icon=levelIcons[index];const complete=level<currentLevel;const active=level===currentLevel;
        return <div className={`chapter-stop ${active?'stop-active':''} ${complete?'stop-complete':''}`} key={level}>
          <div className="stop-orbit"><div className="stop-icon">{complete?<Check size={17}/>:<Icon size={17}/>}</div>{active&&<span className="orbit-pulse"/>}</div>
          <span className="stop-number">0{level}</span><strong>{translate(language,levelKeys[index])}</strong>
          <small>{active?translate(language,'current'):complete?translate(language,'done'):translate(language,'waiting')}</small>
          {scenes[level]&&<span className="stop-stamp">✦</span>}
        </div>;
      })}
    </div>
  </section>;
}

function SceneBook({scene,adventureId,level,language,mood,loading,speaking,onChoice,onSpeak,onFinish}:{scene:GeneratedScene;adventureId:AdventureId;level:Level;language:Language;mood:DirectorMood;loading:boolean;speaking:boolean;onChoice:(choice:StoryChoice)=>void;onSpeak:()=>void;onFinish:()=>void}){
  const chapterImage=chapterIllustrations[adventureId][level]??`/images/${adventureId}.jpg`;
  return <AnimatePresence mode="wait" initial={false}>
    <motion.article key={`${level}-${scene.level_title}`} className="scene-page" initial={{opacity:0,x:20,rotateY:2}} animate={{opacity:1,x:0,rotateY:0}} exit={{opacity:0,x:-18,rotateY:-2}} transition={{duration:.32,ease:'easeOut'}}>
      <div className="page-corner page-corner-left"/><div className="page-corner page-corner-right"/>
      <div className="scene-page-top"><span className="scene-kicker"><span className="scene-kicker-star">✦</span>{scene.is_final_level?translate(language,'finalMark'):`${translate(language,'chapter')} ${level} / 4`}</span><span className="scene-source">{scene.source==='gemini'?<><Sparkles size={12}/>{translate(language,'storySourceGemini')}</>:<><BookOpen size={12}/>{translate(language,'storySourcePreset')}</>}</span></div>
      <div className={`scene-illustration scene-mood-${mood}`} aria-hidden="true">
        <Image src={chapterImage} alt="" fill priority sizes="(max-width: 820px) 100vw, 68vw" className={`scene-illustration-image scene-art-${adventureId} scene-art-level-${level}`}/>
        <span className="scene-illustration-orbit orbit-left"/><span className="scene-illustration-orbit orbit-right"/>
        <span className="scene-illustration-spark s-one">✦</span><span className="scene-illustration-spark s-two">✧</span>
        <span className="scene-illustration-caption">{translate(language,'chapterCaption')} / {String(level).padStart(2,'0')}</span>
      </div>
      <h1 className="scene-title">{scene.level_title}</h1>
      <div className="scene-rule"><span/><i>✦</i><span/></div>
      <p className="scene-story">{scene.scene_text}</p>
      {scene.new_item&&<motion.div className="found-item-banner" initial={{opacity:0,y:14,scale:.9}} animate={{opacity:1,y:0,scale:1}} transition={{type:'spring',stiffness:220,damping:17}}><ItemArtwork item={scene.new_item} className="found-item-emoji"/><div><small>{translate(language,'foundItem')}</small><strong>{scene.new_item.name}</strong><span>{translate(language,'useItem')}</span></div><Sparkles className="found-spark" size={18}/></motion.div>}
      <div className="scene-reader-row"><span className="mood-reading"><span><MoodGlyph mood={mood} size={14}/></span>{moodMeta[language][mood].label}</span><button className={`read-button ${speaking?'reading-active':''}`} onClick={onSpeak}>{speaking?<Pause size={15}/>:<Volume2 size={15}/>}<span>{speaking?translate(language,'stopReading'):translate(language,'readAloud')}</span></button>{loading&&<span className="ai-writing"><span className="writing-dot"/>{translate(language,'generating')}</span>}</div>
      {!scene.is_final_level&&<>
        <div className="scene-choice-heading"><div><span className="eyebrow eyebrow-amber">{translate(language,'yourTurn')} / {String(level).padStart(2,'0')}</span><h2>{translate(language,'chooseAction')}</h2></div></div>
        <div className="choice-list">
          {scene.choices.map((choice,index)=>{
            const choiceArt=choiceIllustrations[level][choice.id];
            return <motion.button key={choice.id} className="choice-button" onClick={()=>onChoice(choice)} whileHover={{x:3}} whileTap={{scale:.99}}>
              <span className="choice-art-frame"><Image src={choiceArt} alt="" fill sizes="72px" unoptimized={choiceArt.endsWith('.svg')} className="choice-action-art"/></span>
              <span className="choice-text"><strong>{choice.text}</strong><small>{choice.style_tag}</small></span><span className="choice-index">0{index+1}</span><ChevronRight size={17} className="choice-chevron"/>
            </motion.button>;
          })}
        </div>
        <button className="turn-page-button" onClick={()=>{const preferred=scene.choices.find(choice=>choice.id==='cleverness')??scene.choices[0];onChoice(preferred);}}><span>{translate(language,'nextChapter')}</span><ArrowRight size={17}/></button>
      </>}
      {scene.is_final_level&&<div className="ending-trophy-preview"><div className="ending-trophy-emoji"><Trophy size={23}/></div><div><span>{translate(language,'trophy')}</span><strong>{scene.ending_trophy?.title||'✦'}</strong>{scene.ending_trophy?.description&&<small>{scene.ending_trophy.description}</small>}</div><button className="finish-button" onClick={onFinish}><Trophy size={16}/>{translate(language,'finishSeason')}<ArrowRight size={15}/></button></div>}
      <div className="book-page-number"><span>✦</span> {String(level).padStart(2,'0')} <span>✦</span></div>
    </motion.article>
  </AnimatePresence>;
}

function DirectorPanel({language,mood,musicOn,onMood,onMusic}:{language:Language;mood:DirectorMood;musicOn:boolean;onMood:(mood:DirectorMood)=>void;onMusic:()=>void}){
  return <section className="side-card director-card">
    <div className="side-card-heading"><span className="side-heading-icon"><WandSparkles size={17}/></span><div><h2>{translate(language,'director')}</h2><p>{translate(language,'directorHint')}</p></div><span className="live-badge"><i/>{translate(language,'liveBadge')}</span></div>
    <div className="mood-options">{moods.map(option=><button key={option} className={`mood-button mood-${option} ${mood===option?'mood-selected':''}`} onClick={()=>onMood(option)} aria-pressed={mood===option}><span className="mood-emoji"><MoodGlyph mood={option} size={18}/></span><span><strong>{moodMeta[language][option].label}</strong><small>{moodMeta[language][option].hint}</small></span>{mood===option&&<Check size={14} className="mood-check"/>}</button>)}</div>
    <div className="music-control"><span className="music-icon"><Music2 size={16}/></span><span className="music-copy"><strong>{translate(language,'music')}</strong><small>{musicOn?translate(language,'musicOn'):translate(language,'musicOff')}</small></span><button className={`toggle-switch ${musicOn?'toggle-on':''}`} onClick={onMusic} aria-label={musicOn?translate(language,'musicOff'):translate(language,'musicOn')} aria-pressed={musicOn}><i/></button></div>
    <div className="mood-wave" aria-hidden="true"><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/></div>
  </section>;
}

function Backpack({language,inventory}:{language:Language;inventory:StoryItem[]}){
  const slots=[0,1,2];
  return <section className="side-card backpack-card">
    <div className="side-card-heading backpack-heading"><span className="backpack-icon"><BackpackIcon size={19}/></span><div><h2>{translate(language,'backpack')}</h2><p>{translate(language,'backpackHint')}</p></div><span className="bag-count">{inventory.length}/3</span></div>
    <div className="backpack-slots"><AnimatePresence initial={false}>{slots.map(slot=>{
      const item=inventory[slot];
      return item?<motion.div layout key={item.id} className="backpack-slot backpack-filled" initial={{opacity:0,scale:.65,y:-18,rotate:5}} animate={{opacity:1,scale:1,y:0,rotate:0}} exit={{opacity:0,scale:.75}} transition={{type:'spring',stiffness:260,damping:18}}><ItemArtwork item={item} className="slot-item-emoji"/><span className="slot-item-name">{item.name}</span><span className="slot-item-spark">✦</span></motion.div>:<motion.div layout key={`empty-${slot}`} className="backpack-slot backpack-empty"><span className="empty-slot-star">✧</span><small>{translate(language,'emptySlot')}</small></motion.div>;
    })}</AnimatePresence></div>
    <div className="bag-stitch-line"/><p className="bag-footnote"><Sparkles size={13}/>{inventory.length?translate(language,'useItem'):translate(language,'emptySlot')}</p>
  </section>;
}

function CollectionHeader({language,eyebrow,title,subtitle,icon}:{language:Language;eyebrow:string;title:string;subtitle:string;icon:React.ReactNode}){
  return <div className="collection-header"><div className="collection-icon">{icon}</div><div><span className="eyebrow eyebrow-amber">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div><span className="collection-star">✦</span></div>;
}
function EmptyCollection({icon,title,detail,onClick,action}:{icon:React.ReactNode;title:string;detail:string;onClick:()=>void;action:string}){
  return <div className="empty-collection"><div className="empty-collection-icon">{icon}</div><h2>{title}</h2><p>{detail}</p><button className="card-action empty-action" onClick={onClick}>{action}<ArrowRight size={16}/></button></div>;
}
