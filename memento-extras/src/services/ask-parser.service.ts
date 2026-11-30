import { AFTER, BEFORE, CUT, DAY, EARLIEST_YEAR, FILLER, HINDI_NUMBER, HINDI_NUMBER_WORDS, HINDI_UNIT, HINDI_UNITS, JOINERS, MAX_QUESTION_CHARS, MONTH, MONTHS, MONTH_NAMES, NUMBER, NUMBER_WORDS, POSSESSIVE, YEAR } from "../constants/ask.constants.ts";
import type { DateRange, Found, Instants, Person, PhraseReading, Plan, ReaderContext, Today } from "../types/ask.types.ts";
import { wordsOf } from "../utils/words.ts";
import { addDays, dayIn, startOfDay as dayStartMs } from "../utils/local-date.ts";


const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const partsOf = (date: string) => date.split("-").map(Number) as [number, number, number];


function addMonths(date: string, n: number): string {
  const [y, m, d] = partsOf(date);
  const index = y * 12 + (m - 1) + n;
  const ny = Math.floor(index / 12);
  const nm = (index % 12) + 1;
  return ymd(ny, nm, Math.min(d, daysIn(ny, nm)));
}

const validDay = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
const sameDayIn = (y: number, m: number, d: number) => ymd(y, m, Math.min(d, daysIn(y, m)));
const monthRange = (y: number, m: number): DateRange => ({ from: ymd(y, m, 1), to: ymd(y, m, daysIn(y, m)) });
const yearRange = (y: number): DateRange => ({ from: ymd(y, 1, 1), to: ymd(y, 12, 31) });
const dayRange = (date: string): DateRange => ({ from: date, to: date });
const todayOf = (t: Today) => ymd(t.y, t.m, t.d);
const weekday = (date: string) => {
  const [y, m, d] = partsOf(date);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
};

function latestMonth(m: number, today: Today): number {
  return m <= today.m ? today.y : today.y - 1;
}

const SHORT_MONTH = (m: number) => MONTH_NAMES[m - 1]!.slice(0, 3);
function dayLabel(date: string): string {
  const [y, m, d] = partsOf(date);
  return `${d} ${SHORT_MONTH(m)} ${y}`;
}

export function rangeLabel(r: DateRange): string {
  const [fy, fm, fd] = partsOf(r.from);
  const [ty, tm, td] = partsOf(r.to);
  if (r.from === r.to) return dayLabel(r.from);
  if (fm === 1 && fd === 1 && tm === 12 && td === 31) return fy === ty ? String(fy) : `${fy} – ${ty}`;
  if (fy === ty && fm === tm && fd === 1 && td === daysIn(ty, tm)) return `${MONTH_NAMES[fm - 1]} ${fy}`;
  if (fd === 1 && td === daysIn(ty, tm)) return `${SHORT_MONTH(fm)} ${fy} – ${SHORT_MONTH(tm)} ${ty}`;
  if (fy === ty) return `${fd} ${SHORT_MONTH(fm)} – ${td} ${SHORT_MONTH(tm)} ${ty}`;
  return `${dayLabel(r.from)} – ${dayLabel(r.to)}`;
}

function everyYear(first: number, today: Today, m: number, d: number, length = 1): DateRange[] {
  const ranges: DateRange[] = [];
  for (let y = Math.max(first, EARLIEST_YEAR); y <= today.y; y++) {
    const from = sameDayIn(y, m, d);
    if (from > todayOf(today)) break;
    ranges.push({ from, to: addDays(from, length - 1) });
  }
  return ranges;
}

class Question {
  s: string;
  constructor(text: string) {
    this.s = ` ${text.replace(/\s+/g, " ").trim()} `;
  }

  // Finds `pattern` (case-insensitive) outside pieces already cut. If `use` accepts the
  // match, the match is cut out. Returns whether something was cut. With `all`, keeps going.
  take(pattern: string, use: (m: RegExpExecArray) => boolean, all = false): boolean {
    const re = new RegExp(pattern, "giu");
    let cut = false;
    let from = 0;
    for (;;) {
      re.lastIndex = from;
      const m = re.exec(this.s);
      if (!m) return cut;
      if (m[0].includes(CUT) || m[0].trim() === "" || !use(m)) {
        from = m.index + Math.max(1, m[0].length);
        continue;
      }
      this.s = `${this.s.slice(0, m.index)} ${CUT} ${this.s.slice(m.index + m[0].length)}`;
      cut = true;
      if (!all) return true;
      from = m.index;
    }
  }

  leftover(): string {
    let tokens = this.s.split(/\s+/).filter(Boolean);
    for (let changed = true; changed; ) {
      changed = false;
      tokens = tokens.filter((token, i) => {
        if (!JOINERS.has(token.toLowerCase())) return true;
        const next = tokens[i + 1];
        const prev = tokens[i - 1];
        if (next === CUT || prev === CUT || next === undefined || prev === undefined) {
          changed = true;
          return false;
        }
        return true;
      });
    }
    return tokens
      .filter((t) => t !== CUT && !/^['’]s$/.test(t))
      .join(" ")
      .replace(/\s+([,.!?;:])/g, "$1")
      .replace(/^[\s,.!?;:&+-]+|[\s,.!?;:&+-]+$/g, "")
      .trim();
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const firstWord = (s: string) => norm(s).split(" ")[0] ?? "";

export function findMe(people: Person[], accountName: string): Person | null {
  const named = (n: string) => people.filter((p) => norm(p.name) === norm(n));
  const me = named("me")[0] ?? (norm(accountName) ? named(accountName)[0] : undefined);
  if (me) return me;
  const first = firstWord(accountName);
  if (!first || first === norm(accountName)) return null;
  const byFirst = named(first);
  return byFirst.length === 1 ? byFirst[0]! : null;
}

function nameIndex(people: Person[]): Array<{ name: string; pattern: string; person: Person }> {
  const named = people.filter((p) => norm(p.name) && norm(p.name) !== "me");
  const byFull = new Map<string, Person>();
  for (const p of named) if (!byFull.has(norm(p.name))) byFull.set(norm(p.name), p);
  const firstCount = new Map<string, number>();
  for (const p of named) firstCount.set(firstWord(p.name), (firstCount.get(firstWord(p.name)) ?? 0) + 1);
  const entries = new Map(byFull);
  for (const p of named) {
    const first = firstWord(p.name);
    if (first !== norm(p.name) && firstCount.get(first) === 1 && !byFull.has(first)) entries.set(first, p);
  }
  return [...entries]
    .sort((a, b) => b[0].length - a[0].length)
    .map(([name, person]) => ({ name, pattern: escape(name), person }));
}

export const meHint = (accountName: string) =>
  `Ask doesn't know which face is you yet. On the People page, name your own face “me”${accountName.trim() ? ` or “${accountName.trim()}”` : ""}.`;

function readDates(q: Question, ctx: ReaderContext, isName: (word: string) => boolean): Found[] {
  const today = ctx.today;
  const t = todayOf(today);
  const found: Found[] = [];
  const add = (ranges: DateRange[], label?: string) => {
    found.push(label ? { ranges, label } : { ranges });
    return true;
  };
  const month = (s: string) => MONTHS[s.toLowerCase().replace(".", "")]!;
  const count = (s: string) => NUMBER_WORDS[s.toLowerCase()] ?? Number(s);
  const counted = (n: number) => n >= 1 && n <= 200;
  const addDay = (y: number, mo: number, d: number) => validDay(y, mo, d) && add([dayRange(ymd(y, mo, d))]);
  const ago = (unit: string, n: number): DateRange => {
    const u = unit.toLowerCase().replace(/s$/, "");
    if (u === "day") return dayRange(addDays(t, -n));
    if (u === "week") {
      const monday = addDays(t, -weekday(t) - 7 * n);
      return { from: monday, to: addDays(monday, 6) };
    }
    if (u === "month") {
      const [y, m] = partsOf(addMonths(ymd(today.y, today.m, 1), -n));
      return monthRange(y, m);
    }
    return yearRange(today.y - n);
  };
  const pastN = (unit: string, n: number): DateRange => {
    const u = unit.toLowerCase().replace(/s$/, "");
    const from = u === "day" ? addDays(t, -(n - 1)) : u === "week" ? addDays(t, -7 * n + 1) : u === "month" ? addDays(addMonths(t, -n), 1) : addDays(addMonths(t, -12 * n), 1);
    return { from, to: t };
  };

  for (let round = 0; round < 3; round++) {
    const any = q.take(`(?:between|from)\\s+${YEAR}\\s+(?:and|to|till|until|-|–)\\s+${YEAR}|${YEAR}\\s*(?:-|–|to)\\s*${YEAR}`, (m) => {
      const a = Number(m[1] ?? m[3]);
      const b = Number(m[2] ?? m[4]);
      return add([{ from: yearRange(Math.min(a, b)).from, to: yearRange(Math.max(a, b)).to }]);
    }) ||
      q.take(`\\b(since|after|before|until|till|up\\s+to)\\s+(?:${MONTH}\\s+)?${YEAR}`, (m) => {
        const y = Number(m[3]);
        const period = m[2] ? monthRange(y, month(m[2])) : yearRange(y);
        const word = m[1]!.toLowerCase();
        if (word === "since") return add([{ from: period.from, to: t }]);
        if (word === "after") return add([{ from: addDays(period.to, 1), to: t }]);
        if (word === "before") return add([{ from: ymd(1900, 1, 1), to: addDays(period.from, -1) }]);
        return add([{ from: ymd(1900, 1, 1), to: period.to }]);
      }) ||
      q.take(`${YEAR}-(\\d{2})-(\\d{2})(?!\\d)`, (m) => addDay(Number(m[1]), Number(m[2]), Number(m[3]))) ||
      q.take(`(?<!\\d)(\\d{1,2})[/.](\\d{1,2})[/.]${YEAR}`, (m) => addDay(Number(m[3]), Number(m[2]), Number(m[1]))) ||
      q.take(`${DAY}\\s+(?:of\\s+)?${MONTH},?\\s+${YEAR}|\\b${MONTH}\\s+${DAY},?\\s+${YEAR}`, (m) =>
        addDay(Number(m[3] ?? m[6]), month(m[2] ?? m[4]!), Number(m[1] ?? m[5])),
      ) ||
      q.take(`\\b(?:(last|previous|this)\\s+)?(christmas|xmas)(?:\\s+(eve|day))?(?:\\s+(?:of\\s+)?${YEAR})?|\\b${YEAR}\\s+(christmas|xmas)`, (m) => {
        const latest = m[1] ? (t >= ymd(today.y, 12, 24) ? today.y : today.y - 1) : null;
        const y = m[4] ?? m[5] ?? latest;
        if (y) return add([{ from: ymd(Number(y), 12, 24), to: ymd(Number(y), 12, 26) }], `Christmas ${y}`);
        return add(everyYear(EARLIEST_YEAR, today, 12, 24, 3), "Christmas, every year");
      }) ||
      q.take(`\\bnew\\s+year(?:['’]s|s)?(?:\\s+(eve|day))?(?:\\s+(?:of\\s+)?${YEAR})?`, (m) => {
        const eve = m[1]?.toLowerCase() === "eve";
        const y = m[2] ? Number(m[2]) : null;
        if (y !== null) {
          const from = eve ? ymd(y, 12, 31) : ymd(y - 1, 12, 31);
          return add([{ from, to: addDays(from, 1) }], eve ? `New Year's Eve ${y}` : `New Year ${y}`);
        }
        return add(everyYear(EARLIEST_YEAR - 1, today, 12, 31, 2), "New Year, every year");
      }) ||
      q.take(`(?:\\b(?:in|during)\\s+)?\\b${MONTH}(?:\\s+of)?,?\\s+${YEAR}`, (m) => add([monthRange(Number(m[2]), month(m[1]!))])) ||
      q.take(`${DAY}\\s+(?:of\\s+)?${MONTH}${AFTER}|\\b${MONTH}\\s+${DAY}(?!\\d)`, (m) => {
        const d = Number(m[1] ?? m[4]);
        const mo = month(m[2] ?? m[3]!);
        for (let y = today.y; y >= today.y - 8; y--) {
          if (validDay(y, mo, d) && ymd(y, mo, d) <= t) return add([dayRange(ymd(y, mo, d))]);
        }
        return false;
      }) ||
      q.take(`\\b(last|this|past|previous)\\s+${MONTH}${AFTER}`, (m) => {
        const mo = month(m[2]!);
        const word = m[1]!.toLowerCase();
        const y = word === "this" ? today.y : mo < today.m ? today.y : today.y - 1;
        return add([monthRange(y, mo)]);
      }) ||
      q.take(`\\b(?:the\\s+)?day\\s+before\\s+yesterday\\b`, () => add([dayRange(addDays(t, -2))])) ||
      q.take(`\\b(today|tonight|this\\s+morning|this\\s+evening|yesterday)\\b`, (m) =>
        add([dayRange(m[1]!.toLowerCase() === "yesterday" ? addDays(t, -1) : t)]),
      ) ||
      q.take(`\\b(this|last|previous|past|is|iss|pichle|pichhle)\\s+weekend(?:['’]s)?${AFTER}`, (m) => {
        const monday = addDays(t, -weekday(t));
        const started = weekday(t) >= 5;
        const isThis = ["this", "is", "iss"].includes(m[1]!.toLowerCase());
        const saturday = isThis && started ? addDays(monday, 5) : addDays(monday, -2);
        return add([{ from: saturday, to: addDays(saturday, 1) }]);
      }) ||
      q.take(`\\b(this|last|previous|past)\\s+(week|month|year)(?:['’]s)?${AFTER}`, (m) => {
        const word = m[1]!.toLowerCase();
        const unit = m[2]!.toLowerCase();
        if (word === "past") return add([pastN(unit, 1)]);
        if (word !== "this") return add([ago(unit, 1)]);
        return add([{ from: unit === "week" ? addDays(t, -weekday(t)) : ymd(today.y, unit === "month" ? today.m : 1, 1), to: t }]);
      }) ||
      q.take(`\\b(?:last|past|previous)\\s+${NUMBER}\\s+(days?|weeks?|months?|years?)\\b`, (m) => {
        const n = count(m[1]!);
        return counted(n) && add([pastN(m[2]!, n)]);
      }) ||
      q.take(`\\b${NUMBER}\\s+(days?|weeks?|months?|years?)\\s+ago\\b`, (m) => {
        const n = count(m[1]!);
        return counted(n) && add([ago(m[2]!, n)]);
      }) ||
      q.take(`\\b(aaj|kal|parso)${AFTER}`, (m) => {
        if (isName(m[1]!)) return false;
        const word = m[1]!.toLowerCase();
        return add([dayRange(word === "aaj" ? t : addDays(t, word === "kal" ? -1 : -2))]);
      }) ||
      q.take(`\\b(pichle|pichhle|pichla|pichhla|pichli|pichhli|is|iss)\\s+(${HINDI_UNITS})${AFTER}`, (m) => {
        if (isName(m[2]!)) return false;
        const unit = HINDI_UNIT[m[2]!.toLowerCase()]!;
        if (/^pich/i.test(m[1]!)) return add([ago(unit, 1)]);
        if (unit === "day") return add([dayRange(t)]);
        return add([{ from: unit === "week" ? addDays(t, -weekday(t)) : ymd(today.y, unit === "month" ? today.m : 1, 1), to: t }]);
      }) ||
      q.take(`\\b(?:pichle|pichhle)\\s+${HINDI_NUMBER}\\s+(${HINDI_UNITS})${AFTER}`, (m) => {
        const n = HINDI_NUMBER_WORDS[m[1]!.toLowerCase()] ?? Number(m[1]);
        return counted(n) && add([pastN(HINDI_UNIT[m[2]!.toLowerCase()]!, n)]);
      }) ||
      q.take(`\\b${HINDI_NUMBER}\\s+(${HINDI_UNITS})\\s+(?:pehle|pahle|pehele)${AFTER}`, (m) => {
        const n = HINDI_NUMBER_WORDS[m[1]!.toLowerCase()] ?? Number(m[1]);
        return counted(n) && add([ago(HINDI_UNIT[m[2]!.toLowerCase()]!, n)]);
      }) ||
      q.take(`\\b(?:the\\s+)?((?:19[5-9]|20[0-9])0)['’]?s\\b`, (m) => {
        const y = Number(m[1]);
        return add([{ from: yearRange(y).from, to: yearRange(y + 9).to }], `The ${y}s`);
      }) ||
      q.take(`(?:\\b(?:in|during|from|of)\\s+)?${YEAR}`, (m) => add([yearRange(Number(m[1]))])) ||
      q.take(`\\b(in|during|of)\\s+${MONTH}${AFTER}`, (m) => {
        const partOf = /(?<![\p{L}\p{N}])(?:end|start|beginning|middle|mid|week|first|second|third|fourth|fifth|last|\d+(?:st|nd|rd|th)?)\s*$/iu;
        if (m[1]!.toLowerCase() === "of" && isName(m[2]!) && !partOf.test(m.input.slice(0, m.index))) return false;
        const mo = month(m[2]!);
        return add([monthRange(latestMonth(mo, today), mo)]);
      }) ||
      q.take(`\\b(january|february|april|june|july|august|september|october|november|december)${AFTER}`, (m) => {
        if (isName(m[1]!)) return false;
        const mo = month(m[1]!);
        return add([monthRange(latestMonth(mo, today), mo)]);
      });
    if (!any) break;
  }
  return found;
}

export function readPhrase(phrase: string, ctx: ReaderContext): PhraseReading {
  const q = new Question(phrase.slice(0, MAX_QUESTION_CHARS));
  const hints: string[] = [];
  const people: Plan["people"] = [];
  const addPerson = (p: Person) => {
    if (!people.some((x) => x.id === p.id)) people.push({ id: p.id, name: p.name });
  };
  const me = findMe(ctx.people, ctx.accountName);
  const names = nameIndex(ctx.people);
  const byName = new Map(names.map((n) => [n.name, n.person]));
  const isName = (word: string) => byName.has(norm(word));
  const anyName = names.map((n) => n.pattern).join("|");

  const got: { birthdays: Found | null } = { birthdays: null };
  q.take(`${BEFORE}(my${anyName ? `|${anyName}` : ""})${POSSESSIVE}\\s+(?:birthday|bday|b['’]day)s?(?:\\s+(?:in\\s+|of\\s+)?${YEAR})?`, (m) => {
    const owner = m[1]!;
    const person = owner.toLowerCase() === "my" ? me : (byName.get(norm(owner)) ?? null);
    if (!person) {
      if (owner.toLowerCase() === "my") hints.push(meHint(ctx.accountName));
      return false;
    }
    if (!person.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(person.birthDate)) {
      hints.push(`Add ${person === me ? "your" : `${person.name}'s`} birthday on the People page to search by it.`);
      return false;
    }
    const [by, bm, bd] = partsOf(person.birthDate);
    const whose = person === me ? "Your" : `${person.name}'s`;
    got.birthdays = m[2]
      ? { ranges: [dayRange(sameDayIn(Number(m[2]), bm, bd))], label: `${whose} birthday ${m[2]}` }
      : { ranges: everyYear(by, ctx.today, bm, bd), label: `${whose} birthday, every year` };
    return got.birthdays.ranges.length > 0;
  });

  const dates = readDates(q, ctx, isName);
  if (got.birthdays) dates.unshift(got.birthdays);

  if (anyName) {
    q.take(`${BEFORE}(${anyName})${POSSESSIVE}${AFTER}`, (m) => {
      const person = byName.get(norm(m[1]!));
      if (person) addPerson(person);
      return person !== undefined;
    }, true);
  }

  const words = wordsOf(q.leftover()).filter((w) => !FILLER.has(w));
  const ranges = dates.flatMap((d) => d.ranges);
  return {
    people,
    dates: ranges.length === 0 ? null : { ranges, label: dates.map((d) => d.label ?? d.ranges.map(rangeLabel).join(", ")).join(" or ") },
    words,
    hints,
  };
}

const MONTH_ONLY = new RegExp(`^(${MONTH_NAMES.join("|")})$`, "i");
export function readDate(phrase: string, ctx: ReaderContext): PhraseReading {
  return readPhrase(MONTH_ONLY.test(phrase.trim()) ? `in ${phrase.trim()}` : phrase, ctx);
}

export function startOfDay(date: string, tz: string): string {
  return new Date(dayStartMs(date, tz)).toISOString();
}

export function rangeInstants(r: DateRange, tz: string): Instants {
  return { gte: startOfDay(r.from, tz), lt: startOfDay(addDays(r.to, 1), tz) };
}

export function todayIn(tz: string, now = new Date()): Today {
  const [y, m, d] = partsOf(dayIn(now, tz));
  return { y, m, d };
}
