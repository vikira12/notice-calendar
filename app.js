const $ = id => document.getElementById(id);
const KEY = 'notice-calendar-saved', WD = '일월화수목금토';
let worker, job = 0, rows = [], doc = null, photoURL = '', editing = -1, savedId = null;

function el(tag, props, ...kids) {
  const n = Object.assign(document.createElement(tag), props || {});
  n.append(...kids.filter(k => k !== null && k !== undefined && k !== ''));
  return n;
}
function toast(s) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), 2600); }
function show(id) { for (const s of ['start', 'work', 'saved']) $(s).hidden = s !== id; scrollTo(0, 0); }
function status(text, v) { $('status').hidden = false; $('statusText').textContent = text; $('bar').hidden = v === undefined; if (v !== undefined) $('bar').value = v; }

/* ---------- 사진 읽기 ---------- */
function startWorker() {
  if (worker) return;
  worker = new Worker('ocr-worker.js');
  worker.onmessage = e => {
    const m = e.data;
    if (m.type === 'load') status('AI 파일을 받고 있어요 (처음 한 번만) ' + Math.round(m.value * 100) + '%', m.value);
    if (m.type === 'ready') status('글자가 있는 자리를 찾고 있어요', 0);
    if (m.type === 'read') status('글자를 읽고 있어요 ' + Math.round(m.value * 100) + '%', m.value);
    if (m.id !== undefined && m.id !== job) return;
    if (m.type === 'error') status('읽지 못했어요. ' + m.message + ' 인터넷 연결을 확인하고 다시 올려 주세요.');
    if (m.type === 'done') {
      rows = m.rows;
      if (!rows.length) return status('사진에서 글자를 찾지 못했어요. 더 밝고 가까이 찍은 사진으로 해 보세요.');
      status('글자 ' + rows.reduce((s, r) => s + r.text.replace(/\s/g, '').length, 0) + '개를 ' + (m.ms / 1000).toFixed(1) + '초에 읽었어요. 노란 줄이 날짜를 찾은 곳이에요.');
      analyze();
    }
  };
  worker.onerror = () => { status('이 브라우저에서는 AI를 실행하지 못했어요. 최신 크롬, 엣지, 사파리로 열어 주세요.'); worker = null; };
}

async function openImage(blob) {
  if (!blob || !/^image\//.test(blob.type)) return toast('사진 파일만 읽을 수 있어요.');
  const id = ++job;
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch (e) { return toast('열 수 없는 사진이에요. JPG나 PNG로 올려 주세요.'); }
  const k = Math.min(1, 2400 / Math.min(bmp.width, bmp.height), 9000 / Math.max(bmp.width, bmp.height));
  if (k < 1) bmp = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' });
  if (id !== job) return;
  doc = null; rows = []; savedId = null; editing = -1;
  if (photoURL) URL.revokeObjectURL(photoURL);
  photoURL = URL.createObjectURL(blob);
  $('photo').src = photoURL; $('canvas').hidden = false;
  $('marks').setAttribute('viewBox', `0 0 ${bmp.width} ${bmp.height}`); $('marks').replaceChildren();
  $('result').hidden = true; $('rawBox').hidden = true; $('rawBox').open = false;
  show('work'); status('AI를 준비하고 있어요', 0);
  startWorker();
  worker.postMessage({ type: 'run', id, image: bmp }, [bmp]);
}

function openText(text) {
  job++; savedId = null; editing = -1;
  rows = text.split(/\r?\n/).filter(x => x.trim()).map(t => ({ text: t }));
  if (!rows.length) return toast('글을 먼저 붙여 넣어 주세요.');
  $('canvas').hidden = true; show('work'); status('붙여 넣은 글에서 찾았어요.'); analyze();
}

function analyze() {
  doc = Notice.extract(rows);
  $('raw').value = rows.map(r => r.text).join('\n');
  $('rawBox').hidden = false; $('result').hidden = false;
  render();
}

/* ---------- 결과 보여 주기 ---------- */
function corners(b) {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [b.cx + x * b.w / 2 * c - y * b.h / 2 * s, b.cy + x * b.w / 2 * s + y * b.h / 2 * c].map(v => v.toFixed(1)).join(',')).join(' ');
}
function drawMarks(hot) {
  const used = new Map();
  doc.infos.concat(doc.todos).forEach(x => x.rows.forEach(r => used.set(r, 'seen')));
  doc.events.forEach(x => x.rows && x.rows.forEach(r => used.set(r, 'date')));
  (hot || []).forEach(r => used.set(r, 'hot'));
  $('marks').replaceChildren(...[...used].flatMap(([r, cls]) => ((rows[r] || {}).boxes || []).map(b => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    p.setAttribute('points', corners(b)); p.setAttribute('class', cls); return p;
  })));
}
function locate(list) {
  drawMarks(list);
  const b = list && rows[list[0]] && rows[list[0]].boxes && rows[list[0]].boxes[0];
  if (!b) return;
  const box = $('canvas'), k = box.clientWidth / $('marks').viewBox.baseVal.width;
  box.scrollTo({ top: b.cy * k - box.clientHeight / 2, behavior: 'smooth' });
  if (innerWidth <= 800) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
function dday(s) {
  const t = new Date(), n = Math.round((parse(s) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
  return n === 0 ? '오늘' : n === 1 ? '내일' : n > 0 ? n + '일 남음' : '지난 날짜';
}
function clock(t) { const [h, m] = t.split(':').map(Number); return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + '시' + (m ? ' ' + m + '분' : ''); }
function when(e) {
  const f = s => { const d = parse(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + WD[d.getDay()] + ')'; };
  let s = '';
  if (e.from) s += f(e.from) + '부터 ';
  if (e.to) s += f(e.to) + '까지 ';
  if (e.time) s += clock(e.time) + (e.endTime ? ' ~ ' + clock(e.endTime) : e.kind === 'deadline' ? '까지' : '');
  return s.trim();
}
function tile(e) {
  const d = parse(e.date);
  return el('div', { className: 'tile' }, el('b', { textContent: (d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()).slice(2) + '년 ' : '') + (d.getMonth() + 1) + '월' }),
    el('strong', { textContent: d.getDate() }), el('small', { textContent: WD[d.getDay()] + '요일' }));
}

function eventItem(e, i) {
  const check = el('input', { type: 'checkbox', checked: e.on, ariaLabel: e.label + ' 달력에 넣기' });
  check.onchange = () => { e.on = check.checked; render(); };
  const tools = el('div', { className: 'tools' });
  if (e.rows && rows[e.rows[0]] && rows[e.rows[0]].boxes) tools.append(el('button', { className: 'link', type: 'button', textContent: '원본에서 보기', onclick: () => locate(e.rows) }));
  tools.append(el('button', { className: 'link', type: 'button', textContent: editing === i ? '닫기' : '고치기', onclick: () => { editing = editing === i ? -1 : i; render(); } }),
    el('a', { href: Notice.googleURL(doc, e), target: '_blank', rel: 'noopener', textContent: '구글 캘린더' }));
  const li = el('li', { className: 'ev ' + e.kind + (e.on ? '' : ' off') }, tile(e),
    el('div', { className: 'what' }, el('p', { className: 'name', textContent: e.label }),
      el('p', { className: 'when' }, el('b', { textContent: dday(e.date) }), when(e) ? ', ' + when(e) : ''),
      e.warn ? el('p', { className: 'warn', textContent: e.warn }) : null, tools), check);
  if (editing === i) {
    const field = (name, type, key) => {
      const input = el('input', { type, value: e[key] || '' });
      input.onchange = () => { if (key === 'date' && !input.value) return; e[key] = input.value; e.warn = ''; if (key === 'date') { e.from = ''; if (e.to && e.to < e.date) e.to = ''; } if (key === 'time' && !input.value) e.endTime = ''; render(); };
      return el('label', {}, name, input);
    };
    li.append(el('div', { className: 'edit' }, field('이름', 'text', 'label'), field('날짜', 'date', 'date'), field('시작 시각', 'time', 'time'), field('끝 시각', 'time', 'endTime')));
  }
  return li;
}

function render() {
  $('title').value = doc.title;
  $('events').replaceChildren(...(doc.events.length ? doc.events.map(eventItem) : [el('li', { className: 'empty', textContent: '날짜를 찾지 못했어요. 읽은 글을 고치거나 날짜를 직접 추가해 주세요.' })]));
  $('infos').replaceChildren(...doc.infos.flatMap(x => {
    const href = x.type === 'tel' ? 'tel:' + x.value.replace(/[^\d]/g, '') : x.type === 'mail' ? 'mailto:' + x.value : x.type === 'link' ? (/^http/i.test(x.value) ? x.value : 'https://' + x.value) : '';
    return [el('dt', { textContent: x.label }), el('dd', {}, href ? el('a', { href, textContent: x.value, target: x.type === 'link' ? '_blank' : '', rel: 'noopener' }) : x.value)];
  }));
  $('todos').replaceChildren(...doc.todos.map(t => {
    const c = el('input', { type: 'checkbox', checked: t.done, onchange: () => { t.done = c.checked; } });
    return el('li', {}, el('label', {}, c, el('span', { textContent: t.text })));
  }));
  $('infoBox').hidden = !doc.infos.length && !doc.todos.length;
  const n = doc.events.filter(e => e.on).length;
  $('ics').textContent = n ? `달력에 ${n}개 넣기` : '달력에 넣기'; $('ics').disabled = !n;
  drawMarks();
}

/* ---------- 달력 파일, 보관함 ---------- */
function downloadICS(d, list) {
  const url = URL.createObjectURL(new Blob([Notice.toICS(d, list)], { type: 'text/calendar;charset=utf-8' }));
  const a = el('a', { href: url, download: (d.title.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 40).trim() || '안내문') + '.ics' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000);
}
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
function store(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { toast('이 브라우저에는 저장할 수 없어요.'); return false; } count(); return true; }
function count() { $('savedCount').textContent = saved().length || ''; }
function renderSaved() {
  const list = saved(), today = new Date(); today.setHours(0, 0, 0, 0);
  const all = list.flatMap(d => d.events.filter(e => e.on).map(e => ({ d, e }))).sort((a, b) => (a.e.date + a.e.time).localeCompare(b.e.date + b.e.time));
  const next = all.filter(x => parse(x.e.to || x.e.date) >= today);
  $('savedList').replaceChildren(...(next.length ? next.map(({ d, e }) => el('li', { className: 'ev ' + e.kind }, tile(e),
    el('div', { className: 'what' }, el('p', { className: 'name', textContent: Notice.eventName(e, d.title) }), el('p', { className: 'when' }, el('b', { textContent: dday(e.date) }), when(e) ? ', ' + when(e) : ''),
      el('div', { className: 'tools' }, el('button', { className: 'link', type: 'button', textContent: '달력에 넣기', onclick: () => downloadICS(d, [e]) }),
        el('button', { className: 'link', type: 'button', textContent: '이 안내문 지우기', onclick: () => { if (confirm('"' + d.title + '"의 날짜를 모두 지울까요?')) { store(saved().filter(x => x.id !== d.id)); renderSaved(); } } }))), el('span')))
    : [el('li', { className: 'empty', textContent: '다가오는 날짜가 없어요. 안내문을 읽고 보관함에 저장해 보세요.' })]));
}

/* ---------- 버튼 ---------- */
for (const id of ['file', 'camera']) $(id).onchange = e => { openImage(e.target.files[0]); e.target.value = ''; };
$('openText').onclick = () => { $('textForm').hidden = !$('textForm').hidden; if (!$('textForm').hidden) $('text').focus(); };
$('textForm').onsubmit = e => { e.preventDefault(); openText($('text').value); };
$('samples').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  try { openImage(await (await fetch(b.dataset.src)).blob()); } catch (x) { toast('예시를 불러오지 못했어요.'); }
};
$('title').oninput = e => { doc.title = e.target.value; };
$('reparse').onclick = () => {
  const lines = $('raw').value.split('\n').filter(x => x.trim());
  rows = lines.length === rows.length ? rows.map((r, i) => ({ ...r, text: lines[i] })) : lines.map(t => rows.find(r => r.text === t) || { text: t });
  editing = -1; analyze(); toast('고친 글로 다시 찾았어요.');
};
$('addEvent').onclick = () => {
  const t = new Date(), p = n => String(n).padStart(2, '0');
  doc.events.push({ kind: 'event', label: '새 일정', date: `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`, to: '', time: '', endTime: '', source: '직접 추가', warn: '', on: true });
  editing = doc.events.length - 1; render();
};
$('ics').onclick = () => { downloadICS(doc, doc.events.filter(e => e.on)); toast('달력 파일을 받았어요. 파일을 열어 추가해 주세요.'); };
$('keep').onclick = () => {
  if (!doc.events.some(e => e.on)) return toast('저장할 날짜를 하나 이상 골라 주세요.');
  savedId = savedId || Date.now();
  if (store(saved().filter(x => x.id !== savedId).concat({ id: savedId, title: doc.title, events: doc.events, infos: doc.infos }))) toast('보관함에 저장했어요.');
};
$('again').onclick = () => { job++; show('start'); };
$('openSaved').onclick = () => { renderSaved(); show('saved'); };
$('closeSaved').onclick = () => show('start');
const drop = $('drop');
addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) openImage(e.dataTransfer.files[0]); });
addEventListener('paste', e => { const f = [...(e.clipboardData.files || [])].find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); openImage(f); } });
count();
