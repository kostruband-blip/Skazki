import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'Сонный Шёпот — сказки для тихих вечеров',description:'Персональные аудиосказки для спокойного вечернего ритуала.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ru"><body>{children}</body></html>}
