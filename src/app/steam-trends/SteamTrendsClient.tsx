'use client';
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Download, ExternalLink, Search } from 'lucide-react';
import {
  type Division, type SteamDetail, type SteamIndex, type SteamListName, type SteamMeta, type SteamRow,
  SALES_PER_REVIEW, WISHLISTS_PER_FOLLOWER, compact, estRevenue, estSales, estWishlists, steamImg,
} from '@/lib/steam';
import { adAfterRow } from '@/lib/ads';
import ListAd from '@/components/ListAd';

type View = SteamListName | 'rising';

const VIEWS: { key: View; label: string; upcoming: boolean; about: string }[] = [
  { key: 'wishlist', label: 'Most wishlisted', upcoming: true, about: 'Every game on Steam’s Top Wishlisted list, in Steam’s order.' },
  { key: 'rising', label: 'Rising', upcoming: true, about: 'Upcoming games by followers gained: the trend before it reaches the wishlist rank.' },
  { key: 'comingsoon', label: 'All upcoming', upcoming: true, about: 'Every upcoming game that is on Top Wishlisted or Popular Upcoming, or releases in the next six months. Narrow it to a release window; the most wishlisted come first.' },
  { key: 'upcoming', label: 'Popular upcoming', upcoming: true, about: 'Steam’s Popular Upcoming list, 10,000 deep, in Steam’s popularity order.' },
  { key: 'newreleases', label: 'New releases', upcoming: false, about: 'Games released in the last 90 days that are on Top Sellers or Most Played, in Top Sellers order.' },
  { key: 'topsellers', label: 'Top sellers', upcoming: false, about: 'Steam’s Top Sellers in the United States, by revenue, 500 deep.' },
  { key: 'mostplayed', label: 'Most played', upcoming: false, about: 'Steam’s weekly Most Played chart, by peak players in the game.' },
];
const VIEW_LABEL: Record<string, string> = Object.fromEntries(VIEWS.map((v) => [v.key, v.label]));

/** Release windows for "All upcoming". */
const WINDOWS = [
  { key: 'all', label: 'Any date', days: null },
  { key: '7', label: 'Next 7 days', days: 7 },
  { key: '30', label: 'Next 30 days', days: 30 },
  { key: '90', label: 'Next 90 days', days: 90 },
] as const;

const DIVISIONS: ('All' | Division)[] = ['All', 'AAA', 'AA', 'Indie'];
const DIVISION_STYLE: Record<Division, string> = {
  AAA: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  AA: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  Indie: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
};
const PAGE = 100;
const COLS = 10;

const storeUrl = (id: number) => `https://store.steampowered.com/app/${id}/`;
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const usd = (n: number) => `$${compact(n)}`;
const range = (r: { low: number; high: number } | null, f: (n: number) => string) => (r ? `${f(r.low)} – ${f(r.high)}` : '–');
const plus = (n: number | undefined | null) => (n == null ? '–' : `${n >= 0 ? '+' : ''}${compact(n)}`);
const daysUntil = (iso: string, from: string) => Math.round((Date.parse(iso) - Date.parse(from)) / 86400000);

async function fetchJson<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

function toCsv(rows: SteamRow[], name: string, upcoming: boolean) {
  const head = ['rank', 'game', 'appid', 'division', 'developers', 'publishers', 'release', 'release_date', 'early_access', 'price', 'free',
    'wishlist_rank', 'followers', 'followers_read_on', 'followers_1d', 'followers_7d', 'est_wishlists_low', 'est_wishlists_high',
    'reviews', 'review_pct', 'players_now', 'est_sales_low', 'est_sales_high', 'est_revenue_low_usd', 'est_revenue_high_usd',
    'demo', 'playtest', 'tags', 'steam_url'];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((g) => {
    const w = estWishlists(g.followers); const s = upcoming ? null : estSales(g); const r = upcoming ? null : estRevenue(g);
    return [g.rank, g.name, g.appid, g.division, (g.developers || []).join('; '), (g.publishers || []).join('; '), g.releaseText, g.releaseDate,
      !!g.earlyAccess, g.price, !!g.free, g.wishlistRank, g.followers, g.followersOn, g.followersD1, g.followersD7, w?.low, w?.high,
      g.reviewCount, g.reviewPct, g.playersNow, s?.low, s?.high, r?.low, r?.high, !!g.demo, !!g.playtest,
      (g.tags || []).join('; '), storeUrl(g.appid)].map(cell).join(',');
  });
  const blob = new Blob([`﻿${head.join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `steam-${name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Movement({ g, show }: { g: SteamRow; show: boolean }) {
  if (!show) return null;
  if (g.prevRank == null) return <span className="ml-1 text-[10px] font-semibold text-emerald-400">NEW</span>;
  const diff = g.prevRank - g.rank;
  if (!diff) return null;
  return diff > 0
    ? <span className="ml-1 inline-flex items-center text-[10px] text-emerald-400"><ArrowUp size={10} />{diff}</span>
    : <span className="ml-1 inline-flex items-center text-[10px] text-rose-400"><ArrowDown size={10} />{-diff}</span>;
}

/**
 * Sortable columns. The first click on a number column puts the highest first; on a rank, a name or
 * a date it puts #1, A or the earliest first. The second click reverses it. Games with no value for
 * the column (no followers yet, no exact date) always go to the bottom, in either direction.
 */
type SortKey = 'rank' | 'name' | 'division' | 'release' | 'wishlistRank' | 'followers' | 'gained' | 'wishlists'
  | 'players' | 'reviews' | 'sales' | 'revenue' | 'price';
const ASC_FIRST = new Set<SortKey>(['rank', 'name', 'division', 'release', 'wishlistRank']);
const DIVISION_ORDER: Record<Division, number> = { AAA: 0, AA: 1, Indie: 2 };

function sortValue(g: SteamRow, key: SortKey): number | string | null {
  switch (key) {
    case 'rank': return g.rank;
    case 'name': return g.name.toLowerCase();
    case 'division': return DIVISION_ORDER[g.division];
    case 'release': return g.releaseDate ?? null;
    case 'wishlistRank': return g.wishlistRank ?? null;
    case 'followers': case 'wishlists': return g.followers ?? null;
    case 'gained': return g.followersD7 ?? g.followersD1 ?? null;
    case 'players': return g.playersNow ?? null;
    case 'reviews': case 'sales': return g.reviewCount ?? null;
    case 'revenue': return estRevenue(g)?.low ?? null;
    case 'price': return g.free ? 0 : g.priceCents ?? null;
  }
}

function SortTh({ label, k, sort, onSort, align = 'right', title }: {
  label: ReactNode; k: SortKey; sort: { key: SortKey; asc: boolean } | null; onSort: (k: SortKey) => void;
  align?: 'left' | 'right'; title?: string;
}) {
  const active = sort?.key === k;
  return (
    <th className={`px-3 py-2.5 font-medium ${align === 'right' ? 'text-right' : 'text-left'}`} title={title}>
      <button type="button" onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 hover:text-white ${active ? 'text-white' : ''}`}>
        {label}
        {active && (sort.asc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );
}

function Badge({ d }: { d: Division }) {
  return <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${DIVISION_STYLE[d]}`}>{d}</span>;
}

/** Where a game appears across every list, from the search index. */
function placesOf(entry: SteamIndex[string]) {
  const [, wish, upc, top, played, fresh, soon] = entry;
  const out: { view: View | null; rank: number | null; text?: string }[] = [];
  // An upcoming game on no list: only its release text is known.
  if (typeof soon === 'string') return [{ view: null, rank: null, text: soon ? `Upcoming, ${soon}` : 'Upcoming, no date' }];
  if (wish) out.push({ view: 'wishlist', rank: wish });
  if (upc) out.push({ view: 'upcoming', rank: upc });
  if (soon) out.push({ view: 'comingsoon', rank: null });
  if (fresh) out.push({ view: 'newreleases', rank: fresh });
  if (top) out.push({ view: 'topsellers', rank: top });
  if (played) out.push({ view: 'mostplayed', rank: played });
  return out;
}

export default function SteamTrendsClient() {
  const [meta, setMeta] = useState<SteamMeta | null>(null);
  const [lists, setLists] = useState<Partial<Record<SteamListName, SteamRow[]>>>({});
  const [index, setIndex] = useState<SteamIndex | null>(null);
  const [details, setDetails] = useState<Record<string, SteamDetail>>({});
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('wishlist');
  const [division, setDivision] = useState<'All' | Division>('All');
  const [onlyFree, setOnlyFree] = useState(false);
  const [onlyEarly, setOnlyEarly] = useState(false);
  const [onlyDemo, setOnlyDemo] = useState(false);
  const [releaseWindow, setReleaseWindow] = useState<(typeof WINDOWS)[number]['key']>('all');
  const [sortByDate, setSortByDate] = useState(false);
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [showMethod, setShowMethod] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean } | null>(null);
  const loading = useRef(new Set<string>());

  const load = useCallback((name: SteamListName) => {
    if (loading.current.has(name)) return;
    loading.current.add(name);
    fetchJson<SteamRow[]>(`/data/steam/list-${name}.json`)
      .then((rows) => setLists((l) => ({ ...l, [name]: rows })))
      .catch((e) => setError(String(e.message || e)));
  }, []);

  useEffect(() => {
    fetchJson<SteamMeta>('/data/steam/meta.json').then(setMeta).catch((e) => setError(String(e.message || e)));
  }, []);

  // Each view loads its own list(s) the first time it is opened.
  useEffect(() => {
    if (view === 'rising') { load('wishlist'); load('upcoming'); } else load(view);
  }, [view, load]);

  // The cross-list search index is loaded only once someone searches.
  useEffect(() => {
    if (query.trim().length < 2 || loading.current.has('index')) return;
    loading.current.add('index');
    fetchJson<SteamIndex>('/data/steam/index.json').then(setIndex).catch(() => loading.current.delete('index'));
  }, [query]);

  const openRow = (appid: number) => {
    setOpen(open === appid ? null : appid);
    // Must match the collector: appids almost all end in 0, so the last digit is dropped first.
    const shard = String(Math.floor(appid / 10) % 50);
    if (details[appid] || loading.current.has(`d${shard}`)) return;
    loading.current.add(`d${shard}`);
    fetchJson<Record<string, SteamDetail>>(`/data/steam/details/${shard}.json`)
      .then((d) => setDetails((x) => ({ ...x, ...d })))
      .catch(() => loading.current.delete(`d${shard}`));
  };

  const viewInfo = VIEWS.find((v) => v.key === view)!;
  const date = meta?.date || '';

  /** The whole list for the view, before any filter. */
  const base: SteamRow[] | null = useMemo(() => {
    if (view === 'rising') {
      if (!lists.wishlist || !lists.upcoming) return null;
      const seen = new Set<number>();
      const gain = (g: SteamRow) => g.followersD7 ?? g.followersD1;
      return [...lists.wishlist, ...lists.upcoming]
        .filter((g) => !seen.has(g.appid) && (seen.add(g.appid), gain(g) != null))
        .sort((a, b) => (gain(b) as number) - (gain(a) as number))
        .map((g, i) => ({ ...g, rank: i + 1, prevRank: undefined }));
    }
    const rows = lists[view];
    if (!rows) return null;
    if (view !== 'comingsoon') return rows;
    // All upcoming: in a release window, the most wishlisted first (then most followed), or by date.
    const win = WINDOWS.find((w) => w.key === releaseWindow)!;
    const inWindow = win.days == null ? rows
      : rows.filter((g) => g.releaseDate && daysUntil(g.releaseDate, date) >= 0 && daysUntil(g.releaseDate, date) <= win.days);
    const sorted = [...inWindow].sort(sortByDate
      ? (a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999') || (a.wishlistRank ?? 1e9) - (b.wishlistRank ?? 1e9)
      : (a, b) => (a.wishlistRank ?? 1e9) - (b.wishlistRank ?? 1e9) || (b.followers ?? -1) - (a.followers ?? -1)
        || (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'));
    return sorted.map((g, i) => ({ ...g, rank: i + 1 }));
  }, [view, lists, releaseWindow, sortByDate, date]);

  const filtered = useMemo(() => {
    if (!base) return [];
    const q = query.trim().toLowerCase();
    const kept = base.filter((g) => (division === 'All' || g.division === division)
      && (!onlyFree || g.free) && (!onlyEarly || g.earlyAccess) && (!onlyDemo || g.demo)
      && (!tag || (g.tags || []).includes(tag))
      && (!q || g.name.toLowerCase().includes(q) || (g.developers || []).join(' ').toLowerCase().includes(q)
        || (g.publishers || []).join(' ').toLowerCase().includes(q)));
    if (!sort) return kept;
    return [...kept].sort((a, b) => {
      const x = sortValue(a, sort.key); const y = sortValue(b, sort.key);
      if (x == null || y == null) return x == null && y == null ? a.rank - b.rank : x == null ? 1 : -1;
      const c = x < y ? -1 : x > y ? 1 : 0;
      return (sort.asc ? c : -c) || a.rank - b.rank;
    });
  }, [base, division, onlyFree, onlyEarly, onlyDemo, tag, query, sort]);

  /** First click: the natural direction for the column; second click: the other way. */
  const onSort = (k: SortKey) => {
    setLimit(PAGE);
    setSort((s) => (s?.key === k ? { key: k, asc: !s.asc } : { key: k, asc: ASC_FIRST.has(k) }));
  };

  /** A list tab, even the one already open, starts it fresh: every filter, search and sort cleared. */
  const openView = (v: View) => {
    setView(v); setDivision('All'); setOnlyFree(false); setOnlyEarly(false); setOnlyDemo(false);
    setReleaseWindow('all'); setSortByDate(false); setTag(''); setQuery(''); setSort(null);
    setOpen(null); setLimit(PAGE);
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: base?.length || 0, AAA: 0, AA: 0, Indie: 0 };
    for (const g of base || []) c[g.division]++;
    return c;
  }, [base]);

  /** Tags across the filtered list's top 100: what the leaders have in common. */
  const tagTrend = useMemo(() => {
    const c = new Map<string, number>();
    for (const g of filtered.slice(0, 100)) for (const t of g.tags || []) c.set(t, (c.get(t) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
  }, [filtered]);

  /** Search hits in the other lists, so a title is never hidden by the list being looked at. */
  const elsewhere = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!index || q.length < 2) return [];
    const here = new Set(filtered.map((g) => g.appid));
    return Object.entries(index)
      .filter(([id, e]) => e[0].toLowerCase().includes(q) && !here.has(Number(id)))
      .slice(0, 12)
      .map(([id, e]) => ({ appid: Number(id), name: e[0], places: placesOf(e) }));
  }, [index, query, filtered]);

  const entered = useMemo(() => {
    if (!base || view === 'rising' || view === 'comingsoon' || !meta?.previous) return null;
    return base.slice(0, 100).filter((g) => g.prevRank == null || g.prevRank > 100);
  }, [base, view, meta]);

  if (error) return <div className="p-6 text-sm text-rose-300">Could not load the Steam data: {error}</div>;
  if (!meta) return <div className="p-6 text-sm text-gray-400">Loading Steam data…</div>;

  const upcoming = viewInfo.upcoming;
  const rows = filtered.slice(0, limit);
  const showMoves = !!meta.previous && view !== 'rising' && view !== 'comingsoon';
  const cov = meta.run.coverage || {};
  const goTo = (v: View) => { setView(v); setReleaseWindow('all'); setLimit(PAGE); setDivision('All'); setOpen(null); };

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">Steam Trends</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            {viewInfo.about} Lists, followers, players, reviews and tags are read from Steam every day. Wishlists, sales and revenue
            are not published by Steam; where shown they are marked <span className="text-amber-300">Est.</span>
          </p>
        </div>
        <div className="text-right text-xs text-gray-400">
          <div>Updated <span className="text-white">{fmtDate(meta.date)}</span></div>
          {cov.every && (
            <div title="Steam's own count of each list, against what was read. Bundles and non-games are skipped.">
              Upcoming games on Steam: <span className="text-white">{compact(cov.every.read)}</span> of {compact(cov.every.steamTotal)} read
              {cov.wishlist && <> · Top Wishlisted: <span className="text-white">{compact(cov.wishlist.read)}</span> of {compact(cov.wishlist.steamTotal)}</>}
            </div>
          )}
          <div>Followers read today for {compact(meta.run.followers_read)} games</div>
        </div>
      </div>

      {/* ── list tabs ───────────────────────────────────────────────────── */}
      <div className="inline-flex flex-wrap rounded-lg border border-white/10 bg-white/5 p-1">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" onClick={() => openView(v.key)}
            className={`px-3 py-1.5 text-sm rounded-md transition ${view === v.key ? 'bg-indigo-500 text-white' : 'text-gray-300 hover:text-white'}`}>
            {v.label}
            {v.key !== 'rising' && meta.run.lists[v.key as SteamListName] != null && (
              <span className="ml-1 text-xs opacity-70">{compact(meta.run.lists[v.key as SteamListName])}</span>
            )}
          </button>
        ))}
      </div>

      {view === 'comingsoon' && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-white/5 p-1">
            {WINDOWS.map((w) => (
              <button key={w.key} type="button" onClick={() => { setReleaseWindow(w.key); setLimit(PAGE); }}
                className={`px-3 py-1.5 text-sm rounded-md ${releaseWindow === w.key ? 'bg-white/15 text-white' : 'text-gray-300 hover:text-white'}`}>
                {w.label}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-white/10 bg-white/5 p-1">
            {([['Most wishlisted first', false], ['By release date', true]] as const).map(([label, val]) => (
              <button key={label} type="button" onClick={() => setSortByDate(val)}
                className={`px-3 py-1.5 text-sm rounded-md ${sortByDate === val ? 'bg-white/15 text-white' : 'text-gray-300 hover:text-white'}`}>
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-500">Games without an exact date (“2027”, “Q2 2027”, “To be announced”) appear under Any date.</span>
        </div>
      )}

      {/* ── division and filters ────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-white/10 bg-white/5 p-1">
          {DIVISIONS.map((d) => (
            <button key={d} type="button" onClick={() => { setDivision(d); setOpen(null); setLimit(PAGE); }}
              className={`px-3 py-1.5 text-sm rounded-md transition ${division === d ? 'bg-white/15 text-white' : 'text-gray-300 hover:text-white'}`}>
              {d} <span className="text-xs text-gray-400">{compact(counts[d])}</span>
            </button>
          ))}
        </div>
        {([
          ['Free to play', onlyFree, setOnlyFree],
          ['Early Access', onlyEarly, setOnlyEarly],
          ['Has a demo', onlyDemo, setOnlyDemo],
        ] as const).map(([label, on, set]) => (
          <button key={label} type="button" onClick={() => { set(!on); setLimit(PAGE); }}
            className={`rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-indigo-400 bg-indigo-500/20 text-white' : 'border-white/10 bg-white/5 text-gray-300 hover:text-white'}`}>
            {label}
          </button>
        ))}
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} placeholder="Search any game, developer or publisher"
            className="w-72 rounded-lg border border-white/10 bg-white/5 py-1.5 pl-8 pr-3 text-sm outline-none focus:border-indigo-400" />
        </div>
        {tag && (
          <button type="button" onClick={() => setTag('')} className="rounded-lg border border-indigo-400 bg-indigo-500/20 px-3 py-1.5 text-sm">Tag: {tag} ✕</button>
        )}
        <button type="button" onClick={() => toCsv(filtered, `${view}-${division.toLowerCase()}`, upcoming)}
          className="ml-auto inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm hover:bg-white/10">
          <Download size={14} /> CSV ({compact(filtered.length)})
        </button>
      </div>

      {!!elsewhere.length && (
        <div className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 p-3 text-sm">
          <div className="mb-2 text-xs text-indigo-200">“{query.trim()}” in other lists</div>
          <ul className="space-y-1">
            {elsewhere.map((h) => (
              <li key={h.appid} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{h.name}</span>
                {h.places.map((p) => (p.view ? (
                  <button key={p.view} type="button" onClick={() => goTo(p.view as View)}
                    className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-xs text-gray-200 hover:bg-white/10">
                    {VIEW_LABEL[p.view]}{p.rank ? ` #${p.rank}` : ''}
                  </button>
                ) : (
                  <span key="none" className="text-xs text-gray-400" title="On Steam as an upcoming game, but on no popularity list and not releasing in the next six months">
                    {p.text} · on no list
                  </span>
                )))}
                <a href={storeUrl(h.appid)} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-300 hover:text-indigo-200">Steam</a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {view === 'rising' && !meta.previous && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Followers gained needs two daily snapshots. This list fills in after the next run.
        </p>
      )}

      {/* ── table ───────────────────────────────────────────────────────── */}
      {!base ? (
        <div className="rounded-xl border border-white/10 p-8 text-center text-sm text-gray-400">Loading {viewInfo.label.toLowerCase()}…</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[1150px] text-sm">
            <thead className="bg-white/5 text-xs text-gray-400">
              <tr>
                <SortTh label="#" k="rank" sort={sort} onSort={onSort} align="left" title="Position in this list. Click again to reverse." />
                <SortTh label="Game" k="name" sort={sort} onSort={onSort} align="left" />
                <SortTh label="Division" k="division" sort={sort} onSort={onSort} align="left" />
                <SortTh label={upcoming ? 'Release' : 'Released'} k="release" sort={sort} onSort={onSort} title="Games without an exact date go to the bottom" />
                {upcoming ? (
                  <>
                    <SortTh label="Wishlist rank" k="wishlistRank" sort={sort} onSort={onSort} title="Position in Steam's Top Wishlisted" />
                    <SortTh label="Followers" k="followers" sort={sort} onSort={onSort} title="Members of the game's Steam community hub" />
                    <SortTh label="Gained" k="gained" sort={sort} onSort={onSort} title="Followers gained over about a week, or since the previous day until a week of data exists" />
                    <SortTh label={<><span className="text-amber-300">Est.</span> wishlists</>} k="wishlists" sort={sort} onSort={onSort} title={`Followers x ${WISHLISTS_PER_FOLLOWER[0]} to ${WISHLISTS_PER_FOLLOWER[1]}`} />
                  </>
                ) : (
                  <>
                    <SortTh label="Players now" k="players" sort={sort} onSort={onSort} />
                    <SortTh label="Reviews" k="reviews" sort={sort} onSort={onSort} />
                    <SortTh label={<><span className="text-amber-300">Est.</span> copies sold</>} k="sales" sort={sort} onSort={onSort} title={`Reviews x ${SALES_PER_REVIEW[0]} to ${SALES_PER_REVIEW[1]}`} />
                    <SortTh label={<><span className="text-amber-300">Est.</span> gross revenue</>} k="revenue" sort={sort} onSort={onSort} title="Estimated copies x the full US price (not today's sale price), before Steam's cut" />
                  </>
                )}
                <SortTh label="Price" k="price" sort={sort} onSort={onSort} title="Full price; free games count as 0" />
                <th className="px-3 py-2.5 text-left font-medium">Tags</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g, i) => {
                const isOpen = open === g.appid;
                const d = details[g.appid];
                const devs = g.developers || []; const pubs = g.publishers || [];
                const soonDays = g.releaseDate ? daysUntil(g.releaseDate, date) : null;
                return (
                  <Fragment key={g.appid}>
                    <tr className={`border-t border-white/5 cursor-pointer hover:bg-white/[0.04] ${isOpen ? 'bg-white/[0.04]' : ''}`} onClick={() => openRow(g.appid)}>
                      <td className="px-3 py-2 whitespace-nowrap text-gray-300">{g.rank}<Movement g={g} show={showMoves} /></td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-3 min-w-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {g.capsule ? <img src={steamImg(g.capsule)} alt="" width={92} height={35} loading="lazy" className="h-[35px] w-[92px] shrink-0 rounded bg-white/5 object-cover" />
                            : <span className="h-[35px] w-[92px] shrink-0 rounded bg-white/5" />}
                          <div className="min-w-0">
                            <div className="truncate font-medium max-w-[280px]">{g.name}</div>
                            <div className="truncate text-xs text-gray-500 max-w-[280px]">{devs.join(', ') || '–'}{pubs.length && pubs.join() !== devs.join() ? ` · ${pubs.join(', ')}` : ''}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <Badge d={g.division} />
                        {g.earlyAccess && <span className="ml-1 text-[10px] text-gray-400">EA</span>}
                        {g.demo && <span className="ml-1 text-[10px] text-emerald-400">Demo</span>}
                        {g.playtest && <span className="ml-1 text-[10px] text-sky-300">Playtest</span>}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">
                        {g.releaseText || '–'}
                        {upcoming && soonDays != null && soonDays >= 0 && soonDays <= 30 && (
                          <div className="text-[10px] text-emerald-400">{soonDays === 0 ? 'today' : soonDays === 1 ? 'tomorrow' : `in ${soonDays} days`}</div>
                        )}
                      </td>
                      {upcoming ? (
                        <>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{g.wishlistRank ? `#${g.wishlistRank}` : <span className="text-gray-600">not ranked</span>}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                            {g.followers == null ? '–' : compact(g.followers)}
                            {g.followers != null && g.followersOn && g.followersOn !== date && (
                              <div className="text-[10px] font-normal text-amber-300/80" title="Steam limits how many follower counts can be read a day; this is the last count read">read {fmtDate(g.followersOn)}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">
                            {plus(g.followersD1)}
                            {g.followersD7 != null && <div className="text-[10px] text-gray-500">{plus(g.followersD7)} / 7d</div>}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{range(estWishlists(g.followers), compact)}</td>
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                            {g.playersNow == null ? '–' : compact(g.playersNow)}
                            {g.peakPlayers != null && <div className="text-xs font-normal text-gray-500">peak {compact(g.peakPlayers)}</div>}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {g.reviewCount ? <>{compact(g.reviewCount)} <span className="text-xs text-gray-500">{g.reviewPct}%</span></> : <span className="text-gray-600">–</span>}
                            {g.reviewsD1 != null && g.reviewsD1 > 0 && <div className="text-[10px] text-gray-500">+{compact(g.reviewsD1)} today</div>}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{range(estSales(g), compact)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{range(estRevenue(g), usd)}</td>
                        </>
                      )}
                      <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">
                        {g.price || '–'}{g.discountPct ? <span className="ml-1 text-xs text-emerald-400">-{g.discountPct}%</span> : null}
                      </td>
                      <td className="px-3 py-2 text-xs text-gray-400"><div className="max-w-[220px] truncate">{(g.tags || []).slice(0, 3).join(' · ')}</div></td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-white/5 bg-white/[0.02]">
                        <td />
                        <td colSpan={COLS - 1} className="px-3 py-4">
                          {!d ? <div className="text-xs text-gray-500">Loading details…</div> : (
                            <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
                              <div className="space-y-3 text-sm">
                                <p className="text-gray-300">{d.description || 'No description on Steam yet.'}</p>
                                <div className="grid gap-x-8 gap-y-2 text-xs text-gray-300 sm:grid-cols-2 lg:grid-cols-3">
                                  <div><span className="text-gray-500">Developer</span><br />{(d.allDevelopers || devs).join(', ') || '–'}</div>
                                  <div><span className="text-gray-500">Publisher</span><br />{(d.allPublishers || pubs).join(', ') || '–'}</div>
                                  <div><span className="text-gray-500">Division</span><br />{g.division}{d.aaaBy ? ` (publisher: ${d.aaaBy})` : g.division === 'Indie' ? ' (tagged Indie)' : ' (not on the AAA list, not tagged Indie)'}</div>
                                  <div><span className="text-gray-500">Release</span><br />{g.releaseText || '–'}{g.earlyAccess ? ' · Early Access' : ''}</div>
                                  <div><span className="text-gray-500">Wishlist rank</span><br />{g.wishlistRank ? `#${g.wishlistRank} on Steam’s Top Wishlisted` : 'not on Top Wishlisted'}</div>
                                  <div><span className="text-gray-500">Platforms</span><br />{(d.platforms || []).join(', ') || '–'}{d.deck ? ` · Steam Deck: ${d.deck}` : ''}{d.vr ? ' · VR' : ''}</div>
                                  <div><span className="text-gray-500">Languages</span><br />{d.languages ?? 0} supported, {d.fullAudio ?? 0} with full audio</div>
                                  <div><span className="text-gray-500">Demo / playtest</span><br />{g.demo ? 'Demo on Steam' : 'No demo'}{g.playtest ? ' · Playtest' : ''}</div>
                                  <div><span className="text-gray-500">Price</span><br />{g.price || '–'}{d.fullPrice && d.fullPrice !== g.price ? ` (full price ${d.fullPrice})` : ''}</div>
                                  <div><span className="text-gray-500">Age rating</span><br />{d.ageRating ? `${d.ageRating}+` : '–'}</div>
                                  <div><span className="text-gray-500">Steam app id</span><br />{g.appid}</div>
                                  {upcoming ? (
                                    <div><span className="text-gray-500"><span className="text-amber-300">Est.</span> wishlists</span><br />{range(estWishlists(g.followers), compact)}</div>
                                  ) : (
                                    <div><span className="text-gray-500">Rating</span><br />{d.reviewLabel || '–'}</div>
                                  )}
                                  {d.trailer && <div><span className="text-gray-500">Latest trailer</span><br />{d.trailer}</div>}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {(d.allTags || g.tags || []).map((t) => (
                                    <button key={t} type="button" onClick={(e) => { e.stopPropagation(); setTag(t); }}
                                      className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-gray-300 hover:text-white">{t}</button>
                                  ))}
                                </div>
                                <div className="flex flex-wrap gap-3 text-xs">
                                  <a href={storeUrl(g.appid)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200">Steam store <ExternalLink size={11} /></a>
                                  <a href={`https://steamdb.info/app/${g.appid}/`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200">SteamDB <ExternalLink size={11} /></a>
                                  {(d.links || []).map((l) => {
                                    let host = l;
                                    try { host = new URL(l).hostname.replace(/^www\./, ''); } catch { /* keep the raw link */ }
                                    return <a key={l} href={l} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gray-400 hover:text-gray-200">{host} <ExternalLink size={11} /></a>;
                                  })}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2 content-start">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                {d.header && <img src={steamImg(d.header)} alt="" loading="lazy" className="col-span-2 w-full rounded" />}
                                {(d.screenshots || []).map((s) => (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img key={s} src={steamImg(s.replace('.jpg', '.600x338.jpg'))} alt="" loading="lazy" className="w-full rounded" />
                                ))}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                    {adAfterRow(i, rows.length) && <ListAd colSpan={COLS} />}
                  </Fragment>
                );
              })}
              {!rows.length && <tr><td colSpan={COLS} className="px-3 py-8 text-center text-sm text-gray-500">No game in this list matches these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > limit && (
        <div className="flex justify-center gap-2">
          <button type="button" onClick={() => setLimit(limit + PAGE)} className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10">
            Show {PAGE} more
          </button>
          <button type="button" onClick={() => setLimit(limit + 1000)} className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10">
            Show 1,000 more ({compact(filtered.length - limit)} left)
          </button>
        </div>
      )}

      {/* ── side panels ─────────────────────────────────────────────────── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <h2 className="text-sm font-semibold">Tags the top 100 share</h2>
          <p className="mt-1 text-xs text-gray-500">How many of the first 100 games in this view carry each tag. Click one to filter.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tagTrend.map(([t, n]) => (
              <button key={t} type="button" onClick={() => setTag(tag === t ? '' : t)}
                className={`rounded-full border px-2.5 py-1 text-xs ${tag === t ? 'border-indigo-400 bg-indigo-500/20 text-white' : 'border-white/10 bg-white/5 text-gray-300 hover:text-white'}`}>
                {t} <span className="text-gray-500">{n}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <h2 className="text-sm font-semibold">Division split</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {(['AAA', 'AA', 'Indie'] as Division[]).map((dv) => {
              const top = (base || []).slice(0, 100).filter((g) => g.division === dv).length;
              return (
                <li key={dv}>
                  <div className="flex justify-between"><Badge d={dv} /><span className="text-gray-400">{top} of the top 100 · {compact(counts[dv])} in all</span></div>
                  <div className="mt-1 h-1.5 rounded bg-white/5"><div className="h-1.5 rounded bg-indigo-400" style={{ width: `${top}%` }} /></div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <h2 className="text-sm font-semibold">New in the top 100 since the last snapshot</h2>
          {entered ? (
            <ul className="mt-3 space-y-0.5 text-sm">
              {entered.slice(0, 14).map((g) => <li key={g.appid} className="truncate text-emerald-300">#{g.rank} {g.name}{g.prevRank ? <span className="text-gray-500"> (was #{g.prevRank})</span> : ''}</li>)}
              {!entered.length && <li className="text-gray-500">None</li>}
              <li className="pt-1 text-xs text-gray-500">Compared with {meta.previous && fmtDate(meta.previous)}.</li>
            </ul>
          ) : (
            <p className="mt-3 text-sm text-gray-400">{view === 'rising' ? 'The Rising view is itself a change list.' : view === 'comingsoon' ? 'All upcoming is ordered by release, not by rank.' : 'Nothing to compare with yet.'}</p>
          )}
        </section>
      </div>

      {/* ── method ──────────────────────────────────────────────────────── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03]">
        <button type="button" onClick={() => setShowMethod(!showMethod)} className="flex w-full items-center gap-2 p-4 text-left">
          {showMethod ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          <span className="text-sm font-semibold">How this is made, and its limits</span>
        </button>
        {showMethod && (
          <div className="max-w-4xl space-y-3 border-t border-white/10 p-4 text-sm text-gray-300">
            <p><b className="text-white">Read from Steam every day, in full:</b> every upcoming game on Steam (about 62,000, through Steam’s store query API), all of Top Wishlisted, Popular Upcoming 10,000 deep, Top Sellers 500 deep, and the weekly Most Played chart. All upcoming lists every game on Top Wishlisted or Popular Upcoming plus every game releasing in the next six months; search covers all 62,000. For every game: developer, publisher, tags, release, price, reviews, platforms, demo, languages and images. Each run checks that it read at least 98% of the games Steam says each list holds, and publishes nothing otherwise; the counts are at the top of the page.</p>
            <p><b className="text-white">Followers</b> are the member count of the game’s Steam community hub. Steam lets only a few hundred be read per run, so they are read in this order: the 1,000 most wishlisted, every game releasing in the next 30 days, Popular Upcoming’s first 500, new releases, then the rest of Top Wishlisted. A game not reached that day shows its last count with the date it was read, and is left out of the growth columns.</p>
            <p><b className="text-white">Divisions:</b> Steam has no AAA, AA or Indie label, so this rule is used. <b>AAA</b>: published by {meta.rules.aaaPublishers.join(', ')}. <b>Indie</b>: not AAA and tagged “Indie” by players on Steam. <b>AA</b>: everything else. A game in the wrong division usually means its publisher is missing from that list.</p>
            <p><b className="text-white"><span className="text-amber-300">Est.</span> wishlists</b> = followers × {WISHLISTS_PER_FOLLOWER[0]} to {WISHLISTS_PER_FOLLOWER[1]}, a common industry rule of thumb. Steam shows only the wishlist rank, not the count.</p>
            <p><b className="text-white"><span className="text-amber-300">Est.</span> copies sold</b> = reviews × {SALES_PER_REVIEW[0]} to {SALES_PER_REVIEW[1]} (the Boxleiter method). <b className="text-white">Est. gross revenue</b> = those copies × the full US price (not a sale price), before Steam’s 30%, refunds, discounts and regional prices. Free games have no sales estimate.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>The search box also looks in every other list and in all upcoming games on Steam, so a game is found wherever it is.</li>
              <li>Top Sellers is the United States store. Most Played is Steam’s weekly chart, 100 deep.</li>
              <li>A game with no community hub yet shows no followers.</li>
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
