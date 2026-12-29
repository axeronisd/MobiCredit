// A screen that comes when it is opened, so that the first one stays fast.
import { lazy, Suspense, type ReactNode } from 'react';
import { Ask } from './parts';

// No connection, or a new version of the site has replaced the file
const Broken = () => <Ask q={{ title: 'Не загрузилось', text: 'Проверьте соединение и обновите страницу.', yes: 'Обновить', done: () => location.reload() }} />;

export function later<P extends object>(load: () => Promise<(p: P) => ReactNode>) {
  const Screen = lazy(() => load().then((c) => ({ default: c as any }), (e) => { console.error('Screen not loaded', e); return { default: Broken as any }; }));
  return (p: P) => <Suspense fallback={null}><Screen {...p} /></Suspense>;
}
