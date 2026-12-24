// Shows admin.tsx of a module. If it is not there, cannot be loaded or crashes, the normal page appears with a notice.
import { lazy, Suspense, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { api, ErrorBoundary, Notice, toast, useLang, useTexts, type AdminProps, type Problem } from '@admin';

const texts = {
  en: {
    missing: 'This module has a page of its own that the panel does not know yet. Build the panel again (npm run build:admin, or the Docker image) to see it.',
    crash: 'The own page of this module has a problem, so you see the normal one:', loading: 'Loading …', problems: 'Please check:',
  },
  de: {
    missing: 'Dieses Modul hat eine eigene Seite, die das Panel noch nicht kennt. Baue das Panel neu (npm run build:admin oder das Docker-Image), um sie zu sehen.',
    crash: 'Die eigene Seite dieses Moduls hat ein Problem, daher siehst du die normale:', loading: 'Lädt …', problems: 'Bitte prüfen:',
  },
};

const found = import.meta.glob<{ default: ComponentType<AdminProps> }>('../../../../modules/*/admin.tsx');
const loaded = new Map<string, LazyExoticComponent<ComponentType<AdminProps>>>();
function pageOf(use: string) {
  const load = found[`../../../../modules/${use}/admin.tsx`];
  if (load && !loaded.has(use)) {
    loaded.set(use, lazy(async () => {
      const module = await load();
      if (typeof module.default !== 'function') throw new Error('admin.tsx has no "export default"');
      return module;
    }));
  }
  return loaded.get(use);
}

interface Props extends Omit<AdminProps, 'lang' | 'api' | 'toast'> {
  use: string;
  problems: Problem[];
  /** The page around the settings. */
  form: (middle: ReactNode) => ReactNode;
  /** The normal settings, and what is below them. */
  normal: ReactNode;
  content: ReactNode;
}

export function CustomPage({ use, problems, form, normal, content, ...rest }: Props) {
  const t = useTexts(texts);
  const lang = useLang();
  const Own = pageOf(use);
  const instead = (notice: ReactNode) => <><Notice kind="warning">{notice}</Notice>{form(normal)}{content}</>;
  if (!Own) return instead(<p>{t.missing}</p>);
  return (
    <ErrorBoundary key={use} fallback={(e) => instead(<><p>{t.crash}</p><p><code>{e.message}</code></p></>)}>
      {form(
        <>
          {problems.length > 0 && (
            <div className="form-errors" tabIndex={-1}>
              <Notice kind="error" title={t.problems}><ul>{problems.map((p, i) => <li key={i}>{p.path.length > 0 && `${p.path.join('.')}: `}{p.message}</li>)}</ul></Notice>
            </div>
          )}
          <Suspense fallback={<p className="muted" role="status">{t.loading}</p>}>
            <Own {...rest} lang={lang} api={api} toast={(text) => toast(text)} />
          </Suspense>
        </>,
      )}
    </ErrorBoundary>
  );
}
