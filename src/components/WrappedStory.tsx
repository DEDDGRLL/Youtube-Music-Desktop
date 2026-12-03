import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { listensSince } from '../lib/listens';
import { notify } from '../lib/ui';
import { buildWrapped, dayLabel, hourLabel, shareText, yearToDate, type Wrapped } from '../lib/wrapped';
import { copyImage, loadCover, renderCard } from '../lib/wrappedImage';
import * as ytm from '../lib/ytm';
import { Cover } from './Cards';
import { Close, Pause, Play } from './Icons';

const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const plays = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'play' : 'plays'}`;
const fmtDay = (ts: number) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

/** Fades and slides its content in after a delay (seconds). `pop` bounces it in instead. */
function Rise({ d = 0, pop, className = '', children }: { d?: number; pop?: boolean; className?: string; children: ReactNode }) {
  return <div className={`${pop ? 'wr-pop' : 'wr-in'} ${className}`} style={{ ['--d' as string]: `${d}s` } as CSSProperties}>{children}</div>;
}

/** A number that counts up to its final value. */
function Count({ to, delay = 0.4, ms = 1600 }: { to: number; delay?: number; ms?: number }) {
  const [value, setValue] = useState(reduceMotion ? to : 0);
  useEffect(() => {
    if (reduceMotion) { setValue(to); return; }
    let raf = 0;
    const start = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / ms));
      setValue(to * (1 - Math.pow(1 - p, 3))); // ease out
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay, ms]);
  return <>{Math.round(value).toLocaleString()}</>;
}

/** Bouncing equaliser bars behind the minutes slide. */
const Equaliser = () => (
  <div className="wr-eq" aria-hidden="true">
    {Array.from({ length: 28 }, (_, i) => <span key={i} style={{ ['--i' as string]: i } as CSSProperties} />)}
  </div>
);

interface Slide { key: string; colors: [string, string]; ms?: number; node: ReactNode }

interface Ctx {
  cover: ImageBitmap | null;
  busy: string;
  copyImage: () => void;
  copyText: () => void;
  savePlaylist: () => void;
  replay: () => void;
  close: () => void;
}

function slidesFor(w: Wrapped, ctx: Ctx): Slide[] {
  const year = w.period.label;

  if (w.plays < 5) {
    return [{
      key: 'warming', colors: ['#ff0033', '#4a0014'],
      node: (
        <>
          <Rise className="wr-kicker">Youtube Music</Rise>
          <Rise pop d={0.2} className="wr-year small">{year}</Rise>
          <Rise d={0.8} className="wr-title">Your Wrapped is warming up</Rise>
          <Rise d={1.2} className="wr-sub">
            {w.plays === 0 ? 'No listening has been recorded yet.' : `Only ${plays(w.plays)} recorded so far.`} Songs are counted once you’ve listened to about half of them. Keep listening and your year in music will be here whenever you come back.
          </Rise>
          <Rise d={1.6}><button className="wr-btn" onClick={ctx.close}>Back to music</button></Rise>
        </>
      ),
    }];
  }

  const late = w.historyStart !== null && w.historyStart > w.period.start + 7 * 86_400_000;
  const hours = Math.round(w.minutes / 60);
  const topArtist = w.topArtists[0];
  const topSong = w.topSongs[0];
  const maxHour = Math.max(...w.hours, 1);
  const maxBucket = Math.max(...w.buckets.map((b) => b.minutes), 1);
  const slides: Slide[] = [];

  slides.push({
    key: 'intro', colors: ['#ff0033', '#5b0016'], ms: 6500,
    node: (
      <>
        <Rise className="wr-kicker">Youtube Music</Rise>
        <Rise pop d={0.25} className="wr-year">{year}</Rise>
        <Rise d={0.9} className="wr-title">Wrapped</Rise>
        <Rise d={1.3} className="wr-sub">Your year in music, from 1 January to {fmtDay(w.period.end)}.</Rise>
        {late && <Rise d={1.8} className="wr-note">Based on listening since {fmtDay(w.historyStart!)}, when the app started keeping your history.</Rise>}
      </>
    ),
  });

  slides.push({
    key: 'minutes', colors: ['#3a1c71', '#d76d77'], ms: 8000,
    node: (
      <>
        <Equaliser />
        <Rise className="wr-lead">This year, you listened for</Rise>
        <Rise pop d={0.5} className="wr-huge"><Count to={w.minutes} delay={0.7} /></Rise>
        <Rise d={0.9} className="wr-title">minutes</Rise>
        <Rise d={2.4} className="wr-sub">
          {w.minutes < 60 ? 'Just getting started.' : w.movies >= 2 ? `That’s about ${w.movies} films back to back.` : `That’s about ${hours} ${hours === 1 ? 'hour' : 'hours'} of music.`}
        </Rise>
        <Rise d={2.9} className="wr-note">{plays(w.plays)} · {w.songs} different songs · {w.artists} different artists</Rise>
      </>
    ),
  });

  if (topArtist) {
    slides.push({
      key: 'artist', colors: ['#0f2027', '#2c7a8c'], ms: 8000,
      node: (
        <>
          <Rise className="wr-lead">Your top artist was</Rise>
          <Rise pop d={0.4}><div className="wr-vinyl"><Cover src={topArtist.thumb} className="wr-vinyl-img" /></div></Rise>
          <Rise pop d={1.3} className="wr-big">{topArtist.name}</Rise>
          <Rise d={1.9} className="wr-sub">{plays(topArtist.count)} · {topArtist.minutes.toLocaleString()} minutes</Rise>
        </>
      ),
    });
  }

  if (w.topArtists.length > 1) {
    const rows = w.topArtists.slice(0, 5);
    slides.push({
      key: 'artists', colors: ['#c31432', '#240b36'], ms: 9000,
      node: (
        <>
          <Rise className="wr-lead">Your top artists</Rise>
          <div className="wr-list">
            {rows.map((a, i) => (
              <Rise key={a.name} d={0.5 + (rows.length - 1 - i) * 0.35} className="wr-row">
                <span className="wr-rank">{i + 1}</span>
                <span className="wr-name">{a.name}</span>
                <span className="wr-count">{plays(a.count)}</span>
              </Rise>
            ))}
          </div>
        </>
      ),
    });
  }

  if (topSong) {
    slides.push({
      key: 'song', colors: ['#ee0979', '#5b1e8c'], ms: 8000,
      node: (
        <>
          <Rise className="wr-lead">Your song of the year</Rise>
          <Rise pop d={0.4}><Cover src={topSong.thumb} className="wr-cover-big" /></Rise>
          <Rise d={1.1} className="wr-big small">{topSong.title}</Rise>
          <Rise d={1.4} className="wr-sub">{topSong.artist}</Rise>
          <Rise d={1.9} className="wr-title"><Count to={topSong.count} delay={2} ms={1200} /> {topSong.count === 1 ? 'play' : 'plays'}</Rise>
        </>
      ),
    });
  }

  if (w.topSongs.length > 1) {
    const rows = w.topSongs.slice(0, 5);
    slides.push({
      key: 'songs', colors: ['#41295a', '#e44d8a'], ms: 9000,
      node: (
        <>
          <Rise className="wr-lead">Your top songs</Rise>
          <div className="wr-list">
            {rows.map((s, i) => (
              <Rise key={s.id} d={0.5 + (rows.length - 1 - i) * 0.35} className="wr-row song">
                <span className="wr-rank">{i + 1}</span>
                <Cover src={s.thumb} className="wr-row-art" />
                <span className="wr-name"><b>{s.title}</b><small>{s.artist}</small></span>
                <span className="wr-count">{plays(s.count)}</span>
              </Rise>
            ))}
          </div>
        </>
      ),
    });
  }

  if (w.topAlbum) {
    slides.push({
      key: 'album', colors: ['#134e5e', '#2f8f6b'], ms: 7000,
      node: (
        <>
          <Rise className="wr-lead">Your top album was</Rise>
          <Rise pop d={0.5} className="wr-big">{w.topAlbum.name}</Rise>
          <Rise d={1.3} className="wr-sub">{plays(w.topAlbum.count)} from it this year</Rise>
        </>
      ),
    });
  }

  if (w.peakHour !== null) {
    slides.push({
      key: 'hours', colors: ['#141e30', '#4b6cb7'], ms: 9000,
      node: (
        <>
          <Rise className="wr-lead">You’re a</Rise>
          <Rise pop d={0.4} className="wr-big">{w.persona}</Rise>
          <Rise d={0.9} className="wr-sub">Your favourite time to listen is {hourLabel(w.peakHour)}.</Rise>
          <div className="wr-bars hours" aria-hidden="true">
            {w.hours.map((n, i) => (
              <div key={i} className={`wr-bar ${i === w.peakHour ? 'max' : ''}`} style={{ ['--i' as string]: i, height: `${Math.max(3, (n / maxHour) * 100)}%` } as CSSProperties} />
            ))}
          </div>
          <div className="wr-axis" aria-hidden="true"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>11 pm</span></div>
        </>
      ),
    });
  }

  slides.push({
    key: 'rhythm', colors: ['#6a00d6', '#a100c9'], ms: 8000,
    node: (
      <>
        <Rise className="wr-lead">Your listening rhythm</Rise>
        <div className="wr-tiles">
          <Rise pop d={0.4} className="wr-tile"><b><Count to={w.activeDays} delay={0.5} /></b><span>days with music</span></Rise>
          <Rise pop d={0.8} className="wr-tile"><b><Count to={w.longestStreak} delay={0.9} /></b><span>{w.longestStreak === 1 ? 'day' : 'days'} in a row, your longest streak</span></Rise>
          {w.busiestDay && <Rise pop d={1.2} className="wr-tile"><b>{dayLabel(w.busiestDay.date)}</b><span>your biggest day, {w.busiestDay.minutes} minutes</span></Rise>}
        </div>
      </>
    ),
  });

  if (w.buckets.length > 1) {
    const peak = w.buckets.findIndex((b) => b.minutes === maxBucket);
    slides.push({
      key: 'time', colors: ['#0b6e63', '#1f9d55'], ms: 8500,
      node: (
        <>
          <Rise className="wr-lead">Your year, month by month</Rise>
          <div className="wr-bars" aria-hidden="true">
            {w.buckets.map((b, i) => (
              <div key={i} className="wr-col">
                <div className={`wr-bar ${i === peak ? 'max' : ''}`} style={{ ['--i' as string]: i, height: `${Math.max(3, (b.minutes / maxBucket) * 100)}%` } as CSSProperties} />
                <span>{b.label}</span>
              </div>
            ))}
          </div>
          <Rise d={1.4} className="wr-sub">{w.buckets[peak].label} was your biggest month, with {w.buckets[peak].minutes.toLocaleString()} minutes.</Rise>
        </>
      ),
    });
  }

  if (w.discoveries && w.discoveries.count > 0) {
    slides.push({
      key: 'discover', colors: ['#e8590c', '#8f2a00'], ms: 8000,
      node: (
        <>
          <Rise className="wr-lead">You discovered</Rise>
          <Rise pop d={0.4} className="wr-huge"><Count to={w.discoveries.count} delay={0.6} /></Rise>
          <Rise d={0.9} className="wr-title">new {w.discoveries.count === 1 ? 'artist' : 'artists'} this year</Rise>
          {w.discoveries.top && <Rise d={1.8} className="wr-sub">Your favourite find: <b>{w.discoveries.top.name}</b>, with {plays(w.discoveries.top.count)}.</Rise>}
        </>
      ),
    });
  }

  slides.push({
    key: 'summary', colors: ['#ff0033', '#1a0509'],
    node: (
      <>
        <Rise className="wr-lead">That was your {year}</Rise>
        <Rise pop d={0.3} className="wr-poster">
          <div className="wr-poster-head"><span>YOUTUBE MUSIC</span><strong>{year} Wrapped</strong></div>
          <div className="wr-poster-nums"><div><b>{w.minutes.toLocaleString()}</b><span>minutes</span></div><div><b>{w.plays.toLocaleString()}</b><span>plays</span></div></div>
          <div className="wr-poster-cols">
            <div><h4>Top artists</h4>{w.topArtists.slice(0, 5).map((a, i) => <p key={a.name}><i>{i + 1}</i>{a.name}</p>)}</div>
            <div><h4>Top songs</h4>{w.topSongs.slice(0, 5).map((s, i) => <p key={s.id}><i>{i + 1}</i>{s.title}</p>)}</div>
          </div>
        </Rise>
        <Rise d={0.9} className="wr-actions">
          <button className="wr-btn" disabled={!!ctx.busy} onClick={ctx.copyImage}>{ctx.busy === 'image' ? 'Making picture…' : 'Copy picture'}</button>
          <button className="wr-btn ghost" onClick={ctx.copyText}>Copy as text</button>
          <button className="wr-btn ghost" disabled={!!ctx.busy} onClick={ctx.savePlaylist}>{ctx.busy === 'playlist' ? 'Saving…' : 'Save top songs as a playlist'}</button>
        </Rise>
        <Rise d={1.1} className="wr-actions">
          <button className="wr-link" onClick={ctx.replay}>Watch again</button>
          <button className="wr-link" onClick={ctx.close}>Close</button>
        </Rise>
      </>
    ),
  });

  return slides;
}

/** The full-screen, animated "Wrapped" story. Everything is built from the listening history on this computer. */
export default function WrappedStory({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [w, setW] = useState<Wrapped | null>(null);
  const [error, setError] = useState('');
  const [cover, setCover] = useState<ImageBitmap | null>(null);
  const [i, setI] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hold, setHold] = useState(false);
  const [busy, setBusy] = useState('');
  const pressedAt = useRef(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let stale = false;
    listensSince(0)
      .then((all) => {
        if (stale) return;
        const built = buildWrapped(all, yearToDate());
        setW(built);
        if (built.topSongs[0]) loadCover(built.topSongs[0].thumb).then((c) => { if (!stale) setCover(c); });
      })
      .catch((e) => { if (!stale) setError(String(e?.message ?? e)); });
    closeRef.current?.focus();
    return () => { stale = true; };
  }, []);

  const ctx: Ctx = {
    cover, busy,
    close: onClose,
    replay: () => setI(0),
    copyText: async () => {
      if (!w) return;
      try { await navigator.clipboard.writeText(shareText(w)); notify('Copied. Paste it anywhere.'); } catch { notify('Couldn’t copy the text.'); }
    },
    copyImage: async () => {
      if (!w) return;
      setBusy('image');
      try {
        await copyImage(await renderCard(w, cover));
        notify('Picture copied. Paste it into a chat, a post or Paint.');
      } catch {
        try { await navigator.clipboard.writeText(shareText(w)); notify('Couldn’t copy a picture here, so the summary was copied as text instead.'); } catch { notify('Couldn’t copy the picture.'); }
      }
      setBusy('');
    },
    savePlaylist: async () => {
      if (!w) return;
      setBusy('playlist');
      try {
        await ytm.createPlaylist(`My ${w.period.label} Wrapped`, w.topSongs.map((s) => s.id));
        notify(`Saved as “My ${w.period.label} Wrapped” in your playlists.`);
        onSaved();
      } catch (e) { notify(`Couldn’t save the playlist: ${ytm.describeError(e)}`); }
      setBusy('');
    },
  };

  const slides = w ? slidesFor(w, ctx) : [];
  const slide = slides[Math.min(i, Math.max(slides.length - 1, 0))];
  const last = i >= slides.length - 1;
  const next = () => setI((n) => Math.min(n + 1, slides.length - 1));
  const prev = () => setI((n) => Math.max(n - 1, 0));
  const paused = userPaused || hold || !!busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ' && !(e.target as HTMLElement).closest?.('button')) { e.preventDefault(); setUserPaused((p) => !p); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }); // re-bound each render so next/prev see the current slide count

  const style = slide ? ({ ['--c1' as string]: slide.colors[0], ['--c2' as string]: slide.colors[1], background: `linear-gradient(150deg, ${slide.colors[0]}, ${slide.colors[1]})` } as CSSProperties) : undefined;
  const auto = !reduceMotion && !!slide?.ms;

  return (
    <div className="wr" role="dialog" aria-modal="true" aria-label={`Your ${new Date().getFullYear()} Wrapped`}>
      {slide && (
        <div className="wr-top" aria-hidden="true">
          {slides.map((s, j) => (
            <div key={s.key} className={`wr-seg ${j < i || (j === i && !auto) ? 'done' : j === i ? 'active' : ''}`} onClick={() => setI(j)}>
              <i
                style={{ ['--ms' as string]: `${s.ms ?? 0}ms`, animationPlayState: paused ? 'paused' : 'running' } as CSSProperties}
                onAnimationEnd={() => { if (j === i && !last) next(); }}
              />
            </div>
          ))}
        </div>
      )}
      <div className="wr-ctl">
        {auto && !last && (
          <button onClick={() => setUserPaused((p) => !p)} aria-label={userPaused ? 'Resume' : 'Pause'} title={userPaused ? 'Resume (Space)' : 'Pause (Space)'}>
            {userPaused ? <Play size={20} /> : <Pause size={20} />}
          </button>
        )}
        <button ref={closeRef} onClick={onClose} aria-label="Close Wrapped" title="Close (Esc)"><Close /></button>
      </div>

      {!w && !error && <div className="wr-slide" style={{ background: 'linear-gradient(150deg,#ff0033,#4a0014)' }}><Rise className="wr-lead">Getting your year ready…</Rise></div>}
      {error && <div className="wr-slide" style={{ background: '#1a0509' }}><Rise className="wr-lead">Couldn’t open your Wrapped</Rise><Rise d={0.2} className="wr-sub">{error}</Rise></div>}

      {slide && (
        <div
          className="wr-stage"
          onPointerDown={() => { pressedAt.current = Date.now(); setHold(true); }}
          onPointerUp={() => setHold(false)} onPointerLeave={() => setHold(false)} onPointerCancel={() => setHold(false)}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button, .wr-poster')) return;
            if (Date.now() - pressedAt.current > 300) return; // a long press only pauses
            if (e.clientX / window.innerWidth < 0.3) prev(); else next();
          }}
        >
          <section key={slide.key} className="wr-slide" style={style}>
            <div className="wr-blob b1" aria-hidden="true" />
            <div className="wr-blob b2" aria-hidden="true" />
            {slide.node}
          </section>
        </div>
      )}
    </div>
  );
}
