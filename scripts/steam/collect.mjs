#!/usr/bin/env node
/**
 * Steam Trends collector.
 *
 *   node scripts/steam/collect.mjs
 *
 * WHAT IT ANSWERS
 * "What is hot on Steam now, and what is about to be?" It reads Steam's own ranked lists every day,
 * 500 deep, and the details of every game on them:
 *
 *   wishlist     Top Wishlisted: upcoming games, by Steam's wishlist rank
 *   upcoming     Popular Upcoming
 *   topsellers   Top Sellers, United States
 *   mostplayed   Most Played (Steam's weekly chart, 100 deep)
 *   newreleases  games on Top Sellers or Most Played that came out in the last 90 days
 *
 * SOURCES (all public; no key, no account)
 *   store.steampowered.com/search/results   the lists, in Steam's order (the store page's own feed)
 *   IStoreBrowseService/GetItems            details: developer, publisher, tags, release, price,
 *                                           reviews, platforms, demo, languages, images (Web API)
 *   ISteamChartsService/GetMostPlayedGames  the Most Played chart (Web API)
 *   ISteamUserStats/GetNumberOfCurrentPlayers  players right now, released games (Web API)
 *   steamcommunity.com/games/<id>/memberslistxml  followers of the game's community hub
 *
 * Steam publishes no wishlist or sales numbers. Followers are public and are the best daily signal
 * for an unreleased game: tomorrow's run compares them, so "followers gained" becomes measured.
 * Wishlist and sales figures on the page are estimates from followers and review counts, and are
 * labelled so.
 *
 * FILES
 *   public/data/steam/latest.json        what the page loads (fetched by the browser)
 *   data/steam/snapshots/YYYY-MM-DD.json ranks, followers, players and review counts for the day
 *
 * Nothing is written unless every list came back, so a failed run never replaces good data.
 */

import { mkdir, readFile, writeFile, readdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { divisionOf, AAA_PUBLISHERS, INDIE_TAG } from './divisions.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const SNAPS = join(ROOT, 'data', 'steam', 'snapshots');
const OUT = join(ROOT, 'public', 'data', 'steam', 'latest.json');

const DEPTH = 500;
const NEW_DAYS = 90;
const UA = 'AppSpy/1.0 (+https://appspy.factorialstudio.com)';
/** Image paths are stored without this prefix to keep the page data small; the page adds it back. */
const IMG = '';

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

/** GET with retries. Steam answers 429 when asked too fast; back off and try again. */
async function get(url, { json = true, tries = 4 } = {}) {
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
 * One of the store's search lists, in Steam's order. Each page is 100 rows; bundles and packages
 * are skipped, and so is anything that is not a game (category1=998 asks for games only).
 * Also keeps the release text exactly as the store shows it ("Q2 2027", "To be announced").
 */
async function searchList(filter) {
  const ids = []; const releaseText = {};
  for (let start = 0; start < DEPTH; start += 100) {
    const url = `https://store.steampowered.com/search/results/?query&start=${start}&count=100&filter=${filter}&category1=998&infinite=1&cc=us&l=english`;
    const data = await get(url);
    const rows = String(data.results_html || '').split('<a href=').slice(1);
    for (const row of rows) {
      if (/data-ds-packageid|data-ds-bundleid/.test(row)) continue;
      const id = row.match(/data-ds-appid="(\d+)"/)?.[1];
      if (!id || ids.includes(Number(id))) continue;
      ids.push(Number(id));
      const rel = row.match(/class="search_released[^"]*">\s*([^<]*?)\s*</)?.[1];
      if (rel) releaseText[id] = rel;
    }
    if (rows.length < 100) break;
    await sleep(1200);
  }
  if (ids.length < 50) throw new Error(`${filter}: only ${ids.length} games came back`);
  return { ids, releaseText };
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
  for (const batch of batches) {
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
    await sleep(800);
  }
  return out;
}

async function tagNames() {
  const data = await get('https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english');
  return Object.fromEntries((data?.response?.tags || []).map((t) => [t.tagid, t.name]));
}

/**
 * Followers of each game's community hub, read one at a time.
 *
 * steamcommunity.com answers 429 to anyone who asks quickly, GitHub's runners included (2026-11-28:
 * four parallel requests from the PC got 377 answers out of 1,050 in 88 minutes and then the address
 * was blocked; one request every 1.5 s from a runner got 68 before three 429s in a row). So:
 *   - reads are FOLLOWER_GAP_MS apart, in priority order (the wishlist list first);
 *   - a 429 waits ten minutes (BACKOFF_MS), and the run gives up on followers only after three
 *     waits in a row fail, or past FOLLOWER_BUDGET_MS;
 *   - counts already read earlier the same day are kept and not asked again (see the caller), so
 *     the workflow's three daily runs add up.
 *
 * Returns appid -> count; a game whose hub does not exist yet maps to null. Games not reached are
 * absent, and the caller carries their last known count forward, marked with its date.
 */
const FOLLOWER_GAP_MS = 3000;
const FOLLOWER_BUDGET_MS = 100 * 60 * 1000;
// Seen from a runner on 2026-11-28: about 60 reads are allowed, then 429 for roughly ten minutes,
// then about 60 more. Waits of 2 and 5 minutes only ever got another 429, so each wait is ten.
const BACKOFF_MS = [10, 10, 10].map((m) => m * 60 * 1000);

async function readFollowers(appids) {
  const out = {};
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

function shape(item, tags, shownText) {
  const basic = item.basic_info || {};
  const publishers = (basic.publishers || []).map((p) => p.name);
  const developers = (basic.developers || []).map((d) => d.name);
  const tagIds = (item.tags || []).map((t) => t.tagid);
  const assets = item.assets || {};
  const img = (file) => (file && assets.asset_url_format ? IMG + assets.asset_url_format.replace('${FILENAME}', file) : null);
  const price = item.best_purchase_option;
  const reviews = item.reviews?.summary_filtered;
  const langs = item.supported_languages || [];
  const related = item.related_items || {};
  const plat = item.platforms || {};
  return {
    appid: item.appid,
    name: item.name,
    developers, publishers,
    ...divisionOf(publishers, tagIds),
    ...releaseOf(item, shownText),
    free: !!item.is_free,
    // The full price, not today's sale price: it is what the revenue estimate multiplies by.
    priceCents: price ? Number(price.original_price_in_cents ?? price.final_price_in_cents) || null : null,
    price: price?.formatted_final_price || (item.is_free ? 'Free' : null),
    fullPrice: price?.formatted_original_price || null,
    discountPct: price?.discount_pct || 0,
    tags: tagIds.slice(0, 20).map((id) => tags[id]).filter(Boolean),
    reviewCount: reviews?.review_count || 0,
    reviewPct: reviews?.review_count ? reviews.percent_positive : null,
    reviewLabel: reviews?.review_count ? reviews.review_score_label : null,
    platforms: ['windows', 'mac', 'linux'].filter((p) => plat[p]),
    deck: ({ 1: 'Unsupported', 2: 'Playable', 3: 'Verified' })[plat.steam_deck_compat_category] || null,
    vr: !!(plat.vr_support && Object.keys(plat.vr_support).length),
    languages: langs.filter((l) => l.supported).length,
    fullAudio: langs.filter((l) => l.full_audio).length,
    demo: !!(related.demo_appid?.length || related.demos?.length),
    playtest: !!related.playtests?.length,
    description: (basic.short_description || '').trim().slice(0, 320),
    header: img(assets.header),
    capsule: img(assets.small_capsule),
    screenshots: ((item.screenshots?.all_ages_screenshots) || []).slice(0, 4).map((s) => s.filename.replace(/\?t=\d+$/, '')),
    trailer: item.trailers?.highlights?.[0]?.trailer_name || null,
    links: (item.links || []).map((l) => l.url).slice(0, 6),
    ageRating: item.game_rating?.required_age || null,
  };
}

// ── main ─────────────────────────────────────────────────────────────────────

const t0 = Date.now();
await mkdir(SNAPS, { recursive: true });
await mkdir(join(ROOT, 'public', 'data', 'steam'), { recursive: true });

console.log('[1/4] lists');
const wishlist = await searchList('popularwishlist');
const upcoming = await searchList('popularcomingsoon');
const topsellers = await searchList('topsellers');
const played = await mostPlayed();
console.log(`      wishlist ${wishlist.ids.length}, upcoming ${upcoming.ids.length}, topsellers ${topsellers.ids.length}, mostplayed ${played.length}`);

const shownText = { ...topsellers.releaseText, ...upcoming.releaseText, ...wishlist.releaseText };
const all = [...new Set([...wishlist.ids, ...upcoming.ids, ...topsellers.ids, ...played.map((p) => p.appid)])];

console.log(`[2/4] details for ${all.length} games`);
const tags = await tagNames();
const items = await details(all);
const games = {};
for (const appid of all) {
  const item = items[appid];
  if (!item || item.type !== 0) continue;                    // 0 is a game; hardware, DLC and tools are dropped
  games[appid] = shape(item, tags, shownText[appid]);
}

const keep = (ids) => ids.filter((id) => games[id]).slice(0, DEPTH);
const lists = {
  wishlist: keep(wishlist.ids),
  upcoming: keep(upcoming.ids),
  topsellers: keep(topsellers.ids),
  mostplayed: keep(played.map((p) => p.appid)),
};
lists.newreleases = [...new Set([...lists.topsellers, ...lists.mostplayed])]
  .filter((id) => { const g = games[id]; return g.releaseDate && !g.comingSoon && daysBetween(g.releaseDate, today) <= NEW_DAYS; })
  .slice(0, DEPTH);
for (const p of played) if (games[p.appid]) { games[p.appid].peakPlayers = p.peak; games[p.appid].lastWeekRank = p.lastWeekRank || null; }

console.log('[3/4] followers and players');
const released = [...new Set([...lists.topsellers, ...lists.mostplayed])];
// Priority: the wishlist list in rank order, then Popular Upcoming, then new releases.
const followerIds = [...new Set([...lists.wishlist, ...lists.upcoming, ...lists.newreleases])];
const prevForCarry = await (async () => {
  const files = (await readdir(SNAPS).catch(() => [])).filter((f) => f.endsWith('.json') && f.slice(0, 10) < today).sort();
  return files.length ? readJson(join(SNAPS, files[files.length - 1]), null) : null;
})();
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
  } else if (prevForCarry?.followers?.[appid] != null) {
    // Not reached today: keep the last count, with the day it was read, so the page can say so.
    games[appid].followers = prevForCarry.followers[appid];
    games[appid].followersOn = prevForCarry.followersOn?.[appid] || prevForCarry.date;
    fCarried++;
  }
}
await pool(released, 6, async (appid) => { games[appid].playersNow = await playersNow(appid); });
console.log(`      followers read today for ${fRead} of ${followerIds.length}, carried from an earlier day for ${fCarried}; players for ${released.length}`);

console.log('[4/4] snapshot and page data');
const snapFiles = (await readdir(SNAPS).catch(() => [])).filter((f) => f.endsWith('.json') && f.slice(0, 10) < today).sort();
const prev = snapFiles.length ? await readJson(join(SNAPS, snapFiles[snapFiles.length - 1]), null) : null;
// The snapshot closest to seven days ago, for week-on-week growth.
const weekFile = snapFiles.filter((f) => daysBetween(f.slice(0, 10), today) >= 7).pop();
const week = weekFile ? await readJson(join(SNAPS, weekFile), null) : null;

for (const g of Object.values(games)) {
  // Growth only between two counts actually read on their own days, never from a carried one.
  const fresh = (snap) => snap?.followers?.[g.appid] != null && (snap.followersOn?.[g.appid] || snap.date) === snap.date;
  if (g.followers != null && g.followersOn === today && fresh(prev)) g.followersD1 = g.followers - prev.followers[g.appid];
  if (g.followers != null && g.followersOn === today && fresh(week)) g.followersD7 = g.followers - week.followers[g.appid];
  if (prev?.reviews?.[g.appid] != null) g.reviewsD1 = g.reviewCount - prev.reviews[g.appid];
}

const ranks = Object.fromEntries(Object.entries(lists).map(([name, ids]) => [name, Object.fromEntries(ids.map((id, i) => [id, i + 1]))]));
const snapshot = {
  date: today,
  ranks,
  followers: Object.fromEntries(Object.values(games).filter((g) => g.followers != null).map((g) => [g.appid, g.followers])),
  // Only for counts carried from an earlier day: the day they were really read.
  followersOn: Object.fromEntries(Object.values(games).filter((g) => g.followers != null && g.followersOn && g.followersOn !== today).map((g) => [g.appid, g.followersOn])),
  players: Object.fromEntries(Object.values(games).filter((g) => g.playersNow != null).map((g) => [g.appid, g.playersNow])),
  reviews: Object.fromEntries(Object.values(games).map((g) => [g.appid, g.reviewCount])),
};
await writeJson(join(SNAPS, `${today}.json`), snapshot);

const run = {
  games: Object.keys(games).length,
  lists: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])),
  followers_read: fRead,
  followers_carried: fCarried,
  followers_asked: followerIds.length,
  seconds: Math.round((Date.now() - t0) / 1000),
};
await writeJson(OUT, {
  date: today,
  generatedAt: new Date().toISOString(),
  previous: prev?.date || null,
  weekAgo: week?.date || null,
  run,
  rules: { aaaPublishers: AAA_PUBLISHERS.map(([name]) => name), indieTag: INDIE_TAG },
  lists,
  before: prev?.ranks || null,
  games,
});

const top = (name) => lists[name].slice(0, 3).map((id) => games[id].name).join(', ');
console.log(`      wishlist top: ${top('wishlist')}`);
console.log(`      new releases: ${lists.newreleases.length}, top: ${top('newreleases')}`);
console.log(`done in ${run.seconds}s`);
