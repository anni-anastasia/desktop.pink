// The page of one icon: #/icons/<id>, and #/icons/<id>/<folder>/<slug> for an open document.
// What it shows comes from the server, which asks the module. Nothing here knows a certain module.
import {
  Documents, Files, Glyph, href, Loaded, Notice, SaveBar, SchemaForm, TextFile, problemsBelow, useDraft, useTexts,
  type IconValue, type PageInfo, type Problem, type SectionInfo, type Values,
} from '@admin';
import { CustomPage } from './CustomPage';
import { openProblems, usePage } from './state';
import './icons.css';

const texts = {
  en: { back: 'All icons', none: 'No icon is chosen', module: 'Module', off: 'Not active' },
  de: { back: 'Alle Icons', none: 'Kein Icon ausgewählt', module: 'Modul', off: 'Nicht aktiv' },
};

export interface IconPage {
  id: string;
  use: string;
  version: string;
  values: Values;
  page: PageInfo;
  /** Fields outside of "settings", their paths start at the top of the file. */
  frame: { main: SectionInfo[]; more: SectionInfo[] };
  label: string;
  icon: IconValue;
  /** What is wrong in the saved file. */
  problems: Problem[];
}

const apart = ['settings', 'window', 'strings'];
const startsWith = (p: Problem, keys: string[]) => keys.includes(String(p.path[0]));

function Back({ id, label }: { id?: string; label: string }) {
  return <a className="icons-back" href={id ? href('icons', id) : href('desktop')}><span aria-hidden="true">←</span> {label}</a>;
}

function Icon({ id, open }: { id: string; open: string }) {
  const t = useTexts(texts);
  const draft = useDraft<IconPage>(`/api/icons/${encodeURIComponent(id)}`);
  const { data, values, setValues } = draft;
  const settings = values.settings as Values | undefined;
  const page = usePage(id, data, settings);
  if (!data || !page) return <><Back label={t.back} /><Loaded from={draft}>{() => null}</Loaded></>;

  // The folder can have several levels, so the longest one that fits counts.
  const area = open ? page.documents.filter((d) => open.startsWith(`${d.folder}/`)).sort((a, b) => b.folder.length - a.folder.length)[0] : undefined;
  if (area) return <><Back id={id} label={data.label} /><Documents id={id} area={area} open={open.slice(area.folder.length + 1)} /></>;

  const problems = openProblems(draft.problems, data, values);
  const own = problemsBelow(problems, ['settings']);
  const change = (next: Values) => setValues({ ...values, settings: next });
  const settingsForm = page.sections.length > 0 || own.length > 0
    ? <SchemaForm sections={page.sections} values={settings ?? {}} errors={own} fileRoot={id} onChange={change} />
    : null;
  const content = (
    <>
      {page.texts.map((a) => <TextFile key={a.file} id={id} area={a} />)}
      {page.documents.map((a) => <Documents key={a.folder} id={id} area={a} />)}
      {page.files.map((a) => <Files key={a.folder} root={id} area={a} />)}
    </>
  );
  const frame = (sections: SectionInfo[], errors: Problem[]) => (
    <SchemaForm sections={sections} values={values} errors={errors} fileRoot={id} onChange={setValues} />
  );
  // An own page of the module takes the place of the settings and of everything below them.
  const form = (middle: React.ReactNode) => (
    <div className="icons-form">
      {frame(data.frame.main, problems.filter((p) => !startsWith(p, apart)))}
      {middle}
      {frame(data.frame.more, problems.filter((p) => startsWith(p, ['window', 'strings'])))}
      <SaveBar {...draft} />
    </div>
  );
  return (
    <>
      <Back label={t.back} />
      <header className="icons-head">
        <span className="icons-glyph"><Glyph icon={data.icon} /></span>
        <div className="grow">
          <h2>{data.label}</h2>
          <p className="muted">{t.module}: {data.use}{data.values.enabled === false && ` · ${t.off}`}</p>
        </div>
      </header>
      {page.description && <p className="icons-about">{page.description}</p>}
      {page.notice && <Notice kind="warning"><p>{page.notice}</p></Notice>}
      {page.custom ? (
        <CustomPage
          id={id} use={data.use} page={page} values={settings ?? {}} change={change} save={draft.save} saving={draft.saving} dirty={draft.dirty}
          problems={own} form={form} normal={settingsForm} content={content}
        />
      ) : <>{form(settingsForm)}{content}</>}
    </>
  );
}

function IconsPage({ rest: [id, ...open] }: { rest: string[] }) {
  const t = useTexts(texts);
  if (!id) return <><Back label={t.back} /><Notice><p>{t.none}</p></Notice></>;
  return <Icon key={id} id={id} open={open.join('/')} />;
}

export default { path: 'icons', under: 'desktop', label: { en: 'Icon', de: 'Icon' }, group: 'content', order: 21, icon: '▣', component: IconsPage };
