// Счётчик создаётся workflow и сохраняется в site.json; до этого момента ничего не загружаем.
fetch('/site.json').then(response => response.ok ? response.json() : null).then(config => {
  const id = String(config?.metrika_id || '');
  if (!/^\d+$/.test(id)) return;
  (function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();for(var j=0;j<e.scripts.length;j++){if(e.scripts[j].src===r)return}k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js','ym');
  window.ym(Number(id), 'init', {clickmap:true, trackLinks:true, accurateTrackBounce:true});
}).catch(() => {});
