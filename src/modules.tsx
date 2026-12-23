// Finds the user interface of all modules. Each one is loaded when it is needed for the first time.
import { Component, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { createStorage } from './kit';
import type { AppEntry, Boot, ModuleProps } from './types';

type View = ComponentType<ModuleProps<any, any, any>>;
type Files = Record<string, () => Promise<{ default: View }>>;
interface Part { load: () => Promise<void>; view?: View }
const byName = (files: Files): Record<string, Part> =>
  Object.fromEntries(Object.entries(files).map(([file, load]) => {
    const part: Part = { load: async () => { part.view ??= (await load()).default; } };
    return [file.split('/').at(-2)!, part];
  }));

const views = byName(import.meta.glob('../modules/*/view.tsx') as Files);
const trays = byName(import.meta.glob('../modules/*/tray.tsx') as Files);

// Loads the windows in the background, so that they open without a delay later.
export const preload = (apps: AppEntry[]) => { for (const a of apps) if (!a.url) views[a.module]?.load().catch(() => {}); };

function usePart(part: Part | undefined) {
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>(part?.view ? 'ok' : part ? 'loading' : 'failed');
  useEffect(() => {
    if (state === 'loading') part?.load().then(() => setState('ok'), () => setState('failed'));
  }, [part, state]);
  return { state, View: part?.view };
}
export const hasTray = (app: AppEntry) => Object.hasOwn(trays, app.module);

// A mistake in one module must not take down the desktop.
class Crash extends Component<{ strings: Record<string, string>; silent?: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() {
    const { strings, silent, children } = this.props;
    if (!this.state.failed) return children;
    if (silent) return null;
    return (
      <>
        <p><strong>{strings.crashed}</strong></p>
        <button className="btn" onClick={() => this.setState({ failed: false })}>{strings.retry}</button>
      </>
    );
  }
}

interface Host { boot: Boot; app: AppEntry; active: boolean; open: (id: string) => void; close: () => void; toast: (text: string) => void }

function useProps({ boot: { site }, app, active, open, close, toast }: Host): ModuleProps {
  const storage = useMemo(() => createStorage(site.base, app.id), [site.base, app.id]);
  return { app, site, settings: app.settings, data: app.data, strings: app.strings, route: null, active, open, close, toast, storage };
}

export function ModuleView({ sub, ...host }: Host & { sub: string | null }) {
  const { boot, app } = host;
  const { site } = boot;
  const props = useProps(host);
  const { state, View } = usePart(views[app.module]);
  const id = `${app.id}/${sub}`;
  const [data, setData] = useState<{ value: unknown } | null>(boot.page?.id === id ? { value: boot.page.data } : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!sub || data) return;
    const ctl = new AbortController();
    fetch(`${site.base}/${id}/data.json`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((value) => setData({ value }))
      .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    return () => ctl.abort();
  }, [id, sub, data, site.base]);

  const loading = <p className="empty">{site.strings.loading}</p>;
  // Fails too if the website was built before the module was added.
  if (failed || state === 'failed') return <p className="empty">{site.strings.load_failed}</p>;
  if (!View || (sub && !data)) return loading;
  const route = sub ? { ...app.routes.find((r) => r.path === sub)!, data: data!.value } : null;
  return <Crash strings={site.strings}><View {...props} route={route} /></Crash>;
}

export function ModuleTray(host: Host) {
  const props = useProps(host);
  const { View } = usePart(trays[host.app.module]);
  if (!View) return null;
  return <Crash silent strings={host.boot.site.strings}><View {...props} /></Crash>;
}
