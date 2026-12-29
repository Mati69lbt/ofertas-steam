// Trae las ofertas de Steam (precios de Argentina) de entre US$1 y US$2 y genera data.json
import { writeFile } from 'node:fs/promises';

const MIN = 100, MAX = 200; // en centavos: de US$1,00 a US$1,99
const UA = { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'es-ES' };
const pausa = ms => new Promise(r => setTimeout(r, ms));

async function json(url) {
  for (let intento = 1; intento <= 6; intento++) {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
    if (r.ok) return r.json();
    console.log(`Steam respondió ${r.status}, reintento ${intento}`);
    await pausa(intento * 15000);
  }
  throw new Error('Steam no respondió. Probá de nuevo en un rato.');
}

const limpiar = s => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function leerFilas(html) {
  return html.split(/(?=<a\s[^>]*search_result_row)/).filter(f => f.includes('search_result_row')).map(f => {
    const uno = re => f.match(re)?.[1];
    const resena = limpiar(uno(/search_review_summary[^>]*data-tooltip-html="([^"]*)"/) ?? '');
    const precio = uno(/data-price-final="(\d+)"/);
    return {
      url: uno(/href="([^"?]+)/),
      nombre: limpiar(uno(/<span class="title">([^<]*)<\/span>/) ?? ''),
      imagen: uno(/<img\s+src="([^"]+)"/),
      precio: precio === undefined ? null : +precio,
      descuento: +(uno(/data-discount="(\d+)"/) ?? uno(/discount_pct">-(\d+)%/) ?? 0),
      positivas: +(resena.match(/(\d+)\s?%/)?.[1] ?? NaN) || null,
      resena: resena.split('<br>')[0],
      tags: JSON.parse(uno(/data-ds-tagids="(\[[\d,]*\])"/) ?? '[]'),
    };
  });
}

async function main() {
  const nombres = Object.fromEntries(
    (await json('https://store.steampowered.com/tagdata/populartags/spanish')).map(t => [t.tagid, t.name]));
  const juegos = new Map();
  for (let start = 0; start < 60000; start += 100) {
    const q = new URLSearchParams({ category1: 998, specials: 1, maxprice: 5, sort_by: 'Price_ASC', supportedlang: 'spanish,latam',
      cc: 'ar', l: 'spanish', start, count: 100, infinite: 1 });
    const d = await json('https://store.steampowered.com/search/results/?' + q);
    const filas = leerFilas(d.results_html ?? '');
    for (const j of filas) {
      if (j.precio !== null && j.precio >= MIN && j.precio < MAX && j.descuento > 0 && j.url && j.nombre) {
        juegos.set(j.url, { ...j, tags: j.tags.map(t => nombres[t]).filter(Boolean) });
      }
    }
    console.log(`${start + filas.length} de ${d.total_count} revisados, ${juegos.size} sirven`);
    // vienen ordenados por precio: si toda la página ya es de US$2 o más, terminamos
    if (!filas.length || filas.every(j => j.precio >= MAX)) break;
    await pausa(1500);
  }
  if (!juegos.size) throw new Error('No se encontró ningún juego: puede que Steam haya cambiado la página.');
  await writeFile('data.json', JSON.stringify({ fecha: new Date().toISOString(), juegos: [...juegos.values()] }));
}

if (import.meta.main ?? process.argv[1]?.endsWith('buscar.mjs')) await main();
