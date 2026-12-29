// The icon on the phone's screen. An old one opens the previous address, and that only sends on to this one.
import { cameOver } from './move';

// shortcut: only this device knows about its icon, keep it in the shop's record if it has to be the same everywhere
const KEY = 'mc-icon';
// Sent on from the previous address inside an icon's window: that icon is the old one
const standsHere = () => !cameOver && (matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
export const hasIcon = () => standsHere() || !!localStorage.getItem(KEY);
export const iconStands = () => localStorage.setItem(KEY, '1');

// Chrome on Android can put the icon by itself, but says so once and early
type Offer = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> };
let offer: Offer | undefined;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as Offer; });
export const canPutIcon = () => !!offer;
export async function putIcon() {
  const now = offer!;
  offer = undefined; // it works once
  await now.prompt();
  return (await now.userChoice).outcome === 'accepted';
}
