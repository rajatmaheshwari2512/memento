// What's due today, and what each themed memory is called. Pure: no requests, no database.
// Themes, in the order they're made (at most MAX_NEW_PER_DAY a day): the calendar ones (festival, season, year_review), trip, month, big_day, spotlight,
// an older big_day, then the rotation when it's due (a topic or a people theme).
// Each has a key ("trip:2026-10-12") recorded when it's made, so it's never made twice.

import {
  BIG_DAY, EVENT, FESTIVAL, FESTIVALS, MAX_LABEL, MOMENT, MONTH, OVER_THE_YEARS, ROTATION, ROTATION_KINDS, SEASON, SEASONS, SPOTLIGHT, THEN_AND_NOW,
  TOGETHER, TOPICS, TRIP, YEAR_REVIEW,
} from "../constants/memories.constants.ts";
import type {
  Candidate, Festival, History, LibraryItem, NamedPerson, Pair, Plan, RotationKind, SpotlightPerson, Topic,
} from "../types/memories.types.ts";
import {
  addDays, daysBetween, daysFromAnniversary, firstOfMonth, lastOfMonth, longDate, monthName, monthOf, previousMonth,
} from "../utils/local-date.ts";

type Point = { lat: number; lon: number };

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function located(i: LibraryItem): i is LibraryItem & Point {
  return i.lat !== null && i.lon !== null;
}

// Home: the ~30 km square with the most days that have a photo with a location, over the past year.
export function findHome(items: LibraryItem[], today: string): Point | null {
  const since = addDays(today, -365);
  const cells = new Map<string, { days: Set<string>; lat: number; lon: number; n: number }>();
  for (const i of items) {
    if (!located(i) || i.day < since) continue;
    const key = `${Math.round(i.lat * 4)},${Math.round(i.lon * 4)}`;
    const cell = cells.get(key) ?? { days: new Set(), lat: 0, lon: 0, n: 0 };
    cell.days.add(i.day);
    cell.lat += i.lat;
    cell.lon += i.lon;
    cell.n++;
    cells.set(key, cell);
  }
  let best: { days: Set<string>; lat: number; lon: number; n: number } | undefined;
  for (const cell of cells.values()) if (!best || cell.days.size > best.days.size) best = cell;
  if (!best || best.days.size < TRIP.homeMinDays) return null;
  return { lat: best.lat / best.n, lon: best.lon / best.n };
}

export type Trip = { first: string; last: string; farIds: Set<string>; lastFarAt: number; over: boolean };

// Runs of days with photos far from home, in the last few weeks.
export function findTrips(items: LibraryItem[], home: Point, today: string): Trip[] {
  const since = addDays(today, -TRIP.lookbackDays);
  const recent = items.filter((i) => i.day >= since && i.day < today && located(i)) as Array<LibraryItem & Point>;
  const far = recent.filter((i) => distanceKm(i, home) >= TRIP.minKm).sort((a, b) => a.takenAt - b.takenAt);
  const trips: Trip[] = [];
  for (const i of far) {
    const current = trips.at(-1);
    if (current && daysBetween(current.last, i.day) <= TRIP.gapDays + 1) {
      current.last = i.day;
      current.lastFarAt = i.takenAt;
      current.farIds.add(i.id);
    } else {
      trips.push({ first: i.day, last: i.day, farIds: new Set([i.id]), lastFarAt: i.takenAt, over: false });
    }
  }
  for (const trip of trips) {
    const backHome = recent.some((i) => i.takenAt > trip.lastFarAt && distanceKm(i, home) < TRIP.minKm);
    trip.over = backHome || daysBetween(trip.last, today) >= 2;
  }
  return trips;
}

export function countsByDay(items: LibraryItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.day, (counts.get(i.day) ?? 0) + 1);
  return counts;
}

// A big day has at least BIG_DAY.minItems, and more than nearly all of this person's days with any photos.
export function bigDayThreshold(counts: Map<string, number>): number {
  const sorted = [...counts.values()].sort((a, b) => a - b);
  const at = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * BIG_DAY.percentile))] ?? 0;
  return Math.max(BIG_DAY.minItems, at);
}

// An active day has more photos than this.
export function activeThreshold(counts: Map<string, number>): number {
  const sorted = [...counts.values()].sort((a, b) => a - b);
  return Math.max(EVENT.minActive, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * EVENT.activePercentile))] ?? 0);
}

export type Span = { first: string; last: string };

// The event around a big `day` (EVENT): the active days next to it, through at most EVENT.quietDays quiet days in a row.
export function eventAround(day: string, counts: Map<string, number>, active: number): Span {
  const span = { first: day, last: day };
  for (const step of [-1, 1]) {
    let quiet = 0;
    for (let d = addDays(day, step); daysBetween(span.first, span.last) + 1 < EVENT.maxDays; d = addDays(d, step)) {
      if ((counts.get(d) ?? 0) > active) {
        if (step < 0) span.first = d;
        else span.last = d;
        quiet = 0;
      } else if (++quiet > EVENT.quietDays) break;
    }
  }
  return span;
}

// Whether `span` shares a day with any of `spans`.
export function overlaps(span: Span, spans: Span[]): boolean {
  return spans.some((s) => span.first <= s.last && span.last >= s.first);
}

function* daysOf({ first, last }: Span): Generator<string> {
  for (let d = first; d <= last; d = addDays(d, 1)) yield d;
}

// Older big days, best first: each big day's event, at least BIG_DAY.pastMinAgeDays old, no day of it near its anniversary,
// and away from every trip and big day made before (`shown`). Best: the most photos.
export function olderEvents(counts: Map<string, number>, threshold: number, active: number, shown: Span[], today: string): Span[] {
  const events = new Map<string, Span & { photos: number }>();
  for (const [day, n] of counts) {
    if (n < threshold || daysBetween(day, today) < BIG_DAY.pastMinAgeDays) continue;
    const event = eventAround(day, counts, active);
    if (events.has(event.first)) continue;
    const days = [...daysOf(event)];
    if (daysBetween(event.last, today) < BIG_DAY.pastMinAgeDays || overlaps(event, shown)) continue;
    if (days.some((d) => daysFromAnniversary(d, today) <= BIG_DAY.anniversaryDays)) continue;
    events.set(event.first, { ...event, photos: days.reduce((sum, d) => sum + (counts.get(d) ?? 0), 0) });
  }
  return [...events.values()]
    .sort((a, b) => b.photos - a.photos || a.first.localeCompare(b.first))
    .map(({ first, last }) => ({ first, last }));
}

// Whether `today` is at most `before` days before the person's birthday or `after` days after it.
function birthdayNear(person: SpotlightPerson, today: string, before: number, after: number): boolean {
  if (!person.birthDate) return false;
  // The next or the last birthday, whichever is nearer.
  for (const year of [Number(today.slice(0, 4)) - 1, Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) {
    const md = person.birthDate.slice(5, 10) === "02-29" ? "02-28" : person.birthDate.slice(5, 10);
    const d = daysBetween(today, `${year}-${md}`);
    if (d >= -after && d <= before) return true;
  }
  return false;
}

// Who gets today's Spotlight, if anyone: someone who never had one (most photos first),
// else whoever had theirs longest ago, outside their cooldown and away from their birthday.
export function chooseSpotlight(people: SpotlightPerson[], history: History, today: string): SpotlightPerson | null {
  if (history.lastSpotlight && daysBetween(history.lastSpotlight, today) < SPOTLIGHT.everyDays) return null;
  const eligible = people.filter((p) => {
    if (p.photos < SPOTLIGHT.minPhotos || birthdayNear(p, today, SPOTLIGHT.birthdayBefore, SPOTLIGHT.birthdayAfter)) return false;
    const last = history.spotlightPeople.get(p.id);
    return !last || daysBetween(last, today) >= SPOTLIGHT.personCooldownDays;
  });
  eligible.sort((a, b) => {
    const la = history.spotlightPeople.get(a.id) ?? "";
    const lb = history.spotlightPeople.get(b.id) ?? "";
    return la.localeCompare(lb) || b.photos - a.photos || a.id.localeCompare(b.id);
  });
  return eligible[0] ?? null;
}

export type Due = {
  today: string;
  items: LibraryItem[]; // the past ~13 months (trips, recent big days, last month, home)
  olderCounts?: Map<string, number>; // photos per day over the whole library, when an older big day is due
  people?: SpotlightPerson[]; // when a Spotlight is due
  topicCounts?: Map<string, number>; // tagged photos per topic, when a topic is due and more themes are switched on
  more?: More; // people and calendar memories switched on
  history: History;
};

// For people and calendar memories: every month's photo count ("2024-12"), and named people when the rotation is due (pairs: togetherPlans, when the rotation gets to them).
export type More = { months: Array<{ month: string; count: number }>; people?: NamedPerson[] };

export function spotlightDue(history: History, today: string): boolean {
  return !history.lastSpotlight || daysBetween(history.lastSpotlight, today) >= SPOTLIGHT.everyDays;
}

// The rotation (a topic, or with people and calendar memories on, a people theme) is due when no themed memory was made in the last ROTATION.everyDays - 1 days.
export function topicDue(history: History, today: string): boolean {
  return !history.lastMade || daysBetween(history.lastMade, today) >= ROTATION.everyDays;
}

// The topics worth trying today, best first: enough photos, the topic and its group rested, the group shown longest ago first, then the topic, then the one with the most photos.
export function chooseTopics(counts: Map<string, number>, history: History, today: string): Topic[] {
  const groupLast = new Map<string, string>();
  for (const t of TOPICS) {
    const last = history.topics.get(t.id)?.last;
    if (last && (groupLast.get(t.group) ?? "") < last) groupLast.set(t.group, last);
  }
  const resting = (day: string | null | undefined, days: number) => Boolean(day) && daysBetween(day!, today) < days;
  return TOPICS
    .filter((t) =>
      (counts.get(t.id) ?? 0) >= ROTATION.minPhotos &&
      !resting(groupLast.get(t.group), ROTATION.groupCooldownDays) &&
      !resting(history.topics.get(t.id)?.tried, ROTATION.topicCooldownDays))
    .sort((a, b) =>
      (groupLast.get(a.group) ?? "").localeCompare(groupLast.get(b.group) ?? "") ||
      (history.topics.get(a.id)?.last ?? "").localeCompare(history.topics.get(b.id)?.last ?? "") ||
      (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) ||
      a.id.localeCompare(b.id))
    .slice(0, ROTATION.plansTried);
}

export function pastBigDayDue(history: History, today: string): boolean {
  return !history.lastPastBigDay || daysBetween(history.lastPastBigDay, today) >= BIG_DAY.pastEveryDays;
}

// Everything due today, most important first. The caller makes them in order until the
// day's limit, skipping any whose photos aren't good enough.
export function duePlans({ today, items, olderCounts, people, topicCounts, more, history }: Due): Plan[] {
  const plans: Plan[] = more ? calendarPlans(items, more.months, history, today) : [];
  const recentCounts = countsByDay(items);
  const threshold = bigDayThreshold(recentCounts);
  const active = activeThreshold(recentCounts);

  const home = findHome(items, today);
  const trips = home ? findTrips(items, home, today) : [];
  const madeBefore = (t: Trip) => history.trips.some((m) => t.first <= m.last && t.last >= m.first);
  for (const t of trips) {
    const key = `trip:${t.first}`;
    if (!t.over || history.keys.has(key) || madeBefore(t)) continue;
    const n = items.filter((i) => i.day >= t.first && i.day <= t.last).length;
    if (n >= TRIP.minItems) plans.push({ theme: "trip", key, first: t.first, last: t.last, farIds: t.farIds });
  }

  // Best of last month, in this month's first days.
  if (Number(today.slice(8)) <= MONTH.lastDayToMake) {
    const month = previousMonth(today);
    const key = `month:${month}`;
    const n = items.filter((i) => i.day.startsWith(month)).length;
    if (!history.keys.has(key) && n >= MONTH.minItems) {
      plans.push({ theme: "month", key, month, first: firstOfMonth(month), last: lastOfMonth(month) });
    }
  }

  // Recent big days: each one's whole event, once it has ended, away from trips and from big days made before.
  const ended = addDays(today, -(EVENT.quietDays + 2));
  const recentEvents: Span[] = [];
  for (let back = BIG_DAY.recentDays; back >= 1; back--) {
    const day = addDays(today, -back);
    if ((recentCounts.get(day) ?? 0) < threshold) continue;
    const event = eventAround(day, recentCounts, active);
    if (event.last > ended || overlaps(event, recentEvents)) continue;
    recentEvents.push(event);
    const key = `day:${event.first}`;
    if (history.keys.has(key) || overlaps(event, trips) || overlaps(event, history.shown)) continue;
    plans.push({ theme: "big_day", key, ...event, recent: true });
  }

  if (people) {
    const person = chooseSpotlight(people, history, today);
    if (person) plans.push({ theme: "spotlight", key: `spotlight:${person.id}:${today}`, person });
  }

  // An older big day: its whole event (olderEvents).
  if (olderCounts && pastBigDayDue(history, today)) {
    const event = olderEvents(olderCounts, threshold, active, history.shown, today)
      .find((e) => !history.keys.has(`day:${e.first}`));
    if (event) plans.push({ theme: "big_day", key: `day:${event.first}`, ...event, recent: false });
  }

  // The rotation, at least every ROTATION.everyDays days, the kind made longest ago first: the caller makes one only if nothing else was made today.
  if (topicDue(history, today)) {
    const byKind: Record<RotationKind, Plan[]> = {
      topic: topicCounts
        ? chooseTopics(topicCounts, history, today)
          .map((topic) => ({ theme: "topic", key: `topic:${topic.id}:${today}`, topic, turn: history.topics.get(topic.id)?.made ?? 0 }))
        : [],
      ...(more?.people ? peoplePlans(more.people, [], history, today) : { over_the_years: [], together: [], then_and_now: [], moment: [] }),
    };
    for (const kind of rotationOrder(history)) plans.push(...byKind[kind]);
  }
  return plans;
}

// --- People and calendar memories ---

function rested(last: string | null | undefined, days: number, today: string): boolean {
  return !last || daysBetween(last, today) >= days;
}

// The rotation's kinds, the one made longest ago first (never made: in ROTATION_KINDS' order).
export function rotationOrder(history: History): RotationKind[] {
  const last = (kind: RotationKind) => history.themeLast.get(kind) ?? "";
  return [...ROTATION_KINDS].sort((a, b) => last(a).localeCompare(last(b)));
}

// The people who could have a "Didi in December" today, best first: photos in this calendar month in at least OVER_THE_YEARS.minYears earlier years,
// at least OVER_THE_YEARS.minPhotos of them; rested, away from their birthday and their Spotlight. Whoever had one longest ago (or never) first, then the most such photos.
export function overTheYears(people: NamedPerson[], history: History, today: string): NamedPerson[] {
  const earlier = (p: NamedPerson) => p.months.filter((m) => m.month.slice(5) === today.slice(5, 7) && m.month.slice(0, 4) < today.slice(0, 4));
  const photos = (p: NamedPerson) => earlier(p).reduce((n, m) => n + m.count, 0);
  const last = (p: NamedPerson) => history.subjects.get(`over_the_years:${p.id}`) ?? "";
  return people
    .filter((p) =>
      earlier(p).length >= OVER_THE_YEARS.minYears && photos(p) >= OVER_THE_YEARS.minPhotos &&
      rested(last(p), OVER_THE_YEARS.personCooldownDays, today) &&
      rested(history.spotlightPeople.get(p.id), OVER_THE_YEARS.spotlightDays, today) &&
      !birthdayNear(p, today, OVER_THE_YEARS.birthdayDays, OVER_THE_YEARS.birthdayDays))
    .sort((a, b) => last(a).localeCompare(last(b)) || photos(b) - photos(a) || a.id.localeCompare(b.id));
}

// The people who could have a "Mom, then and now" today, best first: their earliest and latest years with photos at least THEN_AND_NOW.minYearsApart, rested.
// Whoever had one longest ago (or never) first, then the most photos.
export function thenAndNow(people: NamedPerson[], history: History, today: string): NamedPerson[] {
  const apart = (p: NamedPerson) => {
    const years = p.months.map((m) => Number(m.month.slice(0, 4)));
    return years.length === 0 ? 0 : Math.max(...years) - Math.min(...years);
  };
  const last = (p: NamedPerson) => history.subjects.get(`then_and_now:${p.id}`) ?? "";
  return people
    .filter((p) => apart(p) >= THEN_AND_NOW.minYearsApart && rested(last(p), THEN_AND_NOW.personCooldownDays, today))
    .sort((a, b) => last(a).localeCompare(last(b)) || b.photos - a.photos || a.id.localeCompare(b.id));
}

// A pair's key in theme keys: their ids in order.
export function pairKey(pair: Pair): string {
  return [pair.a.id, pair.b.id].sort().join(":");
}

// The pairs who could have a "Mom & Dad" today, best first: in at least TOGETHER.minPhotos photos together, rested. The pair who had one longest ago (or never) first, then the most photos together.
export function togetherPairs(pairs: Pair[], history: History, today: string): Pair[] {
  const last = (p: Pair) => history.subjects.get(`together:${pairKey(p)}`) ?? "";
  return pairs
    .filter((p) => p.photos >= TOGETHER.minPhotos && rested(last(p), TOGETHER.pairCooldownDays, today))
    .sort((a, b) => last(a).localeCompare(last(b)) || b.photos - a.photos || pairKey(a).localeCompare(pairKey(b)));
}

// Together's plans today, best first, at most ROTATION.peopleTried.
export function togetherPlans(pairs: Pair[], history: History, today: string): Plan[] {
  return togetherPairs(pairs, history, today).slice(0, ROTATION.peopleTried)
    .map((pair) => ({ theme: "together", key: `together:${pairKey(pair)}:${today}`, pair }));
}

// Each people theme's plans today, best first, at most ROTATION.peopleTried each.
export function peoplePlans(people: NamedPerson[], pairs: Pair[], history: History, today: string): Record<Exclude<RotationKind, "topic">, Plan[]> {
  return {
    over_the_years: overTheYears(people, history, today).slice(0, ROTATION.peopleTried)
      .map((person) => ({ theme: "over_the_years", key: `over_the_years:${person.id}:${today}`, person, month: monthOf(today) })),
    then_and_now: thenAndNow(people, history, today).slice(0, ROTATION.peopleTried)
      .map((person) => ({ theme: "then_and_now", key: `then_and_now:${person.id}:${today}`, person })),
    together: togetherPlans(pairs, history, today),
    moment: rested(history.lastMoment, MOMENT.everyDays, today) ? [{ theme: "moment", key: `moment:${today}` }] : [],
  };
}

// Where together's plans go among `plans` (made without pairs): before the first plan of a rotation kind after it, else at the end.
export function togetherSlot(plans: Plan[], history: History): number {
  const order = rotationOrder(history);
  const later = new Set<string>(order.slice(order.indexOf("together") + 1));
  const at = plans.findIndex((p) => later.has(p.theme));
  return at < 0 ? plans.length : at;
}

// The days a person's photos are read from: this calendar month in each earlier year with photos of them (over the years), or their first THEN_AND_NOW.earlyYears and last THEN_AND_NOW.lateYears years with photos (then and now).
export function personDays(plan: Extract<Plan, { theme: "over_the_years" | "then_and_now" }>): Span[] {
  const months = plan.person.months.map((m) => m.month);
  if (plan.theme === "over_the_years") {
    return months.filter((m) => m.slice(5) === plan.month.slice(5) && m < plan.month.slice(0, 4)).sort()
      .map((m) => ({ first: firstOfMonth(m), last: lastOfMonth(m) }));
  }
  const all = [...new Set(months.map((m) => m.slice(0, 4)))].sort();
  const years = [...new Set([...all.slice(0, THEN_AND_NOW.earlyYears), ...all.slice(-THEN_AND_NOW.lateYears)])];
  return years.map((y) => ({ first: `${y}-01-01`, last: `${y}-12-31` }));
}

// The older events a "Revisit the moment" can come from when no favourite or 5-star photo is left, best first: big days' whole events (olderEvents) at least
// MOMENT.minAgeDays old and never shown as a trip or big day; at most MOMENT.events.
export function momentEvents(counts: Map<string, number>, items: LibraryItem[], history: History, today: string): Span[] {
  const recent = countsByDay(items);
  return olderEvents(counts, bigDayThreshold(recent), activeThreshold(recent), history.shown, today)
    .filter((e) => daysBetween(e.last, today) >= MOMENT.minAgeDays)
    .slice(0, MOMENT.events);
}

// The season that ended last month, if `today` is one of the next month's first SEASON.lastDayToMake days: its name ("Winter 2026") and days.
export function seasonEnded(today: string): { name: string; first: string; last: string } | null {
  if (Number(today.slice(8)) > SEASON.lastDayToMake) return null;
  const month = previousMonth(today);
  const season = SEASONS.find((s) => s.to === Number(month.slice(5)));
  if (!season) return null;
  const startYear = Number(month.slice(0, 4)) - (season.from > season.to ? 1 : 0);
  return { name: `${season.name} ${month.slice(0, 4)}`, first: `${startYear}-${String(season.from).padStart(2, "0")}-01`, last: lastOfMonth(month) };
}

// The festival on `day`, if any.
export function festivalOn(day: string): Festival | undefined {
  return FESTIVALS.find((f) => f.dates[Number(day.slice(0, 4))] === day);
}

// The festival's day and the day after, in each year before `today`'s with photos in that month (`months`).
export function festivalDays(festival: Festival, today: string, months: Array<{ month: string; count: number }>): Span[] {
  const withPhotos = new Set(months.filter((m) => m.count > 0).map((m) => m.month));
  return Object.entries(festival.dates)
    .filter(([year]) => Number(year) < Number(today.slice(0, 4)))
    .map(([, day]) => ({ first: day, last: addDays(day, 1) }))
    .filter((d) => withPhotos.has(monthOf(d.first)) || withPhotos.has(monthOf(d.last)))
    .sort((a, b) => a.first.localeCompare(b.first));
}

// The calendar themes due today: a festival on its day (with photos in at least FESTIVAL.minYears earlier years), the season that just ended (with enough photos), the year in review.
export function calendarPlans(items: LibraryItem[], months: Array<{ month: string; count: number }>, history: History, today: string): Plan[] {
  const plans: Plan[] = [];
  const year = today.slice(0, 4);
  const festival = festivalOn(today);
  if (festival && !history.keys.has(`festival:${festival.id}:${year}`)) {
    const days = festivalDays(festival, today, months);
    if (days.length >= FESTIVAL.minYears) plans.push({ theme: "festival", key: `festival:${festival.id}:${year}`, festival, days });
  }
  const season = seasonEnded(today);
  if (season && !history.keys.has(`season:${season.first}`)) {
    const n = items.filter((i) => i.day >= season.first && i.day <= season.last).length;
    if (n >= SEASON.minItems) plans.push({ theme: "season", key: `season:${season.first}`, ...season });
  }
  if (today.slice(5) >= YEAR_REVIEW.fromDay && !history.keys.has(`year:${year}`)) {
    plans.push({ theme: "year_review", key: `year:${year}`, year, first: `${year}-01-01`, last: `${year}-12-31` });
  }
  return plans;
}

// --- Titles ---

// The place most of these photos were taken: a city if one has most of them, else the state,
// else the country.
export function placeName(photos: Candidate[]): string | null {
  for (const field of ["city", "state", "country"] as const) {
    const counts = new Map<string, number>();
    let total = 0;
    for (const p of photos) {
      const name = p[field];
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
      total++;
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && total > 0 && top[1] / total >= 0.6) return top[0];
  }
  return null;
}

// The first of these that fits where "N years ago" goes; else the last, cut short.
function fit(...options: string[]): string {
  const ok = options.find((o) => o.length <= MAX_LABEL);
  if (ok) return ok;
  const last = options.at(-1)!;
  return `${last.slice(0, MAX_LABEL - 1).trimEnd()}…`;
}

// "3–5 July 2025", "30 June – 2 July 2025"; the first day alone across years.
function dayRange(first: string, last: string): string {
  if (first.slice(0, 4) !== last.slice(0, 4)) return longDate(first);
  const day = String(Number(first.slice(8)));
  return first.slice(0, 7) === last.slice(0, 7) ? `${day}–${longDate(last)}` : `${day} ${monthName(first.slice(0, 7))} – ${longDate(last)}`;
}

// The memory's label, short. Places are named from every photo of the event (`all`): for a trip, the ones far from home.
//   trip       "Goa trip, 2023" ("Goa trip" if the place is long; "A trip, 2023" with no place names)
//   month      "Best of October" ("Best of December 2025" when it's not this year's)
//   big_day    recent: "A day in Shillong" / "A day to remember"; several days: "Days in Shillong" / "Days to remember";
//              older: "A day in Shillong, 2024" / "5 October 2024"; several days: "Shillong, July 2025" / "3–5 July 2025"
//   spotlight  "Spotlight: Mom" (the first name, if the full one is long)
//   topic      its titles in turn: "What's on the menu?", then "Let's eat", …
//   over_the_years "Didi in December", then_and_now "Mom, then and now" (first names, if the full ones are long), together "Mom & Dad" (first names)
//   moment     "Revisit the moment"; season "Monsoon 2025"; year_review "2026 in review"; festival "Festival of lights"
export function labelFor(plan: Plan, all: Candidate[], today: string): string {
  const first = (name: string) => name.split(/\s+/)[0]!;
  switch (plan.theme) {
    case "trip": {
      const place = placeName(all.filter((p) => plan.farIds.has(p.id)));
      const year = plan.first.slice(0, 4);
      return place ? fit(`${place} trip, ${year}`, `${place} trip`) : `A trip, ${year}`;
    }
    case "month": {
      const year = plan.month.slice(0, 4);
      return `Best of ${monthName(plan.month)}${year === today.slice(0, 4) ? "" : ` ${year}`}`;
    }
    case "big_day": {
      const place = placeName(all);
      const year = plan.first.slice(0, 4);
      if (plan.recent && plan.first === plan.last) return place ? fit(`A day in ${place}`, "A day to remember") : "A day to remember";
      if (plan.recent) return place ? fit(`Days in ${place}`, "Days to remember") : "Days to remember";
      if (plan.first !== plan.last) {
        const dates = fit(dayRange(plan.first, plan.last), longDate(plan.first));
        return place ? fit(`${place}, ${monthName(plan.first.slice(0, 7))} ${year}`, `${place}, ${year}`, dates) : dates;
      }
      return place ? fit(`A day in ${place}, ${year}`, `A day in ${place}`, longDate(plan.first)) : longDate(plan.first);
    }
    case "spotlight": {
      const name = plan.person.name;
      return fit(`Spotlight: ${name}`, `Spotlight: ${first(name)}`);
    }
    case "topic":
      return plan.topic.titles[plan.turn % plan.topic.titles.length]!;
    case "over_the_years": {
      const name = plan.person.name;
      return fit(`${name} in ${monthName(plan.month)}`, `${first(name)} in ${monthName(plan.month)}`);
    }
    case "then_and_now":
      return fit(`${plan.person.name}, then and now`, `${first(plan.person.name)}, then and now`);
    case "together":
      return fit(`${first(plan.pair.a.name)} & ${first(plan.pair.b.name)}`);
    case "moment":
      return "Revisit the moment";
    case "season":
      return plan.name;
    case "year_review":
      return `${plan.year} in review`;
    case "festival":
      return plan.festival.label;
  }
}

// --- Dates Immich keeps with the memory ---
// memoryAt is the day of the memory's first photo, and data.year is chosen so that "N years ago" is that photo's age, rounded.
export function memoryDates(firstPhotoDay: string, today: string, showDays: number) {
  const ageYears = Math.round(daysBetween(firstPhotoDay, today) / 365.25);
  return {
    memoryAt: `${firstPhotoDay}T00:00:00.000Z`,
    showAt: `${today}T00:00:00.000Z`,
    hideAt: `${addDays(today, showDays - 1)}T23:59:59.999Z`,
    year: Number(today.slice(0, 4)) - ageYears,
  };
}
