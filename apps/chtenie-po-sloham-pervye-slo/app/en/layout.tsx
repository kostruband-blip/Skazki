import type { Metadata } from 'next';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@appkit/styles/appkit.css';
import { Metrika } from '@appkit/metrika';
import site from '../../site.json';
import app from '../../app.json';

const url = site.site_url || 'https://' + site.vercel_names[0] + '.vercel.app';

export const metadata: Metadata = {
  title: app.title.en,
  description: app.tagline.en,
  alternates: { canonical: url + '/en', languages: { ru: url + '/', uk: url + '/uk', en: url + '/en', 'x-default': url + '/' } }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const id = process.env.METRIKA_ID || site.metrika_id;
  return (
    <html lang="en">
      <body>
        <Metrika id={id} />
        {children}
      </body>
    </html>
  );
}
