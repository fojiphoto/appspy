'use client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Download, ExternalLink, Search } from 'lucide-react';
import {
  type Division, type SteamData, type SteamGame, type SteamListName,
  SALES_PER_REVIEW, WISHLISTS_PER_FOLLOWER, compact, estRevenue, estSales, estWishlists,
} from '@/lib/steam';

type View = SteamListName | 'rising';

const VIEWS: { key: View; label: string; upcoming: boolean; about: string }[] = [
  { key: 'wishlist', label: 'Most wishlisted', upcoming: true, about: 'Unreleased games in the order of Steam’s Top Wishlisted list.' },
  { key: 'rising', label: 'Rising', upcoming: true, about: 'Unreleased games from the two upcoming lists, by followers gained. The trend before it shows in the wishlist rank.' },
  { key: 'upcoming', label: 'Popular upcoming', upcoming: true, about: 'Steam’s Popular Upcoming list, in Steam’s order.' },
  { key: 'newreleases', label: 'New releases', upcoming: false, about: 'Games released in the last 90 days that are on Top Sellers or Most Played, in Top Sellers order.' },
  { key: 'topsellers', label: 'Top sellers', upcoming: false, about: 'Steam’s Top Sellers in the United States, by revenue, in Steam’s order.' },
  { key: 'mostplayed', label: 'Most played', upcoming: false, about: 'Steam’s weekly Most Played chart, by peak players in the game.' },
];

const DIVISIONS: ('All' | Division)[] = ['All', 'AAA', 'AA', 'Indie'];
const DIVISION_STYLE: Record<Division, string> = {
  AAA: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  AA: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  Indie: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
};

interface Row extends SteamGame { rank: number; prevRank: number | null; listed: boolean }

const storeUrl = (id: number) => `https://store.steampowered.com/app/${id}/`;
/** Image paths in the data are relative to Steam's image CDN, to keep the file small. */
const CDN = 'https://shared.fastly.steamstatic.com/store_item_assets/';
const img = (path: string) => (/^https?:/.test(path) ? path : CDN + path);
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const usd = (n: number) => `$${compact(n)}`;
const range = (r: { low: number; high: number } | null, f: (n: number) => string) => (r ? `${f(r.low)} – ${f(r.high)}` : '–');
const plus = (n: number | undefined | null) => (n == null ? '–' : `${n >= 0 ? '+' : ''}${compact(n)}`);

function toCsv(rows: Row[], name: string, upcoming: boolean) {
  const head = ['rank', 'game', 'appid', 'division', 'aaa_publisher', 'developers', 'publishers', 'release', 'early_access', 'price', 'free',
    'followers', 'followers_1d', 'followers_7d', 'est_wishlists_low', 'est_wishlists_high', 'reviews', 'review_pct', 'players_now',
    'est_sales_low', 'est_sales_high', 'est_revenue_low_usd', 'est_revenue_high_usd', 'demo', 'playtest', 'tags', 'steam_url'];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((g) => {
    const w = estWishlists(g.followers); const s = upcoming ? null : estSales(g); const r = upcoming ? null : estRevenue(g);
    return [g.rank, g.name, g.appid, g.division, g.aaaBy ?? '', g.developers.join('; '), g.publishers.join('; '), g.releaseText, g.earlyAccess,
      g.price ?? '', g.free, g.followers ?? '', g.followersD1 ?? '', g.followersD7 ?? '', w?.low ?? '', w?.high ?? '', g.reviewCount,
      g.reviewPct ?? '', g.playersNow ?? '', s?.low ?? '', s?.high ?? '', r?.low ?? '', r?.high ?? '', g.demo, g.playtest,
      g.tags.join('; '), storeUrl(g.appid)].map(cell).join(',');
  });
  const blob = new Blob([`﻿${head.join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `steam-${name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Movement({ g, show }: { g: Row; show: boolean }) {
  if (!show) return null;
  if (g.prevRank == null) return <span className="ml-1 text-[10px] font-semibold text-emerald-400">NEW</span>;
  const diff = g.prevRank - g.rank;
  if (!diff) return null;
  return diff > 0
    ? <span className="ml-1 inline-flex items-center text-[10px] text-emerald-400"><ArrowUp size={10} />{diff}</span>
    : <span className="ml-1 inline-flex items-center text-[10px] text-rose-400"><ArrowDown size={10} />{-diff}</span>;
}

function Badge({ d }: { d: Division }) {
  return <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${DIVISION_STYLE[d]}`}>{d}</span>;
}

export default function SteamTrendsClient() {
  const [data, setData] = useState<SteamData | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('wishlist');
  const [division, setDivision] = useState<'All' | Division>('All');
  const [onlyFree, setOnlyFree] = useState(false);
  const [onlyEarly, setOnlyEarly] = useState(false);
  const [onlyDemo, setOnlyDemo] = useState(false);
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(100);
  const [showMethod, setShowMethod] = useState(false);

  useEffect(() => {
    fetch('/data/steam/latest.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(String(e.message || e)));
  }, []);

  const meta = VIEWS.find((v) => v.key === view)!;

  /** The whole list for the view, before any filter, with Steam's rank and yesterday's. */
  const base: Row[] = useMemo(() => {
    if (!data) return [];
    if (view === 'rising') {
      const ids = [...new Set([...data.lists.wishlist, ...data.lists.upcoming])];
      const gain = (g: SteamGame) => g.followersD7 ?? g.followersD1;
      return ids.map((id) => data.games[id]).filter((g) => g && gain(g) != null)
        .sort((a, b) => (gain(b) as number) - (gain(a) as number))
        .map((g, i) => ({ ...g, rank: i + 1, prevRank: null, listed: true }));
    }
    const before = data.before?.[view] || null;
    return data.lists[view].map((id, i) => ({ ...data.games[id], rank: i + 1, prevRank: before ? before[id] ?? null : null, listed: !!before }));
  }, [data, view]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return base.filter((g) => (division === 'All' || g.division === division)
      && (!onlyFree || g.free) && (!onlyEarly || g.earlyAccess) && (!onlyDemo || g.demo)
      && (!tag || g.tags.includes(tag))
      && (!q || g.name.toLowerCase().includes(q) || g.developers.join(' ').toLowerCase().includes(q) || g.publishers.join(' ').toLowerCase().includes(q)));
  }, [base, division, onlyFree, onlyEarly, onlyDemo, tag, query]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: base.length, AAA: 0, AA: 0, Indie: 0 };
    for (const g of base) c[g.division]++;
    return c;
  }, [base]);

  /** Tags across the filtered list's top 100: what the leaders have in common. */
  const tagTrend = useMemo(() => {
    const c = new Map<string, number>();
    for (const g of filtered.slice(0, 100)) for (const t of g.tags.slice(0, 10)) c.set(t, (c.get(t) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
  }, [filtered]);

  const changes = useMemo(() => {
    if (!data?.before || view === 'rising') return null;
    const before = data.before[view];
    if (!before) return null;
    const now = new Set(data.lists[view].slice(0, 100).map(String));
    const entered = data.lists[view].slice(0, 100).filter((id) => !before[id] || before[id] > 100).map((id) => data.games[id]);
    const dropped = Object.entries(before).filter(([id, r]) => r <= 100 && !now.has(id)).sort((a, b) => a[1] - b[1])
      .map(([id, r]) => ({ id, r, name: data.games[id]?.name || `App ${id}` }));
    return { entered, dropped };
  }, [data, view]);

  if (error) return <div className="p-6 text-sm text-rose-300">Could not load the Steam data: {error}</div>;
  if (!data) return <div className="p-6 text-sm text-gray-400">Loading Steam data…</div>;

  const upcoming = meta.upcoming;
  const rows = filtered.slice(0, limit);
  const hasGrowth = !!data.previous;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">Steam Trends</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            {meta.about} Lists, followers, players, reviews and tags are read from Steam every day. Wishlists, sales and revenue
            are not published by Steam; where shown they are marked <span className="text-amber-300">Est.</span>
          </p>
        </div>
        <div className="text-right text-xs text-gray-400">
          <div>Updated <span className="text-white">{fmtDate(data.date)}</span></div>
          <div>{compact(data.run.games)} games · followers read today for {compact(data.run.followers_read)} of {compact(data.run.followers_asked)}</div>
        </div>
      </div>

      {/* ── list tabs ───────────────────────────────────────────────────── */}
      <div className="flex flex-wrap gap-2">
        <div className="inline-flex flex-wrap rounded-lg border border-white/10 bg-white/5 p-1">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => { setView(v.key); setOpen(null); setLimit(100); setTag(''); }}
              className={`px-3 py-1.5 text-sm rounded-md transition ${view === v.key ? 'bg-indigo-500 text-white' : 'text-gray-300 hover:text-white'}`}
            >
              {v.label}
              {v.upcoming && <span className="ml-1 text-[10px] uppercase tracking-wide opacity-70">upcoming</span>}
            </button>
          ))}
        </div>
      </div>

      {/* ── division and filters ────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-white/10 bg-white/5 p-1">
          {DIVISIONS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => { setDivision(d); setOpen(null); }}
              className={`px-3 py-1.5 text-sm rounded-md transition ${division === d ? 'bg-white/15 text-white' : 'text-gray-300 hover:text-white'}`}
            >
              {d} <span className="text-xs text-gray-400">{counts[d]}</span>
            </button>
          ))}
        </div>
        {[
          ['Free to play', onlyFree, setOnlyFree],
          ['Early Access', onlyEarly, setOnlyEarly],
          ['Has a demo', onlyDemo, setOnlyDemo],
        ].map(([label, on, set]) => (
          <button
            key={label as string}
            type="button"
            onClick={() => (set as (v: boolean) => void)(!on)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-indigo-400 bg-indigo-500/20 text-white' : 'border-white/10 bg-white/5 text-gray-300 hover:text-white'}`}
          >
            {label as string}
          </button>
        ))}
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Game, developer or publisher"
            className="w-60 rounded-lg border border-white/10 bg-white/5 py-1.5 pl-8 pr-3 text-sm outline-none focus:border-indigo-400"
          />
        </div>
        {tag && (
          <button type="button" onClick={() => setTag('')} className="rounded-lg border border-indigo-400 bg-indigo-500/20 px-3 py-1.5 text-sm">
            Tag: {tag} ✕
          </button>
        )}
        <button
          type="button"
          onClick={() => toCsv(filtered, `${view}-${division.toLowerCase()}`, upcoming)}
          className="ml-auto inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm hover:bg-white/10"
        >
          <Download size={14} /> CSV ({filtered.length})
        </button>
      </div>

      {view === 'rising' && !hasGrowth && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Followers gained needs two daily snapshots. This list fills in after the next run.
        </p>
      )}

      {/* ── table ───────────────────────────────────────────────────────── */}
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[1150px] text-sm">
          <thead className="bg-white/5 text-xs text-gray-400">
            <tr>
              <th className="px-3 py-2.5 text-left font-medium">#</th>
              <th className="px-3 py-2.5 text-left font-medium">Game</th>
              <th className="px-3 py-2.5 text-left font-medium">Division</th>
              <th className="px-3 py-2.5 text-right font-medium">{upcoming ? 'Release' : 'Released'}</th>
              {upcoming ? (
                <>
                  <th className="px-3 py-2.5 text-right font-medium" title="Members of the game's Steam community hub">Followers</th>
                  <th className="px-3 py-2.5 text-right font-medium" title="Followers gained since the previous daily snapshot">+1 day</th>
                  <th className="px-3 py-2.5 text-right font-medium" title="Followers gained over about a week">+7 days</th>
                  <th className="px-3 py-2.5 text-right font-medium" title={`Followers x ${WISHLISTS_PER_FOLLOWER[0]} to ${WISHLISTS_PER_FOLLOWER[1]}`}><span className="text-amber-300">Est.</span> wishlists</th>
                </>
              ) : (
                <>
                  <th className="px-3 py-2.5 text-right font-medium">Players now</th>
                  <th className="px-3 py-2.5 text-right font-medium">Reviews</th>
                  <th className="px-3 py-2.5 text-right font-medium" title={`Reviews x ${SALES_PER_REVIEW[0]} to ${SALES_PER_REVIEW[1]}`}><span className="text-amber-300">Est.</span> copies sold</th>
                  <th className="px-3 py-2.5 text-right font-medium" title="Estimated copies x the full US price (not today's sale price), before Steam's cut"><span className="text-amber-300">Est.</span> gross revenue</th>
                </>
              )}
              <th className="px-3 py-2.5 text-right font-medium">Price</th>
              <th className="px-3 py-2.5 text-left font-medium">Tags</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => {
              const isOpen = open === g.appid;
              return (
                <Fragment key={g.appid}>
                  <tr
                    className={`border-t border-white/5 cursor-pointer hover:bg-white/[0.04] ${isOpen ? 'bg-white/[0.04]' : ''}`}
                    onClick={() => setOpen(isOpen ? null : g.appid)}
                  >
                    <td className="px-3 py-2 whitespace-nowrap text-gray-300">{g.rank}<Movement g={g} show={g.listed} /></td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-3 min-w-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {g.capsule ? <img src={img(g.capsule)} alt="" width={92} height={35} loading="lazy" className="h-[35px] w-[92px] shrink-0 rounded bg-white/5 object-cover" />
                          : <span className="h-[35px] w-[92px] shrink-0 rounded bg-white/5" />}
                        <div className="min-w-0">
                          <div className="truncate font-medium max-w-[280px]">{g.name}</div>
                          <div className="truncate text-xs text-gray-500 max-w-[280px]">{g.developers.join(', ') || '–'}{g.publishers.length && g.publishers.join() !== g.developers.join() ? ` · ${g.publishers.join(', ')}` : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Badge d={g.division} />
                      {g.earlyAccess && <span className="ml-1 text-[10px] text-gray-400">EA</span>}
                      {g.demo && <span className="ml-1 text-[10px] text-emerald-400">Demo</span>}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{g.releaseText || '–'}</td>
                    {upcoming ? (
                      <>
                        <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                          {g.followers == null ? '–' : compact(g.followers)}
                          {g.followers != null && g.followersOn && g.followersOn !== data.date && (
                            <div className="text-[10px] font-normal text-amber-300/80" title="Steam limited how many follower counts could be read today; this is the last count read">read {fmtDate(g.followersOn)}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{plus(g.followersD1)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{plus(g.followersD7)}</td>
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
                          {g.reviewLabel && <div className="text-xs text-gray-500">{g.reviewLabel}</div>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{range(estSales(g), compact)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">{range(estRevenue(g), usd)}</td>
                      </>
                    )}
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-300">
                      {g.price || '–'}{g.discountPct > 0 && <span className="ml-1 text-xs text-emerald-400">-{g.discountPct}%</span>}
                    </td>
                    <td className="px-3 py-2 text-xs text-gray-400">
                      <div className="max-w-[220px] truncate">{g.tags.slice(0, 3).join(' · ')}</div>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-t border-white/5 bg-white/[0.02]">
                      <td />
                      <td colSpan={upcoming ? 10 : 10} className="px-3 py-4">
                        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
                          <div className="space-y-3 text-sm">
                            <p className="text-gray-300">{g.description || 'No description on Steam yet.'}</p>
                            <div className="grid gap-x-8 gap-y-2 text-xs text-gray-300 sm:grid-cols-2 lg:grid-cols-3">
                              <div><span className="text-gray-500">Developer</span><br />{g.developers.join(', ') || '–'}</div>
                              <div><span className="text-gray-500">Publisher</span><br />{g.publishers.join(', ') || '–'}</div>
                              <div><span className="text-gray-500">Division</span><br />{g.division}{g.aaaBy ? ` (publisher: ${g.aaaBy})` : g.division === 'Indie' ? ' (tagged Indie)' : ' (not on the AAA list, not tagged Indie)'}</div>
                              <div><span className="text-gray-500">Release</span><br />{g.releaseText || '–'}{g.earlyAccess ? ' · Early Access' : ''}</div>
                              <div><span className="text-gray-500">Platforms</span><br />{g.platforms.join(', ') || '–'}{g.deck ? ` · Steam Deck: ${g.deck}` : ''}{g.vr ? ' · VR' : ''}</div>
                              <div><span className="text-gray-500">Languages</span><br />{g.languages} supported, {g.fullAudio} with full audio</div>
                              <div><span className="text-gray-500">Demo / playtest</span><br />{g.demo ? 'Demo on Steam' : 'No demo'}{g.playtest ? ' · Playtest' : ''}</div>
                              <div><span className="text-gray-500">Age rating</span><br />{g.ageRating ? `${g.ageRating}+` : '–'}</div>
                              <div><span className="text-gray-500">Steam app id</span><br />{g.appid}</div>
                              {upcoming ? (
                                <div><span className="text-gray-500"><span className="text-amber-300">Est.</span> wishlists</span><br />{range(estWishlists(g.followers), compact)}</div>
                              ) : (
                                <div><span className="text-gray-500">Reviews gained in the last day</span><br />{plus(g.reviewsD1)}</div>
                              )}
                              {g.trailer && <div><span className="text-gray-500">Latest trailer</span><br />{g.trailer}</div>}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {g.tags.map((t) => (
                                <button key={t} type="button" onClick={(e) => { e.stopPropagation(); setTag(t); }}
                                  className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-gray-300 hover:text-white">{t}</button>
                              ))}
                            </div>
                            <div className="flex flex-wrap gap-3 text-xs">
                              <a href={storeUrl(g.appid)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200">Steam store <ExternalLink size={11} /></a>
                              <a href={`https://steamdb.info/app/${g.appid}/`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200">SteamDB <ExternalLink size={11} /></a>
                              {g.links.map((l) => (
                                <a key={l} href={l} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gray-400 hover:text-gray-200">
                                  {new URL(l).hostname.replace(/^www\./, '')} <ExternalLink size={11} />
                                </a>
                              ))}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 content-start">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {g.header && <img src={img(g.header)} alt="" loading="lazy" className="col-span-2 w-full rounded" />}
                            {g.screenshots.slice(0, 4).map((s) => (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img key={s} src={img(s.replace('.jpg', '.600x338.jpg'))} alt="" loading="lazy" className="w-full rounded" />
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!rows.length && <tr><td colSpan={10} className="px-3 py-8 text-center text-sm text-gray-500">No game matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      {filtered.length > limit && (
        <div className="text-center">
          <button type="button" onClick={() => setLimit(limit + 100)} className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10">
            Show 100 more ({filtered.length - limit} left)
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
            {(['AAA', 'AA', 'Indie'] as Division[]).map((d) => {
              const top = base.slice(0, 100).filter((g) => g.division === d).length;
              return (
                <li key={d}>
                  <div className="flex justify-between"><Badge d={d} /><span className="text-gray-400">{top} of the top 100 · {counts[d]} in all</span></div>
                  <div className="mt-1 h-1.5 rounded bg-white/5"><div className="h-1.5 rounded bg-indigo-400" style={{ width: `${top}%` }} /></div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <h2 className="text-sm font-semibold">Top 100 since the last snapshot</h2>
          {changes ? (
            <div className="mt-3 space-y-3 text-sm">
              <div>
                <div className="text-xs text-gray-400">Entered ({changes.entered.length})</div>
                <ul className="mt-1 space-y-0.5">
                  {changes.entered.slice(0, 10).map((g) => <li key={g.appid} className="truncate text-emerald-300">{g.name}</li>)}
                  {!changes.entered.length && <li className="text-gray-500">None</li>}
                </ul>
              </div>
              <div>
                <div className="text-xs text-gray-400">Dropped out ({changes.dropped.length})</div>
                <ul className="mt-1 space-y-0.5">
                  {changes.dropped.slice(0, 10).map((d) => <li key={d.id} className="truncate text-rose-300">was #{d.r} {d.name}</li>)}
                  {!changes.dropped.length && <li className="text-gray-500">None</li>}
                </ul>
              </div>
              <p className="text-xs text-gray-500">Compared with {data.previous && fmtDate(data.previous)}.</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-gray-400">{view === 'rising' ? 'The Rising view is itself a change list.' : 'Nothing to compare with yet. Movement shows from the next daily run.'}</p>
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
            <p><b className="text-white">Read from Steam every day:</b> Top Wishlisted, Popular Upcoming and Top Sellers (500 deep each, in Steam’s order), the weekly Most Played chart, and for every game on them its developer, publisher, tags, release, price, reviews, platforms, demo, languages and images. Followers are the member count of the game’s Steam community hub. Players now is Steam’s live count.</p>
            <p><b className="text-white">Divisions:</b> Steam has no AAA, AA or Indie label, so this rule is used. <b>AAA</b>: published by {data.rules.aaaPublishers.join(', ')}. <b>Indie</b>: not AAA and tagged “Indie” by players on Steam. <b>AA</b>: everything else. A game in the wrong division usually means its publisher is missing from that list.</p>
            <p><b className="text-white"><span className="text-amber-300">Est.</span> wishlists</b> = followers × {WISHLISTS_PER_FOLLOWER[0]} to {WISHLISTS_PER_FOLLOWER[1]}, a common industry rule of thumb. Steam shows only the wishlist rank, not the count.</p>
            <p><b className="text-white"><span className="text-amber-300">Est.</span> copies sold</b> = reviews × {SALES_PER_REVIEW[0]} to {SALES_PER_REVIEW[1]} (the Boxleiter method). <b className="text-white">Est. gross revenue</b> = those copies × the full US price (not a sale price), before Steam’s 30%, refunds, discounts and regional prices. Free games have no sales estimate.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Followers gained (+1 day, +7 days, Rising) need earlier snapshots and fill in over the first week.</li>
              <li>Top Sellers is the United States store. Most Played is Steam’s weekly chart, 100 deep.</li>
              <li>A game with no community hub yet shows no followers.</li>
              <li>Steam allows follower counts to be read only slowly. Counts are read in rank order each day; a game not reached that day shows its last count with the date it was read, and is left out of the growth columns.</li>
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
