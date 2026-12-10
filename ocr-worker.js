/* 사진 속 글자를 읽는 부분. 브라우저 안에서만 돌고, 사진을 어디에도 보내지 않는다.
   1) det.onnx: 글자가 있는 자리를 찾는 신경망 (PP-OCRv4 mobile det)
   2) rec.onnx: 잘라 낸 한 줄을 글자로 바꾸는 신경망 (korean PP-OCRv5 mobile rec) */
importScripts('ai/ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('ai/', self.location.href).href;
ort.env.wasm.numThreads = 1;

let det, rec, dict, loading;

async function getFile(name, onBytes) {
  const url = new URL('ai/' + name, self.location.href).href;
  let cache = null;
  try { cache = await caches.open('notice-ai-v1'); } catch (e) { /* 저장소를 못 쓰면 그냥 받는다 */ }
  const hit = cache && await cache.match(url);
  if (hit) { const b = await hit.arrayBuffer(); onBytes(b.byteLength); return b; }
  const res = await fetch(url);
  if (!res.ok) throw new Error('AI 파일을 받지 못했어요 (' + name + ')');
  const reader = res.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); size += value.length; onBytes(value.length);
  }
  const buf = new Uint8Array(size);
  let p = 0;
  for (const x of parts) { buf.set(x, p); p += x.length; }
  if (cache) { try { await cache.put(url, new Response(buf)); } catch (e) { /* 용량 부족 */ } }
  return buf.buffer;
}

function load() {
  if (!loading) loading = (async () => {
    const total = 4745517 + 13418787;
    let got = 0;
    const add = n => { got += n; postMessage({ type: 'load', value: Math.min(1, got / total) }); };
    const [d, r, j] = await Promise.all([getFile('det.onnx', add), getFile('rec.onnx', add),
      fetch(new URL('ai/dict.json', self.location.href)).then(x => x.json())]);
    dict = ['', ...j, ' '];
    const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    det = await ort.InferenceSession.create(d, opt);
    rec = await ort.InferenceSession.create(r, opt);
    postMessage({ type: 'ready' });
  })().catch(e => { loading = null; throw e; });
  return loading;
}

function toTensor(ctx, w, h) {
  const px = ctx.getImageData(0, 0, w, h).data, n = w * h, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {           // 모델이 배운 순서(파랑, 초록, 빨강)로 넣는다
    out[i] = px[i * 4 + 2] / 127.5 - 1;
    out[n + i] = px[i * 4 + 1] / 127.5 - 1;
    out[2 * n + i] = px[i * 4] / 127.5 - 1;
  }
  return new ort.Tensor('float32', out, [1, 3, h, w]);
}

function hull(p) {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = q => { const s = []; for (const v of q) { while (s.length > 1 && c(s[s.length - 2], s[s.length - 1], v) <= 0) s.pop(); s.push(v); } s.pop(); return s; };
  return half(p).concat(half(p.slice().reverse()));
}

// 점들을 감싸는 가장 작은 기울어진 네모
function minRect(points) {
  const h = hull(points);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    let t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const cs = Math.cos(t), sn = Math.sin(t);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of h) {
      const u = x * cs + y * sn, v = -x * sn + y * cs;
      if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area) {
      const u = (x0 + x1) / 2, v = (y0 + y1) / 2;
      best = { area, cx: u * cs - v * sn, cy: u * sn + v * cs, w: x1 - x0, h: y1 - y0, a: t };
    }
  }
  // 각도를 -45~45도로 맞춘다
  while (best.a > Math.PI / 4) { best.a -= Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  while (best.a < -Math.PI / 4) { best.a += Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  return best;
}

async function detect(img, sx, sy, sw, sh) {
  const k = Math.min(1.6, 1280 / Math.max(sw, sh));
  const w = Math.max(32, Math.round(sw * k / 32) * 32), h = Math.max(32, Math.round(sh * k / 32) * 32);
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const out = await det.run({ [det.inputNames[0]]: toTensor(ctx, w, h) });
  const map = out[det.outputNames[0]].data;
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), boxes = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || map[s] < 0.3) continue;
    let n = 0, count = 0, sum = 0;
    const edge = [];
    stack[n++] = s; seen[s] = 1;
    while (n) {
      const p = stack[--n], x = p % w, y = (p / w) | 0;
      count++; sum += map[p];
      let border = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) { border = true; continue; }
        const q = Y * w + X;
        if (map[q] < 0.3) { border = true; continue; }
        if (!seen[q]) { seen[q] = 1; stack[n++] = q; }
      }
      if (border) edge.push([x, y]);
    }
    if (count < 12 || sum / count < 0.5) continue;
    const r = minRect(edge);
    if (!r) continue;
    r.w += 1; r.h += 1;
    const grow = r.w * r.h * 1.6 / (2 * (r.w + r.h)) * 2;   // 글자 가장자리가 잘리지 않게 넓힌다
    r.w += grow; r.h += grow;
    if (Math.min(r.w, r.h) < 6) continue;
    boxes.push({ cx: sx + r.cx * sw / w, cy: sy + r.cy * sh / h, w: r.w * sw / w, h: r.h * sh / h, a: r.a });
  }
  return boxes;
}

async function read(img, b) {
  const tall = b.h > b.w * 1.8;
  const bw = tall ? b.h : b.w, bh = tall ? b.w : b.h;
  const H = 48, tw = Math.min(2400, Math.max(16, Math.round(H * bw / bh))), W = Math.max(160, tw);
  const ctx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = 'rgb(127,127,127)'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, tw, H); ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(tw / 2, H / 2);
  ctx.scale(tw / bw, H / bh);
  ctx.rotate(-(b.a + (tall ? Math.PI / 2 : 0)));
  // 필요한 부분만 그려 속도를 줄이지 않는다
  const R = Math.hypot(b.w, b.h) / 2 + 2;
  const x0 = Math.max(0, b.cx - R), y0 = Math.max(0, b.cy - R);
  const x1 = Math.min(img.width, b.cx + R), y1 = Math.min(img.height, b.cy + R);
  ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0 - b.cx, y0 - b.cy, x1 - x0, y1 - y0);
  ctx.restore();
  const out = (await rec.run({ [rec.inputNames[0]]: toTensor(ctx, W, H) }))[rec.outputNames[0]];
  const [, T, C] = out.dims, d = out.data;
  let text = '', last = 0, sum = 0, n = 0;
  for (let t = 0; t < T; t++) {
    let m = 0, v = -1;
    for (let c = 0, o = t * C; c < C; c++) if (d[o + c] > v) { v = d[o + c]; m = c; }
    if (m && m !== last) { text += dict[m] || ''; sum += v; n++; }
    last = m;
  }
  return { text: text.trim(), score: n ? sum / n : 0 };
}

// 같은 높이에 있는 조각을 한 줄로 묶는다 (표의 "일시 | 12월 22일"도 한 줄이 된다)
function toRows(items) {
  if (!items.length) return [];
  const angles = items.filter(b => b.w > b.h * 3).map(b => b.a).sort((x, y) => x - y);
  const a = angles.length ? angles[angles.length >> 1] : 0, cs = Math.cos(a), sn = Math.sin(a);
  for (const b of items) { b.u = b.cx * cs + b.cy * sn; b.v = -b.cx * sn + b.cy * cs; }
  items.sort((x, y) => x.v - y.v);
  const rows = [];
  for (const b of items) {
    const r = rows.slice(-4).reverse().find(q => Math.abs(q.v - b.v) < Math.min(q.h, b.h) * 0.45 &&
      q.items.every(o => Math.abs(o.u - b.u) > (o.w + b.w) / 2 * 0.8));
    if (r) { r.items.push(b); r.v = r.items.reduce((s, o) => s + o.v, 0) / r.items.length; r.h = Math.max(r.h, b.h); }
    else rows.push({ v: b.v, h: b.h, items: [b] });
  }
  rows.sort((x, y) => x.v - y.v);
  return rows.map(r => {
    r.items.sort((x, y) => x.u - y.u);
    return { text: r.items.map(o => o.text).join('  '), h: r.h,
      boxes: r.items.map(({ cx, cy, w, h, a, text, score }) => ({ cx, cy, w, h, a, text, score })) };
  });
}

async function run(img) {
  await load();
  const t0 = performance.now(), W = img.width, H = img.height;
  // 긴 화면 캡처는 글자가 너무 작아지지 않게 나눠서 찾는다
  const tile = H > W * 2.2 ? Math.round(W * 1.6) : H, step = tile === H ? H : Math.round(tile * 0.88);
  let boxes = [];
  for (let y = 0; y < H; y += step) {
    const h = Math.min(tile, H - y);
    for (const b of await detect(img, 0, y, W, h)) {
      const top = b.cy - b.h / 2, bottom = b.cy + b.h / 2;
      if ((y > 0 && top <= y + 1) || (y + h < H && bottom >= y + h - 1)) continue;
      const i = boxes.findIndex(o => Math.abs(o.cy - b.cy) < Math.min(o.h, b.h) / 2 && Math.abs(o.cx - b.cx) < Math.min(o.w, b.w) / 2);
      if (i < 0) boxes.push(b); else if (b.w > boxes[i].w) boxes[i] = b;
    }
    if (y + h >= H) break;
  }
  const items = [];
  for (let i = 0; i < boxes.length; i++) {
    const r = await read(img, boxes[i]);
    if (r.text && r.score > 0.5) items.push({ ...boxes[i], ...r });
    postMessage({ type: 'read', value: (i + 1) / boxes.length });
  }
  return { rows: toRows(items), ms: Math.round(performance.now() - t0), count: items.length };
}

onmessage = async e => {
  const { id, type, image } = e.data;
  try {
    if (type === 'load') await load();
    if (type === 'run') { const r = await run(image); image.close && image.close(); postMessage({ type: 'done', id, ...r }); }
  } catch (err) { postMessage({ type: 'error', id, message: String(err && err.message || err) }); }
};
