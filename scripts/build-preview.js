// Builds dist/preview.html: the real front end + an in-browser mock API (scripts/demo.js),
// as one self-contained file for previewing the design without deploying.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const r = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const js = s => s.replace(/<\/script/gi, '<\\/script');
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/preview.html', import.meta.url), `<title>Darkroom</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;900&family=Hanken+Grotesk:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>${r('public/assets/styles.css')}</style>
<div id="app"></div>
<script>${js(r('scripts/demo.js'))}</script>
<script>${js(r('public/assets/app.js'))}</script>
`);
console.log('wrote dist/preview.html');
