// The page for those who are here for the first time. It stands ready in index.html (land/build.ts), so it shows before this program has come;
// the script in the head of index.html decides who sees it: whoever is signed in or has been here before goes straight inside.
import { daysWord, NB, som } from './ui/words';
import type { Ways } from './ways';

const html = document.documentElement;
export const cameLand = html.classList.contains('land');
export function showLand(on: boolean) {
  html.classList.toggle('land', on);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', on ? '#0a46dc' : '#ffffff'); // the strip with the clock
}
// Its links are "/?in", "/?new", "/?help" and "/?about": they work before the program has come, and then without loading the page again
export const wantsLand = (search = location.search) => !/[?&](in|new|help)\b/.test(search);

// The words were written when the site was built, the server knows how it is today
export function fillLand(ways: Ways | null) {
  if (!ways) return; // no answer: the page stays as it was built
  html.classList.toggle('shut', !ways.open); // no new shops now
  html.classList.toggle('nofree', !ways.trialDays);
  const now: Record<string, string> = { days: daysWord(ways.trialDays), month: `${som(ways.price.month)}${NB}сом`, year: `${som(ways.price.year)}${NB}сом`, save: `${som(ways.price.month * 12 - ways.price.year)}${NB}сом` };
  for (const el of document.querySelectorAll<HTMLElement>('#land [data-now]')) el.textContent = now[el.dataset.now!];
}
