// Desenho da rota e arquivo GPX, sem biblioteca. As ruas são opcionais e vêm do OpenStreetMap.
const TILE = 256;
const MAX_ZOOM = 17; // mais perto que isso o mapa só fica borrado
const TILES = 'https://tile.openstreetmap.org';

/** Posição no mapa-múndi em projeção Mercator, de 0 a 1 em cada eixo. */
function world(lat, lon) {
  const s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

/**
 * Encaixa a rota em `w` por `h` pixels. Devolve os trechos em pixels da tela
 * e os quadros do mapa que cobrem só essa área.
 */
export function layout(points, w, h, pad = 28) {
  const at = points.map(([, lat, lon]) => world(lat, lon));
  const xs = at.map((p) => p[0]);
  const ys = at.map((p) => p[1]);
  const min = (v) => v.reduce((a, b) => Math.min(a, b));
  const max = (v) => v.reduce((a, b) => Math.max(a, b));
  const [x0, x1, y0, y1] = [min(xs), max(xs), min(ys), max(ys)];
  const size = Math.min((w - 2 * pad) / (x1 - x0 || 1e-12), (h - 2 * pad) / (y1 - y0 || 1e-12), TILE * 2 ** MAX_ZOOM);
  const left = (x0 + x1) / 2 * size - w / 2;
  const top = (y0 + y1) / 2 * size - h / 2;
  const segments = [];
  points.forEach((p, i) => {
    if (i === 0 || p[3] !== points[i - 1][3]) segments.push([]);
    segments.at(-1).push([at[i][0] * size - left, at[i][1] * size - top]);
  });
  const z = Math.max(0, Math.ceil(Math.log2(size / TILE)));
  const side = size / 2 ** z;
  const tiles = [];
  for (let y = Math.max(0, Math.floor(top / side)); y * side < top + h && y < 2 ** z; y++) {
    for (let x = Math.floor(left / side); x * side < left + w; x++) {
      tiles.push({ url: `${TILES}/${z}/${((x % 2 ** z) + 2 ** z) % 2 ** z}/${y}.png`, x: x * side - left, y: y * side - top });
    }
  }
  return { segments, tiles, side };
}

const svg = (tag, attrs) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

/** Monta o desenho da rota. Com `streets`, busca as ruas; `onFail` avisa se elas não vierem. */
export function drawRoute(points, w, h, streets, onFail) {
  const { segments, tiles, side } = layout(points, w, h);
  const box = document.createElement('div');
  box.className = 'map';
  box.style.height = `${h}px`;
  if (streets) {
    for (const t of tiles) {
      const img = new Image();
      img.alt = '';
      Object.assign(img.style, { left: `${t.x}px`, top: `${t.y}px`, width: `${side + 0.5}px`, height: `${side + 0.5}px` });
      img.onerror = () => { img.remove(); onFail(); };
      img.src = t.url;
      box.append(img);
    }
  }
  const pic = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Desenho da rota' });
  const lines = segments.map((s) => s.map((p) => p.map((v) => v.toFixed(1)).join()).join(' '));
  for (const className of ['edge', 'route']) for (const line of lines) pic.append(svg('polyline', { class: className, points: line }));
  const [sx, sy] = segments[0][0];
  const [ex, ey] = segments.at(-1).at(-1);
  pic.append(svg('circle', { class: 'from', cx: sx, cy: sy, r: 7 }), svg('circle', { class: 'to', cx: ex, cy: ey, r: 7 }));
  box.append(pic);
  if (streets) {
    const credit = Object.assign(document.createElement('a'), { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener', textContent: '© OpenStreetMap' });
    box.append(credit);
  }
  return box;
}

const xml = (t) => t.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** Arquivo GPX 1.1 de uma corrida. `from`: hora do ponto zero, em segundos. */
export function gpx(name, from, points) {
  const parts = [];
  points.forEach(([t, lat, lon, seg], i) => {
    if (i === 0 || seg !== points[i - 1][3]) parts.push([]);
    parts.at(-1).push(`<trkpt lat="${lat}" lon="${lon}"><time>${new Date(Math.round(from + t) * 1000).toISOString().replace('.000', '')}</time></trkpt>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Running 67" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${xml(name)}</name><type>running</type>
${parts.map((p) => `<trkseg>\n${p.join('\n')}\n</trkseg>`).join('\n')}
</trk>
</gpx>
`;
}
