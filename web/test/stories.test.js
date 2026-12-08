const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dir = path.join(__dirname, '..');
function makeApp() {
  const elements = {};
  function element(id) {
    return elements[id] ||= id === 'child' ? {value: 'маша'} : id === 'reader' ? {open: false, addEventListener(){}, showModal(){this.open=true}, close(){this.open=false}} : {addEventListener(){}, querySelectorAll(){return []}, replaceChildren(){this.children=[]}, appendChild(el){this.children.push(el)}, classList:{toggle(){}}, value:'', textContent:''};
  }
  const context = {document:{getElementById:element, createElement:()=>({})}, currentLanguage:'ru', localStorage:{setItem(){}}, applyLanguage(){}};
  vm.createContext(context);
  for (const file of ['stories.js','translations.js','long-stories.js','text-utils.js','app.js']) vm.runInContext(fs.readFileSync(path.join(dir,file),'utf8'),context);
  return {context,elements};
}
test('all stories render in all languages and lengths with names and illustrations', () => {
  const {context,elements}=makeApp();
  for(const language of ['ru','uk','en']) for(const length of ['short','medium','long']) for(let i=0;i<20;i++) {
    vm.runInContext(`currentLanguage=${JSON.stringify(language)}; selections.length=${JSON.stringify(length)}; openLocal(STORIES[${i}])`,context);
    const story = elements['story-body'].children.map(p=>p.textContent).join('\n');
    assert.match(story,/Маша/);
    assert.doesNotMatch(story,/[{](child|hero)[}]/);
    assert.equal(elements['story-image'].src,`images/${String(i+1).padStart(2,'0')}.jpg`);
    if(language === 'ru') {
      assert.doesNotMatch(story, /(?:перед|передо|к|у|с) Маша(?!\p{L})/iu);
      assert.doesNotMatch(story, /Маша (?:испугался|увидел|заметил|захотел|предложил|улыбнулся|рассмеялся)(?!\p{L})/iu);
    }
  }
});
test('hill story uses a grammatical construction for Misha', () => {
  const {context,elements}=makeApp();vm.runInContext("$('child').value='миша'",context);
  vm.runInContext('openLocal(STORIES[11])',context);
  const story=elements['story-body'].children.map(p=>p.textContent).join('\n');
  assert.match(story,/друзьями, которых звали Миша и лисёнок/);
  assert.doesNotMatch(story,/Перед Миша/);
});
