import { SaveBar, useDraft } from '../draft';
import { join } from '../files/logic.mjs';
import { useTexts } from '../lang';
import type { TextArea, Values } from '../types';
import { Loaded, Panel } from '../ui';
import { MarkdownEditor } from './MarkdownEditor';
import './editor.css';

export interface TextFileProps {
  /** Icon, for example "about". */
  id: string;
  area: TextArea;
}

const texts = { en: { placeholder: 'Write something …' }, de: { placeholder: 'Schreib etwas …' } };

/** One Markdown file like content.md. */
export function TextFile({ id, area }: TextFileProps) {
  const t = useTexts(texts);
  const draft = useDraft<{ version: string; values: Values }>(`/api/document?path=${encodeURIComponent(join(id, area.file))}`);
  const folder = join(id, area.file.split('/').slice(0, -1).join('/'));
  return (
    <Panel title={area.title} help={area.help} className="editor-page editor-single">
      <Loaded from={{ data: draft.data, error: draft.error, reload: draft.reload }}>
        {() => (
          <>
            <MarkdownEditor
              aria-label={area.title} icon={id} folder={folder} value={String(draft.values.body ?? '')} placeholder={t.placeholder}
              onChange={(body) => draft.setValues({ ...draft.values, body })}
            />
            <SaveBar {...draft} />
          </>
        )}
      </Loaded>
    </Panel>
  );
}
