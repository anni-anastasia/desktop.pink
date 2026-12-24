import './desktop.css';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  api, ApiError, Button, confirmDialog, conflictDialog, Glyph, href, Loaded, messageOf, navigate, Notice, Panel, SaveBar, toast, useApi, useTexts, useUnsaved,
  type IconEntry,
} from '@admin';
import { AddIcon } from './AddIcon';
import { indexAt, lists, merge, place, position, sameOrder, STATES, step, type State } from './logic.mjs';

const texts = {
  en: {
    help: 'Drag the icons into the order you like, also from one group into another. Click an icon to see everything you can do with it. With the keyboard, the arrow keys move it.',
    shown: 'On the desktop', hidden: 'Active without an icon', off: 'Switched off',
    shownHelp: 'Visitors see these icons in this order, on the desktop and in the start menu.',
    hiddenHelp: 'They have no icon, but their address, links to them and their control in the taskbar work.',
    offHelp: 'They are not part of the website. Their content stays here.',
    toShown: 'Show', toHidden: 'Hide icon', toOff: 'Switch off', state: 'State', empty: 'Drag an icon here.',
    add: 'Add icon', settings: 'Settings and content', remove: 'Delete', back: 'Move back', forward: 'Move forward', module: 'Module', address: 'Address', problem: 'has a problem',
    moved: (name: string, n: number, all: number) => `${name}: position ${n} of ${all}`, now: (name: string, group: string) => `${name}: ${group}`,
    sure: (name: string) => `Delete “${name}”?`, sureText: 'The icon disappears from the website, and its folder with all settings and files goes to the trash. You can restore it on the page “History”.',
    removed: 'The icon is in the trash.', added: 'The icon was added.', missing: 'Names without a folder',
    missingText: (names: string) => `site.yaml names these icons, but they do not exist: ${names}. The website cannot be built like this.`, clean: 'Remove these names', none: 'There are no icons yet.',
    invalid: 'Not saved',
  },
  de: {
    help: 'Zieh die Icons in die Reihenfolge, die dir gefällt, auch von einer Gruppe in eine andere. Klick ein Icon an, um alle Möglichkeiten zu sehen. Mit der Tastatur verschiebst du es mit den Pfeiltasten.',
    shown: 'Auf dem Desktop', hidden: 'Aktiv ohne Icon', off: 'Ausgeschaltet',
    shownHelp: 'Besucher sehen diese Icons in dieser Reihenfolge, auf dem Desktop und im Startmenü.',
    hiddenHelp: 'Sie haben kein Icon, aber ihre Adresse, Links auf sie und ihre Bedienung in der Taskleiste funktionieren.',
    offHelp: 'Sie gehören nicht zur Website. Ihr Inhalt bleibt hier erhalten.',
    toShown: 'Zeigen', toHidden: 'Icon verstecken', toOff: 'Ausschalten', state: 'Zustand', empty: 'Zieh ein Icon hierher.',
    add: 'Icon hinzufügen', settings: 'Einstellungen und Inhalt', remove: 'Löschen', back: 'Nach vorn', forward: 'Nach hinten', module: 'Modul', address: 'Adresse', problem: 'hat ein Problem',
    moved: (name: string, n: number, all: number) => `${name}: Stelle ${n} von ${all}`, now: (name: string, group: string) => `${name}: ${group}`,
    sure: (name: string) => `„${name}“ löschen?`, sureText: 'Das Icon verschwindet von der Website, und sein Ordner mit allen Einstellungen und Dateien kommt in den Papierkorb. Auf der Seite „Verlauf“ kannst du es wiederherstellen.',
    removed: 'Das Icon ist im Papierkorb.', added: 'Das Icon wurde hinzugefügt.', missing: 'Namen ohne Ordner',
    missingText: (names: string) => `In site.yaml stehen Icons, die es nicht gibt: ${names}. So kann die Website nicht gebaut werden.`, clean: 'Diese Namen entfernen', none: 'Es gibt noch keine Icons.',
    invalid: 'Nicht gespeichert',
  },
};
const actions = { shown: 'toShown', hidden: 'toHidden', off: 'toOff' } as const;
const helps = { shown: 'shownHelp', hidden: 'hiddenHelp', off: 'offHelp' } as const;

interface Icons { icons: IconEntry[]; version: string; missing?: string[] }
interface Drag { id: string; x: number; y: number; scroll: number; dx: number; dy: number; moving: boolean; to: { state: State; index: number } | null }

const scroller = () => document.querySelector('main');

function Desktop({ rest }: { rest: string[] }) {
  return rest[0] === 'add' ? <Add /> : <Sort />;
}

function Add() {
  const t = useTexts(texts);
  const loaded = useApi<Icons>('/api/icons');
  // A new icon is only a start, so its own page comes next.
  return (
    <Loaded from={loaded}>
      {(data) => <AddIcon used={data.icons.map((i) => i.id)} cancel={() => navigate('desktop')} done={(id) => { toast(t.added, 'ok'); navigate('icons', id); }} />}
    </Loaded>
  );
}

function Sort() {
  const t = useTexts(texts);
  const loaded = useApi<Icons>('/api/icons');
  const [base, setBase] = useState<{ icons: IconEntry[]; version: string } | null>(null);
  const [items, setItems] = useState<IconEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [said, setSaid] = useState('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const focus = useRef<string | null>(null);
  const dragged = useRef(false);
  // After deleting something here, the new version belongs to this page.
  const adopt = useRef(false);
  const dirty = !!base && !sameOrder(base.icons, items);

  useEffect(() => {
    const { data } = loaded;
    if (!data) return;
    setBase({ icons: data.icons, version: dirty && !adopt.current && base ? base.version : data.version });
    setItems(dirty ? merge(items, data.icons) : data.icons);
    adopt.current = false;
  }, [loaded.data]);
  // Moving an element in the page takes its focus away.
  useEffect(() => {
    if (!focus.current) return;
    const target = box.current?.querySelector<HTMLElement>(focus.current);
    focus.current = null;
    target?.focus();
  });
  // The buttons are below the group, often outside of the screen.
  useEffect(() => { if (selected) box.current?.querySelector('.desktop-selected')?.scrollIntoView({ block: 'nearest' }); }, [selected]);

  const change = (next: IconEntry[], id: string, control: string) => {
    if (next === items) return;
    const icon = next.find((i) => i.id === id)!;
    const { index, count } = position(next, id);
    focus.current = `[data-icon="${id}"][data-control="${control}"]`;
    setSaid(icon.state === items.find((i) => i.id === id)?.state ? t.moved(icon.label, index + 1, count) : t.now(icon.label, t[icon.state]));
    setProblems([]);
    setItems(next);
  };

  const save = async () => {
    if (!base || saving) return;
    const put = async (order: IconEntry[], version: string) => {
      const answer = await api.put<{ version: string }>('/api/desktop', { ...lists(order), version });
      setBase({ icons: order, version: answer.version });
      setItems(order);
      setProblems([]);
      loaded.reload();
    };
    setSaving(true);
    try {
      try {
        await put(items, base.version);
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'conflict') throw e;
        const answer = await conflictDialog();
        if (!answer) return;
        const fresh = await api.get<Icons>('/api/icons');
        if (answer === 'overwrite') await put(merge(items, fresh.icons), fresh.version);
        else { setItems(fresh.icons); setBase(fresh); loaded.set(fresh); }
      }
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details?.problems)) setProblems(e.details.problems.map((p: { message: string }) => p.message));
      toast(messageOf(e), 'error');
    } finally {
      setSaving(false);
    }
  };
  useUnsaved(dirty, save);

  const remove = async (icon: IconEntry) => {
    if (!await confirmDialog({ title: t.sure(icon.label), text: t.sureText, confirm: t.remove, danger: true })) return;
    try {
      await api.delete(`/api/icons/${encodeURIComponent(icon.id)}`);
      toast(t.removed, 'ok');
      setSelected(null);
      adopt.current = true;
      loaded.reload();
    } catch (e) {
      toast(messageOf(e), 'error');
    }
  };

  /* ---------- Dragging: the icon follows the pointer, a line shows the target ---------- */

  const targetAt = (id: string, x: number, y: number) => {
    for (const zone of box.current!.querySelectorAll<HTMLElement>('[data-state]')) {
      const r = zone.getBoundingClientRect();
      if (y < r.top || y > r.bottom || x < r.left || x > r.right) continue;
      const boxes = [...zone.querySelectorAll<HTMLElement>('.desktop-tile')].filter((e) => e.dataset.icon !== id).map((e) => e.getBoundingClientRect());
      return { state: zone.dataset.state as State, index: indexAt(boxes, x, y) };
    }
    return null;
  };
  const handlers = (icon: IconEntry) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      dragged.current = false;
      // By touch only the picture drags, so that the page can still be scrolled.
      if (e.button !== 0 || saving || (e.pointerType === 'touch' && !(e.target as Element).closest('.glyph'))) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ id: icon.id, x: e.clientX, y: e.clientY, scroll: scroller()?.scrollTop ?? 0, dx: 0, dy: 0, moving: false, to: null });
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!drag) return;
      const main = scroller();
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moving && Math.hypot(dx, dy) < 6) return;
      dragged.current = true;
      if (main) {
        const { top, bottom } = main.getBoundingClientRect();
        if (e.clientY < top + 40) main.scrollBy(0, -14);
        else if (e.clientY > bottom - 60) main.scrollBy(0, 14);
      }
      setDrag({ ...drag, dx, dy: dy + (main?.scrollTop ?? 0) - drag.scroll, moving: true, to: targetAt(icon.id, e.clientX, e.clientY) });
    },
    onPointerUp: () => {
      if (drag?.moving && drag.to) { setSelected(icon.id); change(place(items, icon.id, drag.to.state, drag.to.index), icon.id, 'tile'); }
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
    onClick: () => {
      if (dragged.current) { dragged.current = false; return; }
      setSelected(selected === icon.id ? null : icon.id);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drag) { e.preventDefault(); setDrag(null); return; }
      const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      if (icon.state !== 'off') change(step(items, icon.id, by), icon.id, 'tile');
    },
  });

  const zone = (state: State) => {
    const list = items.filter((i) => i.state === state);
    const others = list.filter((i) => i.id !== drag?.id);
    const to = drag?.moving && drag.to?.state === state ? drag.to.index : -1;
    const mark = (id: string) => (to < 0 || state === 'off' ? '' : others[to]?.id === id ? 'before' : to === others.length && others.at(-1)?.id === id ? 'after' : '');
    const current = list.find((i) => i.id === selected);
    return (
      <Panel key={state} title={`${t[state]} (${list.length})`} help={t[helps[state]]}>
        <div className={`desktop-zone ${state} ${to >= 0 ? 'target' : ''}`} data-state={state}>
          {!list.length && <p className="muted">{t.empty}</p>}
          <ul>
            {list.map((i) => (
              <li key={i.id}>
                <button
                  type="button" data-icon={i.id} data-control="tile" aria-expanded={selected === i.id} aria-controls={selected === i.id ? 'desktop-selected' : undefined}
                  className={`desktop-tile ${mark(i.id)} ${drag?.moving && drag.id === i.id ? 'moving' : ''}`}
                  style={drag?.moving && drag.id === i.id ? { transform: `translate(${drag.dx}px,${drag.dy}px)` } : undefined}
                  {...handlers(i)}
                >
                  <Glyph icon={i.icon} />
                  <span className="desktop-label">{i.label}</span>
                  {i.problem && <span className="desktop-problem" title={i.problem}><span aria-hidden="true">!</span><span className="sr-only">{t.problem}</span></span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
        {current && details(current)}
      </Panel>
    );
  };

  const details = (icon: IconEntry) => {
    const { index, count } = position(items, icon.id);
    const move = (by: number, control: string) => change(step(items, icon.id, by), icon.id, control);
    return (
      <div className="desktop-selected" id="desktop-selected" role="group" aria-label={icon.label}>
        <p className="desktop-name"><strong>{icon.label}</strong> <span className="muted">{t.address}: /{icon.id} · {t.module}: {icon.use}</span></p>
        {icon.problem && <Notice kind="warning"><p className="desktop-lines">{icon.problem}</p></Notice>}
        <div className="buttons">
          <a className="btn primary" href={href('icons', icon.id)}>{t.settings}</a>
          {icon.state !== 'off' && count > 1 && (
            <>
              <Button data-icon={icon.id} data-control="back" aria-disabled={index === 0} aria-label={t.back} title={t.back} onClick={() => move(-1, 'back')}>←</Button>
              <Button data-icon={icon.id} data-control="forward" aria-disabled={index === count - 1} aria-label={t.forward} title={t.forward} onClick={() => move(1, 'forward')}>→</Button>
            </>
          )}
          {STATES.filter((s) => s !== icon.state).map((s) => (
            <Button key={s} onClick={() => change(place(items, icon.id, s), icon.id, 'tile')}>{t[actions[s]]}</Button>
          ))}
          <Button kind="danger" onClick={() => remove(icon)}>{t.remove} …</Button>
        </div>
      </div>
    );
  };

  return (
    <Loaded from={loaded}>
      {(data) => (
        <div ref={box}>
          <div className="desktop-top">
            <p className="muted">{items.length ? t.help : t.none}</p>
            <a className="btn primary" href={href('desktop', 'add')}>+ {t.add}</a>
          </div>
          {problems.length > 0 && <Notice kind="error" title={t.invalid}><ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></Notice>}
          {!!data.missing?.length && (
            <Notice kind="error" title={t.missing}><p>{t.missingText(data.missing.join(', '))}</p><Button busy={saving} onClick={save}>{t.clean}</Button></Notice>
          )}
          {STATES.map(zone)}
          <span className="sr-only" role="status">{said}</span>
          <SaveBar dirty={dirty} saving={saving} save={() => { if (dirty) save(); }} discard={() => { setItems(base!.icons); setProblems([]); }} />
        </div>
      )}
    </Loaded>
  );
}

export default { path: 'desktop', label: { en: 'Icons', de: 'Icons' }, group: 'main', order: 10, icon: '▦', component: Desktop };
