// A page may stay open for weeks. Now and then it asks whether the site has a newer one, and then offers to reload.
import { useEffect, useState } from 'react';

const HOUR = 3_600_000, OFTEN = 600_000;
export function useFreshPage() {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const mine = document.querySelector('script[src^="/assets/index-"]')?.getAttribute('src');
    if (!mine) return; // the demo and the page of a developer
    let asked = Date.now();
    const look = async () => {
      if (document.hidden || Date.now() - asked < OFTEN) return;
      asked = Date.now();
      const page = await fetch('/', { cache: 'no-store' }).then((r) => r.text()).catch(() => ''); // no connection: next time
      const now = page.match(/\/assets\/index-[\w-]+\.js/)?.[0];
      if (now) setFresh(now !== mine);
    };
    const t = setInterval(look, HOUR);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, []);
  return fresh;
}
