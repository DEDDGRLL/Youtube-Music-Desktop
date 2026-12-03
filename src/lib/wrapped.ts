import { summarize, type TopArtist, type TopSong } from './stats';
import type { Listen } from './tracker';

/** The numbers behind "Wrapped": everything is worked out from your local listening history. */

const DAY = 86_400_000;

export interface Period { id: string; label: string; start: number; end: number }

export interface Wrapped {
  period: Period;
  /** When the app started recording (milliseconds), or null if nothing is recorded. */
  historyStart: number | null;
  plays: number;
  minutes: number;
  /** Rough equivalent in feature-length films (about 110 minutes each). */
  movies: number;
  songs: number;
  artists: number;
  topSongs: TopSong[];
  topArtists: (TopArtist & { minutes: number; thumb: string })[];
  topAlbum: { name: string; count: number } | null;
  hours: number[];
  peakHour: number | null;
  persona: string;
  busiestDay: { date: string; minutes: number; plays: number } | null;
  activeDays: number;
  longestStreak: number;
  buckets: { label: string; minutes: number }[];
  /** Artists first heard in this period. Null when there is no earlier history to compare against. */
  discoveries: { count: number; top: { name: string; count: number } | null } | null;
}

/** Wrapped always covers this calendar year so far: 1 January up to now. */
export function yearToDate(now = Date.now()): Period {
  const year = new Date(now).getFullYear();
  return { id: String(year), label: String(year), start: new Date(year, 0, 1).getTime(), end: now };
}

const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** "Night owl", "Early bird" ... from when most of the listening happens. */
export function personaFor(hours: number[]): string {
  const sum = (from: number, to: number) => { let n = 0; for (let h = from; h <= to; h++) n += hours[h]; return n; };
  const groups: [string, number][] = [
    ['Night owl', sum(22, 23) + sum(0, 4)],
    ['Early bird', sum(5, 11)],
    ['Afternoon listener', sum(12, 17)],
    ['Evening unwinder', sum(18, 21)],
  ];
  return groups.sort((a, b) => b[1] - a[1])[0][0];
}

/** Longest run of consecutive days with at least one listen. */
export function longestStreak(days: string[]): number {
  const sorted = [...new Set(days)].sort();
  let best = 0, run = 0, prev = NaN;
  for (const key of sorted) {
    const [y, m, d] = key.split('-').map(Number);
    const day = Math.round(Date.UTC(y, m - 1, d) / DAY);
    run = day === prev + 1 ? run + 1 : 1;
    prev = day;
    best = Math.max(best, run);
  }
  return best;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Build the Wrapped numbers for one period. `all` is the whole history, oldest first: it is needed to tell
 * whether an artist is genuinely new in the period.
 */
export function buildWrapped(all: Listen[], period: Period): Wrapped {
  const inRange = all.filter((l) => l.ts >= period.start && l.ts <= period.end);
  const base = summarize(inRange, 25);
  const minutes = Math.round(base.seconds / 60);

  // Seconds per artist, so the top artist can be described by time as well as plays.
  const artistSeconds = new Map<string, number>();
  const artistThumb = new Map<string, string>();
  const albums = new Map<string, { name: string; count: number }>();
  const hours = new Array<number>(24).fill(0);
  const days = new Map<string, { plays: number; seconds: number }>();

  for (const l of inRange) {
    for (const name of new Set(l.artists.length ? l.artists : [l.artist])) {
      if (name) {
        artistSeconds.set(name.toLowerCase(), (artistSeconds.get(name.toLowerCase()) ?? 0) + l.played);
        if (l.thumb) artistThumb.set(name.toLowerCase(), l.thumb); // artwork from their most recent listen
      }
    }
    if (l.album) {
      const a = albums.get(l.album.toLowerCase()) ?? { name: l.album, count: 0 };
      a.count++;
      albums.set(l.album.toLowerCase(), a);
    }
    hours[new Date(l.ts).getHours()]++;
    const key = dayKey(l.ts);
    const d = days.get(key) ?? { plays: 0, seconds: 0 };
    d.plays++;
    d.seconds += l.played;
    days.set(key, d);
  }

  const busiest = [...days.entries()].sort((a, b) => b[1].seconds - a[1].seconds)[0];
  const peak = inRange.length ? hours.indexOf(Math.max(...hours)) : null;

  // Listening over time: by day for short periods, by month for long ones.
  const buckets: { label: string; minutes: number }[] = [];
  if (inRange.length) {
    const span = period.end - Math.max(period.start, all[0]?.ts ?? period.start);
    if (span <= 62 * DAY) {
      const from = Math.max(period.start, all[0].ts);
      for (let t = new Date(new Date(from).setHours(0, 0, 0, 0)).getTime(); t <= period.end; t += DAY) {
        const d = days.get(dayKey(t));
        buckets.push({ label: String(new Date(t).getDate()), minutes: Math.round((d?.seconds ?? 0) / 60) });
      }
    } else {
      const months = new Map<string, number>();
      for (const l of inRange) {
        const d = new Date(l.ts);
        const key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
        months.set(key, (months.get(key) ?? 0) + l.played);
      }
      const keys = [...months.keys()].sort();
      // Fill gaps so quiet months show as empty bars, and keep the most recent two years at most.
      const [fy, fm] = keys[0].split('-').map(Number);
      const [ly, lm] = keys[keys.length - 1].split('-').map(Number);
      for (let y = fy, m = fm; y < ly || (y === ly && m <= lm); m === 11 ? (y++, (m = 0)) : m++) {
        buckets.push({ label: MONTHS[m], minutes: Math.round((months.get(`${y}-${String(m).padStart(2, '0')}`) ?? 0) / 60) });
      }
      if (buckets.length > 24) buckets.splice(0, buckets.length - 24);
    }
  }

  // New artists: first ever heard inside this period. Only claimed when there is earlier history to compare.
  let discoveries: Wrapped['discoveries'] = null;
  if (all.length && all[0].ts < period.start) {
    const firstHeard = new Map<string, number>();
    for (const l of all) {
      for (const name of new Set(l.artists.length ? l.artists : [l.artist])) {
        if (name && !firstHeard.has(name.toLowerCase())) firstHeard.set(name.toLowerCase(), l.ts);
      }
    }
    const fresh = new Set([...firstHeard].filter(([, ts]) => ts >= period.start && ts <= period.end).map(([k]) => k));
    const top = base.topArtists.filter((a) => fresh.has(a.name.toLowerCase()))[0];
    discoveries = { count: fresh.size, top: top ? { name: top.name, count: top.count } : null };
  }

  const topAlbum = [...albums.values()].sort((a, b) => b.count - a.count)[0] ?? null;
  return {
    period,
    historyStart: all.length ? all[0].ts : null,
    plays: base.total,
    minutes,
    movies: Math.round(minutes / 110),
    songs: base.songs,
    artists: base.artists,
    topSongs: base.topSongs,
    topArtists: base.topArtists.map((a) => ({
      ...a,
      minutes: Math.round((artistSeconds.get(a.name.toLowerCase()) ?? 0) / 60),
      thumb: artistThumb.get(a.name.toLowerCase()) ?? '',
    })),
    topAlbum: topAlbum && topAlbum.count > 1 ? topAlbum : null,
    hours,
    peakHour: peak,
    persona: inRange.length ? personaFor(hours) : '',
    busiestDay: busiest ? { date: busiest[0], minutes: Math.round(busiest[1].seconds / 60), plays: busiest[1].plays } : null,
    activeDays: days.size,
    longestStreak: longestStreak([...days.keys()]),
    buckets,
    discoveries,
  };
}

/** "9 pm", "midnight", "6 am" */
export function hourLabel(h: number): string {
  if (h === 0) return 'midnight';
  if (h === 12) return 'noon';
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

/** "2026-03-14" -> "14 March" */
export function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/** A plain-text version of the summary, for pasting anywhere. */
export function shareText(w: Wrapped): string {
  return [
    `My ${w.period.label} on YouTube Music`,
    `${w.minutes.toLocaleString()} minutes, ${w.plays.toLocaleString()} plays`,
    '',
    'Top artists',
    ...w.topArtists.slice(0, 5).map((a, i) => `${i + 1}. ${a.name}`),
    '',
    'Top songs',
    ...w.topSongs.slice(0, 5).map((s, i) => `${i + 1}. ${s.title} - ${s.artist}`),
  ].join('\n');
}
