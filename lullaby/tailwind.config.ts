import type { Config } from 'tailwindcss';
export default { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: { colors: { night:'#0B1021', indigoNight:'#151C38', moon:'#F5C97C', lavender:'#A6ACF0', cream:'#F3F1EB' }, fontFamily: { sans: ['var(--font-body)', 'sans-serif'], serif: ['var(--font-display)', 'Georgia', 'serif'] } } }, plugins: [] } satisfies Config;
