// A screen that comes when it is opened, so that the first one stays fast.
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Ask } from './parts';

// No connection, or a new version of the site has replaced the file
const Broken = () => <Ask q={{ title: 'Не загрузилось', text: 'Проверьте соединение и обновите страницу.', yes: 'Обновить', done: () => location.reload() }} />;

// Not lazy() with Suspense: React keeps its empty place for 0.3 s even when the file is already here
export function later<P extends object>(load: () => Promise<(p: P) => ReactNode>) {
  let Screen: ((p: P) => ReactNode) | undefined;
  return (p: P) => {
    const [, come] = useState(false);
    useLayoutEffect(() => {
      if (!Screen) load().then((c) => { Screen = c; }, (e) => { console.error('Screen not loaded', e); Screen = Broken; }).then(() => come(true));
    }, []);
    return Screen ? <Screen {...p} /> : null;
  };
}
