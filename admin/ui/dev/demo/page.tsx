// Only with "npm run admin:ui": every widget, and switches for the states that are hard to reach.
import { useState } from 'react';
import { api, Button, changesBetween, confirmDialog, messageOf, Panel, problemsBelow, SaveBar, SchemaForm, toast, useDraft, type PageInfo, type Values } from '@admin';

const mock = (what: string) => api.post(`/api/mock/${what}`).catch((e) => toast(messageOf(e), 'error'));

function Demo() {
  const [crash, setCrash] = useState(false);
  const draft = useDraft<{ version: string; values: Values; page: PageInfo }>('/api/icons/music');
  if (crash) throw new Error('Crash on purpose');
  return (
    <>
      <Panel title="States" collapsed={false} help="Without 'Introduction', saving fails with 422. The introduction 'broken' lets the build fail.">
        <div className="buttons">
          <Button onClick={() => mock('expire')}>End session</Button>
          <Button onClick={() => mock('insecure')}>No HTTPS</Button>
          <Button onClick={() => mock('first')}>First password</Button>
          <Button onClick={() => mock('conflict')}>Change file elsewhere</Button>
          <Button onClick={() => setCrash(true)}>Crash</Button>
          <Button onClick={() => toast('A message', 'info')}>Toast</Button>
          <Button kind="danger" onClick={async () => toast(String(await confirmDialog({ title: 'Delete it?', text: 'This is only a demo.', confirm: 'Delete', danger: true })))}>Question</Button>
        </div>
      </Panel>
      {draft.data && (
        <SchemaForm
          sections={draft.data.page.sections} values={(draft.values.settings ?? {}) as Values} errors={problemsBelow(draft.problems, ['settings'])} fileRoot="music"
          onChange={(settings) => draft.setValues({ ...draft.values, settings })}
        />
      )}
      <Panel title="PUT" collapsed><pre className="demo-json">{JSON.stringify(changesBetween(draft.data?.values, draft.values), null, 2)}</pre></Panel>
      <SaveBar {...draft} />
    </>
  );
}

export default { path: 'demo', label: { en: 'Demo form', de: 'Demo-Formular' }, group: 'system', order: 99, icon: '⚗', component: Demo };
