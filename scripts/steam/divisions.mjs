/**
 * How a Steam game is put in a division. Steam itself has no AAA / AA / Indie label, so the rule is
 * stated here and shown on the page, and anyone can check a game against it:
 *
 *   AAA    published (or co-published) by one of the publishers below
 *   Indie  not AAA, and players tag it "Indie" on Steam
 *   AA     everything else: a studio or publisher outside the list, not tagged Indie
 *
 * The list is the large public publishers and the platform holders, by the names they use on
 * Steam. A pattern matches a whole word or phrase anywhere in the publisher name, so subsidiaries
 * and labels that carry the parent's name ("2K", "Bethesda Softworks", "PlayStation Publishing
 * LLC") are caught. Add a publisher here when one is missing; the next daily run applies it.
 */
export const AAA_PUBLISHERS = [
  ['Electronic Arts', /\belectronic arts\b|^ea\b|\bea (sports|games|originals)\b/i],
  ['Activision / Blizzard', /\bactivision\b|\bblizzard entertainment\b/i],
  ['Ubisoft', /\bubisoft\b/i],
  ['Take-Two (2K, Rockstar)', /\btake-two\b|^2k\b|\b2k games\b|\brockstar games\b/i],
  ['Sony / PlayStation', /\bplaystation\b|\bsony interactive\b/i],
  ['Microsoft / Xbox / Bethesda', /\bxbox game studios\b|\bmicrosoft studios\b|\bbethesda softworks\b|\bxbox\b/i],
  ['Square Enix', /\bsquare enix\b/i],
  ['Bandai Namco', /\bbandai namco\b/i],
  ['Capcom', /\bcapcom\b/i],
  ['Sega / Atlus', /\bsega\b|\batlus\b/i],
  ['Warner Bros.', /\bwarner bros\b|\bwb games\b/i],
  ['Konami', /\bkonami\b/i],
  ['Koei Tecmo', /\bkoei tecmo\b/i],
  ['NetEase', /\bnetease\b/i],
  ['Tencent / Level Infinite', /\btencent\b|\blevel infinite\b/i],
  ['Krafton', /\bkrafton\b/i],
  ['Nexon', /\bnexon\b/i],
  ['NCSOFT', /\bncsoft\b|\bnc america\b|^nc$/i],
  ['Epic Games', /\bepic games\b/i],
  ['Riot Games', /\briot games\b/i],
  ['Valve', /^valve\b/i],
  ['CD PROJEKT', /\bcd projekt\b/i],
  ['HoYoverse / miHoYo', /\bhoyoverse\b|\bmihoyo\b|\bcognosphere\b/i],
  ['Pearl Abyss', /\bpearl abyss\b/i],
  ['Smilegate', /\bsmilegate\b/i],
  ['Embracer (THQ Nordic, Plaion)', /\bthq nordic\b|\bplaion\b|\bdeep silver\b/i],
];

/** Steam's tag id for "Indie". */
export const INDIE_TAG = 492;

/** 'AAA' | 'AA' | 'Indie', and which publisher made it AAA. */
export function divisionOf(publishers, tagIds) {
  for (const name of publishers) {
    const hit = AAA_PUBLISHERS.find(([, pattern]) => pattern.test(name));
    if (hit) return { division: 'AAA', aaaBy: hit[0] };
  }
  if (tagIds.includes(INDIE_TAG)) return { division: 'Indie', aaaBy: null };
  return { division: 'AA', aaaBy: null };
}
