#!/usr/bin/env node
/**
 * Steam Trends collector.
 *
 *   node scripts/steam/collect.mjs
 *
 * WHAT IT ANSWERS
 * "What is hot on Steam now, and what is about to be?", with no upcoming game left out. Every day
 * it reads these of Steam's own lists, and the details of every game on them:
 *
 *   wishlist     Top Wishlisted, ALL of it (about 5,300 upcoming games), in Steam's wishlist order
 *   upcoming     Popular Upcoming, 10,000 deep, in Steam's popularity order
 *   comingsoon   "All upcoming": every upcoming game that is on either list above, or has a release
 *                date in the next RELEVANT_DAYS days
 *   (every)      ALL upcoming games on Steam (about 62,000), by IStoreQueryService, for search
 *   topsellers   Top Sellers in the United States, 500 deep
 *   mostplayed   Most Played (Steam's weekly chart, 100 deep)
 *   newreleases  games on Top Sellers or Most Played that came out in the last 90 days
 *
 * Until 2026-11-30 the lists stopped at 500. Dumpster Gang (wishlist #136, Popular Upcoming #6,
 * releasing Dec 3 with a demo) was in the data but out of sight; a game at wishlist #600, or one
 * on no popularity list, was not collected at all. Reading the full lists, and every upcoming game
 * through IStoreQueryService, closes that gap; the coverage check below proves it every run.
 *
 * The store's own "Coming Soon" search list is not used: it holds only about 16,500 of the 62,000
 * upcoming games, and its pages overlap (3,900 rows gave 3,354 distinct games on 2026-11-30).
 *
 * COVERAGE CHECK
 * Steam reports how many games each list holds. A full list must come back with at least 98% of
 * that count (the rest are bundles and non-game rows, which are skipped), and the full upcoming
 * enumeration with at least 99%. Anything less fails the run, so a half-read list can never replace
 * a good one. The counts are published with the data and shown on the page.
 *
 * SOURCES (all public; no key, no account)
 *   store.steampowered.com/search/results   the lists, in Steam's order (the store page's own feed)
 *   IStoreQueryService/Query                every upcoming game, 1,000 at a time; sort 2 (by appid) is
 *                                           the only order that stays the same between calls (Web API)
 *   IStoreBrowseService/GetItems            details: developer, publisher, tags, release, price,
 *                                           reviews, platforms, demo, languages, images (Web API)
 *   IStoreService/GetTagList                tag names (Web API)
 *   ISteamChartsService/GetMostPlayedGames  the Most Played chart (Web API)
 *   ISteamUserStats/GetNumberOfCurrentPlayers  players right now, released games (Web API)
 *   steamcommunity.com/games/<id>/memberslistxml  followers of the game's community hub
 *
 * Steam publishes no wishlist or sales numbers. Followers are public and are the best daily signal
 * for an unreleased game; steamcommunity.com lets only a few hundred be read per run, so they are
 * read in priority order (see FOLLOWER_PRIORITY) and the rest carry their last count.
 *
 * FILES (public/data/steam/, fetched by the browser; one file per view so a view loads only its own)
 *   meta.json           date, run report, coverage, division rules
 *   list-<name>.json    the rows of one list, in its order
 *   details/<n>.json    the long fields of each game (description, images, links), by floor(appid / 10) % 50
 *   index.json          appid -> name and position in every list, for search across all lists
 * and data/steam/snapshots/YYYY-MM-DD.json: ranks, followers, players and reviews for the day.
 */

import { mkdir, readFile, writeFile, readdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { divisionOf, AAA_PUBLISHERS, INDIE_TAG } from './divisions.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const SNAPS = join(ROOT, 'data', 'steam', 'snapshots');
const OUT = join(ROOT, 'public', 'data', 'steam');

const ALL = Infinity;
const DEPTHS = { wishlist: ALL, upcoming: 10000, topsellers: 500 };
/** An upcoming game on no popularity list still goes in "All upcoming" when it is this close to release. */
const RELEVANT_DAYS = 180;
const MIN_COVERAGE = 0.98;
const NEW_DAYS = 90;
const DETAIL_SHARDS = 50;
const UA = 'AppSpy/1.0 (+https://appspy.factorialstudio.com)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}
async function writeJson(path, value) {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(value));
  await rename(tmp, path);
}
async function pool(items, size, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}
/** Drops empty fields, so thousands of rows stay small. 0 is kept: it is a real value. */
function compactObj(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== false && v !== '' && !(Array.isArray(v) && !v.length)));
}

/** GET with retries. Steam answers 429 when asked too fast; back off and try again. */
async function get(url, { json = true, tries = 5 } = {}) {
  let last;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : '*/*' } });
      if (res.ok) return json ? await res.json() : await res.text();
      last = new Error(`HTTP ${res.status}`);
      if (res.status === 404 || res.status === 403) break;
    } catch (e) { last = e; }
    await sleep(2000 * (attempt + 1) ** 2);
  }
  throw last;
}

// ── 1. the lists ─────────────────────────────────────────────────────────────

/**
 * One of the store's search lists, in Steam's order, as deep as asked. Each page is 100 rows;
 * bundles and packages are skipped (category1=998 asks for games only). Keeps the release text
 * exactly as the store shows it ("Q2 2027", "To be announced"), and Steam's own count of the list.
 */
async function searchList(filter, depth) {
  // A live list (Top Sellers especially) can reorder between page reads, so a game may appear on
  // two pages and the read falls a few short. Read the whole list again, up to three times, and
  // keep the fullest read; only then refuse to publish.
  let best;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const read = await readSearchList(filter, depth);
    if (!best || read.ids.length > best.ids.length) best = read;
    if (best.coverage >= MIN_COVERAGE) break;
    console.log(`      ${filter}: read ${read.ids.length} of ${read.expected} (attempt ${attempt}); reading again`);
    await sleep(5000);
  }
  if (best.coverage < MIN_COVERAGE) throw new Error(`${filter}: read ${best.ids.length} of ${best.expected}. Not publishing a partial list.`);
  return best;
}

async function readSearchList(filter, depth) {
  const ids = []; const seen = new Set(); const releaseText = {};
  let total = null;
  // Keeps paging past `depth` (up to two extra pages) when repeats left the list short.
  for (let start = 0; ids.length < depth && start < Math.min(depth + 200, total ?? Infinity); start += 100) {
    const url = `https://store.steampowered.com/search/results/?query&start=${start}&count=100&filter=${filter}&category1=998&infinite=1&cc=us&l=english`;
    const data = await get(url);
    total ??= Number(data.total_count) || 0;
    const rows = String(data.results_html || '').split('<a href=').slice(1);
    for (const row of rows) {
      if (/data-ds-packageid|data-ds-bundleid/.test(row)) continue;
      const id = Number(row.match(/data-ds-appid="(\d+)"/)?.[1]);
      if (!id || seen.has(id)) continue;
      seen.add(id); ids.push(id);
      const rel = row.match(/class="search_released[^"]*">\s*([^<]*?)\s*</)?.[1];
      if (rel) releaseText[id] = rel;
    }
    if (!rows.length) break;
    if (start % 2000 === 1900) console.log(`      ${filter}: ${ids.length} of ${total}`);
    await sleep(700);
  }
  ids.splice(depth);
  const expected = Math.min(depth, total);
  const coverage = expected ? ids.length / expected : 0;
  console.log(`      ${filter}: ${ids.length} games; Steam lists ${total}; read ${(coverage * 100).toFixed(1)}% of ${expected}`);
  return { ids, releaseText, total, expected, coverage };
}

/**
 * Every upcoming game on Steam, by IStoreQueryService. 1,000 ids per call is the most it returns.
 * Only sort 2 keeps the same order between calls (checked 2026-11-30; the default order reshuffles,
 * so paging through it repeats some games and skips others).
 */
async function everyUpcoming() {
  const ids = new Set();
  let total = null;
  for (let start = 0; start < (total ?? Infinity); start += 1000) {
    const input = {
      context: { language: 'english', country_code: 'US' },
      query: { start, count: 1000, sort: 2, filters: { coming_soon_only: true, type_filters: { include_games: true } } },
    };
    const data = await get(`https://api.steampowered.com/IStoreQueryService/Query/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    total ??= Number(data?.response?.metadata?.total_matching_records) || 0;
    const page = data?.response?.ids || [];
    for (const x of page) ids.add(x.appid);
    if (!page.length) break;
    await sleep(400);
  }
  const coverage = total ? ids.size / total : 0;
  console.log(`      every upcoming game: ${ids.size}; Steam reports ${total}; ${(coverage * 100).toFixed(1)}%`);
  if (coverage < 0.99) throw new Error(`every upcoming: read ${ids.size} of ${total}. Not publishing a partial list.`);
  return { ids: [...ids], total };
}

/** Name, type and release for many games at once: what "All upcoming" and search need of all 62,000. */
async function releaseInfo(appids) {
  const out = {};
  const batches = [];
  for (let i = 0; i < appids.length; i += 100) batches.push(appids.slice(i, i + 100));
  let done = 0;
  await pool(batches, 3, async (batch) => {
    const input = { ids: batch.map((appid) => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: { include_release: true } };
    const data = await get(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    for (const item of data?.response?.store_items || []) if (item.success === 1) out[item.appid] = item;
    if (++done % 100 === 0) console.log(`      release dates ${done * 100}/${appids.length}`);
    await sleep(300);
  });
  return out;
}

async function mostPlayed() {
  const data = await get('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/');
  const ranks = data?.response?.ranks || [];
  if (!ranks.length) throw new Error('mostplayed: empty');
  return ranks.map((r) => ({ appid: r.appid, peak: r.peak_in_game, lastWeekRank: r.last_week_rank }));
}

// ── 2. details ───────────────────────────────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The release as Steam phrases it, and an ISO date where Steam gives an exact one. */
function releaseOf(item, shownText) {
  const r = item.release || {};
  const ts = r.steam_release_date ? new Date(r.steam_release_date * 1000) : null;
  const iso = ts ? ts.toISOString().slice(0, 10) : null;
  let text = shownText || null;
  if (!text) {
    switch (r.coming_soon_display) {
      case 'text_tba': text = r.custom_release_date_message || 'To be announced'; break;
      case 'text_comingsoon': text = 'Coming soon'; break;
      case 'date_year': text = ts ? String(ts.getUTCFullYear()) : null; break;
      case 'date_quarter': text = ts ? `Q${Math.floor(ts.getUTCMonth() / 3) + 1} ${ts.getUTCFullYear()}` : null; break;
      case 'date_month': text = ts ? `${MONTHS[ts.getUTCMonth()]} ${ts.getUTCFullYear()}` : null; break;
      default: text = ts ? ts.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : null;
    }
  }
  const exact = !item.is_coming_soon || r.coming_soon_display === 'date_full';
  return { releaseText: text, releaseDate: exact ? iso : null, comingSoon: !!item.is_coming_soon, earlyAccess: !!item.is_early_access };
}

async function details(appids) {
  const out = {};
  const batches = [];
  for (let i = 0; i < appids.length; i += 100) batches.push(appids.slice(i, i + 100));
  let done = 0;
  await pool(batches, 2, async (batch) => {
    const input = {
      ids: batch.map((appid) => ({ appid })),
      context: { language: 'english', country_code: 'US' },
      data_request: {
        include_basic_info: true, include_tag_count: 20, include_release: true, include_reviews: true,
        include_platforms: true, include_assets: true, include_trailers: true, include_screenshots: true,
        include_supported_languages: true, include_related_items: true, include_links: true, include_ratings: true,
      },
    };
    const data = await get(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    for (const item of data?.response?.store_items || []) if (item.success === 1) out[item.appid] = item;
    if (++done % 40 === 0) console.log(`      details ${done * 100}/${appids.length}`);
    await sleep(600);
  });
  return out;
}

async function tagNames() {
  const data = await get('https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english');
  return Object.fromEntries((data?.response?.tags || []).map((t) => [t.tagid, t.name]));
}

/**
 * Followers of each game's community hub, read one at a time.
 *
 * steamcommunity.com answers 429 to anyone who asks quickly, GitHub's runners included. Seen from a
 * runner on 2026-11-28: about 60 reads are allowed, then 429 for roughly ten minutes. So reads are
 * FOLLOWER_GAP_MS apart, in priority order; a 429 waits ten minutes; three in a row, or running
 * past FOLLOWER_BUDGET_MS, ends the reading for this run. Counts already read earlier the same day
 * are kept and not asked again, so the workflow's three daily runs add up (about 500 each).
 *
 * Returns appid -> count; a game whose hub does not exist yet maps to null. Games not reached are
 * absent, and the caller carries their last known count forward, marked with its date.
 */
const FOLLOWER_GAP_MS = 3000;
const FOLLOWER_BUDGET_MS = 100 * 60 * 1000;
const BACKOFF_MS = [10, 10, 10].map((m) => m * 60 * 1000);

async function readFollowers(appids) {
  const out = {};
  // For a test run from a PC, where steamcommunity.com may already be refusing: carry every count.
  if (process.env.STEAM_SKIP_FOLLOWERS) { console.log('      followers: skipped (STEAM_SKIP_FOLLOWERS)'); return out; }
  const started = Date.now();
  let blockedInARow = 0;
  for (let i = 0; i < appids.length; i++) {
    const appid = appids[i];
    if (Date.now() - started > FOLLOWER_BUDGET_MS) { console.log('      followers: time budget used up'); break; }
    let res;
    try {
      res = await fetch(`https://steamcommunity.com/games/${appid}/memberslistxml/?xml=1`, { headers: { 'User-Agent': UA } });
    } catch { await sleep(FOLLOWER_GAP_MS); continue; }
    if (res.status === 429) {
      await res.arrayBuffer().catch(() => {});
      if (blockedInARow >= BACKOFF_MS.length) { console.log(`      followers: Steam keeps answering 429; stopping after ${Object.keys(out).length}`); break; }
      console.log(`      followers: 429 after ${Object.keys(out).length}; waiting ${BACKOFF_MS[blockedInARow] / 60000} min`);
      await sleep(BACKOFF_MS[blockedInARow++]);
      i--;                                                     // ask for the same game again
      continue;
    }
    blockedInARow = 0;
    const text = res.ok ? await res.text() : '';
    const n = text.match(/<memberCount>(\d+)<\/memberCount>/)?.[1];
    out[appid] = n ? Number(n) : null;
    if (Object.keys(out).length % 200 === 0) console.log(`      followers ${Object.keys(out).length}/${appids.length}`);
    await sleep(FOLLOWER_GAP_MS);
  }
  return out;
}

async function playersNow(appid) {
  try {
    const data = await get(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appid}`, { tries: 2 });
    return data?.response?.result === 1 ? data.response.player_count : null;
  } catch { return null; }
}

/** Everything known about one game, split into what every row needs and what only the detail panel needs. */
function shape(item, tags, shownText) {
  const basic = item.basic_info || {};
  const publishers = (basic.publishers || []).map((p) => p.name);
  const developers = (basic.developers || []).map((d) => d.name);
  const tagIds = (item.tags || []).map((t) => t.tagid);
  const assets = item.assets || {};
  // Paths relative to Steam's image CDN; the page adds the host.
  const img = (file) => (file && assets.asset_url_format ? assets.asset_url_format.replace('${FILENAME}', file) : null);
  const price = item.best_purchase_option;
  const reviews = item.reviews?.summary_filtered;
  const langs = item.supported_languages || [];
  const related = item.related_items || {};
  const plat = item.platforms || {};
  const { division, aaaBy } = divisionOf(publishers, tagIds);
  const allTags = tagIds.slice(0, 20).map((id) => tags[id]).filter(Boolean);
  const row = {
    appid: item.appid,
    name: item.name,
    developers: developers.slice(0, 3),
    publishers: publishers.slice(0, 3),
    division,
    ...releaseOf(item, shownText),
    free: !!item.is_free,
    // The full price, not today's sale price: it is what the revenue estimate multiplies by.
    priceCents: price ? Number(price.original_price_in_cents ?? price.final_price_in_cents) || null : null,
    price: price?.formatted_final_price || (item.is_free ? 'Free' : null),
    discountPct: price?.discount_pct || null,
    tags: allTags.slice(0, 6),
    reviewCount: reviews?.review_count || null,
    reviewPct: reviews?.review_count ? reviews.percent_positive : null,
    demo: !!(related.demo_appid?.length || related.demos?.length),
    playtest: !!related.playtests?.length,
    capsule: img(assets.small_capsule),
  };
  const detail = {
    aaaBy,
    allDevelopers: developers, allPublishers: publishers,
    allTags,
    fullPrice: price?.formatted_original_price || null,
    reviewLabel: reviews?.review_count ? reviews.review_score_label : null,
    platforms: ['windows', 'mac', 'linux'].filter((p) => plat[p]),
    deck: ({ 1: 'Unsupported', 2: 'Playable', 3: 'Verified' })[plat.steam_deck_compat_category] || null,
    vr: !!(plat.vr_support && Object.keys(plat.vr_support).length),
    languages: langs.filter((l) => l.supported).length,
    fullAudio: langs.filter((l) => l.full_audio).length,
    description: (basic.short_description || '').trim().slice(0, 400),
    header: img(assets.header),
    screenshots: ((item.screenshots?.all_ages_screenshots) || []).slice(0, 4).map((s) => s.filename.replace(/\?t=\d+$/, '')),
    trailer: item.trailers?.highlights?.[0]?.trailer_name || null,
    links: (item.links || []).map((l) => l.url).slice(0, 6),
    ageRating: item.game_rating?.required_age || null,
  };
  return { row, detail };
}

// ── main ─────────────────────────────────────────────────────────────────────

const t0 = Date.now();
await mkdir(SNAPS, { recursive: true });
await mkdir(join(OUT, 'details'), { recursive: true });

console.log('[1/4] lists');
const wishlist = await searchList('popularwishlist', DEPTHS.wishlist);
const upcoming = await searchList('popularcomingsoon', DEPTHS.upcoming);
const topsellers = await searchList('topsellers', DEPTHS.topsellers);
const played = await mostPlayed();

const every = await everyUpcoming();

console.log(`[1b/4] release dates for all ${every.ids.length} upcoming games`);
const light = await releaseInfo(every.ids);
// Upcoming games on no popularity list that release within RELEVANT_DAYS.
const onPopular = new Set([...wishlist.ids, ...upcoming.ids]);
const nearRelease = every.ids.filter((id) => {
  const it = light[id];
  if (!it || it.type !== 0 || onPopular.has(id)) return false;
  const ts = it.release?.steam_release_date;
  if (!ts || ['text_tba', 'text_comingsoon'].includes(it.release?.coming_soon_display)) return false;
  const days = daysBetween(today, new Date(ts * 1000).toISOString().slice(0, 10));
  return days >= 0 && days <= RELEVANT_DAYS;
});
console.log(`      ${nearRelease.length} more upcoming games on no popularity list release within ${RELEVANT_DAYS} days`);

const shownText = { ...topsellers.releaseText, ...upcoming.releaseText, ...wishlist.releaseText };
const all = [...new Set([...wishlist.ids, ...upcoming.ids, ...nearRelease, ...topsellers.ids, ...played.map((p) => p.appid)])];

console.log(`[2/4] details for ${all.length} games`);
const tags = await tagNames();
const items = await details(all);
const games = {}; const detailOf = {};
let notGames = 0; let noDetails = 0;
for (const appid of all) {
  const item = items[appid];
  if (!item) { noDetails++; continue; }
  if (item.type !== 0) { notGames++; continue; }            // 0 is a game; hardware, DLC and tools are dropped
  const { row, detail } = shape(item, tags, shownText[appid]);
  games[appid] = row; detailOf[appid] = detail;
}
console.log(`      ${Object.keys(games).length} games; ${notGames} not games; ${noDetails} with no details from Steam`);

const keep = (ids) => ids.filter((id) => games[id]);
const lists = {
  wishlist: keep(wishlist.ids),
  // Every upcoming game worth a row: the two popularity lists, then the ones releasing soon.
  comingsoon: keep([...new Set([...wishlist.ids, ...upcoming.ids, ...nearRelease])]).filter((id) => games[id].comingSoon),
  upcoming: keep(upcoming.ids),
  topsellers: keep(topsellers.ids),
  mostplayed: keep(played.map((p) => p.appid)),
};
lists.newreleases = [...new Set([...lists.topsellers, ...lists.mostplayed])]
  .filter((id) => { const g = games[id]; return g.releaseDate && !g.comingSoon && daysBetween(g.releaseDate, today) <= NEW_DAYS; });
for (const p of played) if (games[p.appid]) { games[p.appid].peakPlayers = p.peak; games[p.appid].lastWeekRank = p.lastWeekRank || null; }
const wishRank = Object.fromEntries(lists.wishlist.map((id, i) => [id, i + 1]));

console.log('[3/4] followers and players');
const released = [...new Set([...lists.topsellers, ...lists.mostplayed])];
// FOLLOWER_PRIORITY: the order follower counts are read in, since not all fit in a day.
//   1. the 1,000 most wishlisted
//   2. every upcoming game with a date in the next 30 days, most wishlisted first
//   3. Popular Upcoming's first 500
//   4. new releases
//   5. the rest of Top Wishlisted
const soon = lists.comingsoon
  .filter((id) => { const d = games[id].releaseDate; return d && daysBetween(today, d) >= 0 && daysBetween(today, d) <= 30; })
  .sort((a, b) => (wishRank[a] ?? 1e9) - (wishRank[b] ?? 1e9));
const followerIds = [...new Set([
  ...lists.wishlist.slice(0, 1000), ...soon, ...lists.upcoming.slice(0, 500), ...lists.newreleases, ...lists.wishlist.slice(1000),
])];
const snapFiles = (await readdir(SNAPS).catch(() => [])).filter((f) => f.endsWith('.json') && f.slice(0, 10) < today).sort();
const prev = snapFiles.length ? await readJson(join(SNAPS, snapFiles[snapFiles.length - 1]), null) : null;
// Counts already read today by an earlier run are kept, so only the rest are asked for.
const sameDay = await readJson(join(SNAPS, `${today}.json`), null);
const readEarlierToday = {};
for (const [appid, n] of Object.entries(sameDay?.followers || {})) {
  if (!sameDay.followersOn?.[appid]) readEarlierToday[appid] = n;
}
const toRead = followerIds.filter((appid) => !(appid in readEarlierToday));
console.log(`      followers already read today: ${Object.keys(readEarlierToday).length}; to read now: ${toRead.length}`);
const read = { ...readEarlierToday, ...(await readFollowers(toRead)) };
let fRead = 0; let fCarried = 0;
for (const appid of followerIds) {
  if (appid in read) {
    games[appid].followers = read[appid];
    games[appid].followersOn = today;
    if (read[appid] != null) fRead++;
  } else if (prev?.followers?.[appid] != null) {
    // Not reached today: keep the last count, with the day it was read, so the page can say so.
    games[appid].followers = prev.followers[appid];
    games[appid].followersOn = prev.followersOn?.[appid] || prev.date;
    fCarried++;
  }
}
await pool(released, 6, async (appid) => { games[appid].playersNow = await playersNow(appid); });
console.log(`      followers read today for ${fRead} of ${followerIds.length}, carried from an earlier day for ${fCarried}; players for ${released.length}`);

console.log('[4/4] snapshot and page data');
// The snapshot closest to seven days ago, for week-on-week growth.
const weekFile = snapFiles.filter((f) => daysBetween(f.slice(0, 10), today) >= 7).pop();
const week = weekFile ? await readJson(join(SNAPS, weekFile), null) : null;
for (const g of Object.values(games)) {
  // Growth only between two counts actually read on their own days, never from a carried one.
  const fresh = (snap) => snap?.followers?.[g.appid] != null && (snap.followersOn?.[g.appid] || snap.date) === snap.date;
  if (g.followers != null && g.followersOn === today && fresh(prev)) g.followersD1 = g.followers - prev.followers[g.appid];
  if (g.followers != null && g.followersOn === today && fresh(week)) g.followersD7 = g.followers - week.followers[g.appid];
  if (g.reviewCount && prev?.reviews?.[g.appid] != null) g.reviewsD1 = g.reviewCount - prev.reviews[g.appid];
}

// Ranks for movement. Coming Soon is ordered by date, not popularity, so it has none.
const ranked = ['wishlist', 'upcoming', 'topsellers', 'mostplayed', 'newreleases'];
const ranks = Object.fromEntries(ranked.map((name) => [name, Object.fromEntries(lists[name].map((id, i) => [id, i + 1]))]));
await writeJson(join(SNAPS, `${today}.json`), {
  date: today,
  ranks,
  followers: Object.fromEntries(Object.values(games).filter((g) => g.followers != null).map((g) => [g.appid, g.followers])),
  // Only for counts carried from an earlier day: the day they were really read.
  followersOn: Object.fromEntries(Object.values(games).filter((g) => g.followers != null && g.followersOn && g.followersOn !== today).map((g) => [g.appid, g.followersOn])),
  players: Object.fromEntries(Object.values(games).filter((g) => g.playersNow != null).map((g) => [g.appid, g.playersNow])),
  reviews: Object.fromEntries(Object.values(games).filter((g) => g.reviewCount).map((g) => [g.appid, g.reviewCount])),
});

// One file per list: its rows in order, each with its rank, yesterday's rank and wishlist rank.
const before = prev?.ranks || {};
for (const [name, ids] of Object.entries(lists)) {
  const rows = ids.map((id, i) => compactObj({
    ...games[id],
    rank: i + 1,
    prevRank: ranked.includes(name) ? before[name]?.[id] ?? null : null,
    wishlistRank: wishRank[id] ?? null,
  }));
  await writeJson(join(OUT, `list-${name}.json`), rows);
}
// The long fields, sharded so opening one game loads about 1/50th of them.
const shards = Array.from({ length: DETAIL_SHARDS }, () => ({}));
// Steam appids almost all end in 0, so the last digit is dropped before taking the remainder;
// plain appid % 50 put every game in 5 of the 50 files.
for (const [id, d] of Object.entries(detailOf)) shards[Math.floor(Number(id) / 10) % DETAIL_SHARDS][id] = compactObj(d);
await Promise.all(shards.map((s, i) => writeJson(join(OUT, 'details', `${i}.json`), s)));
// Search across every list: appid -> [name, wishlist, upcoming, topsellers, mostplayed, newreleases rank, on Coming Soon].
const pos = (name) => Object.fromEntries(lists[name].map((id, i) => [id, i + 1]));
const P = Object.fromEntries(ranked.map((n) => [n, pos(n)]));
const inSoon = new Set(lists.comingsoon);
const searchIndex = Object.fromEntries(Object.keys(games).map((id) => [id, [
  games[id].name, P.wishlist[id] || 0, P.upcoming[id] || 0, P.topsellers[id] || 0, P.mostplayed[id] || 0, P.newreleases[id] || 0, inSoon.has(Number(id)) ? 1 : 0,
]]));
// Every other upcoming game on Steam, so search finds any of the 62,000: name, no list positions,
// and its release text in the last slot instead of the "on All upcoming" flag.
for (const id of every.ids) {
  const it = light[id];
  if (searchIndex[id] || !it || it.type !== 0 || !it.name) continue;
  searchIndex[id] = [it.name, 0, 0, 0, 0, 0, releaseOf(it, null).releaseText || ''];
}
await writeJson(join(OUT, 'index.json'), searchIndex);

const coverage = Object.fromEntries([['wishlist', wishlist], ['upcoming', upcoming], ['topsellers', topsellers]]
  .map(([n, l]) => [n, { read: l.ids.length, steamTotal: l.total, asked: l.expected }]));
coverage.every = { read: every.ids.length, steamTotal: every.total, asked: every.total };
const run = {
  games: Object.keys(games).length,
  lists: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])),
  coverage,
  followers_read: fRead,
  followers_carried: fCarried,
  followers_asked: followerIds.length,
  seconds: Math.round((Date.now() - t0) / 1000),
};
await writeJson(join(OUT, 'meta.json'), {
  date: today,
  generatedAt: new Date().toISOString(),
  previous: prev?.date || null,
  weekAgo: week?.date || null,
  run,
  rules: { aaaPublishers: AAA_PUBLISHERS.map(([name]) => name), indieTag: INDIE_TAG },
});
await rm(join(OUT, 'latest.json'), { force: true });          // the single-file format used until 2026-11-30

const top = (name) => lists[name].slice(0, 3).map((id) => games[id].name).join(', ');
console.log(`      wishlist ${lists.wishlist.length}, all upcoming ${lists.comingsoon.length}, popular upcoming ${lists.upcoming.length}, top sellers ${lists.topsellers.length}, new ${lists.newreleases.length}; search index ${Object.keys(searchIndex).length}`);
console.log(`      wishlist top: ${top('wishlist')}`);
console.log(`done in ${run.seconds}s`);
