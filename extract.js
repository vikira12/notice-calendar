/* 읽은 글에서 날짜, 장소, 준비물, 금액, 연락처, 할 일을 뽑는다.
   입력: [{ text, h?, boxes? }], 기준 날짜  /  출력: { title, events, infos, todos } */
(function (root) {
  const WD = '일월화수목금토';
  const DEADLINE = /마감|접수|신청|제출|모집|납부|납기|기한|회신|응모|등록|까지/;
  const RESULT = /발표|결과/;
  const ISSUED = /공고일|작성일|발행일|게시일|등록일|고시일/;
  const DATEWORD = /일시|일정|기간|날짜|마감|접수|신청|제출|모집|발표|시상|행사|납부|납기|기한|심사|까지|부터|개최|회신|작업|점검/;

  const p2 = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  function make(y, m, d) {
    const x = new Date(y, m - 1, d);
    return x.getMonth() === m - 1 && x.getDate() === d ? x : null;
  }

  function normalize(s) {
    return s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[〜∼～˜]/g, '~').replace(/[：]/g, ':').replace(/[（]/g, '(').replace(/[）]/g, ')')
      .replace(/\u00a0/g, ' ');
  }

  // 앞에 붙은 기호와 번호를 뗀다. "12. 22.(화)"의 12는 번호가 아니므로 남긴다
  function stripBullet(s) {
    s = s.replace(/^[\s□■○●◦◎◆◇▶▷►•·∙\-–*※☞✓✔▪▫❍ㅇ]+(?=\S)/, '');
    const m = s.match(/^(?:\(?(?:\d{1,2}|[가나다라마바사아자차카타파하])[.)]|[①-⑳])\s*(?=\S)/);
    if (m) {
      const rest = s.slice(m[0].length);
      if (!/^\d{1,2}\s*\./.test(m[0] + '') || /^[가-힣A-Za-z(\[<「『"']/.test(rest) || /^\d{1,4}\s*[년월]/.test(rest)) s = rest;
    }
    return s;
  }

  const YEAR = "(?:(20\\d{2})\\s*[.년/\\-]\\s*|['’](\\d{2})\\s*[.년/]\\s*|(2\\d)\\s*[.년]\\s*(?=\\d{1,2}\\s*[.월]\\s*\\d))?";
  const WEEK = '(?:\\s*[(\\[]?\\s*([월화수목금토일])(?:요일)?\\s*[)\\]]|\\s+([월화수목금토일])요일)?';
  const DATE = new RegExp('(?<![\\d.\\-/]|\\d:)' + YEAR + '(1[0-2]|0?[1-9])\\s*([.월/\\-])\\s*(3[01]|[12]\\d|0?[1-9])(?!\\d)\\s*(일(?![가-힣]*(?:간|차))|\\.(?!\\d))?' + WEEK, 'g');
  const TO = new RegExp('^\\s*(?:부터\\s*|[~\\-–—]\\s*)' + YEAR + '(?:(1[0-2]|0?[1-9])\\s*[.월/\\-]\\s*)?(3[01]|[12]\\d|0?[1-9])(?![\\d:시])\\s*(일|\\.(?!\\d))?' + WEEK);
  const TIME = /(오전|오후|낮|밤|저녁|아침|새벽)?\s*(2[0-4]|1\d|0?\d)\s*(?::\s*([0-5]\d)|시(?!간)\s*(?:([0-5]?\d)\s*분|(반))?)/;

  function year4(a, b, c) { return a ? +a : b ? 2000 + +b : c ? 2000 + +c : 0; }

  function parseTime(s, base) {
    const m = s.match(TIME);
    if (!m) return null;
    let h = +m[2];
    const min = m[3] ? +m[3] : m[4] ? +m[4] : m[5] ? 30 : 0, ap = m[1] || base;
    if (/오후|저녁|밤/.test(ap || '') && h < 12) h += 12;
    if (ap === '낮' && h < 6) h += 12;
    if (/오전|새벽/.test(ap || '') && h === 12) h = 0;
    let guess = false;
    if (!ap && !m[3] && m[2].length === 1 && h >= 1 && h <= 7) { h += 12; guess = true; }   // 그냥 "3시"는 오후로 본다
    if (h > 24 || (h === 24 && min)) return null;
    return { guess, text: h === 24 ? '23:59' : p2(h) + ':' + p2(min), ap, end: m.index + m[0].length, index: m.index };
  }

  function times(s) {
    const a = parseTime(s);
    if (!a) return {};
    const rest = s.slice(a.end), m = rest.match(/^\s*(?:부터|[~\-–—])\s*/);
    const b = m && parseTime(rest.slice(m[0].length), a.ap);
    const out = { time: a.text, used: a.end, guess: a.guess };
    if (b && b.index < 2 && b.text > a.text) { out.endTime = b.text; out.used = a.end + m[0].length + b.end; }
    return out;
  }

  function guessYear(m, d, today, docYear, wd) {
    const near = docYear ? [docYear, docYear + 1] : [today.getFullYear(), today.getFullYear() + 1];
    if (wd) {                                      // 요일이 적혀 있으면 요일이 맞는 해를 고른다
      const hit = near.find(y => { const x = make(y, m, d); return x && WD[x.getDay()] === wd; });
      if (hit) return hit;
    }
    const x = make(near[0], m, d);
    return x && today - x > 150 * 864e5 ? near[0] + 1 : near[0];
  }

  function cleanLabel(s) {
    s = stripBullet(s.replace(/\s+/g, ' ').trim());
    s = s.replace(/^[\s:;,.|/~)\]>{}\-–]+/, '').replace(/[\s:;,.|/~(\[<\-–]+$/, '');
    s = s.replace(/\s*[(\[][^)\]]{0,12}$/, '').replace(/^(?:은|는|이|가|을|를|에|까지|부터)\s+/, '');
    return s.trim();
  }

  function findDates(text, today, docYear) {
    const out = [];
    DATE.lastIndex = 0;
    let m;
    while ((m = DATE.exec(text))) {
      const y = year4(m[1], m[2], m[3]), sep = m[5], wd = m[8] || m[9];
      const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
      if (sep === '-' && !y) { DATE.lastIndex = m.index + 1; continue; }
      if ((sep === '.' || sep === '/') && !y && !wd) {   // 1.5kg, 1/2 같은 숫자를 날짜로 보지 않는다
        if (/^\s*(?:%|만|원|천|억|배|km|kg|cm|mm|m\b|g\b|L\b|점|명|개|시간|℃|도)/i.test(after)) continue;
        if (!DATEWORD.test(text) && !/^\s*[~]/.test(after) && !m[7]) continue;
      }
      const yy = y || guessYear(+m[4], +m[6], today, docYear, wd);
      const start = make(yy, +m[4], +m[6]);
      if (!start) continue;
      const ev = { index: m.index, end: m.index + m[0].length, date: start, wd, hasYear: !!y };
      let rest = after;
      const t1 = rest.match(/^\s*,?\s*(?=(?:오전|오후|낮|밤|저녁|아침|새벽)?\s*\d{1,2}\s*(?::|시))/);
      if (t1) {
        const t = times(rest);
        if (t.time) { ev.time = t.time; ev.endTime = t.endTime; ev.guess = t.guess; ev.end += t.used; rest = rest.slice(t.used); }
      }
      const r = !ev.endTime && rest.match(TO);
      if (r && (r[6] || r[7] || r[8] || r[5]) ) {
        const ry = year4(r[1], r[2], r[3]) || yy, rm = r[4] ? +r[4] : +m[4];
        let e = make(ry, rm, +r[5]);
        if (e && e < start && !year4(r[1], r[2], r[3])) e = make(ry + 1, rm, +r[5]);
        if (e && e >= start && e - start < 400 * 864e5) {
          ev.to = e; ev.toWd = r[7] || r[8]; ev.end += r[0].length; rest = rest.slice(r[0].length);
          const t = /^\s*,?\s*(?:오전|오후|낮|밤|저녁|아침|새벽)?\s*\d{1,2}\s*(?::|시)/.test(rest) ? times(rest) : {};
          if (t.time) { ev.toTime = t.time; ev.end += t.used; }
        }
      }
      out.push(ev);
      DATE.lastIndex = ev.end;
    }
    if (!out.length) {                              // 단톡방 공지의 "내일", "다음 주 금요일"
      const k = text.match(/(오늘|내일|모레)(?![가-힣]*의)/), w = text.match(/(이번|다음)\s*주\s*([월화수목금토일])요일/);
      let d = null, hit = null;
      if (w) {
        const mon = addDays(today, -((today.getDay() + 6) % 7));
        d = addDays(mon, (w[1] === '다음' ? 7 : 0) + (WD.indexOf(w[2]) + 6) % 7); hit = w;
      } else if (k) { d = addDays(today, { 오늘: 0, 내일: 1, 모레: 2 }[k[1]]); hit = k; }
      if (d) {
        const ev = { index: hit.index, end: hit.index + hit[0].length, date: d, hasYear: true, relative: true };
        const t = times(text.slice(ev.end));
        if (t.time) { ev.time = t.time; ev.endTime = t.endTime; ev.guess = t.guess; ev.end += t.used; }
        out.push(ev);
      }
    }
    return out;
  }

  function pickTitle(rows) {
    const top = rows.slice(0, Math.max(6, Math.ceil(rows.length * 0.45)))
      .map((r, i) => ({ i, t: stripBullet(r.text).replace(/\s+/g, ' ').trim(), h: r.h || 0 }))
      .filter(r => r.t.replace(/[^가-힣A-Za-z]/g, '').length >= 3 && r.t.length <= 60);
    if (!top.length) return '안내문';
    const max = Math.max(...top.map(r => r.h));
    const score = r => (max ? r.h / max * 3 : (r.i === 0 ? 2 : 0)) + (/안내|공모|모집|신청|고지|통지|대회|설명회|행사|공지|초대|점검|체험|검진/.test(r.t) ? 1.2 : 0) -
      (/^(?:수신|발신|문의|주소|담당|전화)|\d{3,4}-\d{4}|^(?:가\s*정\s*통\s*신\s*문|공\s*고|공\s*지|안\s*내\s*문?)$/.test(r.t) ? 2.5 : 0) - (/[.다요]$/.test(r.t) ? 0.8 : 0) - r.i * 0.04;
    const best = top.slice().sort((a, b) => score(b) - score(a))[0];
    let t = best.t;
    // 큰 제목이 두 줄로 나뉜 경우 이어 붙인다
    const next = top.find(r => r.i === best.i + 1), prev = top.find(r => r.i === best.i - 1);
    if (max && next && !/[:다요.]$|\d{3,4}-\d{4}/.test(next.t) && next.h > best.h * 0.82 && (t + next.t).length < 36) t += ' ' + next.t;
    else if (max && prev && score(prev) > score(best) - 2 && !/\d{3,4}-\d{4}/.test(prev.t) && prev.h > best.h * 0.82 && (t + prev.t).length < 36) t = prev.t + ' ' + t;
    return t.replace(/^[<\[「『【]+|[>\]」』】]+$/g, '').trim();
  }

  function extract(input, now) {
    const t = now || new Date(), today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const rows = input.map(r => ({ ...r, text: normalize(r.text).trim() })).filter(r => r.text);
    const all = rows.map(r => r.text).join('\n');
    const ys = [...all.matchAll(/(20[2-4]\d)\s*(?:[.년\-/]|학년)/g)].map(m => +m[1]);
    const docYear = ys.length ? Math.min(...ys.filter(y => y >= today.getFullYear() - 1).concat(9999)) : 0;
    const title = pickTitle(rows), events = [], infos = [], todos = [];

    rows.forEach((row, i) => {
      const text = stripBullet(row.text), found = findDates(text, today, docYear === 9999 ? 0 : docYear);
      if (!found.length) {                           // "시간: 오후 2시"가 날짜 아랫줄에 있는 경우
        const last = events[events.length - 1];
        if (/^(?:시\s*간|시\s*각)/.test(text) && last && i - last.row <= 3 && !last.time && last.kind !== 'deadline') {
          const x = times(text);
          if (x.time) { last.time = x.time; last.endTime = x.endTime || ''; last.rows.push(i); }
        }
        return;
      }
      found.forEach((f, k) => {
        const from = k ? found[k - 1].end : 0, to = k + 1 < found.length ? found[k + 1].index : text.length;
        const before = cleanLabel(text.slice(from, f.index)), tail = text.slice(f.end, to);
        let label = before, after = cleanLabel(tail);
        const until = /^\s*[.)]?\s*까지/.test(tail);
        after = after.replace(/^까지\s*/, '');
        if (label.length < 2 || label.length > 30) {
          const up = i && !findDates(stripBullet(rows[i - 1].text), today, docYear).length ? cleanLabel(rows[i - 1].text) : '';
          if (label.length > 30) label = label.split(/[.!?]\s|,\s/).pop().slice(-24).replace(/^\S*\s/, '');
          else if (after.length >= 2 && after.length <= 24) label = after;
          else if (up.length >= 2 && up.length <= 20 && !/[다요]\.?$/.test(up)) label = up;
          else label = '';
        }
        label = label.replace(/\s*[(\[].*$/, '').trim().replace(/\s*(?:있습니다|합니다|입니다|해 ?주세요|바랍니다)\.?$/, '');
        if (label.length > 3) label = label.replace(/([가-힣]{2,})(?:은|는|을|를)$/, '$1');
        const only = !before && !after && found.length === 1;
        const issued = ISSUED.test(label) || (only && i > rows.length * 0.6 && !DATEWORD.test(label));
        const ctx = label + ' ' + (until ? '까지' : '') + ' ' + (before.length > 30 ? before : '');
        const kind = issued ? 'issued' : RESULT.test(label) ? 'result' : DEADLINE.test(ctx) ? 'deadline' : 'event';
        const ev = { kind, label: issued ? '안내문 작성일' : label || (kind === 'deadline' ? '마감' : '일정'), row: i, rows: [i],
          date: iso(f.date), to: f.to ? iso(f.to) : '', time: f.time || '', endTime: f.endTime || '', source: row.text, warn: '' };
        if (kind === 'deadline' && f.to) {           // 접수 기간은 끝나는 날이 중요하다
          ev.from = ev.date; ev.date = ev.to; ev.to = ''; ev.time = f.toTime || ''; ev.endTime = '';
        }
        const bad = [[f.date, f.wd], [f.to, f.toWd]].find(([d, w]) => d && w && WD[d.getDay()] !== w);
        if (bad) ev.warn = `안내문에는 ${bad[1]}요일이라고 적혀 있는데 ${bad[0].getMonth() + 1}월 ${bad[0].getDate()}일은 ${WD[bad[0].getDay()]}요일이에요.`;
        if (!ev.warn && f.guess) ev.warn = '오전인지 오후인지 적혀 있지 않아서 오후로 넣었어요.';
        ev.past = (f.to || f.date) < today;
        ev.on = !issued && !ev.past;
        if (!events.some(e => e.date === ev.date && e.time === ev.time && (e.label === ev.label || e.kind === ev.kind && e.kind === 'deadline'))) events.push(ev);
      });
    });

    const push = (type, label, value, i) => {
      value = value.replace(/\s+/g, ' ').trim();
      if (value && !infos.some(x => x.type === type && x.value === value)) infos.push({ type, label, value, rows: [i] });
    };
    rows.forEach((row, i) => {
      const s = stripBullet(row.text);
      const next = () => (rows[i + 1] ? stripBullet(rows[i + 1].text) : '');
      let m = s.match(/^(?:[가-힣]{0,4}\s?)?(장\s*소|위\s*치|집결지|모이는 곳)\s*[:\s)]\s*(.*)$/) || s.match(/^(장소|위치|집결지)$/);
      if (m) push('place', '장소', m[2] || next(), i);
      m = s.match(/^(준\s*비\s*물|지참물|가져올 것|제출\s?서류|제출\s?자료|구비\s?서류)\s*[:\s)]\s*(.*)$/) || s.match(/^(준비물|지참물|제출서류|제출자료)$/);
      if (m) push('bring', m[1].replace(/\s/g, ''), m[2] || next(), i);
      if (/(?:\d[\d,]*\s*(?:만|천|억)?\s*원)(?!서|칙|본|래)/.test(s) && s.length <= 60) push('money', '금액', s, i);
      for (const x of s.matchAll(/(?<!\d)(0\d{1,2}[)\-.\s]{1,2}\d{3,4}[\-.\s]\d{4}|1[5-9]\d{2}-\d{4})(?!\d)/g)) push('tel', '전화', x[1], i);
      for (const x of s.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) push('mail', '메일', x[0], i);
      for (const x of s.matchAll(/(?:https?:\/\/|www\.)[^\s<>"'가-힣)]+/gi)) push('link', '주소', x[0].replace(/[.,]+$/, ''), i);
    });

    // 해야 할 일: 부탁하는 문장을 찾는다. 줄이 나뉜 문장은 이어서 본다
    let buf = '', from = [];
    const flush = () => {
      for (const q of buf.split(/(?<=[다요오]\.|[!?])\s*/)) {
        const s = cleanLabel(q);
        if (s.length >= 8 && s.length <= 110 && /(제출|준비|지참|신청|납부|작성|회신|확인|참석|참여|연락|방문|받아|가져|접수|꺼|잠가|이동|주의|보내)/.test(s) &&
          !/많은\s*(?:참여|관심)/.test(s) && /(바랍니다|주세요|주십시오|주시기|하세요|하십시오|세요|할 것|요망|부탁)/.test(s)) todos.push({ text: s.replace(/\.$/, ''), rows: from.slice(), done: false });
      }
      buf = ''; from = [];
    };
    rows.forEach((r, i) => {
      const bullet = /^[\s]*(?:[□■○●◦◆▶•·\-*※☞ㅇ]|\d{1,2}[.)]\s*(?=[가-힣])|[가-하][.)]\s|[①-⑳])/.test(r.text);
      if (bullet) flush();
      buf += (buf ? ' ' : '') + r.text; from.push(i);
      if (!r.h || /[.!?]$/.test(r.text) || r.text.length < 12 || (/^.{1,14}\s?:\s*/.test(r.text) && r.text.length < 34)) flush();
    });
    flush();

    // "일시"만으로는 무슨 일인지 알 수 없으니 안내문 제목을 쓴다
    for (const e of events) if (/^(?:일\s*시|일\s*정|기\s*간|날\s*짜|행사\s*일시)$/.test(e.label)) e.label = title;
    events.sort((a, b) => (a.kind === 'issued') - (b.kind === 'issued') || (a.date + a.time).localeCompare(b.date + b.time));
    return { title, events, infos, todos: todos.slice(0, 6) };
  }

  /* 달력 파일(.ics) */
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  function fold(line) {                              // 한 줄은 75바이트까지
    const enc = new TextEncoder();
    let out = '', cur = '', n = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (n + b > 73) { out += cur + '\r\n '; cur = ''; n = 1; }
      cur += ch; n += b;
    }
    return out + cur;
  }
  const day = s => s.replace(/-/g, '');
  const nextDay = s => { const [y, m, d] = s.split('-').map(Number); return day(iso(new Date(y, m - 1, d + 1))); };
  function span(e) {
    if (!e.time) return { all: true, a: day(e.date), b: nextDay(e.to || e.date) };
    const [y, m, d] = e.date.split('-').map(Number), [h, mi] = e.time.split(':').map(Number);
    const last = e.to ? e.to.split('-').map(Number) : [y, m, d];
    let end = e.endTime ? new Date(last[0], last[1] - 1, last[2], ...e.endTime.split(':').map(Number)) : new Date(last[0], last[1] - 1, last[2], h + (e.kind === 'deadline' ? 0 : 1), mi);
    return { all: false, a: day(e.date) + 'T' + e.time.replace(':', '') + '00', b: day(iso(end)) + 'T' + p2(end.getHours()) + p2(end.getMinutes()) + '00' };
  }
  const name = (e, title) => e.label === title ? title : (e.kind === 'deadline' && !/마감|까지|기한/.test(e.label) ? e.label.replace(/\s*기간$/, '') + ' 마감' : e.label) + ' - ' + title;
  function toICS(doc, events, stamp) {
    const place = (doc.infos.find(x => x.type === 'place') || {}).value || '';
    const now = (stamp || new Date()).toISOString().replace(/[-:]|\.\d+/g, '');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//notice-calendar//KO', 'CALSCALE:GREGORIAN'];
    events.forEach((e, i) => {
      const s = span(e);
      L.push('BEGIN:VEVENT', 'UID:' + now + '-' + i + '@notice-calendar', 'DTSTAMP:' + now,
        s.all ? 'DTSTART;VALUE=DATE:' + s.a : 'DTSTART:' + s.a, s.all ? 'DTEND;VALUE=DATE:' + s.b : 'DTEND:' + s.b,
        'SUMMARY:' + esc(name(e, doc.title)));
      if (place && e.kind === 'event') L.push('LOCATION:' + esc(place));
      const memo = ['안내문에 적힌 글: ' + e.source].concat(doc.infos.filter(x => x.type !== 'place').map(x => x.label + ': ' + x.value)).join('\n');
      L.push('DESCRIPTION:' + esc(memo), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(name(e, doc.title)), 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT');
    });
    return L.concat('END:VCALENDAR').map(fold).join('\r\n') + '\r\n';
  }
  function googleURL(doc, e) {
    const s = span(e), place = (doc.infos.find(x => x.type === 'place') || {}).value || '';
    const q = new URLSearchParams({ action: 'TEMPLATE', text: name(e, doc.title), dates: s.a + '/' + s.b, details: '안내문에 적힌 글: ' + e.source });
    if (!s.all) q.set('ctz', 'Asia/Seoul');
    if (place && e.kind === 'event') q.set('location', place);
    return 'https://calendar.google.com/calendar/render?' + q;
  }

  const api = { extract, toICS, googleURL, eventName: name };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Notice = api;
})(typeof self !== 'undefined' ? self : this);
