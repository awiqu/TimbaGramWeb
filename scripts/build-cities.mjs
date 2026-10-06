#!/usr/bin/env node
/**
 * Builds server/seed/cities.json — the cities the weather bot can search offline (Russian ones first and fullest).
 * The source is GeoNames (https://www.geonames.org, CC BY 4.0). Download its files once:
 *
 *   mkdir geo && cd geo
 *   B=https://download.geonames.org/export/dump
 *   curl -O $B/cities1000.zip -O $B/admin1CodesASCII.txt -O $B/countryInfo.txt -O $B/alternateNamesV2.zip
 *   unzip cities1000.zip
 *   unzip -p alternateNamesV2.zip alternateNamesV2.txt | awk -F'\t' '$3=="ru"' > ru_alt.txt
 *
 * then:  node scripts/build-cities.mjs ./geo
 *
 * Russia: every populated place of 1000+ people. The neighbours (CIS, Baltics, Caucasus): from 30 000 and every
 * regional centre. The rest of the world: from 300 000 and every capital. A city that has no Russian name is
 * left out (people search in Russian); the bot also searches the Open-Meteo geocoder when this list has no answer.
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/build-cities.mjs <folder with the GeoNames files>');
  process.exit(1);
}
const lines = (name) => fs.readFileSync(path.join(dir, name), 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));

// the Russian names: the preferred one, else the first plain one
const ruNames = new Map();
// historic names last, then slang, then the ones nobody marked as the usual name
const rank = (r) => (r[7] === '1' ? 100 : 0) + (r[6] === '1' ? 50 : 0) + (r[4] === '1' ? 0 : 20) + (r[5] === '1' ? 1 : 0);
for (const r of lines('ru_alt.txt')) {
  const id = r[1];
  const best = ruNames.get(id);
  if (!best || rank(r) < best.rank) ruNames.set(id, { name: r[3], rank: rank(r) });
}
const ru = (id) => ruNames.get(String(id))?.name ?? null;

const countries = new Map();
for (const r of lines('countryInfo.txt').filter((r) => !r[0].startsWith('#'))) countries.set(r[0], { id: r[16], name: r[4] });
const admin1 = new Map();
for (const r of lines('admin1CodesASCII.txt')) admin1.set(r[0], r[3]);

const NEAR = new Set(['BY', 'KZ', 'UA', 'UZ', 'KG', 'TJ', 'TM', 'AM', 'AZ', 'GE', 'MD', 'LV', 'LT', 'EE', 'MN']);
// historical, abandoned, destroyed places and the districts inside a city (Бруклин, Калининский район)
const DEAD = new Set(['PPLH', 'PPLW', 'PPLQ', 'PPLCH', 'STLMT', 'PPLX']);

const tzs = [];
const regions = [''];
const countryNames = {};
const regionIndex = new Map([['', 0]]);
const cities = [];
for (const r of lines('cities1000.txt')) {
  const [id, name, ascii, , lat, lon, cls, code, cc, , a1, , , , pop, , , tz] = r;
  if (cls !== 'P' || DEAD.has(code)) continue;
  const population = Number(pop) || 0;
  const capital = code === 'PPLC';
  const centre = code === 'PPLA';
  const keep = cc === 'RU' ? true : NEAR.has(cc) ? population >= 30000 || capital || centre : population >= 300000 || capital;
  if (!keep) continue;
  const rname = ru(id);
  if (!rname) continue;
  if (!countryNames[cc]) countryNames[cc] = ru(countries.get(cc)?.id) ?? countries.get(cc)?.name ?? cc;
  // GeoNames capitalises every word of «Архангельская Область»; a name that has no Russian form is left out
  let regionRu = ru(admin1.get(`${cc}.${a1}`)) ?? '';
  if (/[A-Za-z]/.test(regionRu)) regionRu = '';
  regionRu = regionRu.replace(/ (Область|Край|Округ|Район|Республика)(?![а-яё])/g, (m) => m.toLowerCase());
  if (!regionIndex.has(regionRu)) regionIndex.set(regionRu, regions.push(regionRu) - 1);
  if (!tzs.includes(tz)) tzs.push(tz);
  cities.push([Number(id), rname, ascii === rname ? '' : ascii, regionIndex.get(regionRu), cc, Number(Number(lat).toFixed(4)), Number(Number(lon).toFixed(4)), tzs.indexOf(tz), population]);
}
cities.sort((a, b) => b[8] - a[8] || a[0] - b[0]);
// one place that GeoNames knows twice (a town and its municipality) is one place for people
const seen = new Map();
for (let i = 0; i < cities.length; i++) {
  const c = cities[i];
  const key = `${c[1]}|${c[3]}|${c[4]}`;
  const twin = (seen.get(key) ?? []).find((o) => Math.abs(o[5] - c[5]) < 0.3 && Math.abs(o[6] - c[6]) < 0.3);
  if (twin) cities.splice(i--, 1);
  else seen.set(key, [...(seen.get(key) ?? []), c]);
}

const out = path.join(import.meta.dirname, '..', 'server', 'seed', 'cities.json');
fs.writeFileSync(out, JSON.stringify({ source: 'GeoNames, CC BY 4.0', countries: countryNames, regions, timezones: tzs, cities }));
const byCc = {};
for (const c of cities) byCc[c[4]] = (byCc[c[4]] ?? 0) + 1;
console.log(`${cities.length} cities, ${Object.keys(byCc).length} countries, RU ${byCc.RU}, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
