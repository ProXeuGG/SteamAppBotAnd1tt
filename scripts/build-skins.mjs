

import { writeFileSync } from "node:fs";

const SKINPORT = "https://api.skinport.com/v1/items?app_id=730&currency=USD";
const API = "https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/";
const OUT = process.env.OUT || "skins.json";

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { "User-Agent": "skin-feed-builder", ...headers } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

// Детерминированный «случайный» порядок: один и тот же в течение суток
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 1. Цены Skinport (Skinport требует заголовок Accept-Encoding: br)
const prices = await getJson(SKINPORT, { "Accept-Encoding": "br, gzip, deflate" });
console.log("Предметов в ответе Skinport:", prices.length);

// 2. Картинки: название предмета -> адрес картинки (берём как есть)
const images = new Map();
for (const file of ["skins_not_grouped.json", "crates.json"]) {
  const list = await getJson(API + file);
  let withName = 0, withImage = 0;
  for (const e of list) {
    const name = e.market_hash_name || e.name;
    const img = e.image;
    if (name) withName++;
    if (name && typeof img === "string" && img.startsWith("https://")) {
      images.set(name, img);
      withImage++;
    }
  }
  console.log(`Из ${file}: записей ${list.length}, с названием ${withName}, с картинкой ${withImage}`);
  if (list.length) console.log("  пример записи:", JSON.stringify(list[0]).slice(0, 300));
}

// 3. Склеиваем
const rows = [];
for (const it of prices) {
  const name = it.market_hash_name;
  const price = it.min_price;
  if (!name || typeof price !== "number" || price < 0.05) continue;
  if (/StatTrak|Souvenir/.test(name)) continue;
  const img = images.get(name);
  if (!img) continue;
  rows.push({ name, cents: Math.round(price * 100), img, q: Number(it.quantity) || 0 });
}
console.log("Предметов с ценой и картинкой:", rows.length);

// 4. Выбираем набор с разным диапазоном цен: ходовые, дорогие и средние
const day = Math.floor(Date.now() / 86400000);
const rand = rng(day);
const liquid = rows.filter((r) => r.q >= 10).sort((a, b) => b.q - a.q).slice(0, 600);
const pricey = rows.filter((r) => r.cents >= 4000 && r.q >= 1).sort((a, b) => b.cents - a.cents).slice(0, 250);
const mid = shuffle(rows.filter((r) => r.cents >= 300 && r.cents < 4000 && r.q >= 3), rand).slice(0, 250);

const chosen = new Map();
for (const r of [...liquid, ...pricey, ...mid]) chosen.set(r.name, r);
const items = [...chosen.values()].map((r) => [r.name, r.cents, r.img]);

if (items.length < 100) {
  console.error("Слишком мало предметов в итоге:", items.length);
  process.exit(1);
}

writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), source: "Skinport", items }));
console.log(`Готово: ${items.length} предметов записано в ${OUT}`);
