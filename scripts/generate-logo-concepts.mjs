import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../client/public/brand-concepts/', import.meta.url));
await mkdir(dir, { recursive: true });
// Keep the original speech-bubble silhouette and T monogram, draw everything as SVG.
const bubble = 'M14 20a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H28l-9 7v-7h1a6 6 0 0 1-6-6Z';
const monogram = 'M23 22h18v5h-6.5v14h-5V27H23Z';
const variants = [
  { id: 'north', name: '01 · Север', note: 'Основной вариант. Прежний знак, чистый синий градиент и спокойная графитовая основа.', bg: '#101c26', start: '#78c8ff', end: '#398cf5', ink: '#102a40', outline: false },
  { id: 'outline', name: '02 · Контур', note: 'Более строгий. Линейный знак в стиле новых иконок интерфейса; минимум визуального шума.', bg: '#0c1720', start: '#91d7ff', end: '#4da3ff', ink: '#82caff', outline: true },
  { id: 'ice', name: '03 · Лёд', note: 'Светлый вариант. Холодная светлая основа и насыщенный синий знак для светлой темы.', bg: '#edf5fc', start: '#55b5ff', end: '#256edb', ink: '#ffffff', outline: false },
];
for (const v of variants) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-labelledby="title"><title id="title">TimbaGram — ${v.name}</title>
<defs><linearGradient id="blue" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${v.start}"/><stop offset="1" stop-color="${v.end}"/></linearGradient></defs>
<rect width="64" height="64" rx="18" fill="${v.bg}"/>
<rect x=".5" y=".5" width="63" height="63" rx="17.5" fill="none" stroke="${v.outline ? '#30485c' : v.id === 'ice' ? '#d5e6f5' : '#29465d'}"/>
<path d="${bubble}" fill="${v.outline ? 'none' : 'url(#blue)'}" ${v.outline ? 'stroke="url(#blue)" stroke-width="2.5" stroke-linejoin="round"' : ''}/>
<path d="${monogram}" fill="${v.ink}"/>
</svg>\n`;
  v.svg = svg;
  await writeFile(`${dir}${v.id}.svg`, svg);
}
await writeFile(`${dir}index.html`, `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TimbaGram · варианты нового логотипа</title>
<style>*{box-sizing:border-box}body{margin:0;background:#09141c;color:#e3ecf5;font:16px/1.55 system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:64px 24px}header{max-width:720px;margin-bottom:42px}.eyebrow{color:#4da3ff;letter-spacing:.16em;font-size:12px;font-weight:700}h1{font-size:clamp(30px,5vw,48px);line-height:1.12;letter-spacing:-.04em;margin:16px 0}p{color:#91a8ba}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}article{border:1px solid #263a49;border-radius:24px;padding:24px;background:#101c26}figure{display:grid;place-items:center;margin:0 0 24px;background:#0c1720;border-radius:18px;min-height:250px}figure img{width:180px;height:180px}h2{font-size:22px;margin:0}article p{min-height:100px;font-size:14px}.samples{display:flex;align-items:center;gap:20px;min-height:80px;margin-bottom:18px}.samples img{flex:none}.light{padding:12px;border-radius:14px;background:#edf5fc;display:flex;align-items:center;gap:12px;color:#203448}.light img{width:36px;height:36px}a{color:#7ec3ff;display:inline-block;padding:10px 0;text-underline-offset:4px}footer{margin-top:32px;font-size:14px;color:#91a8ba}@media(max-width:800px){.grid{grid-template-columns:1fr}main{padding:32px 18px}article p{min-height:0}figure{min-height:220px}}</style>
<main><header><div class="eyebrow">TIMBAGRAM / NORTH COLLECTION</div><h1>Знакомый знак.<br>Новое оформление.</h1><p>Три направления на основе существующего логотипа: облако сообщения и буква T сохранены. Все варианты нарисованы кодом, без растровых изображений и генерации картинок.</p></header><section class="grid">${variants.map(v => `<article><figure><img src="data:image/svg+xml,${encodeURIComponent(v.svg)}" alt="Логотип ${v.name}"></figure><h2>${v.name}</h2><p>${v.note}</p><div class="samples" aria-label="Проверка в размерах 64, 32 и 16 пикселей"><img src="data:image/svg+xml,${encodeURIComponent(v.svg)}" width="64" height="64" alt="64 px"><img src="data:image/svg+xml,${encodeURIComponent(v.svg)}" width="32" height="32" alt="32 px"><img src="data:image/svg+xml,${encodeURIComponent(v.svg)}" width="16" height="16" alt="16 px"></div><div class="light"><img src="data:image/svg+xml,${encodeURIComponent(v.svg)}" alt=""><strong>TimbaGram</strong></div><a href="data:image/svg+xml,${encodeURIComponent(v.svg)}" download="${v.id}.svg">Скачать SVG</a></article>`).join('')}</section><footer>Рекомендация: «Север» — основной, «Лёд» — его светлая альтернатива. Текущий логотип приложения пока не заменён: сначала выберите направление.</footer></main></html>`);
console.log(`Created 3 SVG concepts and preview in ${dir}`);
