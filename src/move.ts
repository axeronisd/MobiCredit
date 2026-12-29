// The sign-in brought from the old address (old/main.ts): a code for one minute after the # sign, which browsers send to nobody.
import address from '../site.json' with { type: 'json' };

export const SITE = new URL(address.site).host;
// Firebase opens the same site under a second name of its own; a sign-in there would be a separate one
if (location.host === SITE.replace('.web.app', '.firebaseapp.com')) location.replace(address.site + location.pathname + location.search + location.hash);

const [, what, value] = /^#(move|login)=(.+)$/.exec(location.hash) ?? [];
if (what) history.replaceState(null, '', location.pathname + location.search);
// A link with somebody else's code would put a shop into a stranger's account, so only the old address may bring one
const fromOld = !!document.referrer && new URL(document.referrer).origin === address.old;
export const cameCode = what === 'move' && fromOld ? value : null;
export const cameLogin = what === 'login' && fromOld ? decodeURIComponent(value) : null;
// Came from the old address without a sign-in, or this browser does not say where from: some home screen icons do not
export const cameOver = fromOld || !!what;
export const goBack = () => location.assign(address.old);
