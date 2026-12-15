import type { Metadata } from 'next';
import './globals.css';
import AnalyticsGate from '@/components/AnalyticsGate';
export const metadata:Metadata={title:'Сонный Шёпот — сказки для тихих вечеров',description:'Персональные аудиосказки для спокойного вечернего ритуала.'};
// F-08: Яндекс Метрика больше не загружается автоматически — только после
// согласия пользователя (см. components/AnalyticsGate.tsx и lib/consent.ts).
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ru"><body>{children}<AnalyticsGate/></body></html>}
