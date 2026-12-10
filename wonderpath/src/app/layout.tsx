import type {Metadata,Viewport} from 'next';
import Script from 'next/script';
import siteConfig from '../../site.json';
import '@fontsource/lora/600.css';
import '@fontsource/lora/700.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/500.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import './globals.css';

export const metadata:Metadata={
  title:'Тропа Чудес — WonderPath',
  description:'Интерактивная книга-приключение: четыре главы, волшебный рюкзак и пульт режиссёра для детей.',
};
export const viewport:Viewport={themeColor:'#faf7f2',width:'device-width',initialScale:1,viewportFit:'cover'};

export default function RootLayout({children}:{children:React.ReactNode}){
  const metrikaId=typeof siteConfig.metrika_id==='string'&&/^\d{1,15}$/.test(siteConfig.metrika_id)
    ? siteConfig.metrika_id
    : '';
  return <html lang="ru"><body>{children}{metrikaId&&<>
    <Script id="yandex-metrika" strategy="afterInteractive">{`(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js','ym');window.ym(${metrikaId},'init',{clickmap:false,trackLinks:false,accurateTrackBounce:true,webvisor:false});`}</Script>
    <noscript><div><img src={`https://mc.yandex.ru/watch/${metrikaId}`} style={{position:'absolute',left:'-9999px'}} alt=""/></div></noscript>
  </>}</body></html>;
}
