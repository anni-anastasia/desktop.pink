import { useRef, type ComponentType, type ReactNode } from 'react';
import { useTexts } from '../lang';
import type { FieldInfo, Path, Problem, SectionInfo, Values, Widget } from '../types';
import { Field, Notice, Panel, type ControlProps } from '../ui';
import { IconInput } from './IconInput';
import { ListInput } from './ListInput';
import { entryTitle, getAt, hasProblem, isMap, keyOf, newEntry, placeProblems, setAt, type Placed } from './logic.mjs';
import { MarkdownInput } from './Markdown';
import {
  ColorInput, DateInput, FileInput, ImageInput, Input, LinkInput, NumberInput, Radio, Select, Slider, Switch, TagsInput, Textarea,
} from './widgets';

const texts = {
  en: { reset: 'Reset', resetTo: 'Reset to default', standard: 'default', problems: 'Please check:', wrong: 'This value has an unexpected form. It stays as it is until you replace it.', replace: 'Replace' },
  de: { reset: 'Zurücksetzen', resetTo: 'Auf Standard zurücksetzen', standard: 'Standard', problems: 'Bitte prüfen:', wrong: 'Dieser Wert hat eine unerwartete Form. Er bleibt, bis du ihn ersetzt.', replace: 'Ersetzen' },
};

/** What a widget of a SchemaForm receives. */
export interface FormWidgetProps extends ControlProps {
  value: any;
  onChange: (value: any) => void;
  fallback?: any;
  placeholder?: string;
  options: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  fileRoot?: string;
  folder?: string;
}

const pick = (Control: ComponentType<any>, ...names: (keyof FormWidgetProps)[]) => ({ Control, names });
// Each widget with the props it knows, in addition to those of every widget.
const widgets: Record<Exclude<Widget, 'list'>, ReturnType<typeof pick>> = {
  input: pick(Input), textarea: pick(Textarea), markdown: pick(MarkdownInput, 'fileRoot'),
  number: pick(NumberInput, 'min', 'max', 'step', 'unit'), slider: pick(Slider, 'min', 'max', 'step', 'unit'),
  switch: pick(Switch), select: pick(Select, 'options'), radio: pick(Radio, 'options'), link: pick(LinkInput), date: pick(DateInput),
  icon: pick(IconInput), image: pick(ImageInput, 'fileRoot', 'folder'), file: pick(FileInput, 'fileRoot', 'folder'),
  color: pick(ColorInput), tags: pick(TagsInput),
};

interface Context { values: unknown; set: (path: Path, value: unknown) => void; placed: Placed; fileRoot?: string }

export interface SchemaFormProps {
  sections: SectionInfo[];
  values: Values;
  onChange: (values: Values) => void;
  /** Problems of the server, with paths relative to "values" (see problemsBelow). */
  errors?: Problem[];
  /** Folder of the icon in configs/, for the widgets that show files. */
  fileRoot?: string;
}

export function SchemaForm({ sections, values, onChange, errors = [], fileRoot }: SchemaFormProps) {
  const t = useTexts(texts);
  const placed = placeProblems(sections, errors);
  // Two changes before the next drawing must not overwrite each other.
  const latest = useRef(values);
  latest.current = values;
  const set = (path: Path, value: unknown) => { latest.current = setAt(latest.current, path, value); onChange(latest.current); };
  const ctx: Context = { values, placed, fileRoot, set };
  return (
    <div className="form">
      {placed.top.length > 0 && (
        <div className="form-errors" tabIndex={-1}>
          <Notice kind="error" title={t.problems}><ul>{placed.top.map((m, i) => <li key={i}>{m}</li>)}</ul></Notice>
        </div>
      )}
      {sections.map((s, i) => {
        const shown = s.fields.filter((f) => f.show);
        if (!shown.length) return null;
        return (
          <Panel key={i} title={s.title} help={s.help} collapsed={s.collapsed && s.title ? true : undefined} forceOpen={shown.some((f) => hasProblem(placed, f.path))}>
            <Fields fields={shown} base={[]} ctx={ctx} />
          </Panel>
        );
      })}
    </div>
  );
}

const Fields = ({ fields, base, ctx }: { fields: FieldInfo[]; base: Path; ctx: Context }) => (
  <>{fields.filter((f) => f.show).map((f) => <FormField key={f.path.join('.')} field={f} path={[...base, ...f.path]} ctx={ctx} />)}</>
);

function FormField({ field: f, path, ctx }: { field: FieldInfo; path: Path; ctx: Context }) {
  const t = useTexts(texts);
  const value = getAt(ctx.values, path) ?? undefined;
  const isSet = value !== undefined;
  const hasDefault = f.default != null && f.default !== '' && !(Array.isArray(f.default) && !f.default.length);
  const frame = {
    label: f.label, help: f.help, required: f.required, error: ctx.placed.fields[keyOf(path)]?.join(' '),
    // These show the default as if it were chosen, so they have to say that it is not.
    action: hasDefault && f.type !== 'map' ? (isSet
      ? <button type="button" className="reset" aria-label={`${t.resetTo}: ${f.label}`} title={t.resetTo} onClick={() => ctx.set(path, undefined)}>↺ {t.reset}</button>
      : ['switch', 'slider', 'radio', 'tags', 'list'].includes(f.widget) && <span className="muted">{t.standard}</span>) : undefined,
  };
  const wrong = isSet && (f.type === 'map' ? !isMap(value) : f.type === 'list' ? !Array.isArray(value) : typeof value === 'object');
  if (wrong) {
    return (
      <Field {...frame} group>
        {() => <Notice kind="warning"><p>{t.wrong}</p><button type="button" className="btn" onClick={() => ctx.set(path, undefined)}>{t.replace}</button></Notice>}
      </Field>
    );
  }
  if (f.type === 'map') {
    return <Field {...frame} group className="map">{() => <div className="map-fields"><Fields fields={f.fields ?? []} base={path} ctx={ctx} /></div>}</Field>;
  }
  if (f.type === 'list' && f.widget !== 'tags') return <Field {...frame} group className="map">{() => <ListField field={f} path={path} ctx={ctx} />}</Field>;
  return (
    <Field {...frame} group={f.widget === 'radio'}>
      {(control) => (
        <Control
          field={f} value={value} control={control} fileRoot={ctx.fileRoot}
          onChange={(v) => {
            // An empty text means "not set", unless there is a default that it has to replace.
            const empty = (v === '' || (Array.isArray(v) && !v.length)) && !hasDefault;
            ctx.set(path, empty ? undefined : v);
          }}
        />
      )}
    </Field>
  );
}

function Control({ field: f, value, onChange, control, fileRoot }: { field: FieldInfo; value: unknown; onChange: (v: unknown) => void; control: ControlProps; fileRoot?: string }): ReactNode {
  const { Control: Part, names } = widgets[f.widget as Exclude<Widget, 'list'>] ?? widgets.input;
  const all: Partial<FormWidgetProps> = { options: f.options ?? [], min: f.min, max: f.max, step: f.step, unit: f.unit, folder: f.folder, fileRoot };
  const extra = Object.fromEntries(names.map((n) => [n, all[n]]));
  return <Part {...control} {...extra} value={value} onChange={onChange} fallback={f.default ?? undefined} placeholder={f.placeholder} />;
}

function ListField({ field, path, ctx }: { field: FieldInfo; path: Path; ctx: Context }) {
  const of = field.of ?? { path: [], type: 'text', widget: 'input', label: '', show: true, required: false } satisfies FieldInfo;
  const own = getAt(ctx.values, path);
  const items = (own ?? field.default ?? []) as unknown[];
  const isDefault = own == null;
  const emptyIsDefault = !(Array.isArray(field.default) && field.default.length) && !field.required;
  // While the default is shown, a change inside of an entry has to write the whole list.
  const inner: Context = !isDefault ? ctx : {
    ...ctx, values: setAt(ctx.values as Values, path, items),
    set: (p, v) => ctx.set(path, getAt(setAt(setAt(ctx.values as Values, path, items), p, v), path)),
  };
  const wrong = (i: number) => ctx.placed.fields[keyOf([...path, i])]?.join(' ') ?? hasProblem(ctx.placed, [...path, i]);
  const complex = of.type === 'map' || of.type === 'list';
  return (
    <ListInput
      items={items} onChange={(list) => ctx.set(path, !list.length && emptyIsDefault ? undefined : list)}
      title={(entry) => entryTitle(entry, of)} create={() => newEntry(of)} fold={complex} problem={wrong}
    >
      {(entry, i) => {
        const here = [...path, i];
        if (of.type === 'map') return <Fields fields={of.fields ?? []} base={here} ctx={inner} />;
        if (of.type === 'list') return <ListField field={of} path={here} ctx={inner} />;
        // An emptied text stays an entry, otherwise it would disappear while typing.
        return <Control field={of} value={entry} control={{ 'aria-label': `${of.label || field.label} ${i + 1}` } as ControlProps} fileRoot={ctx.fileRoot} onChange={(v) => inner.set(here, v ?? '')} />;
      }}
    </ListInput>
  );
}
