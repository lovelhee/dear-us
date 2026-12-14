// 카카오톡 대화 내보내기 파일을 기기 안에서만 분석한다. 서버로 아무것도 보내지 않는다.
(function (root) {
  'use strict';

  // ---------- 파서 ----------

  // RFC 4180 방식 CSV. 따옴표 안의 줄바꿈과 ""(따옴표 이스케이프)를 처리한다.
  function parseCsv(text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // 맥 카카오톡 내보내기: Date,User,Message (실제 파일로 확인한 형식)
  function parseMacCsv(text) {
    const rows = parseCsv(text);
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (r.length < 3) continue;
      const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?/.exec(r[0]);
      if (!m) continue;
      out.push({
        t: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)),
        user: r[1],
        text: r.slice(2).join(','),
      });
    }
    return out;
  }

  function to24h(ampm, h) {
    h = +h;
    if (ampm === '오후' && h < 12) return h + 12;
    if (ampm === '오전' && h === 12) return 0;
    return h;
  }

  // 휴대폰·윈도우 내보내기(.txt). 실제 파일로 검증하지 못한 형식이라 최선 추정이다.
  //  - 안드로이드: "2026년 8월 20일 오후 2:39, 이름 : 메시지"
  //  - 아이폰:     "2026. 8. 20. 오후 2:39, 이름 : 메시지"
  //  - 윈도우:     "--------------- 2026년 8월 20일 목요일 ---------------" 다음 줄부터 "[이름] [오후 2:39] 메시지"
  function parseTxt(text) {
    const out = [];
    const mobile = /^(\d{4})(?:년|\.) ?(\d{1,2})(?:월|\.) ?(\d{1,2})(?:일|\.) (오전|오후) (\d{1,2}):(\d{2}), (.+?) : ([\s\S]*)$/;
    const pcDay = /^-+ (\d{4})년 (\d{1,2})월 (\d{1,2})일 .*-+$/;
    const pcMsg = /^\[(.+?)\] \[(오전|오후) (\d{1,2}):(\d{2})\] ([\s\S]*)$/;
    const sysLine = /^\d{4}(?:년|\.) ?\d{1,2}(?:월|\.) ?\d{1,2}(?:일|\.)( .요일$| (오전|오후) \d{1,2}:\d{2})/;
    let day = null, last = null;
    for (const line of text.split(/\r?\n/)) {
      let m;
      if ((m = mobile.exec(line))) {
        last = { t: new Date(+m[1], +m[2] - 1, +m[3], to24h(m[4], m[5]), +m[6]), user: m[7], text: m[8] };
        out.push(last);
      } else if ((m = pcDay.exec(line))) {
        day = [+m[1], +m[2] - 1, +m[3]]; last = null;
      } else if (day && (m = pcMsg.exec(line))) {
        last = { t: new Date(day[0], day[1], day[2], to24h(m[2], m[3]), +m[4]), user: m[1], text: m[5] };
        out.push(last);
      } else if (sysLine.test(line)) {
        last = null; // 날짜 줄, "OO님이 들어왔습니다" 같은 안내 줄은 앞 메시지에 붙이지 않는다
      } else if (last && line !== '') {
        last.text += '\n' + line; // 여러 줄 메시지의 이어지는 줄
      }
    }
    return out;
  }

  const SYSTEM = /님[이을] .*(초대했습니다|들어왔습니다|나갔습니다|내보냈습니다)\.?$|^채팅방 관리자가 /;

  function parse(text) {
    text = text.replace(/^﻿/, '');
    const firstLine = text.slice(0, 200).split(/\r?\n/)[0].trim();
    const msgs = /^Date,User,Message$/i.test(firstLine) ? parseMacCsv(text) : parseTxt(text);
    // 단톡방 내보내기에는 이름이 빈 줄과 "OO님이 OO님을 초대했습니다" 같은 안내가 섞여 있다(실제 파일로 확인).
    return msgs.filter(m => !isNaN(m.t) && m.user && m.user.trim() && !SYSTEM.test(m.text)).sort((a, b) => a.t - b.t);
  }

  // ---------- 분석 ----------

  const MEDIA = /^(사진( \d+장)?|동영상|이모티콘|음성메시지|파일: .*|삭제된 메시지입니다\.?|보이스톡.*|페이스톡.*)$/;
  const STOP = new Set(('그리고 그래서 그런데 근데 그럼 그냥 진짜 너무 정말 이거 저거 그거 이게 그게 저게 뭐야 뭐가 내가 나는 나도 너는 너도 우리 오늘 내일 지금 이제 있어 없어 했어 할게 같아 같은 하는 해서 하고 에서 으로 한테 좀 더 안 못 잘 왜 어 응 아 네 넹 웅 음 엉 ㅇㅇ ㅇㅋ 그래 아니 아냐 맞아 근데 일단 약간 다시 계속 이렇게 그렇게 어떻게').split(' '));

  // 메시지 안에서 세는 말들. 사람별로 센 뒤 전체 합도 낸다.
  const RX = {
    love: /사랑해|사랑행|사랑훼|싸랑|알라뷰/g,
    miss: /보고\s?싶/g,
    laugh: /ㅋ{2,}|ㅎ{2,}/g,
    hearts: /[♥♡❤💕💖💗💘💙💚💛💜🧡🩷😍🥰😘]/gu,
    sleep: /잘\s?자|굿나잇|굿밤/g,
    sorry: /미안|죄송|ㅈㅅ|쏘리/g,
    sorryF: /죄송/g,
    thanks: /고마워|고맙|감사|땡큐|ㄱㅅ/g,
    thanksF: /감사/g,
    cheer: /수고|고생했|고생 많|힘내|화이팅|파이팅/g,
    meal: /밥/g,
    drink: /술|맥주|소주|한잔/g,
    care: /조심히|조심해/g,
    yes: /넵|넹|옙|알겠습니다/g,
    check: /확인/g,
  };
  const COUNTS = ['count', 'first', 'night', 'late', 'weekend', 'photos', 'emoticons', 'calls', 'questions', 'short', 'lastWord', 'funny'].concat(Object.keys(RX));

  const dayKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

  function analyze(all, year) {
    const msgs = year ? all.filter(m => m.t.getFullYear() === year) : all;
    if (!msgs.length) return null;

    // 1:1 대화든 단톡방이든 말한 사람 모두를 센다. 많이 말한 순서로 늘어놓는다.
    const P = {};
    for (const m of msgs) {
      if (P[m.user]) continue;
      const p = P[m.user] = { name: m.user, maxK: 0, monologue: 0, longest: 0, replies: [], words: {} };
      for (const c of COUNTS) p[c] = 0;
    }

    const byDay = {}, byHour = new Array(24).fill(0), byMonth = new Array(12).fill(0), byWeekday = new Array(7).fill(0);
    let prev = null, lastDayStarted = null, run = 0, firstMessage = null;
    let silence = { ms: 0, from: null, to: null, brokenBy: null };
    for (const m of msgs) {
      const p = P[m.user], h = m.t.getHours(), wd = m.t.getDay(), before = prev;
      p.count++;
      byHour[h]++; byMonth[m.t.getMonth()]++; byWeekday[wd]++;
      const k = dayKey(m.t);
      byDay[k] = (byDay[k] || 0) + 1;

      // 하루의 첫 연락: 새벽 대화가 이어지는 경우를 빼려고 오전 5시를 하루의 시작으로 본다.
      const startKey = dayKey(new Date(m.t.getTime() - 5 * 3600e3));
      if (startKey !== lastDayStarted) { p.first++; lastDayStarted = startKey; }

      if (h < 5) p.night++;
      if (h >= 19 || h < 7) p.late++;
      if (wd === 0 || wd === 6) p.weekend++;

      if (prev) {
        const gap = m.t - prev.t;
        if (gap > silence.ms) silence = { ms: gap, from: prev.t, to: m.t, brokenBy: m.user };
        // 6시간 넘게 비면 앞 대화는 거기서 끝난 것으로 본다. 그 마지막 말을 한 사람을 센다.
        if (gap > 360 * 60000) P[prev.user].lastWord++;
        // 답장 속도: 말하는 사람이 바뀐 경우만.
        else if (prev.user !== m.user) p.replies.push(gap / 60000);
        // 혼자 연달아 보낸 개수: 다른 사람이 끼어들거나 1시간 넘게 쉬면 끊는다.
        run = prev.user === m.user && gap <= 3600e3 ? run + 1 : 1;
      } else run = 1;
      if (run > p.monologue) p.monologue = run;
      prev = m;

      if (MEDIA.test(m.text)) {
        if (/^사진/.test(m.text)) p.photos += +(/(\d+)장/.exec(m.text) || [0, 1])[1];
        else if (m.text === '이모티콘') p.emoticons++;
        else if (/^(보이스톡|페이스톡)/.test(m.text)) p.calls++;
        continue;
      }
      if (!firstMessage) firstMessage = { user: m.user, text: m.text, t: m.t };
      // 남을 웃긴 횟수: 내 말 바로 다음에 다른 사람이 ㅋㅋ나 ㅎㅎ로 답한 경우.
      if (before && before.user !== m.user && /ㅋ{2,}|ㅎ{2,}/.test(m.text)) P[before.user].funny++;
      const len = m.text.trim().length;
      if (len > p.longest) p.longest = len;
      if (len <= 2) p.short++;
      if (m.text.includes('?')) p.questions++;
      for (const key in RX) p[key] += (m.text.match(RX[key]) || []).length;
      for (const kk of m.text.match(/ㅋ+/g) || []) if (kk.length > p.maxK) p.maxK = kk.length;
      for (let w of m.text.split(/[\s.,!?~…"'()\[\]<>:;^*/\\|+=_-]+/)) {
        w = w.replace(/[ㅋㅎㅠㅜ]+/g, '');
        if (w.length < 2 || w.length > 8 || STOP.has(w) || /^https?|^\d+$/.test(w)) continue;
        p.words[w] = (p.words[w] || 0) + 1;
      }
    }

    const people = Object.keys(P).sort((a, b) => P[b].count - P[a].count);

    // 연속 대화 일수
    const days = Object.keys(byDay).sort();
    let streak = 1, best = 1;
    for (let i = 1; i < days.length; i++) {
      const gap = Math.round((new Date(days[i]) - new Date(days[i - 1])) / 864e5);
      streak = gap === 1 ? streak + 1 : 1;
      if (streak > best) best = streak;
    }
    const topDay = days.reduce((a, b) => (byDay[b] > byDay[a] ? b : a));
    const first = msgs[0].t, last = msgs[msgs.length - 1].t;
    const spanDays = Math.round((new Date(dayKey(last)) - new Date(dayKey(first))) / 864e5) + 1;

    // 함께 많이 쓴 말, 그리고 한 사람만 유독 많이 쓰는 말
    const total = {};
    for (const u of people) for (const w in P[u].words) total[w] = (total[w] || 0) + P[u].words[w];
    const topWords = Object.keys(total).sort((a, b) => total[b] - total[a]).slice(0, 8).map(w => [w, total[w]]);
    const signature = u => {
      const mine = P[u].words, others = w => total[w] - mine[w];
      return Object.keys(mine).filter(w => mine[w] >= 5)
        .sort((a, b) => mine[b] / (others(b) + 1) - mine[a] / (others(a) + 1))
        .slice(0, 3).map(w => [w, mine[w]]);
    };

    const out = {
      year: year || null,
      people,
      totalMessages: msgs.length,
      activeDays: days.length, spanDays,
      firstDate: first, lastDate: last,
      bestStreak: best,
      topDay, topDayCount: byDay[topDay],
      topHour: byHour.indexOf(Math.max(...byHour)), byHour,
      topMonth: byMonth.indexOf(Math.max(...byMonth)), byMonth,
      topWeekday: byWeekday.indexOf(Math.max(...byWeekday)), byWeekday,
      topWords, silence, firstMessage,
      per: people.map(u => {
        const p = P[u], o = { name: u, share: (p.count / msgs.length) * 100, firstContact: p.first,
          maxK: p.maxK, monologue: p.monologue, longest: p.longest,
          medianReplyMin: median(p.replies), signature: signature(u) };
        for (const c of COUNTS) o[c] = p[c];
        return o;
      }),
    };
    for (const c of COUNTS) if (c !== 'count' && c !== 'first') out[c] = people.reduce((s, u) => s + P[u][c], 0);
    return out;
  }

  const api = { parse, analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UriWrapped = api;
})(typeof self !== 'undefined' ? self : this);
