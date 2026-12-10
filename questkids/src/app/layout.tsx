import type {Metadata} from 'next';
import Script from 'next/script';
import siteConfig from '../../site.json';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import './globals.css';
import {QuestProvider} from '@/context/QuestContext';

export const metadata:Metadata={
  title:'Little Quest Hero — Daily Adventures for Kids',
  description:'Friendly daily missions and habit-building adventures for kids and families.',
};

export default function Layout({children}:{children:React.ReactNode}){
  const metrikaId=typeof siteConfig.metrika_id==='string'&&/^\d{1,15}$/.test(siteConfig.metrika_id)
    ? siteConfig.metrika_id
    : '';
  return <html lang="ru"><body><QuestProvider>{children}</QuestProvider>{metrikaId&&<>
    <Script id="yandex-metrika" strategy="afterInteractive">{`(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js','ym');window.ym(${metrikaId},'init',{clickmap:false,trackLinks:false,accurateTrackBounce:true,webvisor:false});`}</Script>
    <noscript><div><img src={`https://mc.yandex.ru/watch/${metrikaId}`} style={{position:'absolute',left:'-9999px'}} alt=""/></div></noscript>
  </>}</body></html>
}
