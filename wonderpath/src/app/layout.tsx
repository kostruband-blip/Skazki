import type {Metadata,Viewport} from 'next';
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
  return <html lang="ru"><body>{children}</body></html>;
}
