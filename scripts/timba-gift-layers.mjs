import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Each palette runs from the illuminated center to the edge of the card.
const palettes = {
  crest: [['#8987cb', '#46477e'], ['#83cbbd', '#3f827c'], ['#bea9d7', '#79659f'], ['#d492a7', '#8e475d']],
  cup: [['#bd8b98', '#79546b'], ['#a1bfd4', '#5b83a8'], ['#e1a38a', '#ac655d'], ['#878ccf', '#4f569b']],
  coin: [['#8bba99', '#477f6f'], ['#8dc9ce', '#508d9e'], ['#dfabbb', '#a36b87'], ['#a99cce', '#615787']],
  cap: [['#c3cd8e', '#82965a'], ['#aeceda', '#6d96b7'], ['#ebb494', '#bc7b65'], ['#abc59b', '#6d946d']],
  crystal: [['#e0afc2', '#a56e90'], ['#e8b19a', '#ad705f'], ['#c5bbdc', '#8278a8'], ['#9cc4a3', '#558a77']],
  medal: [['#94aed0', '#4b628f'], ['#b8b9c8', '#747b93'], ['#d598a8', '#904f69'], ['#a7c5ac', '#5b8b84']],
};

// Monochrome 48×48 stamps in the same order as the draft traits.
const stamps = {
  crest: [
    '<path d="M12 8H36Q43 8 43 15V31Q43 38 36 38H20L10 45V38Q5 37 5 31V15Q5 8 12 8Z"/><path d="M15 17H33M24 17V30" stroke-width="3.5"/>',
    '<path d="M24 42V22M24 32C11 33 6 24 6 15C15 15 23 20 24 32ZM24 25C24 14 30 7 41 6C41 17 35 24 24 25Z"/>',
    '<path d="M24 4 44 17 37 36 24 44 11 36 4 17ZM4 17H44M11 36 17 17 24 4 31 17 37 36M17 17 24 44 31 17"/>',
    '<path d="M25 6 28 19 41 23 28 27 24 40 21 27 8 23 21 19ZM37 5V15M32 10H42M12 34V42M8 38H16"/>',
  ],
  cup: [
    '<path d="M24 43C8 38 5 25 9 11M24 43C40 38 43 25 39 11M8 16 4 8M8 21 15 13M9 27 4 23M11 31 18 25M15 37 8 36M40 16 44 8M40 21 33 13M39 27 44 23M37 31 30 25M33 37 40 36"/>',
    '<path d="M7 30 24 14 41 30M7 40 24 24 41 40" stroke-width="4"/>',
    '<path d="M9 8Q24 13 39 8V24Q39 35 24 43Q9 35 9 24ZM24 16 26 22 33 22 28 26 30 33 24 29 18 33 20 26 15 22 22 22Z"/>',
    '<path d="M5 41H43M6 41V27H17V41M17 41V16H31V41M31 41V31H42V41M24 4V9M13 6 17 11M35 6 31 11"/>',
  ],
  coin: [
    '<circle cx="24" cy="24" r="18"/><circle cx="24" cy="24" r="12"/><path d="M19 20H29M24 20V29"/>',
    '<path d="M24 4V11M24 37V44M4 24H11M37 24H44M10 10 15 15M33 33 38 38M38 10 33 15M15 33 10 38"/><path d="M24 17 31 24 24 31 17 24Z"/>',
    '<path d="M21 15 26 10A8 8 0 0 1 38 22L31 29A8 8 0 0 1 20 29M27 33 22 38A8 8 0 0 1 10 26L17 19A8 8 0 0 1 28 19M18 30 30 18"/>',
    '<path d="M12 13H34L43 29 36 36H6L5 29ZM5 29H43M34 13 29 29 31 36M16 19H27"/>',
  ],
  cap: [
    '<path d="M6 34Q24 7 42 34" stroke-dasharray="3.2 5.4" stroke-width="3.5"/><path d="M12 36Q24 19 36 36" stroke-dasharray="2.5 4.5"/>',
    '<rect x="6" y="10" width="36" height="27" rx="6"/><path d="M14 30 21 21 27 28 34 17M17 37V42M31 37V42"/>',
    '<path d="M5 21 14 12 24 21 34 12 43 21M5 34 14 25 24 34 34 25 43 34"/>',
    '<path d="M6 36 42 13M13 32 14 20M20 28 20 15M28 22 30 10M16 30 28 35M23 26 34 30M31 21 41 24"/>',
  ],
  crystal: [
    '<path d="M24 4V44M7 14 41 34M7 34 41 14M18 7 24 13 30 7M18 41 24 35 30 41M7 22 15 19 13 11M35 37 33 29 41 26M7 26 15 29 13 37M35 11 33 19 41 22"/>',
    '<path d="M24 5 37 14 32 34 21 44 14 27ZM24 5 24 30 21 44M14 27 24 30 32 34M37 14 24 30"/>',
    '<circle cx="24" cy="24" r="15"/><path d="M24 4V13M24 35V44M4 24H13M35 24H44M18 24H30M24 18V30"/>',
    '<path d="M4 38 19 10 27 23 34 16 44 38ZM13 21 18 24 23 17M27 23 35 37"/>',
  ],
  medal: [
    '<path d="M24 5 29 17 42 18 32 27 35 40 24 33 13 40 16 27 6 18 19 17ZM6 6 10 10M42 6 38 10"/>',
    '<path d="M8 6H17L36 36 30 35 26 42ZM31 6H40L26 29M19 23 11 36 17 35 21 42 25 35"/>',
    '<path d="M11 42C22 35 27 24 30 11M17 37C8 38 6 32 7 26 13 26 17 29 19 33M23 29C16 21 17 15 21 10 26 15 27 20 26 24M28 22C37 24 41 18 42 12 35 11 31 15 28 22M30 13C28 8 32 5 37 5 37 10 35 13 30 13Z"/>',
    '<path d="M24 7 30 12 38 12 39 20 44 26 38 32 36 40 28 39 21 43 16 37 8 35 9 27 4 20 11 15 14 8 22 10Z"/><circle cx="24" cy="25" r="8"/>',
  ],
};

const size = 512;
const svg = content => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${content}</svg>`);

function background([light, edge]) {
  return svg(`<defs><radialGradient id="light" cx="50%" cy="40%" r="74%">
    <stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${edge}"/>
  </radialGradient></defs><rect width="512" height="512" fill="url(#light)"/>`);
}

function pattern(stamp, variant) {
  const impressions = [];
  for (let row = 0; row < 6; row++) {
    for (let column = 0; column < 7; column++) {
      const x = (column - 1) * 95 + 66 + (row % 2) * 47.5;
      const y = row * 94 + 18;
      const radius = Math.hypot((x - 256) / 310, (y - 233) / 280);
      const scale = Math.max(.57, .89 - radius * .31);
      const opacity = radius > 1 ? .10 : .21 - radius * .055;
      const angle = (variant % 2 ? -1 : 1) * ((row + column) % 2 ? 12 : -8);
      impressions.push(`<use href="#stamp" opacity="${opacity.toFixed(2)}" transform="translate(${x} ${y}) rotate(${angle}) scale(${scale.toFixed(2)}) translate(-24 -24)"/>`);
    }
  }
  return svg(`<defs><g id="stamp" color="#1c2338" fill="none" stroke="currentColor" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round">${stamp}</g></defs>${impressions.join('')}`);
}

const target = fileURLToPath(new URL('../client/public/gifts/', import.meta.url));
for (const [release, colors] of Object.entries(palettes)) {
  await Promise.all(colors.flatMap((palette, index) => [
    sharp(background(palette)).webp({ quality: 91 }).toFile(`${target}timba-${release}-background-${index + 1}.webp`),
    sharp(pattern(stamps[release][index], index)).webp({ lossless: true }).toFile(`${target}timba-${release}-pattern-${index + 1}.webp`),
  ]));
}
