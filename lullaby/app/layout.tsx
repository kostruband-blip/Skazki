import type { Metadata } from 'next';
import Script from 'next/script';
import './globals.css';
export const metadata:Metadata={title:'Сонный Шёпот — сказки для тихих вечеров',description:'Персональные аудиосказки для спокойного вечернего ритуала.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ru"><body>{children}<Script id="metrika" strategy="afterInteractive">{`(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js','ym');ym(114970007,'init',{clickmap:false,trackLinks:false,accurateTrackBounce:true,webvisor:false});`}</Script><noscript><div><img src="https://mc.yandex.ru/watch/114970007" style={{position:'absolute',left:'-9999px'}} alt=""/></div></noscript></body></html>}
