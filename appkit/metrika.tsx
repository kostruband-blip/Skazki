import Script from 'next/script';

// Счётчик берётся из site.json (рендер на сервере — код Метрики в сырой HTML).
// METRIKA_ID — только для теста сборки, боевой id записывает деплой-воркфлоу в site.json.
export function Metrika({ id }: { id: string }) {
  if (!/^\d+$/.test(id)) return null;
  const snippet =
    `(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};` +
    `m[i].l=1*new Date();k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,` +
    `a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js','ym');` +
    `ym(${id},'init',{clickmap:false,trackLinks:false,accurateTrackBounce:true,webvisor:false});`;
  return (
    <>
      <Script id="metrika" strategy="afterInteractive">{snippet}</Script>
      <noscript>
        <div>
          <img src={`https://mc.yandex.ru/watch/${id}`} style={{ position: 'absolute', left: '-9999px' }} alt="" />
        </div>
      </noscript>
    </>
  );
}
