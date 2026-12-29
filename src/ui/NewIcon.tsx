// After the move: a new icon instead of the one that opens the old address.
import React, { useState } from 'react';
import { canPutIcon, putIcon } from '../icon';
import { SITE } from '../move';
import { Ic, Sheet, SheetHead, useLate } from './parts';
import './welcome.css';

export function NewIcon({ login, onDone, onClose }: { login: string; onDone: () => void; onClose: () => void }) {
  const late = useLate(), [byItself, setByItself] = useState(canPutIcon), iPhone = /iPhone|iPad|Macintosh/.test(navigator.userAgent); // an iPad calls itself a Mac
  const put = async () => {
    const stands = await putIcon().catch((e) => { console.error('Icon not put', e); return false; });
    if (stands) onDone(); else setByItself(false);
  };
  const steps = iPhone
    ? [<>Откройте в Safari <b>{SITE}</b></>, <>Нажмите «Поделиться», на новых iPhone сначала три точки внизу</>, <>«На экран Домой», затем «Добавить»</>, <>Откройте новую иконку и войдите, логин <b>{login}</b></>, <>Старую иконку удалите</>]
    : [<>Нажмите три точки <Ic n="dots" s={20} /> вверху справа</>, <>«Добавить на главный экран»</>, <>Старую иконку удалите</>];
  return (
    <Sheet label="Поставьте новую иконку" className="form" onClose={late(onClose)}>
      <SheetHead title="Поставьте новую иконку" sub="Старая ведёт на прежний адрес" onClose={late(onClose)} />
      {byItself ? <p>Телефон поставит её сам. Старую потом удалите.</p> : <ol className="stp">{steps.map((x, i) => <li key={i}><i>{i + 1}</i><span>{x}</span></li>)}</ol>}
      {iPhone && <p className="mut sm">Забыли пароль? Старую пока не удаляйте: она тоже откроет сервис.</p>}
      {byItself
        ? <button type="button" className="btn xl" id="btn_icon_put" onClick={late(put)}>Поставить иконку</button>
        : <button type="button" className="btn xl" id="btn_icon_stands" onClick={late(onDone)}>Новая иконка стоит</button>}
      <button type="button" className="lnk mid" id="btn_icon_later" onClick={late(onClose)}>Позже</button>
    </Sheet>
  );
}
