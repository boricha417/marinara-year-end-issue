/* 마리나라 연말호 0.6.10 */
(() => {
"use strict";
const Compute = (() => {
// 마리나라 연말호 — 계산 층 (가볍게 읽기 · 자세히 읽기)
// 주문서 3~6장의 API·셈 규칙을 그대로 옮긴 것. 화면 코드와 섞지 않는다.
// 브라우저(확장)와 Node(시험 도구) 양쪽에서 쓴다: api.get(path) → JSON 만 있으면 된다.

const FORMAT_VERSION = 2;
const EPISODE_WORDS = 5000;

const DAY_MS = 86400000;
const pad2 = (n) => String(n).padStart(2, "0");

// ── 날짜 도우미 (날짜 글자 YYYY-MM-DD는 이미 사용자 시간대 기준) ──
const dayNum = (date) => Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY_MS);
const numDay = (n) => {
  const d = new Date(n * DAY_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
};
const weekdayOf = (date) => (new Date(dayNum(date) * DAY_MS).getUTCDay() + 6) % 7; // 0 = 월
/** ISO 시각 → 사용자 시간대의 날짜·시각 (tzOffset은 Date.getTimezoneOffset 값, 서울 = -540) */
function localParts(iso, tzOffset) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t - tzOffset * 60000);
  return {
    date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** 정렬된 날짜 목록에서 가장 긴 연속 구간 */
function longestStreak(dates) {
  let best = { days: 0, from: null, to: null };
  let runStart = null;
  let prev = null;
  for (const date of dates) {
    const n = dayNum(date);
    if (prev === null || n !== prev + 1) runStart = date;
    const len = n - dayNum(runStart) + 1;
    if (len > best.days) best = { days: len, from: runStart, to: date };
    prev = n;
  }
  return best;
}

/** 4-3. 시간을 날로 바꾸기 */
function togetherLabel(totalMs) {
  const hours = totalMs / 3600000;
  if (hours < 24) {
    const h = Math.max(1, Math.round(hours));
    return { text: `${h}시간`, withParticle: `${h}시간을`, days: 0, half: false, hours: h };
  }
  let days = Math.floor(hours / 24);
  const rest = hours - days * 24;
  let half = false;
  if (rest >= 18) days += 1;
  else if (rest >= 6) half = true;
  const text = `꼬박 ${days}일${half ? " 반" : ""}`;
  return { text, withParticle: `${text}을`, days, half, hours: Math.round(hours) };
}

/** 화수만큼의 날 → 「N년 N개월」/「N개월」/「N일」 */
function serialLabel(episodes) {
  if (episodes < 30) return `${episodes}일`;
  const months = Math.round(episodes / 30.44); // 반올림(181화 = 6개월)
  if (months < 12) return `${Math.max(1, months)}개월`;
  const years = Math.floor(months / 12);
  const rest = months - years * 12;
  return rest ? `${years}년 ${rest}개월` : `${years}년`;
}

function activityTitle(ratio) {
  if (ratio >= 1) return "개근상을 드립니다";
  if (ratio >= 0.9) return "이쯤 되면 일간지";
  if (ratio >= 0.8) return "쉬는 날이 더 드물었다";
  if (ratio >= 0.5) return "자주, 그리고 꾸준히";
  if (ratio >= 0.25) return "생각날 때마다 찾아왔다";
  return "가끔이라 더 반가웠다";
}

// ── 편집부 직함 (6-3) ──
const AGENT_TITLES = {
  illustrator: "삽화 담당",
  "character-tracker": "인물 기록",
  "world-state": "세계 기록",
  "echo-chamber": "독자 반응",
  html: "지면 연출",
  "memory-nag": "일정 데스크",
  "inventory-tracker": "소품 담당",
  "lorebook-keeper": "자료실",
  spotify: "음악 담당",
  "custom-tracker": "맞춤 기록",
  "persona-stats": "컨디션 기록",
  quest: "임무 일지",
  director: "편집장",
  "prose-guardian": "교열 담당",
  continuity: "사실 확인",
  cyoa: "독자 투표",
  storyboard: "콘티 담당",
  background: "무대 미술",
  expression: "표정 연출",
  beholder: "의상·분장",
  "relationship-tracker": "관계 기록",
  "hierarchical-maps": "지도 담당",
  combat: "전투 중계",
};
/** 공식 에이전트의 화면 이름 (방에 켜져 있지만 /api/agents에 줄이 없을 때 쓰는 예비 이름) */
const AGENT_FALLBACK_NAMES = {
  illustrator: "Illustrator",
  "character-tracker": "Character Tracker",
  "world-state": "World State",
  "echo-chamber": "Echo Chamber",
  html: "HTML",
  "memory-nag": "Memory Nag",
  "inventory-tracker": "Inventory Tracker",
  "lorebook-keeper": "Lorebook Keeper",
  spotify: "Music DJ",
  "custom-tracker": "Custom Tracker",
  "persona-stats": "Persona Stats",
  quest: "Quest Tracker",
};
/** 에이전트 목록에 섞여 있어도 편집부에 싣지 않는 것: 기능 방식 꾸러미, 개인 모듈 */
const AGENT_EXCLUDE = [/^long-term-memory/, /^conversation-calls/, /^gacha-forge/, /^mod-/, /^home-/, /^conversation-/];
const isCustomAgentType = (type) => /^custom-(?!tracker$)/.test(type);
const isExcludedAgent = (type) => AGENT_EXCLUDE.some((re) => re.test(type));

// ── 작은 도우미 ──
const asObject = (value) => {
  if (value && typeof value === "object") return value;
  if (typeof value === "string" && value) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
};
const asArray = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.startsWith("[")) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};
const add = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole > 0 ? round1((part / whole) * 100) : 0);

function hangulRatio(text) {
  let hangul = 0;
  let latin = 0;
  for (const ch of text || "") {
    if (ch >= "가" && ch <= "힣") hangul++;
    else if (/[A-Za-z]/.test(ch)) latin++;
  }
  return hangul + latin ? hangul / (hangul + latin) : 1;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      out[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return out;
}

// ── 4-1. 가져온 메시지 ──
// 엔진 통계와 같은 단어 세기: 한글·한자·가나는 글자 하나가 단어 하나
const CJK = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]";
const WORD_RE = new RegExp(`${CJK}|(?:(?!${CJK})[\\p{L}\\p{N}\\p{M}])+(?:['’\\-](?:(?!${CJK})[\\p{L}\\p{N}\\p{M}])+)*`, "gu");
function countWords(text) {
  if (!text) return 0;
  const found = text.match(WORD_RE);
  return found ? found.length : 0;
}
const firstDayCount = (stats) => {
  let first = null;
  for (const d of stats.messagesPerDay || []) if (d.count > 0 && (!first || d.date < first.date)) first = d;
  return first ? first.count : 0;
};
/** (가) 통째로 가져온 방: 하루뿐 + 50개 이상 + 메시지 하나에 1초도 안 걸림 */
const isWholeImport = (stats) =>
  stats.activeDays === 1 && stats.totalMessages >= 50 && (stats.playTime?.totalMs ?? 0) < stats.totalMessages * 1000;
/** (나) 의심 가는 방: 첫날이 50개 이상이고, 손으로 치기엔 너무 빠르거나 평소 속도로는 하루에 다 못 쓰는 방 */
function isSuspectImport(stats) {
  if (isWholeImport(stats)) return false;
  const first = firstDayCount(stats);
  if (first < 50) return false;
  const ms = stats.playTime?.totalMs ?? 0;
  if (ms < first * 10000) return true;
  const later = stats.totalMessages - first;
  return later >= 1 && first * (ms / later) > DAY_MS;
}
const VISIBILITY_FLAGS = ["hiddenFromUser", "commandOnly", "roleplayPrivateOnly"];
const firstLine = (text) => {
  if (typeof text !== "string") return "";
  const line = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};
/**
 * 메시지 하나에서 셈에 필요한 것만 남긴다. 본문은 세고 바로 버린다(메모리).
 * detail이면 자세히 읽기에 쓰는 칸(모델·페르소나·리롤·번역·첨부)도 남긴다.
 */
function slimMessage(m, detail = false) {
  const extra = asObject(m.extra);
  const text = typeof m.content === "string" ? m.content : "";
  const out = {
    id: m.id,
    at: m.createdAt,
    t: Date.parse(m.createdAt),
    role: m.role,
    cid: m.characterId || null,
    words: text.trim() ? countWords(text) : -1, // -1 = 본문이 없는 메시지
    hidden: VISIBILITY_FLAGS.some((flag) => extra[flag] === true),
  };
  if (!detail) return out;
  out.swipe = Number(m.swipeCount) || 0;
  const gen = extra.generationInfo && typeof extra.generationInfo === "object" ? extra.generationInfo : null;
  if (gen) {
    out.gen = true;
    if (typeof gen.model === "string" && gen.model.trim()) out.model = gen.model.trim();
    if (gen.durationMs > 0) out.dur = gen.durationMs;
  }
  const persona = extra.personaSnapshot;
  if (persona && typeof persona === "object" && persona.personaId) {
    const avatar = typeof persona.avatarUrl === "string" && persona.avatarUrl && !persona.avatarUrl.startsWith("data:") ? persona.avatarUrl : null;
    out.persona = { id: String(persona.personaId), name: typeof persona.name === "string" ? persona.name : "", desc: firstLine(persona.description), avatar };
  }
  if (typeof extra.translation === "string" && extra.translation.trim()) out.tr = true;
  // 삽화가 붙은 것(갤러리 그림)은 내가 보낸 사진이 아니다
  if (Array.isArray(extra.attachments)) out.photos = extra.attachments.filter((a) => a && !a.galleryId).length;
  return out;
}
/** 시간 순으로 세우고, 가져온 덩어리(앞 메시지와 1초 안쪽으로 10개 이상 이어진 것)에 표를 한다 */
function markImported(slims) {
  const list = slims
    .filter((x) => x && x.role !== "system" && Number.isFinite(x.t))
    .sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  let start = 0;
  for (let i = 1; i <= list.length; i++) {
    if (i < list.length && list[i].t - list[i - 1].t < 1000) continue;
    if (i - start >= 10) for (let k = start; k < i; k++) list[k].imp = true;
    start = i;
  }
  return list;
}
const speakerKey = (x) => (x.role === "user" ? "user" : x.role === "narrator" ? "narrator" : `character:${x.cid || "primary"}`);
/** 통계에서 뺄 값과, 남은 메시지로 다시 잡은 값 */
function importFixOf(list, tzOffset) {
  const fix = { count: 0, days: {}, speakers: {}, firstAt: null, lastAt: null, longest: {} };
  for (const x of list) {
    if (x.words < 0 || x.hidden) continue;
    const key = speakerKey(x);
    if (x.imp) {
      fix.count++;
      const date = localParts(x.at, tzOffset).date;
      fix.days[date] = (fix.days[date] || 0) + 1;
      const sp = (fix.speakers[key] ||= { messages: 0, words: 0 });
      sp.messages++;
      sp.words += x.words;
    } else {
      if (!fix.firstAt) fix.firstAt = x.at;
      fix.lastAt = x.at;
      if (!fix.longest[key] || x.words > fix.longest[key].words) fix.longest[key] = { words: x.words, messageId: x.id };
    }
  }
  return fix;
}
/**
 * 한 방의 메시지에서 가져온 덩어리를 찾아, 통계에서 뺄 값과 남은 메시지로 다시 잡은 값을 돌려준다.
 */
function findImported(messages, tzOffset) {
  return importFixOf(markImported(messages.map((m) => slimMessage(m))), tzOffset);
}
/**
 * 자세히 읽기: 한 방의 집계(가져온 메시지·안 보이는 메시지는 뺀다). 저장소에 남기므로 작게.
 * hours = 내 메시지를 4시간씩 여섯 칸으로, latest.s = 오전 6시부터 잰 분(클수록 늦은 시각)
 */
function detailOf(list, tzOffset) {
  const d = { my: 0, hours: [0, 0, 0, 0, 0, 0], latest: null, personas: {}, models: {}, ans: 0, ng: 0, max: null, one: 0, tr: 0, ghost: 0, photos: 0, longest: { user: null, char: null } };
  for (const x of list) {
    if (x.imp || x.hidden) continue;
    if (x.role === "user" && x.photos) d.photos += x.photos;
    if (x.words < 0) continue;
    if (x.tr) d.tr++;
    if (x.role === "user") {
      d.my++;
      const lp = localParts(x.at, tzOffset);
      d.hours[Math.floor(lp.hour / 4)]++;
      const late = (lp.hour * 60 + lp.minute + 1080) % 1440;
      if (!d.latest || late > d.latest.s) d.latest = { s: late, at: x.at, id: x.id };
      if (x.gen) d.ghost++;
      if (x.persona) {
        const p = (d.personas[x.persona.id] ||= { n: 0 });
        p.n++;
        p.name = x.persona.name;
        p.desc = x.persona.desc;
        p.avatar = x.persona.avatar;
        p.at = x.at;
      }
      if (!d.longest.user || x.words > d.longest.user.w) d.longest.user = { w: x.words, id: x.id, at: x.at };
    } else if (x.role === "assistant") {
      d.ans++;
      const takes = Math.max(1, x.swipe || 0);
      d.ng += takes - 1;
      if (takes <= 1) d.one++;
      if (!d.max || takes > d.max.n) d.max = { n: takes, id: x.id };
      if (x.model && !/^test-provider\//i.test(x.model)) {
        const m = (d.models[x.model] ||= { n: 0, w: 0, d: 0, dn: 0 });
        m.n++;
        m.w += x.words;
        if (x.dur) {
          m.d += x.dur;
          m.dn++;
        }
      }
      if (!d.longest.char || x.words > d.longest.char.w) d.longest.char = { w: x.words, id: x.id, at: x.at, cid: x.cid };
    }
  }
  return d;
}
/** 모델 이름 표기를 하나로 묶는다: 연결 이름표·날짜·preview 꼬리를 떼고, 5.5와 5-5를 같게 */
const MODEL_WORDS = { gpt: "GPT", glm: "GLM", ai: "AI", xl: "XL", r1: "R1" };
function modelLabel(raw) {
  let key = String(raw).trim().toLowerCase().split("/").pop();
  key = key
    .replace(/[:@].*$/, "")
    .replace(/[_\s]+/g, "-")
    .replace(/(\d)\.(\d)/g, "$1-$2")
    .replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2}|\d{2}-\d{2})$/, "")
    .replace(/-(?:preview|latest|exp|experimental)$/, "")
    .replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2}|\d{2}-\d{2})$/, "");
  const words = [];
  for (const part of key.split("-").filter(Boolean)) {
    const last = words[words.length - 1];
    if (/^\d{1,2}$/.test(part) && last && /^\d{1,2}$/.test(last)) words[words.length - 1] = `${last}.${part}`;
    else words.push(part);
  }
  const name = words.map((w) => MODEL_WORDS[w] || (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
  return { key, name: name || String(raw) };
}
const HOUR_TITLES = ["모두가 잠든 뒤에 시작됐다", "하루를 여는 한 장면", "오전의 연재", "점심 먹고 한 편 더", "해 질 무렵의 이야기", "밤이 깊을수록 길어졌다"];

// ── 읽기 ──
/**
 * 가볍게 읽기에 필요한 것을 모두 받아 온다.
 * @param api {{ get(path: string): Promise<any> }}
 * @param opts {{ tz: string, tzOffset: number, onProgress?: (p) => void, resume?: object, signal?: {aborted:boolean} }}
 * resume: 앞서 읽다 만 묶음(perChat). 읽은 방은 건너뛴다.
 */
/** 서버 메모리 여유(MB) = 한도 − 힙. 알 수 없으면 null (13장) */
async function readHeadroom(api) {
  try {
    const m = (await api.get("/api/health"))?.memory;
    if (!m || !(m.heapLimitMiB > 0) || !(m.heapUsedMiB >= 0)) return null;
    return Math.round(m.heapLimitMiB - m.heapUsedMiB);
  } catch {
    return null;
  }
}
/** 여유 기준값(MB): 발행을 시작할 때 / 방 하나를 읽기 전. 모자라면 waitMs 간격으로 tries번 더 본다 */
// page = 방 하나의 메시지를 나눠 받는 사이에 보는 기준(그 방 묶음은 이미 올라와 있다)
const MEMORY = { start: 420, room: 330, page: 120, waitMs: 3000, tries: 15 };
const MESSAGE_PAGE = 50; // 한 번에 받는 메시지 수. 응답이 4MB를 넘으면 압축이 안 돼서 작게 나눈다
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 14장. 바뀐 방만 다시 읽기 ──
/** 저장해 두는 방별 결과의 형식. 바뀌면 저장된 것은 버린다 */
const CACHE_VERSION = 2; // 2: 0.6.4까지는 서버 오류가 0건으로 남을 수 있었다 → 업데이트 뒤 첫 발행 때 전부 다시 읽는다(19장 1번). 보관된 호의 FORMAT_VERSION과는 따로다
const mark = (v) => (typeof v === "string" && v ? v : null);
/** 저장된 방 결과를 그대로 써도 되는가: 이번 발행에서 읽은 것이거나, 방 목록의 두 시각이 그때와 같을 때 */
function usable(entry, chat, rule) {
  if (!entry || !entry.stats) return false;
  if (rule.runId && entry.run === rule.runId) return true;
  if (rule.reuse === false) return false;
  // 콘보를 뺀 발행에서는 콘보 방을 가볍게만 읽는다(메시지를 안 받는다). 그 결과는 콘보를 넣는 발행에 못 쓴다
  const convoOut = rule.convo === false && chat.mode === "conversation";
  if (entry.skipped && !convoOut) return false;
  if (rule.mode === "detail" && entry.mode !== "detail" && !convoOut) return false;
  return entry.lastMessageAt === mark(chat.lastMessageAt) && entry.updatedAt === mark(chat.updatedAt);
}
/** 방 목록과 저장된 결과로: 그대로 쓸 방 수 / 새로 읽을 방 수 */
function planRead(chats, perChat, rule = {}) {
  let keep = 0;
  let read = 0;
  for (const chat of chats || []) usable(perChat?.[chat.id], chat, rule) ? keep++ : read++;
  return { keep, read };
}

/**
 * opts에 더: chats(이미 받은 방 목록 — 한 번만 받는다), reuse(false면 전부 다시 읽기), runId(이번 발행의 표)
 */
async function readRooms(source, opts) {
  // 요청 사이를 띄운다(opts.pace ms). 메시지를 나눠 받으면 요청이 수백 번이라 서버의 분당 요청 제한에 닿는다
  let lastCall = 0;
  const api = {
    get: async (path) => {
      const wait = (opts.pace || 0) - (Date.now() - lastCall);
      if (wait > 0) await pause(wait);
      lastCall = Date.now();
      return source.get(path);
    },
  };
  // 「없음」으로 쳐도 되는 것은 404뿐이다. 그 밖의 오류(401·403·5xx·429)는 빈 값으로 넘기면 빈 방·0건으로 적히므로 멈춘다(18장 3번)
  const soft = (error) => !!error && error.status === 404;
  const q = `tz=${encodeURIComponent(opts.tz)}&tzOffset=${encodeURIComponent(opts.tzOffset)}`;
  const progress = opts.onProgress || (() => {});
  // 404만 빈 값으로 넘기고, 그 밖에는 멈춘다(빈 방으로 적히지 않게)
  const safe = async (path, fallback) => {
    try {
      return await api.get(path);
    } catch (error) {
      if (!soft(error)) throw error;
      return fallback;
    }
  };
  const memory = opts.memory === false ? null : { ...MEMORY, ...(opts.memory || {}) };
  let watching = !!memory;
  let stopped = null;

  const chats = Array.isArray(opts.chats) ? opts.chats : await api.get("/api/chats");
  const agents = await safe("/api/agents", []);

  const characters = [];
  for (let offset = 0; offset < 100000; ) {
    const page = await api.get(`/api/characters?offset=${offset}`);
    const items = Array.isArray(page) ? page : page.items || [];
    characters.push(...items);
    if (Array.isArray(page) || !page.hasMore || !items.length) break;
    offset += items.length;
  }

  // 저장된 결과 가운데 그대로 쓸 것만 옮긴다. 목록에서 사라진 방과 바뀐 방의 결과는 버린다.
  const detailMode = opts.mode === "detail";
  const rule = { reuse: opts.reuse, runId: opts.runId || null, mode: detailMode ? "detail" : "light", convo: opts.convo };
  // 한 방의 메시지를 끝까지 나눠 받는다. 돌려주는 값: 줄인 목록 / null(사람이 멈춤) / false(메모리가 모자라 멈춤)
  let lastFree = null;
  const readMessages = async (id, chat) => {
    const all = [];
    let before = "";
    for (let page = 1; page < 100000; page++) {
      const got = await api.get(`/api/chats/${id}/messages?limit=${MESSAGE_PAGE}${before ? `&before=${encodeURIComponent(before)}` : ""}`);
      const items = Array.isArray(got) ? got : got?.messages || got?.items || [];
      if (!items.length) break;
      let oldest = items[0];
      for (const m of items) {
        if (m.createdAt < oldest.createdAt || (m.createdAt === oldest.createdAt && m.id < oldest.id)) oldest = m;
        all.push(slimMessage(m, detailMode));
      }
      progress({ done, total, chatId: chat.id, chatName: chat.name, perChat, checking: true, got: all.length });
      if (items.length < MESSAGE_PAGE) break;
      if (opts.signal?.aborted) return null;
      // 메시지 요청에도 같은 감시를 건다(13장): 다섯 쪽마다 여유를 본다
      if (watching && page % 5 === 0) {
        let free = await readHeadroom(api);
        for (let t = 0; free !== null && free < memory.page && t < memory.tries && !opts.signal?.aborted; t++) {
          progress({ done, total, chatId: chat.id, chatName: chat.name, perChat, waiting: true, free });
          await pause(memory.waitMs);
          free = await readHeadroom(api);
        }
        if (free !== null && free < memory.page) {
          lastFree = free;
          return false;
        }
      }
      before = `${oldest.createdAt}|${encodeURIComponent(oldest.id)}`;
    }
    return all;
  };
  const old = opts.resume?.perChat || {};
  const perChat = {};
  const need = [];
  for (const chat of chats) {
    if (usable(old[chat.id], chat, rule)) perChat[chat.id] = old[chat.id];
    else need.push(chat);
  }
  const readThisRun = () => (rule.runId ? Object.values(perChat).filter((e) => e.run === rule.runId).length : 0);
  var done = readThisRun();
  var total = done + need.length; // 이번 발행에서 새로 읽는 방 수
  // 한 번에 한 방씩. 엔진은 무엇을 읽든 그 방 묶음을 통째로 메모리에 올린다(13장)
  for (const chat of need) {
    if (opts.signal?.aborted) break;
    if (watching) {
      let free = await readHeadroom(api);
      for (let t = 0; free !== null && free < memory.room && t < memory.tries && !opts.signal?.aborted; t++) {
        progress({ done, total, chatId: chat.id, chatName: chat.name, perChat, waiting: true, free });
        await pause(memory.waitMs);
        free = await readHeadroom(api);
      }
      if (free === null) watching = false; // 여유를 알려 주지 않는 서버
      else if (free < memory.room) {
        stopped = { reason: "memory", free, done, total };
        break;
      }
    }
    const id = encodeURIComponent(chat.id);
    const stats = await safe(`/api/chat-insights/chats/${id}/stats?${q}`, null);
    const [gallery, echo, customRuns] = await Promise.all([
      safe(`/api/gallery/${id}`, []),
      safe(`/api/agents/echo-messages/${id}`, []),
      safe(`/api/agents/runs/${id}/custom?limit=200`, []),
    ]);
    // 가볍게 읽기는 4-1 (나)의 의심 가는 방만, 자세히 읽기는 모든 방의 메시지를 받는다.
    // 콘보를 뺐으면 콘보 방의 메시지는 받지 않는다.
    const convoOut = opts.convo === false && chat.mode === "conversation";
    const wantDetail = detailMode && !convoOut;
    let importFix = null;
    let detail = null;
    let skipped = false;
    let readDetail = wantDetail;
    if (stats && (wantDetail ? stats.totalMessages > 0 : isSuspectImport(stats))) {
      if (convoOut) skipped = true;
      else {
        progress({ done, total, chatId: chat.id, chatName: chat.name, perChat, checking: true, got: 0, of: stats.totalMessages });
        try {
          const slims = await readMessages(id, chat);
          if (slims === null) break;
          if (slims === false) {
            stopped = { reason: "memory", free: lastFree, done, total };
            break;
          }
          const list = markImported(slims);
          importFix = importFixOf(list, opts.tzOffset);
          if (wantDetail) detail = detailOf(list, opts.tzOffset);
        } catch (error) {
          if (!soft(error)) throw error;
          importFix = null; // 못 받으면 가져온 것이 없다고 치고, 자세한 집계는 다음 발행 때 다시 읽는다
          readDetail = false;
        }
      }
    }
    // 줄여서 남긴다(14장 2번): 그림은 장 수 + 최신 6장, 가장 긴 메시지 미리보기는 판정만
    const pictures = (Array.isArray(gallery) ? gallery : [])
      .filter((g) => g.provider === "image_generation")
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const runs = {};
    for (const r of Array.isArray(customRuns) ? customRuns : []) if (r?.agentType) runs[r.agentType] = (runs[r.agentType] || 0) + 1;
    const slim = stats && stats.longestMessage ? { ...stats, longestMessage: { ...stats.longestMessage, preview: undefined } } : stats;
    perChat[chat.id] = {
      run: rule.runId,
      mode: readDetail ? "detail" : "light",
      ...(skipped ? { skipped: true } : {}),
      ...(detail ? { detail } : {}),
      lastMessageAt: mark(chat.lastMessageAt),
      updatedAt: mark(chat.updatedAt),
      stats: slim,
      korean: hangulRatio(stats?.longestMessage?.preview || "") >= 0.5,
      importFix,
      gallery: { count: pictures.length, latest: pictures.slice(0, 6).map((g) => ({ url: g.url, createdAt: g.createdAt })) },
      echo: new Set((Array.isArray(echo) ? echo : []).map((e) => e.timestamp)).size,
      runs,
    };
    done++;
    progress({ done, total, chatId: chat.id, chatName: chat.name, perChat });
  }

  return { chats, agents: Array.isArray(agents) ? agents : [], characters, perChat, stopped, fresh: rule.runId ? readThisRun() : need.length, kept: chats.length - total };
}

// ── 셈 ──
/**
 * 읽어 온 재료 → 결과 묶음(확장 저장소에 넣는 모양).
 * @param raw readLight의 결과
 * @param opts {{ tz: string, tzOffset: number, now?: number, mode?: "light" | "detail" }}
 */
function buildIssue(raw, opts) {
  const now = opts.now ?? Date.now();
  const today = localParts(new Date(now).toISOString(), opts.tzOffset).date;
  const { agents, characters, perChat } = raw;
  // 4-4. 콘보를 빼면 콘보 방은 처음부터 없는 방으로 친다
  const includeConvo = opts.convo !== false;
  const convoChats = raw.chats.filter((c) => c.mode === "conversation");
  const hasConvoRooms = convoChats.some((c) => perChat[c.id]?.stats?.totalMessages > 0);
  const chats = includeConvo ? raw.chats : raw.chats.filter((c) => c.mode !== "conversation");

  // 캐릭터 이름·그림
  const charInfo = new Map();
  for (const row of characters) {
    const data = asObject(row.data);
    charInfo.set(row.id, { name: data.name || "", avatar: row.avatarPath || null, deleted: false });
  }
  for (const chat of chats) {
    const snaps = asObject(asObject(chat.metadata).archivedCharacterSnapshots);
    for (const [id, snap] of Object.entries(snaps)) {
      if (charInfo.has(id) || !snap) continue;
      charInfo.set(id, { name: snap.name || "", avatar: snap.avatarUrl || null, deleted: true });
    }
  }

  // 방 묶음
  const rooms = [];
  for (const chat of chats) {
    const entry = perChat[chat.id];
    const original = entry?.stats;
    if (!original || !original.totalMessages) continue;
    // 4-1. 가져온 메시지를 뺀 통계를 만든다. 남은 메시지가 그 방의 보통 메시지다.
    let stats = original;
    let importedCount = 0;
    let importedDays = [];
    const fix = entry.importFix;
    if (isWholeImport(original)) {
      importedCount = original.totalMessages;
      importedDays = (original.messagesPerDay || []).filter((d) => d.count > 0);
      stats = { ...original, totalMessages: 0, totalWords: 0, speakers: [], messagesPerDay: [], longestMessage: null };
    } else if (fix && fix.count > 0) {
      importedCount = fix.count;
      importedDays = Object.entries(fix.days).map(([date, count]) => ({ date, count }));
      const speakers = (original.speakers || [])
        .map((sp) => {
          const cut = fix.speakers[sp.key];
          if (!cut) return sp;
          return { ...sp, messages: sp.messages - cut.messages, words: sp.words - cut.words, longestWords: fix.longest[sp.key]?.words ?? 0 };
        })
        .filter((sp) => sp.messages > 0);
      const perDay = (original.messagesPerDay || [])
        .map((d) => ({ date: d.date, count: d.count - (fix.days[d.date] || 0) }))
        .filter((d) => d.count > 0);
      const longest = Object.entries(fix.longest)
        .filter(([key]) => key !== "narrator")
        .reduce((best, [, v]) => (!best || v.words > best.words ? v : best), null);
      stats = {
        ...original,
        totalMessages: original.totalMessages - fix.count,
        totalWords: speakers.reduce((sum, sp) => sum + sp.words, 0),
        speakers,
        messagesPerDay: perDay,
        activeDays: perDay.length,
        firstMessageAt: fix.firstAt,
        lastMessageAt: fix.lastAt,
        longestMessage: longest
          ? { messageId: longest.messageId, messageNumber: null, words: longest.words, preview: original.longestMessage?.preview || "" }
          : null,
      };
    }
    const charSpeakers = [];
    let user = { messages: 0, words: 0, longestWords: 0 };
    for (const sp of stats.speakers || []) {
      if (sp.key === "user" || sp.role === "user") {
        user = {
          messages: user.messages + sp.messages,
          words: user.words + sp.words,
          longestWords: Math.max(user.longestWords, sp.longestWords),
        };
      } else if (typeof sp.key === "string" && sp.key.startsWith("character:")) {
        charSpeakers.push({ id: sp.key.slice("character:".length), name: sp.name, ...sp });
      }
    }
    const charMessages = charSpeakers.reduce((sum, sp) => sum + sp.messages, 0);
    rooms.push({
      chat,
      id: chat.id,
      name: chat.name,
      mode: chat.mode,
      meta: asObject(chat.metadata),
      characterIds: asArray(chat.characterIds),
      stats,
      play: original.playTime || { totalMs: 0, sittings: 0, longestSittingMs: 0 },
      importedCount,
      importedDays,
      user,
      charSpeakers,
      charMessages,
      days: (stats.messagesPerDay || []).filter((d) => d.count > 0).sort((a, b) => (a.date < b.date ? -1 : 1)),
      entry,
    });
  }
  const live = rooms.filter((r) => r.stats.totalMessages > 0);
  const importedRooms = rooms.filter((r) => r.importedCount > 0);

  // 4-1·4-4. 고친 날짜표: 가져온 메시지와 (콘보를 뺐으면) 콘보 방의 메시지를 날짜마다 뺀다
  // 방마다 받은 날짜별 개수(가져온 메시지는 이미 뺀 값)를 더한다. 전체 요약은 부르지 않는다(13장)
  const dayTable = new Map();
  for (const room of live) for (const d of room.days) dayTable.set(d.date, (dayTable.get(d.date) || 0) + d.count);
  const dates = [...dayTable.keys()].filter((d) => dayTable.get(d) > 0).sort();
  if (!dates.length || !live.length) {
    return { formatVersion: FORMAT_VERSION, publishedAt: new Date(now).toISOString(), empty: true, pages: [] };
  }
  const firstDay = dates[0];
  const lastDay = dates[dates.length - 1];
  const periodDays = dayNum(lastDay) - dayNum(firstDay) + 1;
  const activeRatio = dates.length / periodDays;
  const streak = longestStreak(dates);
  const busiest = dates.reduce((best, d) => (dayTable.get(d) > best.count ? { date: d, count: dayTable.get(d) } : best), {
    date: null,
    count: 0,
  });

  // 4-2. 기본 값
  const totalMessages = live.reduce((sum, r) => sum + r.stats.totalMessages, 0);
  const userMessages = live.reduce((sum, r) => sum + r.user.messages, 0);
  const userWords = live.reduce((sum, r) => sum + r.user.words, 0);

  // 캐릭터 합치기
  const chars = new Map();
  for (const room of live) {
    for (const sp of room.charSpeakers) {
      let c = chars.get(sp.id);
      if (!c) {
        const info = charInfo.get(sp.id);
        c = {
          id: sp.id,
          name: info?.name || sp.name || "",
          avatar: info?.avatar || null,
          deleted: info ? info.deleted : true,
          messages: 0,
          words: 0,
          longestWords: 0,
          longestRoomId: null,
          firstAt: null,
          lastAt: null,
          lastRoomId: null,
          rooms: 0,
          days: new Set(),
        };
        chars.set(sp.id, c);
      }
      c.messages += sp.messages;
      c.words += sp.words;
      if (sp.longestWords > c.longestWords) {
        c.longestWords = sp.longestWords;
        c.longestRoomId = room.id;
      }
      c.rooms += 1;
      const first = room.stats.firstMessageAt;
      const last = room.stats.lastMessageAt;
      if (first && (!c.firstAt || first < c.firstAt)) c.firstAt = first;
      if (last && (!c.lastAt || last > c.lastAt)) {
        c.lastAt = last;
        c.lastRoomId = room.id;
      }
      for (const d of room.days) c.days.add(d.date);
    }
  }
  const ranked = [...chars.values()].filter((c) => c.messages > 0).sort((a, b) => b.messages - a.messages);
  const allCharMessages = ranked.reduce((sum, c) => sum + c.messages, 0);
  const allCharWords = ranked.reduce((sum, c) => sum + c.words, 0);
  const charCard = (c) => {
    const first = c.firstAt ? localParts(c.firstAt, opts.tzOffset).date : null;
    return {
      id: c.id,
      name: c.name,
      avatar: c.avatar,
      deleted: c.deleted,
      messages: c.messages,
      share: pct(c.messages, allCharMessages),
      firstDate: first,
      streakDays: longestStreak([...c.days].sort()).days,
      daysSinceFirst: first ? dayNum(today) - dayNum(first) + 1 : null,
      lastRoomId: c.lastRoomId,
    };
  };
  const roomLabel = (room) => {
    const names = room.charSpeakers.length
      ? [...room.charSpeakers].sort((a, b) => b.messages - a.messages).map((sp) => chars.get(sp.id)?.name || sp.name)
      : room.characterIds.map((id) => charInfo.get(id)?.name).filter(Boolean);
    return { chatId: room.id, chatName: room.name, characterName: names[0] || room.name, characterNames: names };
  };

  // 영어 위주 판정
  let koWords = 0;
  let enWords = 0;
  for (const room of live) {
    const korean = typeof room.entry.korean === "boolean" ? room.entry.korean : hangulRatio(room.stats.longestMessage?.preview || "") >= 0.5;
    if (korean) koWords += room.stats.totalWords;
    else enWords += room.stats.totalWords;
  }
  const mostlyEnglish = enWords > koWords;

  // P.02 첫 만남
  const firstRoom = live.reduce((best, r) =>
    r.stats.firstMessageAt && (!best || r.stats.firstMessageAt < best.stats.firstMessageAt) ? r : best, null);
  const firstParts = localParts(firstRoom.stats.firstMessageAt, opts.tzOffset);
  const firstCharId = [...firstRoom.charSpeakers].sort((a, b) => b.messages - a.messages)[0]?.id || firstRoom.characterIds[0] || null;
  const firstChar = firstCharId ? chars.get(firstCharId) || charInfo.get(firstCharId) : null;
  const p02 = {
    date: firstParts.date,
    hour: firstParts.hour,
    minute: firstParts.minute,
    ...roomLabel(firstRoom),
    characterId: firstCharId,
    characterName: firstChar?.name || roomLabel(firstRoom).characterName,
    avatar: firstChar?.avatar || null,
    roomMessages: firstRoom.stats.totalMessages,
    roomDays: firstRoom.days.length,
    lastDate: firstRoom.days.length ? firstRoom.days[firstRoom.days.length - 1].date : null,
  };

  // P.03 연간 결산
  const monthKeys = [...new Set(dates.map((d) => d.slice(0, 7)))].sort();
  const months = monthKeys.map((key) => ({ key, month: +key.slice(5, 7), messages: 0, chats: 0, top: [] }));
  const monthIndex = new Map(months.map((m, i) => [m.key, i]));
  for (const d of dates) months[monthIndex.get(d.slice(0, 7))].messages += dayTable.get(d);
  const monthChar = months.map(() => new Map());
  for (const room of live) {
    const perMonth = new Map();
    for (const d of room.days) add(perMonth, d.date.slice(0, 7), d.count);
    for (const [key, count] of perMonth) {
      const i = monthIndex.get(key);
      if (i === undefined) continue;
      months[i].chats += 1;
      if (!room.charMessages) continue;
      // 방의 그 달 메시지 가운데 캐릭터 몫을, 캐릭터별 메시지 비율로 나눈다
      const charPart = count * (room.charMessages / room.stats.totalMessages);
      for (const sp of room.charSpeakers) add(monthChar[i], sp.id, charPart * (sp.messages / room.charMessages));
    }
  }
  months.forEach((m, i) => {
    m.top = [...monthChar[i].entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, count]) => ({ id, name: chars.get(id)?.name || "", avatar: chars.get(id)?.avatar || null, messages: Math.round(count) }));
  });
  const busiestMonth = months.reduce((best, m) => (m.messages > best.messages ? m : best), months[0]);
  const longestRoom = live.reduce((best, r) => (r.days.length > best.days.length ? r : best), live[0]);
  const p03 = {
    title: activityTitle(activeRatio),
    firstDay,
    totalMessages,
    activeDays: dates.length,
    periodDays,
    activeRatio: round1(activeRatio * 100),
    chats: live.length,
    characters: ranked.length,
    longestRoom: { ...roomLabel(longestRoom), days: longestRoom.days.length },
    busiestMonth: { key: busiestMonth.key, month: busiestMonth.month, messages: busiestMonth.messages },
    months,
    currentMonth: today.slice(0, 7),
  };

  // P.04 원고량
  const episodes = Math.round(userWords / EPISODE_WORDS);
  const charEpisodes = Math.round(allCharWords / EPISODE_WORDS);
  const avgUser = userMessages ? Math.round(userWords / userMessages) : 0;
  const avgChar = allCharMessages ? Math.round(allCharWords / allCharMessages) : 0;
  const longestOf = (pick) => {
    let best = null;
    for (const room of live) {
      const words = pick(room);
      if (words > 0 && (!best || words > best.words)) best = { words, room };
    }
    if (!best) return null;
    // 가볍게 읽기: 방 통계의 「가장 긴 메시지」가 바로 이 메시지일 때만 바로 갈 수 있다
    const lm = best.room.stats.longestMessage;
    const same = lm && lm.words === best.words;
    return {
      words: best.words,
      ...roomLabel(best.room),
      messageId: same ? lm.messageId : null,
      messageNumber: same ? lm.messageNumber : null,
      date: null,
    };
  };
  const longestUser = longestOf((room) => room.user.longestWords);
  const longestChar = (() => {
    const top = ranked.reduce((best, c) => (c.longestWords > (best?.longestWords || 0) ? c : best), null);
    if (!top) return null;
    const room = live.find((r) => r.id === top.longestRoomId);
    const lm = room.stats.longestMessage;
    const same = lm && lm.words === top.longestWords;
    return {
      words: top.longestWords,
      ...roomLabel(room),
      characterId: top.id,
      characterName: top.name,
      messageId: same ? lm.messageId : null,
      messageNumber: same ? lm.messageNumber : null,
      date: null,
    };
  })();
  // 자세히 읽기: 방마다 남긴 집계를 모은다
  const detailed = opts.mode === "detail";
  const D = detailed ? live.filter((r) => r.entry.detail).map((r) => ({ room: r, d: r.entry.detail })) : [];
  const dateOf = (iso) => localParts(iso, opts.tzOffset)?.date || null;
  if (detailed) {
    // 메시지를 다 읽었으니 가장 긴 메시지의 자리를 안다
    const bestOf = (side) => D.reduce((best, x) => (x.d.longest?.[side] && (!best || x.d.longest[side].w > best.hit.w) ? { hit: x.d.longest[side], room: x.room } : best), null);
    const u = bestOf("user");
    const c = bestOf("char");
    if (u && longestUser) Object.assign(longestUser, { words: u.hit.w, ...roomLabel(u.room), messageId: u.hit.id, date: dateOf(u.hit.at) });
    if (c && longestChar) {
      const who = chars.get(c.hit.cid) || charInfo.get(c.hit.cid);
      Object.assign(longestChar, { words: c.hit.w, ...roomLabel(c.room), characterId: c.hit.cid, characterName: who?.name || roomLabel(c.room).characterName, messageId: c.hit.id, date: dateOf(c.hit.at) });
    }
  }
  const p04 = {
    mostlyEnglish,
    userWords,
    episodes,
    serial: serialLabel(episodes),
    charWords: allCharWords,
    charEpisodes,
    avgUser,
    avgChar,
    ratio: avgUser ? round1(avgChar / avgUser) : null,
    longestUser,
    longestChar,
  };

  // P.05 습관
  // 방마다 잰 시간을 더한다. 세션 수는 더하면 부풀어서 쓰지 않는다(4-2, 13장).
  const play = {
    totalMs: rooms.reduce((sum, r) => sum + (r.play.totalMs || 0), 0),
    sittings: null,
    longestSittingMs: Math.max(0, ...rooms.map((r) => r.play.longestSittingMs || 0)),
  };
  const perDayMinutes = dates.length ? play.totalMs / dates.length / 60000 : 0;
  const perDayLabel = (() => {
    if (perDayMinutes < 60) return `${Math.max(1, Math.round(perDayMinutes))}분`;
    const halves = Math.round(perDayMinutes / 30);
    return `${Math.floor(halves / 2)}시간${halves % 2 ? " 반" : ""}`;
  })();
  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dates) weekdays[weekdayOf(d)] += dayTable.get(d);
  const dayTotal = weekdays.reduce((a, b) => a + b, 0);
  const topWeekday = weekdays.indexOf(Math.max(...weekdays));
  const p05 = {
    together: togetherLabel(play.totalMs),
    totalMs: play.totalMs,
    totalHours: Math.round(play.totalMs / 3600000),
    sittings: play.sittings,
    avgSittingMinutes: play.sittings ? Math.round(play.totalMs / play.sittings / 60000) : 0,
    perDay: perDayLabel,
    summed: true,
    weekdays: weekdays.map((count) => ({ count, share: pct(count, dayTotal) })),
    topWeekday,
    hours: null, // 자세히 읽기
    latest: null, // 자세히 읽기
  };
  if (detailed) {
    const buckets = [0, 0, 0, 0, 0, 0];
    let late = null;
    for (const { room, d } of D) {
      d.hours.forEach((n, i) => (buckets[i] += n));
      if (d.latest && (!late || d.latest.s > late.hit.s)) late = { hit: d.latest, room };
    }
    const sum = buckets.reduce((a, b) => a + b, 0);
    if (sum > 0) {
      const topIndex = buckets.indexOf(Math.max(...buckets));
      const topShare = pct(buckets[topIndex], sum);
      p05.hours = { buckets: buckets.map((count) => ({ count, share: pct(count, sum) })), top: topIndex, title: topShare < 25 ? "언제 펼쳐도 연재 중" : HOUR_TITLES[topIndex] };
    }
    if (late) {
      const lp = localParts(late.hit.at, opts.tzOffset);
      p05.latest = { hour: lp.hour, minute: lp.minute, date: lp.date, ...roomLabel(late.room), messageId: late.hit.id };
    }
  }

  // P.06 올해의 목소리 · P.07 올해의 얼굴 (자세히 읽기)
  let p06 = null;
  let p07 = null;
  if (detailed) {
    const tabs = { roleplay: new Map(), conversation: new Map() };
    const faces = new Map();
    let myMessages = 0;
    for (const { room, d } of D) {
      myMessages += d.my || 0;
      const tab = tabs[room.mode === "conversation" ? "conversation" : "roleplay"];
      for (const [raw, v] of Object.entries(d.models || {})) {
        const { key, name } = modelLabel(raw);
        const m = tab.get(key) || { key, name, count: 0, words: 0, ms: 0, timed: 0 };
        m.count += v.n;
        m.words += v.w;
        m.ms += v.d;
        m.timed += v.dn;
        tab.set(key, m);
      }
      for (const [id, v] of Object.entries(d.personas || {})) {
        const f = faces.get(id) || { id, name: "", desc: "", avatar: null, at: "", messages: 0, met: new Set() };
        f.messages += v.n;
        if (!f.at || v.at > f.at) Object.assign(f, { name: v.name || "", desc: v.desc || "", avatar: v.avatar || null, at: v.at });
        for (const sp of room.charSpeakers) f.met.add(sp.id);
        faces.set(id, f);
      }
    }
    const tabOf = (map) => {
      const all = [...map.values()].filter((m) => m.count > 0).sort((a, b) => b.count - a.count);
      if (!all.length) return null;
      const total = all.reduce((sum, m) => sum + m.count, 0);
      // 몇 번 안 쓴 모델이 평균으로 1등 하지 않게: 답이 10개 이상인 모델만(없으면 전부)
      const enough = all.filter((m) => m.count >= 10);
      const pool = enough.length ? enough : all;
      const chatty = pool.reduce((best, m) => (m.words / m.count > best.words / best.count ? m : best), pool[0]);
      const timed = pool.filter((m) => m.timed > 0);
      const slow = timed.length ? timed.reduce((best, m) => (m.ms / m.timed > best.ms / best.timed ? m : best), timed[0]) : null;
      return {
        total,
        list: all.slice(0, 5).map((m, i) => ({ rank: i + 1, name: m.name, count: m.count, share: pct(m.count, total) })),
        chatty: { name: chatty.name, avgWords: Math.round(chatty.words / chatty.count) },
        slow: slow ? { name: slow.name, avgSeconds: Math.round(slow.ms / slow.timed / 1000) } : null,
      };
    };
    const voiceTabs = { roleplay: tabOf(tabs.roleplay), conversation: tabOf(tabs.conversation) };
    const firstTab = voiceTabs.roleplay ? "roleplay" : voiceTabs.conversation ? "conversation" : null;
    if (firstTab) p06 = { tabs: voiceTabs, firstTab, top: { name: voiceTabs[firstTab].list[0].name, count: voiceTabs[firstTab].list[0].count } };
    const faceList = [...faces.values()].filter((f) => f.messages > 0).sort((a, b) => b.messages - a.messages);
    if (faceList.length) {
      const card = (f) => ({ id: f.id, name: f.name, desc: f.desc, avatar: f.avatar, messages: f.messages, share: Math.round(pct(f.messages, myMessages)), characters: f.met.size });
      const wide = faceList.reduce((best, f) => (f.met.size > best.met.size ? f : best), faceList[0]);
      p07 = { used: faceList.length, list: faceList.slice(0, 4).map(card), top: card(faceList[0]), widest: { name: wide.name, characters: wide.met.size } };
    }
  }

  // P.08 화보·편집부
  let pictures = 0;
  // 맛보기 6장: 최신순으로 뽑되 방마다 한 장씩 돌아가며 고른다
  const shelves = [];
  for (const room of rooms) {
    const shelf = room.entry.gallery || [];
    const list = [...(Array.isArray(shelf) ? shelf : shelf.latest || [])]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map((g) => ({ url: g.url, createdAt: g.createdAt, room: room.name }));
    pictures += Array.isArray(shelf) ? shelf.length : shelf.count || 0;
    if (list.length) shelves.push(list);
  }
  shelves.sort((a, b) => (a[0].createdAt < b[0].createdAt ? 1 : -1));
  const samples = [];
  for (let round = 0; samples.length < 6 && shelves.some((list) => list.length > round); round++) {
    for (const list of shelves) if (list[round] && samples.length < 6) samples.push(list[round]);
  }
  const agentByType = new Map(agents.map((a) => [a.type, a]));
  const assigned = new Map();
  // 메시지가 아직 없는 방도 「맡고 있는 방」이므로 방 목록 전체를 본다
  for (const chat of chats) {
    const meta = asObject(chat.metadata);
    if (meta.enableAgents !== true) continue;
    for (const type of new Set(asArray(meta.activeAgentIds))) {
      if (typeof type === "string" && !isExcludedAgent(type)) add(assigned, type);
    }
  }
  let echoCount = 0;
  const customWork = new Map();
  let runsCapped = false; // 엔진은 방마다 최근 200건까지만 준다. 꽉 찬 방이 있으면 「N번 이상」으로 적는다(18장 4번)
  for (const room of rooms) {
    echoCount += room.entry.echo || 0;
    if (Object.values(room.entry.runs || {}).reduce((a, b) => a + b, 0) >= 200) runsCapped = true;
    for (const [type, count] of Object.entries(room.entry.runs || {})) add(customWork, type, count);
  }
  const staff = [...assigned.entries()]
    .map(([type, roomsCount]) => {
      const custom = isCustomAgentType(type);
      const name = agentByType.get(type)?.name || AGENT_FALLBACK_NAMES[type] || type;
      let note = null;
      if (type === "illustrator" && pictures > 0) note = { kind: "pictures", count: pictures };
      else if (type === "echo-chamber" && echoCount > 0) note = { kind: "echo", count: echoCount };
      else if (custom && customWork.get(type) > 0) note = { kind: "runs", count: customWork.get(type), ...(runsCapped ? { more: true } : {}) };
      return { type, name, title: custom ? "객원 기자" : AGENT_TITLES[type] || null, custom, rooms: roomsCount, note };
    })
    .sort((a, b) => b.rooms - a.rooms || a.name.localeCompare(b.name));
  let rank = 0;
  staff.forEach((s, i) => {
    if (i === 0 || s.rooms !== staff[i - 1].rooms) rank = i + 1;
    s.rank = rank;
  });
  const p08 = { pictures, samples: samples.slice(0, 6).map((g) => ({ url: g.url, room: g.room })), staff };

  // P.09 단신
  let reunion = null;
  // 방이 아니라 캐릭터로 잰다: 그 캐릭터가 나온 모든 방의 대화한 날을 합친 뒤 가장 길게 빈 곳
  for (const c of ranked) {
    const days = [...c.days].sort();
    for (let i = 1; i < days.length; i++) {
      const gap = dayNum(days[i]) - dayNum(days[i - 1]);
      if (gap > 1 && (!reunion || gap > reunion.days)) {
        const room = live.find((r) => r.id === c.lastRoomId);
        reunion = { days: gap, from: days[i - 1], to: days[i], chatId: c.lastRoomId, chatName: room?.name || "", characterName: c.name, characterId: c.id };
      }
    }
  }
  // 스쳐 간 인연: 캐릭터 메시지가 10개 미만인 캐릭터. 첫 메시지가 발행 7일 안쪽이면 뺀다(아직 시작일 수 있다)
  const passing = ranked.filter((c) => {
    if (c.messages >= 10) return false;
    const first = c.firstAt ? localParts(c.firstAt, opts.tzOffset).date : null;
    return !first || dayNum(today) - dayNum(first) >= 7;
  }).length;
  const modeCount = new Map();
  for (const room of live) add(modeCount, room.mode === "conversation" ? "conversation" : "roleplay", room.stats.totalMessages);
  const p09 = {
    busiestDay: busiest,
    streak,
    marathonMs: play.longestSittingMs,
    marathonHours: Math.round(play.longestSittingMs / 3600000),
    reunion,
    passing,
    imported: importedRooms.length
      ? { rooms: importedRooms.length, messages: importedRooms.reduce((sum, r) => sum + r.importedCount, 0) }
      : null,
    modes:
      modeCount.get("roleplay") && modeCount.get("conversation")
        ? {
            roleplay: { messages: modeCount.get("roleplay"), share: Math.round(pct(modeCount.get("roleplay"), totalMessages)) },
            conversation: {
              messages: modeCount.get("conversation"),
              share: 100 - Math.round(pct(modeCount.get("roleplay"), totalMessages)),
            },
          }
        : null,
    // 자세히 읽기
    retakes: null,
    oneTake: null,
    translated: null,
    ghostwritten: null,
    photos: null,
  };
  if (detailed) {
    const sumOf = (key) => D.reduce((sum, x) => sum + (x.d[key] || 0), 0);
    const answers = sumOf("ans");
    const most = D.reduce((best, x) => (x.d.max && (!best || x.d.max.n > best.hit.n) ? { hit: x.d.max, room: x.room } : best), null);
    p09.retakes = { total: sumOf("ng"), max: most ? most.hit.n : 0, chatId: most?.room.id || null, messageId: most?.hit.id || null };
    p09.oneTake = answers ? Math.floor(pct(sumOf("one"), answers)) : null;
    p09.translated = sumOf("tr");
    p09.ghostwritten = sumOf("ghost");
    p09.photos = sumOf("photos");
  }

  // P.10~P.12
  const top = ranked[0] ? charCard(ranked[0]) : null;
  const p10 = {
    characters: ranked.length,
    over50: ranked.filter((c) => c.messages > 50).length,
    topShare: top?.share ?? 0,
  };
  let personTitle = "올해의 인연";
  if (top) {
    const lastQuarterStart = dayNum(lastDay) - Math.floor(periodDays / 4);
    if (top.id === p02.characterId) personTitle = "처음부터 끝까지";
    else if (top.share >= 30) personTitle = "독보적인 1위";
    else if (top.streakDays >= 8) personTitle = "한결같은 단골";
    else if (top.firstDate && dayNum(top.firstDate) > lastQuarterStart) personTitle = "늦게 와서 1등";
  }
  const p11 = top ? { ...top, title: personTitle } : null;
  const p12 = ranked.length >= 2 ? { list: ranked.slice(0, 5).map(charCard) } : null;

  // 표지 (6-1)
  const topStaff = staff.filter((s) => s.rank === 1);
  const staffLabel = (s) => s.title || s.name;
  const cover = {
    firstDay,
    daysSinceFirst: dayNum(today) - dayNum(firstDay) + 1,
    periodFrom: firstDay.slice(0, 7),
    periodTo: today.slice(0, 7),
    lines: {
      feature: { kind: "first", date: firstDay },
      writing: mostlyEnglish ? { kind: "words", words: userWords } : { kind: "episodes", words: userWords, episodes },
      pictorial: pictures > 0 ? { kind: "pictures", count: pictures } : { kind: "together", label: p05.together.text },
      staff: topStaff.length
        ? { kind: "staff", titles: topStaff.slice(0, 2).map(staffLabel), rooms: topStaff[0].rooms, tie: topStaff.length > 1 }
        : { kind: "streak", days: streak.days },
    },
  };

  // 실린 장 (값이 없으면 뺀다)
  const pageDefs = [
    ["cover", "표지", true],
    ["first", "첫 만남", true],
    ["activity", "연간 결산", true],
    ["writing", "원고량", userWords > 0],
    ["habit", "습관", play.totalMs > 0],
    ["voice", "올해의 목소리", !!p06], // 자세히 읽기
    ["face", "올해의 얼굴", !!p07], // 자세히 읽기
    ["pictorial", "화보·편집부", pictures > 0 || staff.length > 0],
    ["briefs", "단신", true],
    ["teaser", "예고", !!top],
    ["person", "올해의 인물", !!top],
    ["ranking", "단골 명단", !!p12],
    ["summary", "한 장 요약", true],
  ];
  // 발행 준비에서 뺀 장 (올해의 인물을 빼면 예고·단골 명단도 같이 빠진다)
  const off = opts.off || {};
  const isOff = (key) => !!off[key === "teaser" || key === "ranking" ? "person" : key];
  const pages = pageDefs.filter((d) => d[2] && !isOff(d[0])).map(([key, name], i) => ({ key, name, no: i + 1 }));

  return {
    formatVersion: FORMAT_VERSION,
    publishedAt: new Date(now).toISOString(),
    mode: opts.mode || "light",
    convo: includeConvo,
    hasConvoRooms,
    freshRooms: typeof opts.fresh === "number" ? opts.fresh : null, // 이번에 새로 읽은 방 수(14장)
    keptRooms: typeof opts.kept === "number" ? opts.kept : null,
    tz: opts.tz,
    tzOffset: opts.tzOffset,
    period: { from: firstDay, to: lastDay, days: periodDays },
    totals: { messages: totalMessages, userMessages, characterMessages: allCharMessages, chats: live.length },
    pages,
    cover,
    first: p02,
    activity: p03,
    writing: p04,
    habit: p05,
    voice: p06,
    face: p07,
    pictorial: p08,
    briefs: p09,
    teaser: p10,
    person: p11,
    ranking: p12,
  };
}

const readLight = readRooms;
/** 한 번에: 읽고 → 센다 (opts.mode = "light" | "detail") */
async function publish(api, opts) {
  const raw = await readRooms(api, opts);
  return buildIssue(raw, { ...opts, mode: opts.mode === "detail" ? "detail" : "light", fresh: raw.fresh, kept: raw.kept });
}
const publishLight = (api, opts) => publish(api, { ...opts, mode: "light" });

return { FORMAT_VERSION, EPISODE_WORDS, localParts, longestStreak, togetherLabel, serialLabel, activityTitle, AGENT_TITLES, countWords, isWholeImport, isSuspectImport, slimMessage, findImported, detailOf, modelLabel, readHeadroom, MEMORY, CACHE_VERSION, planRead, readRooms, buildIssue, readLight, publish, publishLight };
})();

const Pages = (() => {
// 마리나라 연말호 — 장별 화면 틀
// 시안(설계\시안\*.dc.html)의 인라인 스타일을 그대로 옮긴 것. 값만 결과 묶음(issue)에서 채운다.
// 누를 수 있는 것은 data-act(과 data-arg)로 표시하고, 실제 동작은 app.js가 맡는다.

const ACCENT = "#C63D26";
const FH = "font-family:var(--yh)"; // 제목 글꼴 (Hahmlet 자리)

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => Number(n || 0).toLocaleString("ko-KR");
const pad2 = (n) => String(n).padStart(2, "0");
/** 2026-08-16 → 8월 16일 */
const md = (date) => (date ? `${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일` : "");
/** 2026-08-16 → 8.16 */
const dot = (date) => (date ? `${+date.slice(5, 7)}.${pad2(+date.slice(8, 10))}` : "");
/** 2026-08-16 → 2026.08.16 */
const ymd = (date) => (date ? date.replace(/-/g, ".") : "");
const ym = (key) => (key ? key.slice(0, 7).replace("-", ".") : "");
/** 941852 → 94만 */
const man = (n) => (n >= 10000 ? `${num(Math.round(n / 10000))}만` : num(n));
const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
const ampm = (hour, minute) => `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${pad2(minute)}`;
const dayPart = (hour) => (hour < 6 ? "새벽" : hour < 12 ? "오전" : hour < 18 ? "오후" : hour < 21 ? "저녁" : "밤");
/** 발행 시각: 12월 7일 밤 9:40 */
function publishedLabel(iso, tzOffset) {
  const d = new Date(Date.parse(iso) - tzOffset * 60000);
  const hour = d.getUTCHours();
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${dayPart(hour)} ${hour % 12 || 12}:${pad2(d.getUTCMinutes())}`;
}
const cssUrl = (url) => `url(&quot;${esc(encodeURI(String(url))).replace(/\(/g, "%28").replace(/\)/g, "%29")}&quot;)`;
/** 그림이 있으면 덮어 깔고, 없으면 바탕색만 */
const bg = (url, color) => (url ? `background:${color} ${cssUrl(url)} center/cover no-repeat` : `background:${color}`);
const ARROW = (stroke, size = 16, width = 1.8) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>`;
const CLOSE = (stroke = "#1C1B18") =>
  `<button data-act="close" aria-label="닫기" style="width:44px;height:44px;margin-right:-12px;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button>`;
const BRAND = (accent = ACCENT) =>
  `<span style="${FH};font-weight:800;font-size:15px;letter-spacing:-0.02em">마리나라 <span style="color:${accent}">연말호</span></span>`;

// ── 공통 조각 ──
const root = (inner, { pad = "12px 20px 16px", dark = false } = {}) =>
  `<div class="yi-page" style="width:390px;height:844px;box-sizing:border-box;background:${dark ? "#1C1B18" : "#F7F4EC"};color:${dark ? "#F7F4EC" : "#1C1B18"};font-family:var(--yb);display:flex;flex-direction:column;padding:${pad};overflow:hidden">${inner}</div>`;

const progress = (ctx, dark = false) => {
  const on = dark ? "#F7F4EC" : "#1C1B18";
  const off = dark ? "#4A4843" : "#D8D2C4";
  let cells = "";
  for (let i = 0; i < ctx.total; i++) cells += `<div style="height:3px;border-radius:2px;background:${i <= ctx.index ? on : off}"></div>`;
  return `<div style="display:grid;grid-template-columns:repeat(${ctx.total},minmax(0,1fr));gap:3px">${cells}</div>`;
};
const topBar = (ctx, label, { dark = false, brand = true } = {}) =>
  `<div style="display:flex;align-items:center;justify-content:space-between;height:44px;margin-top:4px">${
    brand
      ? `${BRAND(dark ? "#F08A73" : ACCENT)}<div style="display:flex;align-items:center;gap:4px"><span style="font-size:11px;letter-spacing:0.1em;color:${dark ? "#B9B2A4" : "#5E5A52"}">P.${pad2(ctx.no)} · ${esc(label)}</span>${CLOSE(dark ? "#F7F4EC" : "#1C1B18")}</div>`
      : `<span style="font-size:11px;letter-spacing:${label.startsWith("VOL") ? "0.12em" : "0.1em"};color:#5E5A52">${esc(label)}</span>${CLOSE()}`
  }</div>`;
const footer = (ctx, { color = "#5E5A52", top = "10px", auto = true } = {}) =>
  `<div style="${auto ? "margin-top:auto;" : ""}display:flex;justify-content:space-between;font-size:10px;letter-spacing:0.14em;color:${color};padding-top:${top}"><span>MARINARA 연말호 · ${ctx.year}</span><span>${pad2(ctx.no)}</span></div>`;
const heading = (tagBg, tag, h1, p = "", size = 32, gap = 8) =>
  `<div style="display:flex;flex-direction:column;gap:${gap}px;border-top:2px solid #1C1B18;padding-top:12px"><span style="align-self:flex-start;background:${tagBg};padding:3px 8px;font-size:11px;font-weight:700;letter-spacing:0.1em">${esc(tag)}</span><h1 style="margin:0;${FH};font-weight:800;font-size:${size}px;line-height:1.15;letter-spacing:-0.03em">${h1}</h1>${
    p ? `<p style="margin:0;font-size:14px;line-height:1.55;color:#3A3732">${p}</p>` : ""
  }</div>`;
const B = (text) => `<b style="color:#1C1B18">${text}</b>`;

// ── P.00 다시 열 때 (보관함) ──
const MAX_ISSUES = 3;
const SHELF_TINTS = ["#D5E3EF", "#F5E6A6", "#DCE7D2"];
const TRASH = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"></path></svg>`;
const PLUS = (stroke) =>
  `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>`;
/** issues: 보관된 호(최신이 앞), ui: { ask: 지울지 묻는 중인 칸 번호 | null } */
function pageReopen(issues, ui = {}) {
  const cards = issues
    .map((issue, i) => {
      const when = esc(publishedLabel(issue.publishedAt, issue.tzOffset));
      if (ui.ask === i) {
        return `<div style="border:1px solid #1C1B18;background:#FFFFFF;height:96px;box-sizing:border-box;display:flex;align-items:center"><div style="flex-grow:1;display:flex;flex-direction:column;gap:8px;padding:0 12px"><span style="font-size:13px"><b>${when}</b> 호를 지울까요? 되돌릴 수 없어요.</span><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px"><button data-act="cancel-remove" style="height:44px;border:1px solid #1C1B18;border-radius:4px;background:transparent;font-family:inherit;font-size:13px;color:#1C1B18;cursor:pointer">그만두기</button><button data-act="remove-issue" data-arg="${i}" style="height:44px;border:0;border-radius:4px;background:#1C1B18;color:#F7F4EC;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer">지우기</button></div></div></div>`;
      }
      const how = `${issue.mode === "detail" ? "자세히 읽기" : "가볍게 읽기"}${issue.convo === false ? " · 콘보 빼고" : ""} · ${issue.pages.length}장`;
      return `<div style="border:1px solid #1C1B18;background:#FFFFFF;height:96px;box-sizing:border-box;display:flex;align-items:center">
  <button data-act="unfold" data-arg="${i}" aria-label="${when} 호 펼쳐 보기" style="flex-grow:1;min-width:0;height:100%;display:grid;grid-template-columns:56px minmax(0,1fr);column-gap:12px;align-items:center;padding:0 0 0 10px;box-sizing:border-box;border:0;background:transparent;text-align:left;font-family:inherit;color:#1C1B18;cursor:pointer">
    <span aria-hidden="true" style="height:74px;background:${SHELF_TINTS[i % SHELF_TINTS.length]};border:1px solid #1C1B18;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;padding:5px"><span style="display:flex;flex-direction:column;border-bottom:1px solid #1C1B18;padding-bottom:2px"><span style="${FH};font-weight:800;font-size:9px;line-height:1.2">마리나라</span><span style="${FH};font-weight:600;font-size:8px;line-height:1.2;color:${ACCENT}">연말호</span></span><span style="align-self:flex-end;width:14px;height:14px;border-radius:50%;background:${ACCENT}"></span></span>
    <span style="display:flex;flex-direction:column;gap:2px;min-width:0">
      <span style="display:flex;align-items:center;gap:6px"><span style="font-size:14px;font-weight:700;white-space:nowrap">${when}</span>${i === 0 ? `<span style="background:#1C1B18;color:#F7F4EC;padding:1px 5px;font-size:10px;font-weight:700">최신</span>` : ""}</span>
      <span style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${how}</span>
      <span style="font-size:11px;color:#5E5A52;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">수록 ${ymd(issue.period.from)} — ${ymd(issue.period.to)}</span>
      <span style="display:flex;align-items:center;gap:4px;font-size:12px;font-weight:700">펼쳐 보기${ARROW("#1C1B18", 13, 2)}</span>
    </span>
  </button>
  <button data-act="ask-remove" data-arg="${i}" aria-label="${when} 호 지우기" style="flex-shrink:0;width:44px;height:44px;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer">${TRASH}</button>
</div>`;
    })
    .join("");
  const full = issues.length >= MAX_ISSUES;
  return root(
    `<div style="display:flex;align-items:center;justify-content:space-between;height:44px">${BRAND()}${CLOSE()}</div>
<div style="display:flex;flex-direction:column;gap:8px;border-top:2px solid #1C1B18;padding-top:14px">
  <span style="align-self:flex-start;background:#F5E6A6;padding:3px 8px;font-size:11px;font-weight:700;letter-spacing:0.1em">지난 호</span>
  <h1 style="margin:0;${FH};font-weight:800;font-size:28px;line-height:1.2;letter-spacing:-0.03em">만들어 둔 연말호가<br>있어요</h1>
  <p style="margin:0;font-size:13px;line-height:1.6;color:#3A3732">PC에서 만들었든 폰에서 만들었든, 같은 서버라면 여기서 바로 펼쳐져요.</p>
</div>
<div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:16px"><span style="font-size:12px;font-weight:700">보관함</span><span style="font-size:11px;color:#5E5A52">${issues.length} / ${MAX_ISSUES}권</span></div>
<div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">${cards}</div>
<p style="margin:12px 0 0;font-size:12px;line-height:1.6;color:#5E5A52">발행한 뒤에 나눈 대화는 아직 안 들어가 있어요. 새로 넣고 싶으면 새 호를 만들면 돼요.</p>
<div style="margin-top:auto;display:flex;flex-direction:column;gap:6px">
  ${
    full
      ? `<button disabled aria-disabled="true" style="height:48px;border:1px dashed #9B9283;border-radius:4px;background:transparent;font-family:inherit;font-size:14px;color:#5E5A52;display:flex;align-items:center;justify-content:center;gap:6px">${PLUS("#5E5A52")}새 호 만들기</button>`
      : `<button data-act="remake" style="height:48px;border:1px solid #1C1B18;border-radius:4px;background:transparent;color:#1C1B18;font-family:inherit;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px">${PLUS("#1C1B18")}새 호 만들기</button>`
  }
  <span style="text-align:center;font-size:11px;color:#5E5A52">${full ? "세 권이 다 찼어요. 한 권을 지우면 새로 만들 수 있어요." : "세 권까지 보관돼요. 지난 호는 그대로 남아요."}</span>
</div>`,
    { pad: "12px 20px 20px" },
  );
}

// ── P.00 발행 준비 / 인쇄 중 ──
// 13장 5번: 알고 무릅쓰기
const FORCE_WARN = "서버가 멈췄다가 다시 켜질 수 있어요. 답변을 받는 중이거나 다른 사람이 쓰고 있다면 하지 마세요. 알아서 다시 켜지지 않는 서버라면 직접 켜야 해요.";
const PLAIN_BTN = "height:44px;border:0;background:transparent;font-family:inherit;font-size:13px;color:#5E5A52;cursor:pointer";
/** 왼쪽 「나중에 할게요」, 오른쪽 「그냥 할게요」, 그 아래 경고 한 줄 (15장 1번) */
const forceBlock = (laterAct) =>
  `<div style="display:flex;flex-direction:column;gap:2px"><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:8px"><button data-act="${laterAct}" style="${PLAIN_BTN}">나중에 할게요</button><button data-act="force" style="${PLAIN_BTN}">그냥 할게요</button></div><span style="font-size:11px;line-height:1.5;color:#5E5A52;text-align:center">${FORCE_WARN}</span></div>`;
const START_PAGES = [
  ["first", "첫 만남"],
  ["activity", "연간 결산"],
  ["writing", "원고량"],
  ["habit", "습관"],
  ["voice", "올해의 목소리"],
  ["face", "올해의 얼굴"],
  ["pictorial", "화보·편집부"],
  ["briefs", "단신"],
  ["person", "올해의 인물"],
];
const HEAVY = { voice: true, face: true };
const PARTIAL = { habit: true, briefs: true };

/** state: { off: {key:true}, detail: boolean, detailReady: boolean, hasOld: boolean } */
function pageStart(state) {
  const chips = START_PAGES.map(([key, name]) => {
    const heavy = !!HEAVY[key];
    const blocked = heavy && !state.detail;
    const on = !state.off[key] && !blocked;
    return `<button data-act="toggle-page" data-arg="${key}" aria-pressed="${on}" style="position:relative;height:40px;border:1px ${blocked ? "dashed" : "solid"} ${on ? "#1C1B18" : blocked ? "#C9C2B4" : "#D8D2C4"};border-radius:4px;background:${on ? "#1C1B18" : "#FFFFFF"};color:${on ? "#F7F4EC" : blocked ? "#9B9283" : "#5E5A52"};font-family:inherit;font-size:12px;font-weight:${on ? 700 : 400};cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;padding:0 4px">${
      on ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"></path></svg>` : ""
    }${name}${
      heavy ? `<span aria-hidden="true" style="position:absolute;top:4px;right:5px;width:6px;height:6px;border-radius:50%;background:${ACCENT}"></span>` : ""
    }${
      PARTIAL[key] ? `<span aria-hidden="true" style="position:absolute;top:4px;right:5px;width:7px;height:7px;box-sizing:border-box;border-radius:50%;border:1.5px solid ${ACCENT}"></span>` : ""
    }</button>`;
  }).join("");
  const note = !state.detailReady
    ? "지금은 가볍게 읽어요. 통계 숫자만 받아서 폰에서도 금방 끝나요. 자세히 읽기는 다음 판에서 열려요."
    : state.detail
      ? `시간대 막대·모델·페르소나·NG 기록까지 세요. 메시지를 전부 읽어서 ${state.detailMB ? `약 ${num(state.detailMB)}MB를 받아요.` : "오래 걸려요."}`
      : "지금은 가볍게 읽어요. 통계 숫자만 받아서 폰에서도 금방 끝나요.";
  return root(
    `<div style="display:flex;align-items:center;justify-content:space-between;height:44px">${BRAND()}${CLOSE()}</div>
<div style="display:flex;flex-direction:column;flex-grow:1">
  <div style="display:flex;flex-direction:column;gap:8px;border-top:2px solid #1C1B18;padding-top:14px">
    <span style="align-self:flex-start;background:#F5E6A6;padding:3px 8px;font-size:11px;font-weight:700;letter-spacing:0.1em">발행 준비</span>
    <h1 style="margin:0;${FH};font-weight:800;font-size:28px;line-height:1.2;letter-spacing:-0.03em">이번 호를<br>만들어 볼까요?</h1>
    ${state.low ? "" : `<p style="margin:0;font-size:13px;line-height:1.6;color:#3A3732">첫 대화부터 마지막 대화까지 엮어 연말호 한 권을 만들어요. 한 번 만들면 PC에서도 폰에서도 바로 펼쳐져요.</p>`}${
      state.memUnknown ? `<p style="margin:0;font-size:11px;line-height:1.5;color:#5E5A52">이 서버는 메모리 여유를 알려 주지 않아요. 서버가 작다면 다시 켠 직후에 만들어 주세요.</p>` : ""
    }
  </div>
  <div style="display:flex;flex-direction:column;gap:8px;margin-top:16px">
    <div style="display:flex;align-items:baseline;justify-content:space-between"><span style="font-size:12px;font-weight:700">실을 페이지</span><span style="font-size:11px;color:#5E5A52">표지와 요약은 늘 실려요</span></div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">${chips}</div>
    <div style="display:flex;flex-wrap:wrap;column-gap:14px;row-gap:2px;font-size:11px;color:#5E5A52">
      <span style="display:flex;align-items:center;gap:6px"><span aria-hidden="true" style="width:6px;height:6px;border-radius:50%;background:${ACCENT}"></span>자세히 읽기를 켜야 실려요</span>
      <span style="display:flex;align-items:center;gap:6px"><span aria-hidden="true" style="width:7px;height:7px;box-sizing:border-box;border-radius:50%;border:1.5px solid ${ACCENT}"></span>켜면 칸이 더 늘어요</span>
    </div>
    <button data-act="toggle-detail" aria-pressed="${!!state.detail}" ${state.detailReady ? "" : 'aria-disabled="true"'} style="display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px;align-items:center;background:#FFFFFF;border:1px solid #D8D2C4;padding:10px 12px;text-align:left;font-family:inherit;color:#1C1B18;cursor:${state.detailReady ? "pointer" : "default"}">
      <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:700">자세히 읽기</span><span style="font-size:11px;line-height:1.5;color:#5E5A52">${note}</span></span>
      <span style="width:40px;height:24px;border-radius:999px;background:${state.detail ? ACCENT : "#C9C2B4"};display:flex;align-items:center;padding:3px;box-sizing:border-box;justify-content:${state.detail ? "flex-end" : "flex-start"}"><span style="width:18px;height:18px;border-radius:50%;background:#FFFFFF"></span></span>
    </button>
    ${
      state.hasConvo
        ? `<button data-act="toggle-convo" aria-pressed="${!!state.convo}" style="display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px;align-items:center;background:#FFFFFF;border:1px solid #D8D2C4;padding:10px 12px;text-align:left;font-family:inherit;color:#1C1B18;cursor:pointer">
      <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:700">콘보 방도 같이 세기</span><span style="font-size:11px;line-height:1.5;color:#5E5A52">${state.convo ? "롤플 방과 콘보 방을 모두 세요." : "콘보 방은 메시지·시간·삽화까지 통째로 빼고, 롤플 방만으로 만들어요."}</span></span>
      <span style="width:40px;height:24px;border-radius:999px;background:${state.convo ? ACCENT : "#C9C2B4"};display:flex;align-items:center;padding:3px;box-sizing:border-box;justify-content:${state.convo ? "flex-end" : "flex-start"}"><span style="width:18px;height:18px;border-radius:50%;background:#FFFFFF"></span></span>
    </button>`
        : ""
    }
    ${
      state.hasCache
        ? `<button data-act="toggle-reuse" aria-pressed="${!!state.reuse}" style="display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px;align-items:center;background:#FFFFFF;border:1px solid #D8D2C4;padding:10px 12px;text-align:left;font-family:inherit;color:#1C1B18;cursor:pointer">
      <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:700">바뀐 방만 새로 읽기</span><span style="font-size:11px;line-height:1.5;color:#5E5A52">${
        !state.reuse
          ? "모든 방을 처음부터 다시 읽어요. 고친 메시지와 리롤까지 반영돼요."
          : state.plan && state.plan.keep === 0
            ? `그대로 쓸 수 있는 방이 없어서 ${num(state.plan.read)}개 방을 모두 새로 읽어요.`
            : state.plan
            ? `지난번에 읽은 방 ${num(state.plan.keep)}개는 그대로 쓰고, 바뀐 방 ${num(state.plan.read)}개만 새로 읽어요.`
            : "지난번에 읽은 방은 그대로 쓰고, 바뀐 방만 새로 읽어요."
      }</span></span>
      <span style="width:40px;height:24px;border-radius:999px;background:${state.reuse ? ACCENT : "#C9C2B4"};display:flex;align-items:center;padding:3px;box-sizing:border-box;justify-content:${state.reuse ? "flex-end" : "flex-start"}"><span style="width:18px;height:18px;border-radius:50%;background:#FFFFFF"></span></span>
    </button>`
        : ""
    }
  </div>
  <div style="margin-top:auto;display:flex;flex-direction:column;gap:4px">
    ${
      state.low
        ? `<div role="alert" style="margin-bottom:4px;border:1px solid #1C1B18;background:#F4D8CC;padding:10px 12px;display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:10px;align-items:center"><span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:700">지금은 서버 메모리가 빠듯해요</span><span style="font-size:11px;line-height:1.5;color:#3A3732">서버 여유가 ${num(state.free)}MB뿐이라 만들다가 서버가 멈출 수 있어요. 서버를 다시 켠 직후에 해 보세요.</span></span><button data-act="recheck" style="height:36px;padding:0 12px;border:1px solid #1C1B18;border-radius:4px;background:#F7F4EC;font-family:inherit;font-size:12px;color:#1C1B18;cursor:pointer;white-space:nowrap">다시 확인</button></div>
    <button disabled aria-disabled="true" style="height:44px;border:1px dashed #9B9283;border-radius:4px;background:transparent;color:#5E5A52;${FH};font-weight:600;font-size:16px">발행 시작</button>
    ${forceBlock(state.hasOld ? "back-to-old" : "close")}`
        : `<button data-act="start" style="height:52px;border:0;border-radius:4px;background:#1C1B18;color:#F7F4EC;${FH};font-weight:600;font-size:17px;cursor:pointer">${state.checking ? "서버 여유 확인 중…" : "발행 시작"}</button>`
    }
    ${state.low ? "" : `<button data-act="${state.hasOld ? "back-to-old" : "close"}" style="${PLAIN_BTN}">나중에 할게요</button>`}
  </div>
</div>`,
    { pad: "12px 20px 20px" },
  );
}

/** state: { done, total, chatName, paused, error } */
/** 보관함(확장 저장소)을 읽지 못했을 때(18장 1번). 이 화면에서는 저장소에 아무것도 쓰지 않는다 */
function pageStoreFail(state = {}) {
  return root(
    `<div style="display:flex;align-items:center;justify-content:space-between;height:44px">${BRAND()}${CLOSE()}</div>
<div style="display:flex;flex-direction:column;flex-grow:1;border-top:2px solid #1C1B18;padding-top:14px">
  <div style="flex-grow:1;display:flex;flex-direction:column;justify-content:center;gap:14px">
    <h1 style="margin:0;${FH};font-weight:800;font-size:30px;line-height:1.2;letter-spacing:-0.03em">보관함을<br>읽지 못했어요</h1>
    <p style="margin:0;font-size:13px;line-height:1.6;color:#5E5A52">서버가 잠깐 답하지 않았어요. 보관된 호를 지키려고 여기서 멈췄어요.</p>
  </div>
  <button data-act="store-retry" style="height:48px;border:1px solid #1C1B18;border-radius:4px;background:transparent;font-family:inherit;font-size:14px;color:#1C1B18;cursor:pointer">${state.trying ? "다시 읽는 중…" : "다시 시도"}</button>
</div>`,
    { pad: "12px 20px 20px" },
  );
}
function pagePrinting(state) {
  const ratio = state.total ? Math.round((state.done / state.total) * 100) : 0;
  return root(
    `<div style="display:flex;align-items:center;justify-content:space-between;height:44px">${BRAND()}${CLOSE()}</div>
<div style="display:flex;flex-direction:column;flex-grow:1;border-top:2px solid #1C1B18;padding-top:14px">
  <span style="align-self:flex-start;background:#F5E6A6;padding:3px 8px;font-size:11px;font-weight:700;letter-spacing:0.1em">${state.paused || state.stopped || state.dead || state.error ? "잠깐 멈춤" : "인쇄 중"}</span>
  <div style="flex-grow:1;display:flex;flex-direction:column;justify-content:center;gap:14px">
    <h1 style="margin:0;${FH};font-weight:800;font-size:30px;line-height:1.2;letter-spacing:-0.03em">${
      state.dead ? "서버가 멈췄어요" : state.stopped || state.error ? "잠깐 멈췄어요" : state.paused ? "윤전기를<br>잠깐 세웠어요" : "윤전기가<br>돌아가는 중이에요"
    }</h1>
    <div style="height:10px;background:#E6E0D2"><div data-bind="bar" style="width:${ratio}%;height:10px;background:${ACCENT}"></div></div>
    <div style="display:flex;justify-content:space-between;font-size:13px"><span><b data-bind="done">${state.done}</b> / <span data-bind="total">${state.total || "…"}</span>개 방</span>${state.bytes > 0 ? `<span data-bind="bytes" style="color:#5E5A52">${state.detail ? "받은 메시지" : "가져온 메시지 확인"} · ${(state.bytes / 1048576).toFixed(1)}MB</span>` : ""}</div>
    <div style="display:flex;flex-direction:column;gap:2px;border-top:1px solid #D8D2C4;padding-top:10px">
      <span style="font-size:11px;color:#5E5A52">지금 읽는 방</span>
      <span data-bind="chat" style="${FH};font-weight:800;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(state.chatName || "…")}</span>
    </div>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#5E5A52">${
      state.dead
        ? `${state.back ? "서버가 다시 켜졌어요. " : ""}${num(state.done)} / ${state.total ? num(state.total) : "…"}개 방까지 읽은 건 남아 있어요. ${state.back ? "이어서 인쇄를 눌러 주세요." : "서버가 다시 켜지면 이어서 인쇄를 눌러 주세요."}`
        : state.stopped
        ? `서버 메모리가 빠듯해서 ${num(state.done)} / ${state.total ? num(state.total) : "…"}개 방까지 읽었어요. 읽은 데까지는 남아 있어요. 서버를 다시 켠 뒤에 이어서 인쇄해 주세요.`
        : state.error
          ? `서버가 답하지 못했어요. ${num(state.done)} / ${state.total ? num(state.total) : "…"}개 방까지 읽은 건 남아 있어요.`
          : state.waiting
            ? "서버 메모리가 빠듯해서 잠깐 기다리는 중이에요."
            : "닫아도 읽은 데까지는 남아요. 다시 열면 이어서 인쇄해요."
    }</p>
  </div>
  ${
    state.stopped || state.dead || state.error
      ? `<div style="display:flex;flex-direction:column;gap:4px"><button data-act="resume" style="height:48px;border:1px solid #1C1B18;border-radius:4px;background:transparent;font-family:inherit;font-size:14px;color:#1C1B18;cursor:pointer">${state.checking ? "서버 여유 확인 중…" : "이어서 인쇄"}</button>${state.dead || state.error ? `<button data-act="close" style="${PLAIN_BTN}">나중에 할게요</button>` : forceBlock("close")}</div>`
      : `<button data-act="${state.paused || state.error ? "resume" : "pause"}" style="height:48px;border:1px solid #1C1B18;border-radius:4px;background:transparent;font-family:inherit;font-size:14px;color:#1C1B18;cursor:pointer">${
          state.paused || state.error ? "이어서 인쇄하기" : "잠깐 멈추기"
        }</button>`
  }
</div>`,
    { pad: "12px 20px 20px" },
  );
}

// ── P.01 표지 ──
function coverLines(issue) {
  const l = issue.cover.lines;
  const writing = l.writing.kind === "words" ? `${man(l.writing.words)} 단어를 썼다` : `${man(l.writing.words)} 자, 웹소설 ${num(l.writing.episodes)}화 분량을 썼다`;
  const pictorial = l.pictorial.kind === "pictures" ? `올해 뽑은 삽화 ${num(l.pictorial.count)}컷 전격 공개` : `${esc(l.pictorial.label)}을 함께했다`;
  const staff =
    l.staff.kind === "staff"
      ? l.staff.tie
        ? `${l.staff.titles.map(esc).join("·")}, 나란히 ${num(l.staff.rooms)}개 방을 맡다`
        : `${esc(l.staff.titles[0])}, ${num(l.staff.rooms)}개 방을 맡다`
      : `${num(l.staff.days)}일 연속 출석`;
  return [
    ["특집", `${md(l.feature.date)}, 모든 건 이 대화에서 시작됐다`],
    ["원고량", writing],
    [l.pictorial.kind === "pictures" ? "화보" : "습관", pictorial],
    [l.staff.kind === "staff" ? "편집부" : "단신", staff],
  ];
}
function pageCover(issue, ctx) {
  const pub = new Date(Date.parse(issue.publishedAt) - issue.tzOffset * 60000);
  const personNo = issue.pages.find((p) => p.key === "person")?.no;
  const lines = coverLines(issue)
    .map(
      ([tag, text]) =>
        `<div style="display:flex;flex-direction:column;gap:3px;border-top:1px solid #1C1B18;padding-top:7px"><span style="font-size:10px;font-weight:700;letter-spacing:0.14em;color:${ACCENT}">${tag}</span><p style="margin:0;${FH};font-weight:600;font-size:14px;line-height:1.35">${text}</p></div>`,
    )
    .join("");
  const picture = issue.person?.avatar
    ? `<div aria-hidden="true" style="position:absolute;inset:-12px;${bg(issue.person.avatar, "#D5E3EF").replace("center/cover", "center top/cover")};filter:blur(10px) saturate(0.9);opacity:0.75"></div><div aria-hidden="true" style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(213,227,239,0.92) 0%,rgba(213,227,239,0.55) 55%,rgba(213,227,239,0.15) 100%)"></div>`
    : "";
  return root(
    `${progress(ctx)}${topBar(ctx, `VOL.${pub.getUTCFullYear()} · ${pub.getUTCMonth() + 1}월호`, { brand: false })}
<header style="display:flex;flex-direction:column;gap:4px;border-bottom:2px solid #1C1B18;padding-bottom:8px">
  <div style="display:flex;align-items:baseline;justify-content:space-between"><h1 style="margin:0;${FH};font-weight:800;font-size:54px;line-height:1;letter-spacing:-0.04em">마리나라</h1><span style="${FH};font-weight:600;font-size:26px;color:${ACCENT}">연말호</span></div>
  <div style="display:flex;justify-content:space-between;font-size:10px;letter-spacing:0.18em;color:#5E5A52"><span>MARINARA YEAR-END ISSUE</span><span>특별판</span></div>
</header>
<div style="position:relative;margin-top:14px;height:310px;background:#D5E3EF;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;padding:14px;box-sizing:border-box">
  ${picture}
  <p style="position:relative;margin:0;max-width:200px;${FH};font-weight:800;font-size:26px;line-height:1.15;letter-spacing:-0.02em">${personNo ? "올해의 인물은<br>누구였을까?" : "올해의 기록을<br>한 권에 담았다"}</p>
  ${
    personNo
      ? `<div style="position:absolute;top:14px;right:14px;width:82px;height:82px;border-radius:50%;background:${ACCENT};color:#FFFFFF;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(-8deg)"><span style="font-size:10px;font-weight:700;letter-spacing:0.08em">독점 공개</span><span style="${FH};font-weight:800;font-size:22px;line-height:1.1">P.${pad2(personNo)}</span></div>`
      : ""
  }
</div>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;margin-top:14px">${lines}</div>
<div style="margin-top:auto;display:flex;flex-direction:column;gap:10px">
  <p style="margin:0;font-size:13px;line-height:1.5;color:#3A3732"><b>${md(issue.cover.firstDay)}</b>에 창간해 마리나라와 함께한 지 <b>${num(issue.cover.daysSinceFirst)}일</b>째예요.</p>
  <div style="display:flex;align-items:center;gap:10px">
    <div style="display:flex;flex-direction:column;gap:1px;flex-grow:1"><span style="font-size:10px;letter-spacing:0.12em;color:#5E5A52">수록 기간</span><span style="font-size:13px;font-weight:700">${ym(issue.cover.periodFrom)} — ${ym(issue.cover.periodTo)}</span></div>
    <div aria-hidden="true" style="display:flex;flex-direction:column;align-items:center;gap:2px"><div style="width:56px;height:28px;background:repeating-linear-gradient(90deg,#1C1B18 0 2px,transparent 2px 4px,#1C1B18 4px 5px,transparent 5px 8px)"></div><span style="font-size:8px;letter-spacing:0.1em;color:#5E5A52">비매품</span></div>
  </div>
  <button data-noshot="1" data-act="next" style="height:52px;border:0;border-radius:4px;background:#1C1B18;color:#F7F4EC;${FH};font-weight:600;font-size:17px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px">펼쳐 보기${ARROW("#F7F4EC", 18)}</button>
</div>`,
    { pad: "12px 20px 20px" },
  );
}

// ── P.02 첫 만남 ──
function pageFirst(issue, ctx) {
  const f = issue.first;
  // 그 방의 마지막 대화가 수록 기간 끝에서 30일 안이면 「이어지는 중」으로 본다
  const lastGap = f.lastDate ? (Date.parse(issue.period.to) - Date.parse(f.lastDate)) / 86400000 : 999;
  const still = lastGap <= 30 ? `그 방은 ${B("지금도 이어지는 중")}이에요.` : `그 방은 ${B(`${md(f.lastDate)}까지`)} 이어졌어요.`;
  const cell = (label, value, unit, padding, border, size = 19) =>
    `<div style="display:flex;flex-direction:column;gap:2px;padding:${padding}${border ? ";border-right:1px solid #D8D2C4" : ""}"><span style="font-size:11px;color:#5E5A52">${label}</span><span style="${FH};font-weight:800;font-size:${size}px;line-height:${size === 17 ? 1.3 : 1.2}">${value}${unit ? `<span style="font-size:12px">${unit}</span>` : ""}</span></div>`;
  return root(
    `${progress(ctx)}${topBar(ctx, "특집")}
<div style="display:flex;flex-direction:column;gap:6px;border-top:2px solid #1C1B18;padding-top:12px">
  <span style="align-self:flex-start;background:#F4D8CC;padding:3px 8px;font-size:11px;font-weight:700;letter-spacing:0.1em">특집 · 첫 만남</span>
  <span style="${FH};font-weight:800;font-size:44px;line-height:1.1;letter-spacing:-0.03em;color:${ACCENT}">${md(f.date)}</span>
  <h1 style="margin:0;${FH};font-weight:800;font-size:28px;line-height:1.2;letter-spacing:-0.03em">모든 건 이 대화에서<br>시작됐다</h1>
</div>
<div style="position:relative;margin-top:12px;height:350px;${bg(f.avatar, "#F4D8CC").replace("center/cover", "center top/cover")};display:flex;flex-direction:column;justify-content:space-between;padding:12px 14px;box-sizing:border-box">
  <span style="align-self:flex-end;font-size:10px;font-weight:700;letter-spacing:0.14em;color:#6E4A3C${f.avatar ? ";background:#F7F4EC;padding:2px 6px" : ""}">FIRST ISSUE</span>
  <span style="align-self:flex-start;max-width:100%;box-sizing:border-box;background:#F7F4EC;padding:6px 10px;${FH};font-weight:800;font-size:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.characterName)}</span>
</div>
<p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#3A3732">마리나라에서 처음 말을 건 상대예요. ${still}</p>
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:12px;border-top:1px solid #1C1B18;border-bottom:1px solid #1C1B18">
  ${cell("처음 보낸 시각", ampm(f.hour, f.minute), "", "9px 0", true, 17)}
  ${cell("그 방의 메시지", num(f.roomMessages), "개", "9px 0 9px 10px", true)}
  ${cell("함께한 날", num(f.roomDays), "일", "9px 0 9px 10px", false)}
</div>
<button data-noshot="1" data-act="open-chat" data-arg="${esc(f.chatId)}" data-first="1" style="margin-top:12px;height:48px;border:1px solid #1C1B18;border-radius:4px;background:transparent;color:#1C1B18;font-family:inherit;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px">채팅방으로 가기${ARROW("#1C1B18")}</button>
${footer(ctx)}`,
  );
}

// ── P.03 연간 결산 ──
const TOP_COLORS = ["#F4D8CC", "#D5E3EF", "#DCE7D2", "#F4D8CC", "#FFFFFF"];
function pageActivity(issue, ctx, ui) {
  const a = issue.activity;
  const metric = ui.metric === "chats" ? "chats" : "messages";
  const selKey = a.months.some((m) => m.key === ui.month) ? ui.month : a.busiestMonth.key;
  const sel = a.months.find((m) => m.key === selKey);
  const max = Math.max(1, ...a.months.map((m) => m[metric]));
  const showCurrent = !a.months.some((m) => m.key === a.currentMonth);
  const best = a.months.reduce((b, m) => (m[metric] > b[metric] ? m : b), a.months[0]);
  const stat = (label, value, unit, padding, borders) =>
    `<div style="display:flex;flex-direction:column;gap:2px;padding:${padding};${borders}"><span style="font-size:11px;color:#5E5A52">${label}</span><span style="${FH};font-weight:800;font-size:26px;line-height:1.1">${num(value)}<span style="font-size:15px;font-weight:600;margin-left:2px">${unit}</span></span></div>`;
  const bars = a.months
    .map((m) => {
      const on = m.key === selKey;
      return `<button data-act="pick-month" data-arg="${m.key}" aria-label="${m.month}월 ${num(m[metric])}개, 단골 보기" style="border:0;background:transparent;padding:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;font-family:inherit;color:#1C1B18;min-width:0"><span style="font-size:11px;font-weight:${on ? 700 : 400};color:#4A4636">${num(m[metric])}</span><span style="display:block;width:100%;height:${Math.max(2, Math.round((m[metric] / max) * 64))}px;background:${on ? ACCENT : "#3A3833"}"></span><span style="font-size:12px;font-weight:${on ? 700 : 400}">${m.month}월</span></button>`;
    })
    .join("");
  const current = showCurrent
    ? `<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><span style="font-size:11px;color:#4A4636">발행 중</span><div style="width:100%;height:24px;box-sizing:border-box;border:1.5px dashed #6B6450"></div><span style="font-size:12px">${+a.currentMonth.slice(5, 7)}월</span></div>`
    : "";
  const tops = sel.top
    .map(
      (t, i) =>
        `<div style="display:grid;grid-template-columns:16px 24px minmax(0,1fr) auto;column-gap:8px;align-items:center;height:28px"><span style="${FH};font-weight:800;font-size:14px;color:${i === 0 ? ACCENT : "#6B6450"}">${i + 1}</span><span style="width:24px;height:24px;border-radius:50%;${bg(t.avatar, TOP_COLORS[i])};border:1px solid #1C1B18;box-sizing:border-box"></span><span style="font-size:13px;${i === 0 ? "font-weight:700;" : ""}white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.name)}</span><span style="font-size:12px${i === 0 ? ";font-weight:700" : ""}">${num(t.messages)}개</span></div>`,
    )
    .join("");
  const seg = (key, label) =>
    `<button data-act="metric" data-arg="${key}" style="height:30px;padding:0 10px;border:0;border-radius:999px;background:${metric === key ? "#1C1B18" : "transparent"};color:${metric === key ? "#F7F4EC" : "#1C1B18"};font-family:inherit;font-size:12px;cursor:pointer">${label}</button>`;
  return root(
    `${progress(ctx)}${topBar(ctx, "연간 결산")}
${heading("#F5E6A6", "연간 결산", esc(a.title).replace(/^(\S+ \S+) /, "$1<br>"), `${
  a.activeDays >= a.periodDays
    ? `${md(a.firstDay)}부터 ${num(a.periodDays)}일 동안 ${B("하루도 빠짐없이")} 찾아왔어요.`
    : `${md(a.firstDay)}부터 ${num(a.periodDays)}일 가운데 ${B(`${num(a.activeDays)}일(${Math.floor((a.activeDays / a.periodDays) * 100)}%)`)}을 찾아왔어요.`
} 그동안 캐릭터들과 ${B(`${num(a.totalMessages)}개`)}의 메시지를 주고받았어요.`)}
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin-top:14px;border-top:1px solid #1C1B18">
  ${stat("대화한 날", a.activeDays, "일", "8px 0", "border-bottom:1px solid #D8D2C4;border-right:1px solid #D8D2C4")}
  ${stat("대화한 채팅방", a.chats, "개", "8px 0 8px 14px", "border-bottom:1px solid #D8D2C4")}
  ${stat("만난 캐릭터", a.characters, "명", "8px 0", "border-right:1px solid #D8D2C4")}
  ${stat("가장 오래 이어간 방", a.longestRoom.days, "일", "8px 0 8px 14px", "")}
</div>
<div style="margin-top:12px;background:#F5E6A6;padding:12px 16px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
    <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:11px;color:#4A4636">${metric === "chats" ? "가장 많은 방에서 대화한 달" : "가장 많이 대화한 달"}</span><span style="${FH};font-weight:800;font-size:24px;line-height:1.1"><span style="color:${ACCENT}">${best.month}월</span> ${num(best[metric])}개</span></div>
    <div style="display:flex;background:#FFFFFF;border-radius:999px;padding:3px">${seg("messages", "메시지")}${seg("chats", "채팅방")}</div>
  </div>
  <div style="display:grid;grid-template-columns:repeat(${Math.max(5, a.months.length + (showCurrent ? 1 : 0))},minmax(0,1fr));gap:${a.months.length > 7 ? 4 : 10}px;align-items:end;height:100px">${bars}${current}</div>
  <div style="border-top:1px solid #D9C980;padding-top:8px;display:flex;flex-direction:column;gap:4px">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><span style="${FH};font-weight:800;font-size:15px">${sel.month}월의 단골 TOP 5</span><span data-noshot="1" style="font-size:11px;color:#4A4636">막대를 누르면 달이 바뀌어요</span></div>
    ${tops}
  </div>
</div>
${footer(ctx)}`,
  );
}

// ── P.04 원고량 ──
function pageWriting(issue, ctx) {
  const w = issue.writing;
  const unitCells = Math.ceil(w.episodes / 10);
  const scale = Math.max(1, Math.ceil(unitCells / 85)); // 다섯 줄을 넘지 않게 한 칸의 크기를 키운다
  const per = 10 * scale;
  const full = Math.floor(w.episodes / per);
  const rest = Math.round(((w.episodes % per) / per) * 100);
  let cells = "";
  for (let i = 1; i <= full; i++) cells += `<span style="display:block;height:17px;background:${i % 10 === 0 ? "#2F5D46" : "#A9C097"}"></span>`;
  if (rest > 0) cells += `<span style="display:block;height:17px;background:linear-gradient(90deg,#A9C097 ${rest}%,#E6E0CF ${rest}%)"></span>`;
  cells += `<span style="display:block;height:17px;box-sizing:border-box;border:1px dashed #A9C097"></span>`;
  const top = Math.max(w.avgUser, w.avgChar, 1);
  const longest = (item, label, sub, first) => {
    if (!item) return `<div></div>`;
    // 메시지 자리를 모르면 그 방을 여는 것으로 대신한다
    const tag = item.chatId ? "button" : "div";
    const act = item.chatId ? ` data-act="open-chat" data-arg="${esc(item.chatId)}" data-message="${esc(item.messageId || "")}"` : "";
    return `<${tag}${act} style="display:flex;flex-direction:column;gap:2px;padding:${first ? "2px 12px 2px 0;border:0;border-right:1px solid #D8D2C4" : "2px 0 2px 12px;border:0"};background:transparent;text-align:left;font-family:inherit;color:#1C1B18;min-width:0${item.chatId ? ";cursor:pointer" : ""}"><span style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#5E5A52">${label}${item.chatId ? `<span data-noshot="1" style="display:flex">${ARROW(ACCENT, 14, 2)}</span>` : ""}</span><span style="${FH};font-weight:800;font-size:24px;line-height:1.15">${num(item.words)}<span style="font-size:13px">자</span></span><span style="font-size:12px;color:#3A3732;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub)}${item.date ? ` · ${dot(item.date)}` : ""}</span></${tag}>`;
  };
  const anyLink = w.longestUser?.chatId || w.longestChar?.chatId;
  const allExact = [w.longestUser, w.longestChar].filter(Boolean).every((x) => x.messageId);
  const head = w.mostlyEnglish
    ? heading("#DCE7D2", "원고량", `${man(w.userWords)} 단어를<br>썼다`, `올해 내가 쓴 글은 ${B(`${man(w.userWords)} 단어`)}예요.`)
    : heading("#DCE7D2", "원고량", `웹소설 ${num(w.episodes)}화<br>분량을 썼다`, `올해 내가 쓴 글은 ${B(`${man(w.userWords)} 자`)}. 하루 한 화씩 올리면 ${B(esc(w.serial))} 동안 연재할 분량이에요.`);
  const stamps = w.mostlyEnglish
    ? ""
    : `<div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
  <div style="display:flex;align-items:baseline;justify-content:space-between"><span style="${FH};font-weight:800;font-size:22px;letter-spacing:0.02em">EP.<span style="color:${ACCENT}">${num(w.episodes)}</span></span><span style="display:flex;align-items:center;gap:5px;font-size:11px;color:#5E5A52"><span aria-hidden="true" style="width:10px;height:10px;background:#A9C097"></span>한 칸 = ${num(per)}화</span></div>
  <div aria-hidden="true" style="display:grid;grid-template-columns:repeat(17,minmax(0,1fr));gap:4px">${cells}</div>
  <span style="font-size:10px;color:#5E5A52">1화를 5,000자로 친 어림값이에요.</span>
</div>`;
  const unit = w.mostlyEnglish ? "단어" : "자";
  return root(
    `${progress(ctx)}${topBar(ctx, "원고량")}
${head}
${stamps}
<div style="margin-top:14px;background:#DCE7D2;padding:10px 16px;display:flex;flex-direction:column;gap:8px">
  <span style="${FH};font-weight:800;font-size:17px">주고받은 메시지</span>
  <div style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;justify-content:space-between;font-size:12px"><span>보낸 메시지 평균</span><b>${num(w.avgUser)}${unit}</b></div><div style="height:10px;background:#FFFFFF"><div style="width:${Math.round((w.avgUser / top) * 100)}%;height:10px;background:#1C1B18"></div></div></div>
  <div style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;justify-content:space-between;font-size:12px"><span>받은 메시지 평균</span><b>${num(w.avgChar)}${unit}</b></div><div style="height:10px;background:#FFFFFF"><div style="width:${Math.round((w.avgChar / top) * 100)}%;height:10px;background:#2F5D46"></div></div></div>
  ${
    w.ratio
      ? `<p style="margin:0;border-top:1px solid #A9BE98;padding-top:7px;font-size:12px;line-height:1.5">캐릭터는 내 글의 <b>${w.ratio}배</b>로 답했어요${w.mostlyEnglish ? "" : ` · 캐릭터 쪽은 웹소설 <b>${num(w.charEpisodes)}화</b> 분량`}</p>`
      : ""
  }
</div>
<div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
  <div style="display:flex;align-items:baseline;justify-content:space-between;border-bottom:1px solid #1C1B18;padding-bottom:6px"><span style="${FH};font-weight:800;font-size:17px">한 번에 가장 길었던</span>${anyLink ? `<span data-noshot="1" style="font-size:11px;color:#5E5A52">${allExact ? "누르면 그 메시지로 가요" : "누르면 그 방으로 가요"}</span>` : ""}</div>
  <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr))">
    ${longest(w.longestUser, "내가 보낸 메시지", `${w.longestUser?.characterName || ""} 방`, true)}
    ${longest(w.longestChar, "캐릭터가 보낸 메시지", w.longestChar?.characterName || "", false)}
  </div>
</div>
${footer(ctx)}`,
  );
}

// ── P.05 습관 ──
function pageHabit(issue, ctx) {
  const h = issue.habit;
  const max = Math.max(1, ...h.weekdays.map((d) => d.count));
  const days = h.weekdays
    .map((d, i) => {
      const on = i === h.topWeekday;
      const height = Math.max(2, Math.round((d.count / max) * 50));
      return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px">${on ? `<span style="font-size:11px;font-weight:700">${Math.round(d.share)}%</span>` : ""}<div style="width:100%;height:${height}px;background:${on ? ACCENT : "#B9B2A4"}"></div><span style="font-size:11px${on ? ";font-weight:700" : ""}">${WEEKDAYS[i]}</span></div>`;
    })
    .join("");
  const [line1, line2] = [h.together.withParticle, "함께했다"];
  const HOUR_NAMES = [["새벽", "0–4시"], ["아침", "4–8시"], ["오전", "8–12시"], ["오후", "12–16시"], ["저녁", "16–20시"], ["밤", "20–24시"]];
  let hoursBox = "";
  if (h.hours) {
    const top = Math.max(1, ...h.hours.buckets.map((b) => b.count));
    const bars = h.hours.buckets
      .map((b, i) => {
        const on = i === h.hours.top;
        const height = Math.max(2, Math.round((b.count / top) * 48));
        return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px">${on ? `<span style="font-size:11px;font-weight:700">${Math.round(b.share)}%</span>` : ""}<div style="width:100%;height:${height}px;background:${on ? ACCENT : "#5C7385"}"></div><span style="font-size:10px;line-height:1.3;text-align:center;${on ? "font-weight:700" : "color:#2E3D48"}">${HOUR_NAMES[i][0]}<br>${HOUR_NAMES[i][1]}</span></div>`;
      })
      .join("");
    const l = h.latest;
    const late = l
      ? `<${l.chatId ? `button data-act="open-chat" data-arg="${esc(l.chatId)}" data-message="${esc(l.messageId || "")}"` : "div"} style="display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:10px;align-items:center;border:0;border-top:1px solid #AFC4D6;padding:9px 0 0;background:transparent;text-align:left;font-family:inherit;color:#1C1B18${l.chatId ? ";cursor:pointer" : ""}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1C1B18" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"></path></svg><span style="font-size:12px;color:#2E3D48">가장 늦게 보낸 메시지 <b style="${FH};font-size:14px;color:#1C1B18">${dayPart(l.hour)} ${l.hour % 12 || 12}시 ${pad2(l.minute)}분</b> · ${esc(l.characterName || l.chatName || "")} 방</span></${l.chatId ? "button" : "div"}>`
      : "";
    hoursBox = `<div style="margin-top:10px;background:#D5E3EF;padding:12px 14px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><span style="${FH};font-weight:800;font-size:16px">${esc(h.hours.title)}</span><span style="display:flex;align-items:center;gap:4px;font-size:10px;font-weight:700;color:#2E3D48"><span aria-hidden="true" style="width:6px;height:6px;border-radius:50%;background:${ACCENT}"></span>자세히</span></div>
  <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;align-items:end;height:96px">${bars}</div>
  ${late}
</div>`;
  }
  return root(
    `${progress(ctx)}${topBar(ctx, "습관")}
${heading("#D5E3EF", "습관", `${esc(line1)}<br>${line2}`, h.perDay
  ? `모두 ${B(`${num(h.totalHours)}시간`)}이에요. 대화한 날마다 평균 ${esc(h.perDay)}씩 함께했어요.`
  : `모두 ${B(`${num(h.totalHours)}시간`)}이에요.`)}
<div style="margin-top:14px;border:1px solid #1C1B18;padding:12px 14px;display:flex;flex-direction:column;gap:10px">
  <span style="${FH};font-weight:800;font-size:16px"><span style="color:${ACCENT}">${WEEKDAYS[h.topWeekday]}요일</span>에 가장 많이 대화했어요</span>
  <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;align-items:end;height:92px">${days}</div>
</div>
${hoursBox}
${footer(ctx)}`,
  );
}

// ── P.06 올해의 목소리 (자세히 읽기) ──
function pageVoice(issue, ctx, ui) {
  const v = issue.voice;
  const both = !!(v.tabs.roleplay && v.tabs.conversation);
  const tabKey = both && ui?.voiceTab && v.tabs[ui.voiceTab] ? ui.voiceTab : v.firstTab;
  const tab = v.tabs[tabKey];
  const [first, ...rest] = tab.list;
  const pill = (key, label) =>
    `<button data-act="voice-tab" data-arg="${key}" aria-pressed="${tabKey === key}" style="height:30px;padding:0 12px;border:0;border-radius:999px;background:${tabKey === key ? "#1C1B18" : "transparent"};color:${tabKey === key ? "#F7F4EC" : "#5E5A52"};font-family:inherit;font-size:12px;cursor:pointer">${label}</button>`;
  const rows = rest
    .map(
      (r) =>
        `<div style="display:grid;grid-template-columns:24px minmax(0,1fr) auto;column-gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #D8D2C4"><span style="${FH};font-weight:800;font-size:18px;color:#5E5A52">${r.rank}</span><div style="display:flex;flex-direction:column;gap:5px;min-width:0"><span style="font-size:15px;font-weight:700;line-height:1.35;overflow-wrap:anywhere">${esc(r.name)}</span><div style="height:6px;background:#E6E0D2"><div style="width:${Math.max(1, Math.round((r.count / first.count) * 100))}%;height:6px;background:#1C1B18"></div></div></div><span style="font-size:13px">${num(r.count)}번</span></div>`,
    )
    .join("");
  const fact = (label, name, sub, border) =>
    `<div style="display:flex;flex-direction:column;gap:2px;padding:12px 14px;min-width:0${border ? ";border-right:1px solid #D9C980" : ""}"><span style="font-size:11px;color:#4A4636">${label}</span><span style="${FH};font-weight:800;font-size:16px;line-height:1.3;overflow-wrap:anywhere">${esc(name)}</span><span style="font-size:12px;color:#4A4636">${sub}</span></div>`;
  const unit = issue.writing?.mostlyEnglish ? "단어" : "자";
  return root(
    `${progress(ctx)}${topBar(ctx, "올해의 목소리")}
${heading("#F5E6A6", "올해의 목소리", "올해 가장 많이<br>대신 말해 준 모델", `${both || tabKey === "roleplay" ? (tabKey === "roleplay" ? "롤플" : "콘보") : "콘보"}에서 가장 많이 답한 모델은 ${B(esc(first.name))}, 모두 ${B(`${num(first.count)}번`)}이에요.`)}
<div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;min-height:36px"><span style="font-size:11px;color:#5E5A52">답변 수 순위</span>${both ? `<div style="display:flex;background:#EAE4D6;border-radius:999px;padding:3px">${pill("roleplay", "롤플")}${pill("conversation", "콘보")}</div>` : ""}</div>
<div style="display:flex;flex-direction:column;margin-top:8px;border-top:1px solid #1C1B18">
  <div style="display:grid;grid-template-columns:24px minmax(0,1fr) auto;column-gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid #D8D2C4"><span style="${FH};font-weight:800;font-size:22px;color:${ACCENT}">1</span><div style="display:flex;flex-direction:column;gap:5px;min-width:0"><span style="${FH};font-weight:800;font-size:19px;line-height:1.3;overflow-wrap:anywhere">${esc(first.name)}</span><div style="height:6px;background:#E6E0D2"><div style="width:100%;height:6px;background:${ACCENT}"></div></div></div><span style="font-size:14px;font-weight:700">${num(first.count)}번</span></div>
  ${rows}
</div>
<div style="margin-top:12px;background:#F5E6A6;display:grid;grid-template-columns:repeat(${tab.slow ? 2 : 1},minmax(0,1fr))">
  ${fact("가장 수다스러운 모델", tab.chatty.name, `답변 평균 ${num(tab.chatty.avgWords)}${unit}`, !!tab.slow)}
  ${tab.slow ? fact("가장 오래 고민한 모델", tab.slow.name, `답변 평균 ${num(tab.slow.avgSeconds)}초`, false) : ""}
</div>
<p style="margin:8px 0 0;font-size:11px;line-height:1.5;color:#5E5A52">같은 모델의 다른 표기만 하나로 묶고(버전이 다르면 따로), 모델 기록이 없는 답은 뺐어요.</p>
${footer(ctx)}`,
  );
}

// ── P.07 올해의 얼굴 (자세히 읽기) ──
function pageFace(issue, ctx) {
  const f = issue.face;
  const [first, ...rest] = f.list;
  const tints = ["#D5E3EF", "#F4D8CC", "#F5E6A6"];
  const rows = rest
    .map(
      (p, i) =>
        `<div style="display:grid;grid-template-columns:18px 40px minmax(0,1fr) auto;column-gap:10px;align-items:center;padding:9px 0${i < rest.length - 1 ? ";border-bottom:1px solid #D8D2C4" : ""}"><span style="${FH};font-weight:800;font-size:16px;color:#5E5A52">${i + 2}</span><span style="width:40px;height:40px;border-radius:50%;${bg(p.avatar, tints[i % 3]).replace("center/cover", "center top/cover")};border:1px solid #1C1B18;box-sizing:border-box"></span><div style="display:flex;flex-direction:column;gap:1px;min-width:0"><span style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</span><span style="font-size:11px;color:#5E5A52;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.desc)}</span></div><span style="${FH};font-weight:800;font-size:15px">${p.share}%</span></div>`,
    )
    .join("");
  return root(
    `${progress(ctx)}${topBar(ctx, "올해의 얼굴")}
${heading("#DCE7D2", "올해의 얼굴", "가장 자주<br>쓰고 나간 얼굴", `내가 보낸 메시지의 ${B(`${first.share}%`)}를 이 페르소나로 보냈어요.`)}
<div style="margin-top:14px;background:#DCE7D2;padding:16px;display:grid;grid-template-columns:88px minmax(0,1fr);column-gap:16px;align-items:center">
  <span style="width:88px;height:88px;border-radius:50%;${bg(first.avatar, "#FFFFFF").replace("center/cover", "center top/cover")};border:1px solid #1C1B18;box-sizing:border-box"></span>
  <div style="display:flex;flex-direction:column;gap:4px;min-width:0"><span style="font-size:10px;font-weight:700;letter-spacing:0.12em;color:${ACCENT}">1위</span><span style="${FH};font-weight:800;font-size:22px;line-height:1.2;overflow-wrap:anywhere">${esc(first.name)}</span>${first.desc ? `<span style="font-size:12px;line-height:1.45;color:#3A4A3F;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(first.desc)}</span>` : ""}<span style="font-size:12px;font-weight:700">메시지 ${num(first.messages)}개 · 만난 캐릭터 ${num(first.characters)}명</span></div>
</div>
<div style="display:flex;flex-direction:column;margin-top:6px">${rows}</div>
<div style="margin-top:12px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid #1C1B18;border-bottom:1px solid #1C1B18">
  <div style="display:flex;flex-direction:column;gap:2px;padding:10px 0;border-right:1px solid #D8D2C4"><span style="font-size:11px;color:#5E5A52">올해 꺼내 쓴 페르소나</span><span style="${FH};font-weight:800;font-size:22px;line-height:1.15">${num(f.used)}<span style="font-size:13px">개</span></span></div>
  <div style="display:flex;flex-direction:column;gap:2px;padding:10px 0 10px 12px;min-width:0"><span style="font-size:11px;color:#5E5A52">가장 발이 넓은 얼굴</span><span style="${FH};font-weight:800;font-size:16px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.widest.name)}</span><span style="font-size:11px;color:#5E5A52">캐릭터 ${num(f.widest.characters)}명과 만남</span></div>
</div>
${footer(ctx)}`,
  );
}

// ── P.08 화보·편집부 ──
const sampleUrl = (s) => (s && typeof s === "object" ? s.url : s) || null; // 예전 호는 주소만 담겨 있다
const MOSAIC = [
  ["grid-column:span 2;grid-row:span 2", "#D5E3EF"],
  ["", "#F4D8CC"],
  ["grid-row:span 2", "#DCE7D2"],
  ["", "#F5E6A6"],
  ["", "#C9D9C0"],
  ["grid-column:span 2", "#E9DCC6"],
];
function pagePictorial(issue, ctx) {
  const p = issue.pictorial;
  const has = p.pictures > 0;
  const tiles = MOSAIC.map(([span, color], i) =>
    sampleUrl(p.samples[i])
      ? `<button data-act="zoom" data-arg="${i}" aria-label="삽화 크게 보기" style="border:0;padding:0;cursor:pointer;font-family:inherit;${span ? span + ";" : ""}${bg(sampleUrl(p.samples[i]), color)}"></button>`
      : `<div style="${span ? span + ";" : ""}background:${color}"></div>`,
  ).join("");
  const more = p.pictures - Math.min(6, p.samples.length);
  const mosaic = has
    ? `<div style="margin-top:14px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:64px;gap:4px">${tiles}<div style="background:#1C1B18;color:#F7F4EC;display:flex;align-items:center;justify-content:center;${FH};font-weight:800;font-size:14px">${more > 0 ? `+${num(more)}` : num(p.pictures)}</div></div><span data-noshot="1" style="margin-top:4px;font-size:11px;color:#5E5A52">삽화를 누르면 크게 볼 수 있어요</span>`
    : "";
  const list = p.staff.slice(0, has ? 5 : 8);
  const maxRooms = Math.max(1, ...list.map((s) => s.rooms));
  const noteText = (s) =>
    !s.note ? "" : s.note.kind === "pictures" ? `위 화보 ${num(s.note.count)}컷의 작가` : s.note.kind === "echo" ? `올해 반응을 단 답 ${num(s.note.count)}개` : `일한 횟수 ${num(s.note.count)}번${s.note.more ? " 이상" : ""}`;
  const rows = list
    .map((s, i) => {
      const first = s.rank === 1;
      const title = s.title && s.title !== s.name ? ` <span style="font-weight:400;color:#5E5A52">· ${esc(s.title)}</span>` : "";
      const note = noteText(s);
      return `<div style="display:grid;grid-template-columns:22px minmax(0,1fr) auto;column-gap:8px;align-items:center;padding:7px 0${i < list.length - 1 ? ";border-bottom:1px solid #D8D2C4" : ""}"><span style="${FH};font-weight:800;font-size:16px;color:${first ? ACCENT : "#5E5A52"}">${s.rank}</span><div style="display:flex;flex-direction:column;gap:3px;min-width:0"><span style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}${title}</span><div style="height:4px;background:#E6E0D2"><div style="width:${Math.round((s.rooms / maxRooms) * 100)}%;height:4px;background:${first ? ACCENT : "#1C1B18"}"></div></div>${note ? `<span style="font-size:11px;color:#5E5A52">${note}</span>` : ""}</div><span style="font-size:13px;font-weight:700">${num(s.rooms)}개 방</span></div>`;
    })
    .join("");
  const staff = list.length
    ? `<div style="margin-top:14px;display:flex;flex-direction:column"><div style="display:flex;align-items:baseline;justify-content:space-between;border-bottom:1px solid #1C1B18;padding-bottom:6px"><span style="${FH};font-weight:800;font-size:17px">편집부 배치표</span><span style="font-size:11px;color:#5E5A52">지금 맡고 있는 방 기준</span></div>${rows}</div>`
    : "";
  return root(
    `${progress(ctx)}${topBar(ctx, has ? "화보" : "편집부")}
${
  has
    ? heading("#D5E3EF", "화보", `올해의 화보<br>${num(p.pictures)}컷`, "방마다 뽑은 삽화를 한데 모았어요.", 36)
    : heading("#D5E3EF", "편집부", "올해의 편집부", "방마다 일을 맡아 준 에이전트들이에요.", 36)
}
${mosaic}${staff}
${footer(ctx)}`,
  );
}

/** 화보 크게 보기: 어두운 바탕 위에 그림이 다 들어오게. index = 맛보기 번호 */
function sheetZoom(issue, index) {
  const list = (issue.pictorial?.samples || []).slice(0, 6);
  const item = list[index];
  if (!item) return "";
  const url = sampleUrl(item);
  const room = typeof item === "object" && item.room ? `${esc(item.room)} · ` : "";
  const nav = (act, label, path) =>
    `<button data-act="${act}" aria-label="${label}" ${list.length < 2 ? 'disabled style="visibility:hidden;' : 'style="'}width:44px;height:44px;border:1px solid #F7F4EC;border-radius:50%;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F7F4EC" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"></path></svg></button>`;
  return `<div data-act="zoom-close" role="dialog" aria-label="삽화 크게 보기" style="position:absolute;left:0;top:0;width:390px;height:844px;box-sizing:border-box;background:rgba(20,19,17,0.95);display:flex;flex-direction:column;font-family:var(--yb);color:#F7F4EC">
  <div style="height:56px;display:flex;align-items:center;justify-content:flex-end;padding:0 8px"><button data-act="zoom-close" aria-label="닫기" style="width:44px;height:44px;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F7F4EC" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></div>
  <div data-act="noop" role="img" aria-label="삽화" style="flex-grow:1;min-height:0;margin:0 12px;background:${cssUrl(url)} center/contain no-repeat"></div>
  <div data-act="noop" style="height:76px;display:grid;grid-template-columns:44px minmax(0,1fr) 44px;column-gap:8px;align-items:center;padding:0 12px 8px">${nav("zoom-prev", "앞 삽화", "M19 12H5M11 6l-6 6 6 6")}<span style="text-align:center;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${room}${index + 1} / ${list.length}</span>${nav("zoom-next", "다음 삽화", "M5 12h14M13 6l6 6-6 6")}</div>
</div>`;
}

// ── P.09 단신 ──
function pageBriefs(issue, ctx) {
  const b = issue.briefs;
  const detail = issue.mode === "detail";
  const dotMark = `<span aria-hidden="true" style="width:6px;height:6px;border-radius:50%;background:${ACCENT}"></span>`;
  const cell = (label, value, sub, heavy = false) =>
    `<div style="display:flex;flex-direction:column;gap:2px;border-top:1px solid #1C1B18;padding-top:8px"><span style="${heavy ? "display:flex;align-items:center;gap:5px;" : ""}font-size:10px;font-weight:700;letter-spacing:0.12em;color:${ACCENT}">${label}${heavy ? dotMark : ""}</span><span style="${FH};font-weight:800;font-size:20px;line-height:1.25">${value}</span><span style="font-size:11px;color:#5E5A52">${sub}</span></div>`;
  const cells = [];
  if (b.busiestDay?.count > 0) cells.push(cell("가장 바빴던 하루", md(b.busiestDay.date), `하루에 메시지 ${num(b.busiestDay.count)}개`));
  if (b.streak?.days > 1) cells.push(cell("최장 연속 출석", `${num(b.streak.days)}일 연속`, `${dot(b.streak.from)}부터 ${dot(b.streak.to)}까지`));
  if (b.marathonMs >= 3600000) cells.push(cell("밤샘 마라톤", `약 ${num(b.marathonHours)}시간`, "한 번 앉아서 가장 오래 이어간 대화"));
  else if (b.marathonMs >= 600000) cells.push(cell("밤샘 마라톤", `약 ${Math.round(b.marathonMs / 60000)}분`, "한 번 앉아서 가장 오래 이어간 대화"));
  if (b.reunion) cells.push(cell("오랜만의 재회", `${num(b.reunion.days)}일 만에`, `${esc(b.reunion.characterName)}에게 돌아감`));
  if (b.passing > 0) cells.push(cell("스쳐 간 인연", `${num(b.passing)}명`, "열 마디도 못 나누고 헤어진 캐릭터"));
  if (b.imported) cells.push(cell("이사 온 이야기", `${num(b.imported.rooms)}개 방`, `다른 곳에서 데려온 메시지 ${num(b.imported.messages)}개`));
  if (detail) {
    // ● 칸은 0이어도 싣는다(센 것인지 안 센 것인지 알 수 있게 — 16장 1번)
    const ng = b.retakes?.total || 0;
    cells.push(
      cell("NG", `${num(ng)}번`, ng > 0 ? `다시 찍은 답 · 최다 ${num(b.retakes.max)}테이크` : "다시 찍은 답", true).replace(`letter-spacing:0.12em;color:${ACCENT}`, "letter-spacing:0.12em;color:#5E5A52"),
    );
    cells.push(
      `<div style="display:flex;flex-direction:column;gap:2px;border-top:1px solid #1C1B18;padding:8px 10px;margin-left:-10px;background:#F5E6A6"><span style="display:flex;align-items:center;gap:5px;font-size:10px;font-weight:700;letter-spacing:0.12em;color:${ACCENT}">원테이크${dotMark}</span><span style="${FH};font-weight:800;font-size:20px;line-height:1.25">${ng === 0 ? 100 : (b.oneTake ?? 100)}%</span><span style="font-size:11px;color:#4A4636">한 번에 OK 난 답</span></div>`,
    );
    cells.push(cell("통역 출동", `${num(b.translated)}번`, "번역해서 읽은 답", true));
    cells.push(cell("대필", `${num(b.ghostwritten)}번`, "바로 올린 대사만 세요. 초안은 기록이 안 남아요", true));
    cells.push(cell("보낸 사진", `${num(b.photos)}장`, "캐릭터에게 보여 준 그림", true));
  }
  const modes = b.modes
    ? `<div style="margin-top:12px;background:#F5E6A6;padding:10px 14px;display:flex;flex-direction:column;gap:6px">
  <div style="display:flex;justify-content:space-between;align-items:baseline"><span style="${FH};font-weight:800;font-size:16px">롤플 vs 콘보</span><span style="font-size:11px;color:#4A4636">메시지 수</span></div>
  <div style="display:flex;height:14px"><div style="width:${b.modes.roleplay.share}%;background:${ACCENT}"></div><div style="width:${b.modes.conversation.share}%;background:#1C1B18"></div></div>
  <div style="display:flex;justify-content:space-between;font-size:12px"><span><b>롤플</b> ${num(b.modes.roleplay.messages)} · ${b.modes.roleplay.share}%</span><span><b>콘보</b> ${num(b.modes.conversation.messages)} · ${b.modes.conversation.share}%</span></div>
</div>`
    : "";
  return root(
    `${progress(ctx)}${topBar(ctx, "단신")}
${heading("#F5E6A6", "단신", "넘기기 아까운 기록", "", 30)}
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 16px;margin-top:12px">${cells.join("")}</div>
${modes}
${detail ? `<span style="margin-top:18px;display:flex;align-items:center;gap:6px;font-size:11px;color:#5E5A52">${dotMark}표시는 자세히 읽기를 켰을 때만 실려요</span>` : ""}
${footer(ctx)}`,
  );
}

// ── P.10 예고 ──
function pageTeaser(issue, ctx) {
  const t = issue.teaser;
  const personNo = issue.pages.find((p) => p.key === "person")?.no;
  return root(
    `${progress(ctx, true)}${topBar(ctx, "예고", { dark: true })}
<div style="display:flex;flex-direction:column;gap:14px;border-top:2px solid #F7F4EC;padding-top:12px">
  <span style="align-self:flex-start;background:#F7F4EC;color:#1C1B18;padding:3px 8px;font-size:11px;font-weight:700;letter-spacing:0.1em">다음 페이지 예고</span>
  <div style="display:flex;gap:28px;align-items:flex-end">
    <div style="display:flex;flex-direction:column;gap:2px"><span style="${FH};font-weight:800;font-size:64px;line-height:1">${num(t.characters)}</span><span style="font-size:12px;color:#B9B2A4">만난 캐릭터</span></div>
    <div style="display:flex;flex-direction:column;gap:2px"><span style="${FH};font-weight:800;font-size:64px;line-height:1;color:#8E887C">${num(t.over50)}</span><span style="font-size:12px;color:#B9B2A4">50개 넘게 답해 준 캐릭터</span></div>
  </div>
  <p style="margin:0;font-size:15px;line-height:1.65;color:#D9D3C7">올해 <b style="color:#F7F4EC">${num(t.over50)}명</b>과 메시지를 50개 넘게 나눴어요. 그중 <b style="color:#F7F4EC">한 캐릭터</b>와 나눈 대화가 전체의 <b style="color:#F08A73">${t.topShare}%</b>였어요.</p>
  <div style="display:flex;height:48px;border-radius:999px;overflow:hidden">
    <div style="width:${Math.min(92, t.topShare)}%;min-width:76px;background:${ACCENT};display:flex;align-items:center;padding-left:16px;box-sizing:border-box;${FH};font-weight:800;font-size:16px;letter-spacing:0.1em;color:#FFFFFF">???</div>
    <div style="flex-grow:1;background:#3A3833;display:flex;align-items:center;padding-left:16px;font-size:14px;color:#D9D3C7">그 외</div>
  </div>
</div>
<div style="flex-grow:1;display:flex;align-items:center;justify-content:center"><div style="width:150px;height:150px;border-radius:50%;background:#2A2925;border:1.5px dashed #6B675E;display:flex;align-items:center;justify-content:center;${FH};font-weight:800;font-size:56px;color:#6B675E">?</div></div>
<h1 style="margin:0;${FH};font-weight:800;font-size:34px;line-height:1.2;letter-spacing:-0.03em">그 한 명은<br>누구였을까요?</h1>
<div data-noshot="1" style="display:flex;align-items:center;justify-content:space-between;margin-top:16px;height:44px;border-top:1px solid #3A3833"><span style="font-size:12px;color:#B9B2A4">넘기면 공개돼요</span><span style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700">P.${pad2(personNo)} 올해의 인물${ARROW("#F7F4EC")}</span></div>
${footer(ctx, { color: "#8E887C", top: "6px", auto: false })}`,
    { dark: true },
  );
}

// ── P.11 올해의 인물 ──
function pagePerson(issue, ctx) {
  const p = issue.person;
  const stat = (label, value, unit, padding, border) =>
    `<div style="display:flex;flex-direction:column;gap:2px;padding:${padding}${border ? ";border-right:1px solid #D8D2C4" : ""}"><span style="font-size:11px;color:#5E5A52">${label}</span><span style="${FH};font-weight:800;font-size:24px;line-height:1.1">${value}<span style="font-size:13px">${unit}</span></span></div>`;
  const nameSize = p.name.length > 9 ? 28 : p.name.length > 6 ? 34 : 40;
  const visit = p.streakDays >= 2 ? `${num(p.streakDays)}일 연속으로 찾아갔어요.` : `메시지 ${num(p.messages)}개를 나눴어요.`;
  return root(
    `${progress(ctx)}${topBar(ctx, "올해의 인물")}
<div style="position:relative;margin:0 -20px;height:380px;${bg(p.avatar, "#F4D8CC")};background-position:center top;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden">
  <div aria-hidden="true" style="position:absolute;left:0;right:0;top:0;height:130px;background:linear-gradient(rgba(28,27,24,0.66),rgba(28,27,24,0))"></div>
  <div style="position:relative;display:flex;justify-content:space-between;align-items:flex-start;padding:14px 20px 0">
    <span style="${FH};font-weight:800;font-size:13px;letter-spacing:0.16em;line-height:1.3;color:#F7F4EC">PERSON<br>OF THE YEAR</span>
    <span style="${FH};font-weight:800;font-size:30px;line-height:1;color:#F5E6A6">${ctx.year}</span>
  </div>
  <div style="background:#1C1B18;color:#F7F4EC;display:flex;justify-content:space-between;align-items:center;padding:9px 20px;font-size:11px;letter-spacing:0.12em"><span>올해의 인물 · 독점 공개</span><span>전체 대화의 ${p.share}%</span></div>
</div>
<div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
  <div style="display:flex;flex-direction:column;align-items:flex-start;gap:6px">
    <h1 style="margin:0;max-width:100%;${FH};font-weight:800;font-size:${nameSize}px;line-height:1.1;letter-spacing:-0.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</h1>
    <span style="flex-shrink:0;border:1.5px solid ${ACCENT};color:${ACCENT};border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700">${esc(p.title)}</span>
  </div>
  <p style="margin:0;${FH};font-weight:600;font-size:19px;line-height:1.45"><span style="color:${ACCENT}">${md(p.firstDate)}</span>에 처음 만나<br>${visit}</p>
</div>
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:14px;border-top:1px solid #1C1B18;border-bottom:1px solid #1C1B18">
  ${stat("전체 대화 중", p.share, "%", "10px 0", true)}
  ${stat("받은 메시지", num(p.messages), "개", "10px 0 10px 12px", true)}
  ${stat("만난 지", num(p.daysSinceFirst), "일", "10px 0 10px 12px", false)}
</div>
<button data-noshot="1" data-act="open-chat" data-arg="${esc(p.lastRoomId)}" style="margin-top:14px;height:48px;border:0;border-radius:4px;background:#1C1B18;color:#F7F4EC;${FH};font-weight:600;font-size:16px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px">다시 만나러 가기${ARROW("#F7F4EC")}</button>
${footer(ctx)}`,
  );
}

// ── P.12 단골 명단 ──
const RANK_COLORS = ["#FFFFFF", "#D5E3EF", "#DCE7D2", "#F5E6A6", "#E6E0CF"];
function pageRanking(issue, ctx) {
  const list = issue.ranking.list;
  const first = list[0];
  const rest = list.slice(1);
  const rows = rest
    .map(
      (c, i) =>
        `<div style="display:grid;grid-template-columns:20px 40px minmax(0,1fr) auto;column-gap:12px;align-items:center;padding:9px 0${i < rest.length - 1 ? ";border-bottom:1px solid #D8D2C4" : ""}"><span style="${FH};font-weight:800;font-size:18px;color:#5E5A52">${i + 2}</span><span style="width:40px;height:40px;border-radius:50%;${bg(c.avatar, RANK_COLORS[i + 1])};border:1px solid #1C1B18;box-sizing:border-box"></span><div style="display:flex;flex-direction:column;gap:4px;min-width:0"><span style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</span><div style="height:4px;background:#E6E0D2"><div style="width:${Math.round((c.messages / first.messages) * 100)}%;height:4px;background:#1C1B18"></div></div><span style="font-size:11px;color:#5E5A52">처음 만난 날 ${dot(c.firstDate)} · 메시지 ${num(c.messages)}개</span></div><span style="${FH};font-weight:800;font-size:16px">${c.share}%</span></div>`,
    )
    .join("");
  return root(
    `${progress(ctx)}${topBar(ctx, "단골 명단")}
${heading("#F4D8CC", "단골 명단", `올해의 단골<br>TOP ${list.length}`, "올해의 인물과 나란히 이름을 올린, 가장 자주 찾아간 캐릭터들이에요.", 34)}
<div style="margin-top:14px;background:#F4D8CC;padding:14px 16px;display:grid;grid-template-columns:20px 56px minmax(0,1fr);column-gap:12px;align-items:center">
  <span style="${FH};font-weight:800;font-size:26px;color:${ACCENT}">1</span>
  <span style="width:56px;height:56px;border-radius:50%;${bg(first.avatar, "#FFFFFF")};border:1px solid #1C1B18;box-sizing:border-box"></span>
  <div style="display:flex;flex-direction:column;gap:3px;min-width:0">
    <span style="align-self:flex-start;font-size:10px;font-weight:700;letter-spacing:0.12em;color:${ACCENT}">올해의 인물</span>
    <span style="${FH};font-weight:800;font-size:20px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(first.name)}</span>
    <span style="font-size:12px;color:#5A4038">전체의 <b>${first.share}%</b> · 메시지 ${num(first.messages)}개</span>
  </div>
</div>
<div style="display:flex;flex-direction:column;margin-top:6px">${rows}</div>
<p style="margin:8px 0 0;font-size:11px;color:#5E5A52">캐릭터가 보낸 메시지 기준 · 가져온 대화 제외</p>
${footer(ctx)}`,
  );
}

// ── P.13 한 장 요약 ──
function pageSummary(issue, ctx) {
  const no = (key) => issue.pages.find((p) => p.key === key)?.no;
  const lines = [];
  if (no("activity")) lines.push([no("activity"), "연간 결산", issue.activity.title]);
  if (no("writing")) lines.push([no("writing"), "원고량", issue.writing.mostlyEnglish ? `${man(issue.writing.userWords)} 단어` : `웹소설 ${num(issue.writing.episodes)}화 분량`]);
  if (no("habit")) lines.push([no("habit"), "습관", `${issue.habit.together.withParticle} 함께했다`]);
  if (no("voice") && issue.voice?.top) lines.push([no("voice"), "올해의 목소리", `${issue.voice.top.name} · ${num(issue.voice.top.count)}번`]);
  if (no("face") && issue.face?.top) lines.push([no("face"), "올해의 얼굴", issue.face.top.name]);
  if (no("pictorial")) {
    const p = issue.pictorial;
    lines.push(p.pictures > 0 ? [no("pictorial"), "화보", `삽화 ${num(p.pictures)}컷`] : [no("pictorial"), "편집부", `${p.staff[0]?.title || p.staff[0]?.name || ""} ${num(p.staff[0]?.rooms)}개 방`]);
  }
  if (no("briefs")) {
    const b = issue.briefs;
    lines.push([no("briefs"), "단신", b.marathonMs >= 3600000 ? `밤샘 마라톤 약 ${num(b.marathonHours)}시간` : `${num(b.streak.days)}일 연속 출석`]);
  }
  const rows = lines
    .map(
      ([n, label, text], i) =>
        `<div style="display:grid;grid-template-columns:28px 74px minmax(0,1fr);align-items:baseline;padding:6px 0${i < lines.length - 1 ? ";border-bottom:1px solid #E6E0D2" : ""}"><span style="${FH};font-weight:800;font-size:13px;color:${ACCENT}">${pad2(n)}</span><span style="font-size:11px;color:#5E5A52">${label}</span><span style="${FH};font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(text)}</span></div>`,
    )
    .join("");
  const stat = (value, label, padding, border) =>
    `<div style="display:flex;flex-direction:column;padding:${padding}${border ? ";border-right:1px solid #D8D2C4" : ""}"><span style="${FH};font-weight:800;font-size:22px;line-height:1.15">${num(value)}</span><span style="font-size:11px;color:#5E5A52">${label}</span></div>`;
  const person = issue.person
    ? `<div style="display:flex;align-items:center;gap:12px"><div style="width:48px;height:48px;border-radius:50%;${bg(issue.person.avatar, "#F4D8CC")};border:1px solid #1C1B18;flex-shrink:0;box-sizing:border-box"></div><div style="display:flex;flex-direction:column;gap:1px;flex-grow:1;min-width:0"><span style="font-size:10px;font-weight:700;letter-spacing:0.12em;color:${ACCENT}">올해의 인물</span><span style="${FH};font-weight:800;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(issue.person.name)}</span></div><span style="${FH};font-weight:800;font-size:18px">${issue.person.share}%</span></div>`
    : "";
  return root(
    `${progress(ctx)}${topBar(ctx, `P.${pad2(ctx.no)} · 한 장 요약`, { brand: false })}
<div style="background:#FFFFFF;border:1px solid #1C1B18;display:flex;flex-direction:column">
  <div style="background:#F5E6A6;border-bottom:1px solid #1C1B18;padding:10px 16px;display:flex;align-items:baseline;justify-content:space-between"><span style="${FH};font-weight:800;font-size:20px;letter-spacing:-0.03em">마리나라 <span style="color:${ACCENT}">연말호</span></span><span style="font-size:10px;letter-spacing:0.14em;color:#4A4636">VOL.${ctx.year} · 특별판</span></div>
  <div style="padding:14px 16px 12px;display:flex;flex-direction:column;gap:12px">
    <h1 style="margin:0;${FH};font-weight:800;font-size:28px;line-height:1.15;letter-spacing:-0.03em">나의 ${ctx.year},<br>${num(issue.cover.daysSinceFirst)}일의 기록</h1>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid #1C1B18;border-bottom:1px solid #1C1B18">
      ${stat(issue.totals.messages, "메시지", "8px 0", true)}${stat(issue.activity.characters, "만난 캐릭터", "8px 0 8px 10px", true)}${stat(issue.activity.activeDays, "대화한 날", "8px 0 8px 10px", false)}
    </div>
    ${person}
    <div style="display:flex;flex-direction:column;border-top:1px solid #1C1B18">${rows}</div>
  </div>
  <div style="border-top:1px solid #1C1B18;padding:8px 16px;display:flex;align-items:center;justify-content:space-between"><span style="font-size:10px;letter-spacing:0.14em;color:#5E5A52">${ym(issue.cover.periodFrom)} — ${ym(issue.cover.periodTo)} · 비매품</span><div aria-hidden="true" style="width:64px;height:20px;background:repeating-linear-gradient(90deg,#1C1B18 0 2px,transparent 2px 4px,#1C1B18 4px 5px,transparent 5px 8px)"></div></div>
</div>
<div style="display:flex;gap:8px;margin-top:14px">
  <button data-act="save-open" style="flex-grow:1;height:48px;border:0;border-radius:4px;background:#1C1B18;color:#F7F4EC;${FH};font-weight:600;font-size:16px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F7F4EC" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"></path></svg>이미지로 저장</button>
  <button data-act="restart" style="height:48px;padding:0 13px;border:1px solid #1C1B18;border-radius:4px;background:transparent;color:#1C1B18;font-family:inherit;font-size:14px;white-space:nowrap;cursor:pointer">처음부터</button>
  <button data-act="back-to-old" style="height:48px;padding:0 13px;border:1px solid #1C1B18;border-radius:4px;background:transparent;color:#1C1B18;font-family:inherit;font-size:14px;white-space:nowrap;cursor:pointer">보관함</button>
</div>
<button data-act="colophon" style="align-self:center;margin-top:6px;min-height:32px;border:0;background:transparent;font-family:inherit;display:flex;align-items:center;gap:4px;font-size:12px;color:#5E5A52;text-decoration:underline;text-underline-offset:3px;cursor:pointer">이 호를 만든 방법<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg></button>
${footer(ctx)}`,
  );
}

// ── 저장 시트 (한 장 요약 위에 올라온다) ──
const PAGE_TINTS = { cover: "#D5E3EF", first: "#F4D8CC", activity: "#F5E6A6", writing: "#DCE7D2", habit: "#D5E3EF", voice: "#F5E6A6", face: "#DCE7D2", pictorial: "#D5E3EF", briefs: "#F5E6A6", teaser: "#1C1B18", person: "#F4D8CC", ranking: "#F4D8CC", summary: "#FFFFFF" };
/** ui = { seen: {key:true}, sel: {key:true}, merge, busy: "만드는 중 글" | "", ready: 장 수(공유를 기다리는 중) | 0 } */
function sheetSave(issue, ui) {
  const seen = issue.pages.filter((p) => ui.seen[p.key]);
  const picked = seen.filter((p) => ui.sel[p.key]);
  const allOn = seen.length > 0 && picked.length === seen.length;
  const thumbs = issue.pages
    .map((p) => {
      const can = !!ui.seen[p.key];
      const on = can && !!ui.sel[p.key];
      const tint = PAGE_TINTS[p.key] || "#FFFFFF";
      const fg = tint === "#1C1B18" ? "#F7F4EC" : "#1C1B18";
      return `<button data-act="save-pick" data-arg="${p.key}" aria-pressed="${on}" aria-label="P.${pad2(p.no)} ${esc(p.name)}${can ? "" : " (아직 안 본 페이지)"}" ${can ? "" : 'aria-disabled="true"'} style="border:0;background:transparent;padding:0;cursor:${can ? "pointer" : "default"};display:flex;flex-direction:column;gap:4px;font-family:inherit;color:#1C1B18;text-align:left;min-width:0;opacity:${can ? 1 : 0.35}">
  <span style="position:relative;display:flex;flex-direction:column;justify-content:space-between;width:100%;height:84px;box-sizing:border-box;padding:6px;background:${tint};border:${on ? `2px solid ${ACCENT}` : can ? "1px solid #D8D2C4" : "1px dashed #9B9283"}">
    <span style="${FH};font-weight:800;font-size:13px;color:${fg}">${pad2(p.no)}</span>
    <span style="display:flex;flex-direction:column;gap:3px"><span style="display:block;width:80%;height:3px;background:${fg};opacity:0.3"></span><span style="display:block;width:55%;height:3px;background:${fg};opacity:0.3"></span></span>
    ${can ? `<span style="position:absolute;top:5px;right:5px;width:16px;height:16px;border-radius:50%;box-sizing:border-box;background:${on ? ACCENT : "#FFFFFF"};border:1.5px solid ${on ? ACCENT : "#B9B2A4"};display:flex;align-items:center;justify-content:center">${on ? `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"></path></svg>` : ""}</span>` : ""}
  </span>
  <span style="font-size:11px;font-weight:${on ? 700 : 400};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%">${esc(p.name)}</span>
</button>`;
    })
    .join("");
  const count = picked.length;
  const label = ui.busy
    ? esc(ui.busy)
    : ui.ready
      ? `${ui.ready === 1 ? "이미지" : `이미지 ${ui.ready}장`} 내보내기`
      : count === 0
        ? "저장할 페이지를 골라 주세요"
        : ui.merge
          ? `선택한 ${count}장을 한 장으로 저장`
          : `선택한 ${count}장 저장`;
  const dead = !!ui.busy || (!ui.ready && count === 0);
  return `<div data-act="sheet-close" style="position:absolute;left:0;top:0;width:390px;height:844px;background:rgba(28,27,24,0.48)"></div>
<div role="dialog" aria-label="저장할 페이지 고르기" style="position:absolute;left:0;bottom:0;width:390px;height:584px;box-sizing:border-box;background:#F7F4EC;color:#1C1B18;font-family:var(--yb);border-radius:16px 16px 0 0;padding:10px 20px 20px;display:flex;flex-direction:column">
  <div style="align-self:center;width:36px;height:4px;border-radius:2px;background:#C9C2B4"></div>
  <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px"><h1 style="margin:0;${FH};font-weight:800;font-size:20px;letter-spacing:-0.02em">어떤 페이지를 저장할까요?</h1><button data-act="save-all" style="height:44px;margin-right:-8px;padding:0 8px;border:0;background:transparent;font-family:inherit;font-size:13px;font-weight:700;color:${ACCENT};cursor:pointer">${allOn ? "모두 해제" : "모두 선택"}</button></div>
  <p style="margin:0;font-size:13px;color:#5E5A52">${ui.ready ? "이미지를 다 만들었어요. 아래 단추를 누르면 공유·저장 창이 열려요." : "지금까지 넘겨 본 페이지 중에서 골라요."}</p>
  <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px 8px;margin-top:14px">${thumbs}</div>
  <button data-act="save-merge" aria-pressed="${!!ui.merge}" style="margin-top:14px;height:44px;border:0;border-top:1px solid #D8D2C4;background:transparent;padding:0;display:flex;align-items:center;justify-content:space-between;font-family:inherit;color:#1C1B18;cursor:pointer">
    <span style="display:flex;flex-direction:column;align-items:flex-start;gap:1px"><span style="font-size:14px;font-weight:700">한 장으로 이어 붙이기</span><span style="font-size:11px;color:#5E5A52">고른 페이지를 세로로 붙여 이미지 하나로</span></span>
    <span style="width:40px;height:24px;border-radius:999px;background:${ui.merge ? ACCENT : "#C9C2B4"};display:flex;align-items:center;padding:3px;box-sizing:border-box;justify-content:${ui.merge ? "flex-end" : "flex-start"}"><span style="width:18px;height:18px;border-radius:50%;background:#FFFFFF"></span></span>
  </button>
  <button data-act="${ui.ready ? "save-share" : "save-go"}" ${dead ? 'disabled aria-disabled="true"' : ""} style="margin-top:auto;height:52px;border:0;border-radius:4px;background:${dead ? "#9B9283" : "#1C1B18"};color:#F7F4EC;${FH};font-weight:600;font-size:16px;cursor:${dead ? "default" : "pointer"};display:flex;align-items:center;justify-content:center;gap:8px">${dead ? "" : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F7F4EC" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"></path></svg>`}${label}</button>
</div>`;
}

// ── 판권면 시트 (한 장 요약 위에 올라온다) ──
function sheetColophon(issue) {
  const zone = issue.tz === "Asia/Seoul" ? "한국 시간" : `${issue.tz || "이 기기"} 시간`;
  const rows = [
    ["메시지", "지금 보이는 메시지를 세요. 숨긴 메시지는 넣고, 시스템 메시지는 빼요. 캐릭터 순위는 그 캐릭터가 보낸 메시지로 매겨요."],
    ["날짜", `${zone} 자정 기준이에요. 다른 곳에서 가져온 메시지는 세지 않고 「이사 온 이야기」에만 실어요.`],
    [
      "함께한 시간",
      issue.habit?.summed === false
        ? "30분 넘게 쉬면 새로 앉은 걸로 쳐요. 여러 방을 같이 해도 한 번만 세요."
        : "30분 넘게 쉬면 새로 앉은 걸로 쳐요. 방마다 잰 시간을 더해서, 두 방을 오간 시간은 조금 겹쳐요.",
    ],
    ["원고량", "띄어쓰기와 기호를 뺀 글자 수예요. 웹소설 1화는 5,000자로 친 어림값이에요."],
    ["편집부·화보", "편집부는 지금 맡고 있는 방, 화보는 서버에 저장된 그림 장 수예요. 직접 올린 그림은 빼요."],
    ["자세히 읽기", "통역은 답을 번역한 것만, 대필은 메시지로 바로 올린 것만 세요. 입력창 초안으로 받은 대필은 기록이 남지 않아요.", true],
    ["다시 만들 때", "안 바뀐 방은 지난번에 읽은 값을 그대로 써요. 고친 메시지와 리롤까지 반영하려면 전부 다시 읽어요."],
    ["빠지는 것", "지운 방과 메시지는 셀 수 없어요. 조금 가져와서 오래 이어 쓴 방은 자세히 읽기에서만 가려내요. ● 표시가 없는 칸은 0이면 싣지 않았어요."],
  ];
  const body = rows
    .map(
      ([label, text, heavy], i) =>
        `<div style="display:grid;grid-template-columns:64px minmax(0,1fr);column-gap:10px;padding:8px 0${i < rows.length - 1 ? ";border-bottom:1px solid #D8D2C4" : ""}"><span style="${heavy ? "display:flex;align-items:flex-start;gap:4px;" : ""}font-size:11px;font-weight:700;color:${ACCENT}">${label}${heavy ? `<span aria-hidden="true" style="flex-shrink:0;margin-top:4px;width:6px;height:6px;border-radius:50%;background:${ACCENT}"></span>` : ""}</span><span style="font-size:12px;line-height:1.55">${text}</span></div>`,
    )
    .join("");
  return `<div data-act="sheet-close" style="position:absolute;left:0;top:0;width:390px;height:844px;background:rgba(28,27,24,0.48)"></div>
<div role="dialog" aria-label="이 호를 만든 방법" style="position:absolute;left:0;bottom:0;width:390px;height:770px;box-sizing:border-box;background:#F7F4EC;color:#1C1B18;font-family:var(--yb);border-radius:16px 16px 0 0;padding:10px 20px 20px;display:flex;flex-direction:column">
  <div style="align-self:center;width:36px;height:4px;border-radius:2px;background:#C9C2B4"></div>
  <div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:12px;border-bottom:2px solid #1C1B18;padding-bottom:8px"><h1 style="margin:0;${FH};font-weight:800;font-size:22px;letter-spacing:-0.02em">이 호를 만든 방법</h1><span style="font-size:10px;letter-spacing:0.14em;color:#5E5A52">판권</span></div>
  <p style="margin:8px 0 0;font-size:11px;color:#5E5A52">발행 ${esc(publishedLabel(issue.publishedAt, issue.tzOffset))} · ${issue.mode === "detail" ? "자세히 읽기" : "가볍게 읽기"}${issue.convo === false ? " · 콘보 빼고" : ""} · 수록 ${ymd(issue.period.from)} — ${ymd(issue.period.to)}${typeof issue.freshRooms === "number" && issue.keptRooms > 0 ? ` · 새로 읽은 방 ${num(issue.freshRooms)}개` : ""}</p>
  <div style="display:flex;flex-direction:column;margin-top:10px">${body}</div>
  <div style="margin-top:auto;display:flex;flex-direction:column;gap:6px">
    <span style="text-align:center;font-size:10px;letter-spacing:0.14em;color:#9B9283">MARINARA 연말호 편집부 · 비매품</span>
    <button data-act="sheet-close" style="height:48px;border:0;border-radius:4px;background:#1C1B18;color:#F7F4EC;${FH};font-weight:600;font-size:16px;cursor:pointer">닫기</button>
  </div>
</div>`;
}

const RENDERERS = {
  cover: pageCover,
  first: pageFirst,
  activity: pageActivity,
  writing: pageWriting,
  habit: pageHabit,
  voice: pageVoice,
  face: pageFace,
  pictorial: pagePictorial,
  briefs: pageBriefs,
  teaser: pageTeaser,
  person: pagePerson,
  ranking: pageRanking,
  summary: pageSummary,
};

/** 실린 장 하나를 그린다. ui = { month, metric } (장 안에서 고른 것) */
function renderPage(issue, index, ui) {
  const page = issue.pages[index];
  const fn = RENDERERS[page.key];
  const year = new Date(Date.parse(issue.publishedAt) - issue.tzOffset * 60000).getUTCFullYear();
  const ctx = { index, total: issue.pages.length, no: page.no, year };
  return { html: fn ? fn(issue, ctx, ui) : "", dark: page.key === "teaser" };
}

return { ACCENT, esc, man, publishedLabel, MAX_ISSUES, pageReopen, START_PAGES, pageStart, pageStoreFail, pagePrinting, sheetZoom, sheetSave, sheetColophon, renderPage };
})();

// 마리나라 연말호 — 창·넘기기·발행 흐름·저장
// build.mjs가 compute.js → Compute, pages.js → Pages 로 묶어 이 파일 앞에 붙인다.
// 마리나라 데이터는 읽기(GET)만 한다. 쓰는 곳은 이 확장의 저장소 하나뿐이다.

const EXT_NAME = "마리나라 연말호";
const HOST_ID = "yearend-issue-host";
const DETAIL_READY = true;
const DETAIL_PACE = 200; // 자세히 읽기에서 요청 사이를 띄우는 시간(ms). 서버의 분당 요청 제한에 닿지 않게
const CACHE_LIMIT = 400000; // 방별 결과를 저장소에 둘 때의 크기 한도(글자 수). 넘으면 저장을 포기하고 매번 다 읽는다
const W = 390;
const H = 844;

const log = {
  warn: (...a) => (marinara.log?.warn ? marinara.log.warn(`[${EXT_NAME}]`, ...a) : console.warn(`[${EXT_NAME}]`, ...a)),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const doFetch = typeof marinara.fetch === "function" ? marinara.fetch : window.fetch.bind(window);

const api = {
  async get(path, attempt = 0) {
    const res = await doFetch(path, { method: "GET", cache: "no-store", credentials: "same-origin" });
    if (res.status === 429 && attempt < 5) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(after > 0 ? after * 1000 : Math.min(60000, 5000 * 2 ** attempt));
      return api.get(path, attempt + 1);
    }
    if (!res.ok) throw Object.assign(new Error(`GET ${path} (${res.status})`), { status: res.status });
    if (!path.includes("/messages")) return res.json();
    const text = await res.text(); // 메시지를 받을 때만 받은 양을 센다(인쇄 중 화면)
    state.print.bytes += text.length;
    return JSON.parse(text);
  },
};

const state = {
  loaded: false,
  open: false,
  view: "start", // reopen | start | printing | issue
  issues: [], // 보관함(최신이 앞, 최대 3권)
  issue: null, // 지금 펼친 호
  draft: null, // 읽다 만 발행: { off, mode, convo, reuse, runId, total, stopped }. 읽은 값은 cache에 있다
  cache: { perChat: {} }, // 방별로 읽은 결과(발행 뒤에도 남긴다 — 14장)
  seen: {}, // 이 호에서 넘겨 본 장(저장 시트에서 고를 수 있는 장)
  save: { sel: {}, merge: false, busy: "", ready: 0, files: null }, // 저장 시트
  chats: null, // 방 목록. 응답이 커서 한 번 받은 것을 그 발행이 끝날 때까지 쓴다
  index: 0,
  ui: { month: null, metric: "messages" },
  shelf: { ask: null }, // 보관함에서 지울지 묻는 칸
  start: { off: {}, detail: false, convo: true, hasConvo: false, reuse: true, low: false, free: null, memUnknown: false, checking: false },
  sheet: null, // colophon
  zoom: null, // 크게 보는 삽화 번호
  print: { done: 0, total: 0, chatName: "", paused: false, error: "", running: false, signal: null, bytes: 0, stopped: false, waiting: false, checking: false },
};
const validIssue = (x) => x && x.formatVersion === Compute.FORMAT_VERSION && Array.isArray(x.pages) && x.pages.length > 0;

// ── 저장소 ──
const shelfOf = (saved) => (Array.isArray(saved.issues) ? saved.issues : saved.issue ? [saved.issue] : []).filter(validIssue).slice(0, Pages.MAX_ISSUES);
let savedRunId = null; // 저장소에 남아 있다고 아는 「읽다 만 기록」의 표
// 열 때마다 다시 읽는다(인쇄 중이 아닐 때): 다른 기기에서 만든 호가 바로 보이게(18장 덧붙임)
async function loadStore() {
  // 읽기에 성공한 뒤에만 읽은 것으로 친다. 못 읽은 채로 쓰면 보관된 호를 덮어쓴다(18장 1번)
  let saved;
  try {
    saved = (await marinara.storage.get()) || {};
  } catch (error) {
    log.warn("저장소를 읽지 못했어요", error);
    state.loaded = false;
    return;
  }
  state.loaded = true;
  try {
    state.issues = shelfOf(saved);
    // 한 권짜리로 저장돼 있던 예전 호는 읽을 때만 배열로 풀어 본다. 저장소에는 다음 발행·지우기 때 배열로 적힌다.
    // 여는 것만으로는 저장소에 아무것도 쓰지 않는다(19장 2번)
    if (saved.cache && saved.cache.v === Compute.CACHE_VERSION && saved.cache.perChat) state.cache = { perChat: saved.cache.perChat, detailMB: saved.cache.detailMB || 0 };
    if (saved.draft && saved.draft.runId) {
      state.draft = saved.draft;
      savedRunId = saved.draft.runId;
    } else {
      // 예전 형식의 읽다 만 기록은 쓰지 않고 둔다(다음 발행이 끝날 때 지워진다)
      // 저장했던 기록이 저장소에서 사라졌으면 다른 기기가 그 발행을 끝낸 것이다. 아직 저장한 적 없는 기록은 둔다
      if (state.draft && savedRunId === state.draft.runId) state.draft = null;
    }
  } catch (error) {
    log.warn("저장소를 읽지 못했어요", error);
  }
}
/** 보관함에 쓰기 직전에 다시 읽는다. 못 읽으면 null(그때는 쓰지 않는다) */
async function readShelf() {
  try {
    const saved = (await marinara.storage.get()) || {};
    return { issues: shelfOf(saved), draft: saved.draft && saved.draft.runId ? saved.draft : null };
  } catch (error) {
    log.warn("저장소를 읽지 못했어요", error);
    return null;
  }
}
async function saveStore(patch) {
  if (!state.loaded) return false; // 보관함을 못 읽은 상태에서는 아무것도 쓰지 않는다
  try {
    await marinara.storage.patch(patch);
    return true;
  } catch (error) {
    log.warn("저장소에 쓰지 못했어요", error);
    return false;
  }
}

// ── 화면 뼈대 ──
const host = document.createElement("div");
host.id = HOST_ID;
const shadow = host.attachShadow({ mode: "open" });
shadow.innerHTML = `<style>
:host{all:initial;--yh:'Hahmlet','Noto Serif KR','Nanum Myeongjo','AppleMyungjo','Batang',serif;--yb:'Pretendard Variable','Pretendard',-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif}
.launch{position:fixed;right:16px;bottom:88px;z-index:2147482000;height:36px;padding:0 14px;border:1px solid #1C1B18;border-radius:999px;background:#F7F4EC;color:#1C1B18;font-family:var(--yh);font-weight:800;font-size:13px;letter-spacing:-0.02em;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.launch b{color:#C63D26;font-weight:800}
.back{position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;background:rgba(20,19,17,.86);overscroll-behavior:contain;touch-action:pan-y}
.back.on{display:flex}
.back.fill{background:#F7F4EC}
.back.fill.dark{background:#1C1B18}
.frame{position:relative;overflow:hidden;flex:none}
.back:not(.fill) .frame{box-shadow:0 18px 60px rgba(0,0,0,.5)}
.card{width:${W}px;height:${H}px;transform-origin:0 0;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;line-height:normal;text-align:left;word-break:keep-all}
.card button{-webkit-appearance:none;appearance:none;margin:0}
.card button:focus-visible{outline:2px solid #C63D26;outline-offset:2px}
.toast{position:absolute;left:50%;bottom:84px;transform:translateX(-50%);max-width:300px;padding:9px 14px;border-radius:999px;background:#1C1B18;color:#F7F4EC;font-family:var(--yb);font-size:12px;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .2s}
.toast.on{opacity:1}
.nav{position:absolute;top:50%;width:44px;height:44px;margin-top:-22px;border:1px solid #1C1B18;border-radius:50%;background:#F7F4EC;display:none;align-items:center;justify-content:center;padding:0;cursor:pointer}
.nav.on{display:flex}
.nav:focus-visible{outline:2px solid #C63D26;outline-offset:2px}
</style>
<button class="launch" type="button" aria-label="마리나라 연말호 열기" title="마리나라 연말호">마리나라 <b>연말호</b></button>
<div class="back" role="dialog" aria-modal="true" aria-label="마리나라 연말호"><div class="frame"><div class="card"></div><div class="toast" role="status"></div></div><button class="nav prev" type="button" aria-label="앞 장"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1C1B18" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"></path></svg></button><button class="nav next" type="button" aria-label="다음 장"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1C1B18" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></button></div>`;
const $launch = shadow.querySelector(".launch");
const $back = shadow.querySelector(".back");
const $frame = shadow.querySelector(".frame");
const $card = shadow.querySelector(".card");
const $toast = shadow.querySelector(".toast");
const $prev = shadow.querySelector(".nav.prev");
const $next = shadow.querySelector(".nav.next");
let navRoom = false; // 틀 바깥 좌우에 화살표를 둘 자리가 있는가(72px 넘게)
function syncNav() {
  const paging = navRoom && state.open && state.view === "issue" && !!state.issue && !state.sheet && state.zoom === null;
  // 표지에서는 「이전」이 보관함으로 간다(17장 덧붙임 3)
  $prev.classList.toggle("on", paging);
  const label = state.index > 0 ? "앞 장" : "보관함으로";
  $prev.setAttribute("aria-label", label);
  $prev.title = label;
  $next.classList.toggle("on", paging && state.index < state.issue.pages.length - 1);
}

function fit() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const phone = vw <= 600;
  const scale = phone ? Math.min(vw / W, vh / H) : Math.min(1.2, (vh - 40) / H, (vw - 40) / W);
  $back.classList.toggle("fill", phone);
  $frame.style.width = `${Math.round(W * scale)}px`;
  $frame.style.height = `${Math.round(H * scale)}px`;
  $card.style.transform = `scale(${scale})`;
  const side = (vw - Math.round(W * scale)) / 2;
  navRoom = !phone && side > 72;
  $prev.style.left = `${Math.round(side - 16 - 44)}px`;
  $next.style.right = `${Math.round(side - 16 - 44)}px`;
  syncNav();
}

let toastTimer = 0;
function toast(text, ms = 2200) {
  $toast.textContent = text;
  $toast.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove("on"), ms);
}

// 발행 준비에서 고른 읽는 방식
const startMode = () => (DETAIL_READY && state.start.detail ? "detail" : "light");
const startRule = () => ({ mode: startMode(), convo: state.start.hasConvo ? state.start.convo : true });
function render() {
  if (!state.open) return;
  let html = "";
  let dark = false;
  if (state.view === "issue" && state.issue) {
    const out = Pages.renderPage(state.issue, state.index, state.ui);
    state.seen[state.issue.pages[state.index].key] = true;
    html = out.html;
    dark = out.dark;
  } else if (state.view === "reopen" && state.issues.length) {
    html = Pages.pageReopen(state.issues, state.shelf);
  } else if (state.view === "storefail") {
    html = Pages.pageStoreFail({ trying: state.storeTrying });
  } else if (state.view === "printing") {
    html = Pages.pagePrinting(state.print);
  } else {
    const hasCache = Object.keys(state.cache.perChat).length > 0;
    html = Pages.pageStart({
      ...state.start,
      detailReady: DETAIL_READY,
      hasOld: state.issues.length > 0,
      hasCache,
      plan: hasCache && state.chats ? Compute.planRead(state.chats, state.cache.perChat, { reuse: true, ...startRule() }) : null,
      detailMB: state.cache.detailMB || 0,
    });
  }
  if (state.sheet === "colophon" && state.view === "issue" && state.issue) html += Pages.sheetColophon(state.issue);
  if (state.sheet === "save" && state.view === "issue" && state.issue) html += Pages.sheetSave(state.issue, { ...state.save, seen: state.seen });
  if (state.zoom !== null && state.view === "issue" && state.issue) html += Pages.sheetZoom(state.issue, state.zoom);
  $card.innerHTML = html;
  $back.classList.toggle("dark", dark);
  syncNav();
}

// ── 열고 닫기 ──
const readThisRun = (draft) => Object.values(state.cache.perChat).filter((e) => e.run === draft.runId).length;
async function openIssue() {
  state.open = true;
  $back.classList.add("on");
  fit();
  if (!state.loaded || !(state.print.running || state.start.checking)) await loadStore();
  state.shelf.ask = null;
  if (!state.loaded) state.view = "storefail";
  else if (state.print.running) state.view = "printing";
  else if (state.draft) {
    state.view = "printing";
    state.print = { ...state.print, done: readThisRun(state.draft), total: state.draft.total || 0, paused: false, error: "" };
    if (state.draft.stopped) state.print.stopped = true; // 메모리로 멈춘 것은 사람이 눌러야 이어 한다(13장)
    else begin(true); // 읽다 만 데서 이어서(여유부터 확인)
  } else if (state.issues.length) state.view = "reopen";
  else enterStart();
  render();
}
// 발행 준비로 들어갈 때: 방 목록을 새로 한 번 받고(이 발행이 끝날 때까지 쓴다), 서버 여유도 본다
function enterStart() {
  state.view = "start";
  state.chats = null;
  loadChats().then(() => state.open && state.view === "start" && render());
  checkMemory();
}
let chatsLoading = null;
async function loadChats() {
  if (state.chats) return state.chats;
  chatsLoading ??= api
    .get("/api/chats")
    .then((list) => {
      state.chats = Array.isArray(list) ? list : [];
      // 콘보 방이 하나도 없으면 「콘보 방도 같이 세기」 스위치를 보여 주지 않는다
      state.start.hasConvo = state.chats.some((c) => c.mode === "conversation");
      return state.chats;
    })
    .catch(() => null)
    .finally(() => (chatsLoading = null));
  return chatsLoading;
}
// 발행 준비를 열 때 한 번: 여유를 알려 주지 않는 서버인지만 본다(안내 ③)
async function checkMemory() {
  const free = await Compute.readHeadroom(api);
  state.start.free = free;
  state.start.memUnknown = free === null;
  if (free !== null && free >= Compute.MEMORY.start) state.start.low = false;
  if (state.open && state.view === "start") render();
}
// 「발행 시작」·「이어서 인쇄」: 먼저 서버 메모리 여유를 본다. 모자라면 시작하지 않는다(13장)
// force = 「그냥 할게요」: 이 발행이 끝날 때까지 여유 확인을 끄고 읽는다(13장 5번)
async function begin(resume, force = false) {
  if (state.print.running || state.start.checking) return;
  stopWatchingServer();
  resume = !!(resume && state.draft);
  state.start.checking = state.print.checking = true;
  render();
  // 시작하기 전에 보관함을 다시 읽는다: 그사이 세 권이 찼거나, 다른 기기가 이 발행을 이미 끝냈을 수 있다(18장 덧붙임)
  const shelf = await readShelf();
  if (!shelf || (resume ? shelf.draft?.runId !== state.draft.runId && (shelf.draft || savedRunId === state.draft.runId) : shelf.issues.length >= Pages.MAX_ISSUES)) {
    state.start.checking = state.print.checking = false;
    if (!shelf) {
      state.loaded = false;
      state.view = "storefail";
      return render();
    }
    state.issues = shelf.issues;
    if (resume) {
      state.draft = shelf.draft;
      if (shelf.draft) savedRunId = shelf.draft.runId;
      state.print = { ...state.print, stopped: false, paused: false, dead: false, error: "" };
    }
    if (state.issues.length) state.view = "reopen";
    else enterStart();
    render();
    return toast(resume ? "다른 기기에서 이미 끝낸 발행이에요" : "세 권이 다 찼어요. 한 권을 지워 주세요");
  }
  state.issues = shelf.issues;
  const chats = await loadChats();
  if (!chats) {
    state.start.checking = state.print.checking = false;
    render();
    return toast("방 목록을 받지 못했어요. 잠시 뒤에 다시 해 주세요");
  }
  // 새로 읽을 방이 하나도 없으면 서버를 읽지 않으니 여유 확인 없이 바로 엮는다(14장 4번)
  const rule = resume
    ? { reuse: state.draft.reuse, runId: state.draft.runId, mode: state.draft.mode, convo: state.draft.convo }
    : { reuse: state.start.reuse, ...startRule() };
  const nothingToRead = Compute.planRead(chats, state.cache.perChat, rule).read === 0;
  const free = force || nothingToRead ? null : await Compute.readHeadroom(api);
  state.start.checking = state.print.checking = false;
  if (!force && !nothingToRead) {
    state.start.free = free;
    state.start.memUnknown = free === null;
    if (free !== null && free < Compute.MEMORY.start) {
      if (resume) {
        state.print = { ...state.print, done: readThisRun(state.draft), total: state.draft.total || 0, stopped: true, paused: false, error: "" };
        state.view = "printing";
      } else {
        state.start.low = true;
        state.view = "start";
      }
      render();
      return;
    }
  }
  state.start.low = false;
  if (!resume) state.draft = null;
  startPrinting(resume, force);
}
function closeIssue() {
  state.open = false;
  state.sheet = null;
  state.zoom = null;
  $back.classList.remove("on");
  $card.innerHTML = "";
}
function go(delta) {
  if (state.view !== "issue" || !state.issue || state.sheet || state.zoom !== null) return;
  if (delta < 0 && state.index === 0) return act("back-to-old", $card); // 보관함은 표지보다 한 장 앞
  const next =Math.max(0, Math.min(state.issue.pages.length - 1, state.index + delta));
  if (next === state.index) return;
  state.index = next;
  render();
}

// ── 발행 ──
// 「그냥 할게요」로 읽다가 서버가 죽었을 때: 다시 응답하는지 5초마다 가볍게 본다(이어 하기는 사람이 누른다)
let serverWatch = 0;
function stopWatchingServer() {
  clearInterval(serverWatch);
  serverWatch = 0;
}
function watchServer() {
  stopWatchingServer();
  let tries = 0;
  serverWatch = setInterval(async () => {
    if (++tries > 120 || !state.print.dead) return stopWatchingServer();
    try {
      const res = await doFetch("/api/health", { method: "GET", cache: "no-store", credentials: "same-origin" });
      if (!res.ok) return;
      state.print.back = true;
      stopWatchingServer();
      if (state.open && state.view === "printing") render();
    } catch {
      /* 아직 꺼져 있다 */
    }
  }, 5000);
}

// 중간 저장과 끝날 때의 저장을 한 줄로 세운다: 앞선 저장이 끝난 뒤에 쓴다(18장 2번). 다시 시도한 발행도 같은 줄에 선다
let saving = Promise.resolve();
const queueSave = (write) => (saving = saving.then(write, write));
async function startPrinting(resume, force = false) {
  if (state.print.running) return;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const tzOffset = new Date().getTimezoneOffset();
  const draft =
    resume && state.draft
      ? state.draft
      : {
          off: { ...state.start.off },
          mode: startMode(),
          convo: state.start.hasConvo ? state.start.convo : true,
          reuse: state.start.reuse !== false,
          runId: Date.now().toString(36),
          total: 0,
        };
  const signal = { aborted: false };
  state.draft = draft;
  draft.stopped = !!force; // 무릅쓰고 가다 죽어도 다시 열 때 저절로 이어 하지 않게
  const detail = draft.mode === "detail";
  state.print = { detail, dead: false, back: false, done: readThisRun(draft), total: draft.total || 0, chatName: "", paused: false, error: "", running: true, signal, bytes: 0, stopped: false, waiting: false, checking: false };
  state.view = "printing";
  render();
  let lastSaved = state.print.done;
  let lastDrawn = 0;
  // 방별 결과와 읽다 만 발행의 표를 한 벌로 남긴다. 너무 크면 방별 결과는 포기한다(보관함이 먼저)
  const cacheBody = () => {
    const body = { v: Compute.CACHE_VERSION, perChat: state.cache.perChat, detailMB: state.cache.detailMB || 0 };
    return JSON.stringify(body).length > CACHE_LIMIT ? null : body;
  };
  const saveDraft = () =>
    saveStore({
      draft: { off: draft.off, mode: draft.mode, convo: draft.convo, reuse: draft.reuse, runId: draft.runId, total: draft.total || 0, stopped: !!draft.stopped },
      cache: cacheBody(),
    }).then((ok) => {
      if (ok) savedRunId = draft.runId;
      return ok;
    });
  try {
    const raw = await Compute.readRooms(api, {
      mode: draft.mode,
      pace: detail ? DETAIL_PACE : 0,
      tz,
      tzOffset,
      signal,
      memory: force ? false : undefined,
      convo: draft.convo,
      chats: state.chats || undefined,
      reuse: draft.reuse,
      runId: draft.runId,
      resume: { perChat: state.cache.perChat },
      onProgress: (p) => {
        state.cache.perChat = p.perChat;
        draft.total = p.total;
        state.print.waiting = !!p.waiting;
        if (p.checking || p.waiting) {
          state.print.chatName = p.chatName || "";
          // 메시지를 나눠 받는 동안은 쪽마다 불리므로 화면은 가끔만 다시 그린다(단추가 눌리는 도중에 바뀌지 않게)
          if (state.open && state.view === "printing" && (p.waiting || Date.now() - lastDrawn > 700)) {
            lastDrawn = Date.now();
            render();
          }
          return;
        }
        state.print.done = p.done;
        state.print.total = p.total;
        state.print.chatName = p.chatName || "";
        if (state.open && state.view === "printing") render();
        // 무릅쓰고 읽을 때는 방 하나마다 남긴다(서버가 죽어도 읽은 데까지 남게)
        if (force || p.done - lastSaved >= (detail ? 3 : 10)) {
          lastSaved = p.done;
          queueSave(saveDraft);
        }
      },
    });
    state.cache.perChat = raw.perChat;
    if (raw.stopped && !signal.aborted) {
      // 서버 메모리가 모자라 멈췄다: 읽은 데까지 남기고, 다시 시도하지 않는다
      draft.stopped = true;
      await queueSave(saveDraft);
      state.print = { ...state.print, running: false, stopped: true, waiting: false, done: readThisRun(draft), total: raw.stopped.total };
      if (state.open && state.view === "printing") render();
      return;
    }
    if (signal.aborted) {
      await queueSave(saveDraft);
      state.print.running = false;
      state.print.paused = true;
      if (state.open && state.view === "printing") render();
      return;
    }
    // 처음부터 다 읽은 자세히 읽기라면 받은 양을 적어 둔다(다음 발행 준비의 안내에 쓴다)
    if (detail && !resume && raw.kept === 0 && state.print.bytes > 0) state.cache.detailMB = Math.max(1, Math.round(state.print.bytes / 1048576));
    const issue = Compute.buildIssue(raw, { tz, tzOffset, mode: draft.mode, off: draft.off, convo: draft.convo, fresh: raw.fresh, kept: raw.kept });
    if (issue.empty) {
      await queueSave(() => saveStore({ draft: null, cache: cacheBody() }));
      state.draft = null;
      state.print.running = false;
      state.view = state.issues.length ? "reopen" : "start";
      render();
      toast("실을 대화가 아직 없어요");
      return;
    }
    // 쓰기 직전에 보관함을 다시 읽고 그 목록에 더한다. 그사이 세 권이 찼으면 어느 호도 밀어내지 않는다(18장 덧붙임)
    const saved = await queueSave(async () => {
      const shelf = await readShelf();
      if (!shelf) return "unsaved";
      if (shelf.issues.length >= Pages.MAX_ISSUES) {
        state.issues = shelf.issues;
        await saveStore({ draft: null, cache: cacheBody() });
        return "full";
      }
      state.issues = [issue, ...shelf.issues];
      return (await saveStore({ issues: state.issues, issue: null, draft: null, cache: cacheBody() })) ? "saved" : "unsaved";
    });
    state.issue = issue;
    state.seen = {};
    state.draft = null;
    state.print.running = false;
    state.index = 0;
    state.ui = { month: null, metric: "messages" };
    state.view = "issue";
    render();
    if (saved === "full") toast("보관함이 다 차서 이 호는 보관하지 못했어요. 한 권을 지운 뒤 다시 만들어 주세요.", 7000);
    else if (saved !== "saved") toast("저장하지 못했어요. 지금은 볼 수 있어요");
  } catch (error) {
    log.warn("발행 중에 멈췄어요", error);
    queueSave(saveDraft); // 읽은 데까지 남긴다(실패한 방의 결과는 들어 있지 않다)
    state.print.running = false;
    state.print.done = readThisRun(draft);
    if (force && !(error && error.status)) {
      state.print.dead = true; // 안내 ④
      watchServer();
    } else state.print.error = "서버에서 읽어 오지 못했어요. 잠시 뒤에 이어서 인쇄해 주세요.";
    if (state.open && state.view === "printing") render();
  }
}

function openChat(chatId) {
  try {
    const store = globalThis.__MARINARA_HOST__?.stores?.chat;
    const set = store?.getState?.().setActiveChatId;
    if (typeof set !== "function") throw new Error("no host");
    set(chatId);
    closeIssue();
  } catch {
    toast("이 화면에서는 방을 바로 열 수 없어요");
  }
}

// ── 이미지로 저장 (4단계) ──
// 장을 그리는 HTML을 SVG 안에 넣어 그림으로 만든다. 바깥 자원은 못 쓰므로 그림은 미리 글자(data:)로 바꿔 넣는다.
const SHOT_WIDTH = 1080; // 저장하는 그림의 가로(픽셀). 세로는 장 비율대로(1080 × 2337)
const SHOT_MAX_AREA = 16000000; // 이어 붙일 때 캔버스가 감당하는 넓이(폰 사파리 기준)
const SHOT_HIDE = ["close", "save-open", "restart", "back-to-old", "colophon"]; // 그림에는 필요 없는 단추
const ROOT_VARS = `--yh:'Hahmlet','Noto Serif KR','Nanum Myeongjo','AppleMyungjo','Batang',serif;--yb:'Pretendard Variable','Pretendard',-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif`;
const inlined = new Map(); // 그림 주소 → data: 글자
async function inlineImage(url) {
  if (inlined.has(url)) return inlined.get(url);
  let data = null;
  try {
    const res = await doFetch(url, { method: "GET", credentials: "same-origin" });
    if (!res.ok) throw new Error(String(res.status));
    const bitmap = await createImageBitmap(await res.blob());
    // 큰 그림은 줄여서 넣는다(가장 크게 쓰는 자리가 가로 390 × 3배쯤)
    const ratio = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bitmap.width * ratio));
    c.height = Math.max(1, Math.round(bitmap.height * ratio));
    c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
    data = c.toDataURL("image/jpeg", 0.88);
  } catch (error) {
    log.warn("그림을 넣지 못했어요", url, error);
  }
  inlined.set(url, data);
  return data;
}
const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("그림으로 바꾸지 못했어요"));
    img.src = src;
  });
/** 실린 장 하나를 그림(Image)으로 */
async function shootPage(index) {
  const out = Pages.renderPage(state.issue, index, state.ui);
  const box = document.createElement("div");
  box.innerHTML = out.html;
  for (const el of box.querySelectorAll("[data-act]")) if (SHOT_HIDE.includes(el.getAttribute("data-act"))) el.style.visibility = "hidden";
  for (const el of box.querySelectorAll("[data-noshot]")) el.style.visibility = "hidden"; // 그림에서는 누를 수 없는 것(17장 3번)
  for (const el of box.querySelectorAll("[style]")) {
    const style = el.getAttribute("style");
    if (!style.includes("url(")) continue;
    let next = style;
    for (const m of style.matchAll(/url\((["']?)([^"')]+)\1\)/g)) {
      if (m[2].startsWith("data:")) continue;
      const data = await inlineImage(m[2].replace(/&amp;/g, "&"));
      next = next.replace(m[0], data ? `url("${data}")` : "none");
    }
    el.setAttribute("style", next);
  }
  const body = new XMLSerializer().serializeToString(box.firstElementChild);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="${ROOT_VARS};width:${W}px;height:${H}px;line-height:normal;text-align:left;word-break:keep-all"><style>button{-webkit-appearance:none;appearance:none;margin:0}</style>${body}</div></foreignObject></svg>`;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  if (typeof img.decode === "function") await img.decode().catch(() => {});
  return img;
}
const toBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("그림을 만들지 못했어요"))), "image/png"));
const isTouch = () => typeof matchMedia === "function" && matchMedia("(pointer:coarse)").matches;
async function saveImages() {
  if (state.save.busy || !state.issue) return;
  const pages = state.issue.pages.map((p, index) => ({ ...p, index })).filter((p) => state.seen[p.key] && state.save.sel[p.key]);
  if (!pages.length) return;
  const year = new Date(Date.parse(state.issue.publishedAt) - state.issue.tzOffset * 60000).getUTCFullYear();
  const base = `마리나라 연말호 ${year}`;
  const merge = state.save.merge && pages.length > 1;
  try {
    // 한 장의 크기. 이어 붙일 때 너무 길면 캔버스 한도 안으로 줄인다
    let scale = SHOT_WIDTH / W;
    if (merge) scale = Math.min(scale, Math.sqrt(SHOT_MAX_AREA / (W * H * pages.length)));
    const w = Math.round(W * scale);
    const h = Math.round(H * scale);
    const files = [];
    const sheet = merge ? document.createElement("canvas") : null;
    if (sheet) {
      sheet.width = w;
      sheet.height = h * pages.length;
    }
    for (let i = 0; i < pages.length; i++) {
      state.save.busy = `만드는 중 ${i + 1} / ${pages.length}`;
      render();
      const img = await shootPage(pages[i].index);
      const canvas = sheet || document.createElement("canvas");
      if (!sheet) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, sheet ? h * i : 0, w, h);
      if (!sheet) files.push(new File([await toBlob(canvas)], `${base} - ${String(pages[i].no).padStart(2, "0")} ${pages[i].name.replace(/[\\/:*?"<>|·]/g, " ").replace(/\s+/g, " ").trim()}.png`, { type: "image/png" }));
    }
    if (sheet) files.push(new File([await toBlob(sheet)], `${base}.png`, { type: "image/png" }));
    state.save.busy = "";
    // 폰: 공유 시트로 넘긴다(누르는 순간에만 열 수 있어서 단추를 한 번 더 누르게 한다). PC: 바로 내려받는다
    if (isTouch() && typeof navigator.canShare === "function" && navigator.canShare({ files })) {
      state.save.files = files;
      state.save.ready = files.length;
      render();
      return;
    }
    await downloadFiles(files);
    state.sheet = null;
    render();
    toast(files.length > 1 ? `이미지 ${files.length}장을 저장했어요` : "이미지를 저장했어요");
  } catch (error) {
    log.warn("이미지로 저장하지 못했어요", error);
    state.save.busy = "";
    render();
    toast("이미지를 만들지 못했어요");
  }
}
async function downloadFiles(files) {
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (files.length > 1) await sleep(350); // 여러 장을 한꺼번에 내려받으면 브라우저가 막는다
  }
}
async function shareImages() {
  const files = state.save.files;
  if (!files || !files.length) return;
  try {
    await navigator.share({ files });
    state.save.ready = 0;
    state.save.files = null;
    state.sheet = null;
    render();
  } catch (error) {
    if (error && error.name === "AbortError") return; // 공유 창을 그냥 닫았다: 다시 누를 수 있게 둔다
    log.warn("공유 창을 열지 못했어요", error);
    await downloadFiles(files); // 공유가 안 되는 브라우저: 내려받기로 대신한다
    state.save.ready = 0;
    state.save.files = null;
    state.sheet = null;
    render();
    toast("공유 창을 열 수 없어서 내려받았어요");
  }
}

// ── 누르기 ──
function act(name, el) {
  const arg = el.getAttribute("data-arg") || "";
  if (name === "close") closeIssue();
  else if (name === "next") go(1);
  else if (name === "unfold") {
    const picked = state.issues[Number(arg) || 0];
    if (!picked) return;
    state.issue = picked;
    state.seen = {};
    state.index = 0;
    state.ui = { month: null, metric: "messages" };
    state.view = "issue";
    render();
  } else if (name === "remake") {
    if (state.issues.length >= Pages.MAX_ISSUES) return toast("세 권이 다 찼어요. 한 권을 지워 주세요");
    enterStart();
    render();
  } else if (name === "ask-remove") {
    state.shelf.ask = Number(arg);
    render();
  } else if (name === "cancel-remove") {
    state.shelf.ask = null;
    render();
  } else if (name === "remove-issue") {
    const gone = state.issues[Number(arg)];
    if (!gone) return;
    state.shelf.ask = null;
    render();
    // 다른 저장과 한 줄에 세우고, 쓰기 직전에 다시 읽은 목록에서 뺀다(18장 덧붙임)
    queueSave(async () => {
      const shelf = await readShelf();
      if (!shelf) return toast("보관함을 읽지 못했어요. 잠시 뒤에 다시 해 주세요");
      state.issues = shelf.issues.filter((x) => x.publishedAt !== gone.publishedAt);
      if (state.issue && state.issue.publishedAt === gone.publishedAt) state.issue = null;
      if (!(await saveStore({ issues: state.issues, issue: null }))) toast("저장하지 못했어요");
      if (!state.issues.length && state.view === "reopen") enterStart(); // 보관된 호가 없으면 바로 발행 준비
      render();
    });
  } else if (name === "recheck") begin(false);
  else if (name === "force") begin(state.view === "printing", true);
  else if (name === "zoom") {
    state.zoom = Number(arg) || 0;
    render();
  } else if (name === "zoom-close") {
    state.zoom = null;
    render();
  } else if (name === "zoom-prev" || name === "zoom-next") {
    const count = Math.min(6, state.issue?.pictorial?.samples?.length || 0);
    if (count > 0 && state.zoom !== null) state.zoom = (state.zoom + (name === "zoom-next" ? 1 : count - 1)) % count;
    render();
  } else if (name === "store-retry") {
    if (state.storeTrying) return;
    state.storeTrying = true;
    render();
    openIssue().finally(() => {
      state.storeTrying = false;
      render();
    });
  } else if (name === "noop") return; else if (name === "back-to-old") {
    state.shelf.ask = null;
    state.view = state.issues.length ? "reopen" : "start";
    render();
  } else if (name === "toggle-page") {
    if ((arg === "voice" || arg === "face") && !state.start.detail) return toast("자세히 읽기를 켜야 실려요");
    state.start.off[arg] = !state.start.off[arg];
    render();
  } else if (name === "toggle-reuse") {
    state.start.reuse = !state.start.reuse;
    render();
  } else if (name === "toggle-convo") {
    state.start.convo = !state.start.convo;
    render();
  } else if (name === "colophon") {
    state.sheet = "colophon";
    render();
  } else if (name === "save-open") {
    // 처음에는 표지·올해의 인물·한 장 요약을 골라 둔다(넘겨 본 것만)
    const sel = {};
    for (const key of ["cover", "person", "summary"]) if (state.seen[key]) sel[key] = true;
    state.save = { sel, merge: state.save.merge, busy: "", ready: 0, files: null };
    state.sheet = "save";
    render();
  } else if (name === "save-pick") {
    if (state.save.busy || !state.seen[arg]) return;
    state.save.sel[arg] ? delete state.save.sel[arg] : (state.save.sel[arg] = true);
    state.save.ready = 0;
    render();
  } else if (name === "save-all") {
    if (state.save.busy) return;
    const keys = state.issue.pages.map((p) => p.key).filter((key) => state.seen[key]);
    const allOn = keys.length > 0 && keys.every((key) => state.save.sel[key]);
    state.save.sel = allOn ? {} : Object.fromEntries(keys.map((key) => [key, true]));
    state.save.ready = 0;
    render();
  } else if (name === "save-merge") {
    if (state.save.busy) return;
    state.save.merge = !state.save.merge;
    state.save.ready = 0;
    render();
  } else if (name === "save-go") saveImages(); else if (name === "save-share") shareImages(); else if (name === "sheet-close") {
    if (state.sheet === "save" && state.save.busy) return; // 만드는 중에는 닫지 않는다
    state.sheet = null;
    render();
  } else if (name === "toggle-detail") {
    if (!DETAIL_READY) return toast("자세히 읽기는 다음 판에서 열려요");
    state.start.detail = !state.start.detail;
    render();
  } else if (name === "start") begin(false); else if (name === "pause") {
    if (state.print.signal) state.print.signal.aborted = true;
    state.print.paused = true;
    render();
  } else if (name === "resume") {
    if (state.print.running) return; // 멈추는 중이면 끝날 때까지 기다린다
    begin(true);
  } else if (name === "pick-month") {
    state.ui.month = arg;
    render();
  } else if (name === "voice-tab") {
    state.ui.voiceTab = arg;
    render();
  } else if (name === "metric") {
    state.ui.metric = arg;
    render();
  } else if (name === "restart") {
    state.index = 0;
    render();
  } else if (name === "open-chat") openChat(arg);
  else if (name === "soon") toast(arg);
}

let swipe = null;
let swallowClick = false;
const onClick = (event) => {
  if (swallowClick) {
    swallowClick = false;
    return;
  }
  const el = event.target.closest?.("[data-act]");
  if (el) {
    event.preventDefault();
    act(el.getAttribute("data-act"), el);
    return;
  }
  if (state.view !== "issue" || state.sheet || state.zoom !== null) return;
  const rect = $frame.getBoundingClientRect();
  go(event.clientX - rect.left < rect.width * 0.33 ? -1 : 1);
};
const onDown = (event) => {
  swipe = { x: event.clientX, y: event.clientY };
};
const onUp = (event) => {
  if (!swipe) return;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && state.view === "issue") {
    swallowClick = true;
    setTimeout(() => (swallowClick = false), 400);
    go(dx < 0 ? 1 : -1);
  }
};
// 바깥(어두운 바탕)을 눌러도 닫지 않는다. 닫는 길은 X와 Esc뿐(17장 덧붙임 2)
const onKey = (event) => {
  if (!state.open) return;
  if (event.key === "Escape") state.zoom !== null ? act("zoom-close", $card) : state.sheet ? act("sheet-close", $card) : closeIssue();
  else if (event.key === "ArrowRight") state.zoom !== null ? act("zoom-next", $card) : go(1);
  else if (event.key === "ArrowLeft") state.zoom !== null ? act("zoom-prev", $card) : go(-1);
  else return;
  event.preventDefault();
  event.stopPropagation();
};
const onResize = () => state.open && fit();

$launch.addEventListener("click", openIssue);
$prev.addEventListener("click", () => go(-1));
$next.addEventListener("click", () => go(1));
$frame.addEventListener("click", onClick);
$frame.addEventListener("pointerdown", onDown);
$frame.addEventListener("pointerup", onUp);
window.addEventListener("keydown", onKey, true);
window.addEventListener("resize", onResize);

document.getElementById(HOST_ID)?.remove();
document.body.appendChild(host);

if (typeof marinara.onCleanup === "function") {
  marinara.onCleanup(() => {
    if (state.print.signal) state.print.signal.aborted = true;
    stopWatchingServer();
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onResize);
    clearTimeout(toastTimer);
    host.remove();
  });
}

})();
