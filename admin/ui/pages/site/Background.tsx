import { useState } from 'react';
import { Button, Field, fileUrl, Input, NumberInput, Panel, Radio, Slider, Switch, useTexts, type Values } from '@admin';
import { ImagePicker } from '../../form/IconInput';
import type { PartProps } from './page';

const texts = {
  en: {
    title: 'Background', type: 'Kind', types: { stars: 'Moving stars', image: 'Image', color: 'One color' } as Record<string, string>,
    colorHelp: 'The color is “Background of the desktop” under “Colors”.',
    density: 'Number of stars', densityHelp: '1 is normal, 0 shows only the nebula.', speed: 'Speed', speedHelp: '1 is normal, 0 stands still.',
    pixel_size: 'Size of the pixels', pixelHelp: 'Empty: fits the screen.', auto: 'automatic', shooting: 'Shooting stars',
    image: 'Image', imageHelp: 'From the folder configs/. Images in other folders can be typed, for example gallery/files/sky.jpg.', choose: 'Choose …', close: 'Close', tile: 'Repeat like tiles', tileHelp: 'Otherwise the image fills the screen.', reset: 'Reset',
  },
  de: {
    title: 'Hintergrund', type: 'Art', types: { stars: 'Bewegte Sterne', image: 'Bild', color: 'Eine Farbe' } as Record<string, string>,
    colorHelp: 'Die Farbe ist „Hintergrund des Desktops“ unter „Farben“.',
    density: 'Anzahl der Sterne', densityHelp: '1 ist normal, 0 zeigt nur den Nebel.', speed: 'Geschwindigkeit', speedHelp: '1 ist normal, 0 steht still.',
    pixel_size: 'Größe der Pixel', pixelHelp: 'Leer: passt zum Bildschirm.', auto: 'automatisch', shooting: 'Sternschnuppen',
    image: 'Bild', imageHelp: 'Aus dem Ordner configs/. Bilder in anderen Ordnern kannst du eintippen, zum Beispiel gallery/files/sky.jpg.', choose: 'Auswählen …', close: 'Schließen', tile: 'Als Kacheln wiederholen', tileHelp: 'Sonst füllt das Bild den Bildschirm.', reset: 'Zurücksetzen',
  },
};

export function Background({ values, set, options, error }: PartProps) {
  const t = useTexts(texts);
  const raw = values.background;
  const isMap = raw != null && typeof raw === 'object' && !Array.isArray(raw);
  const map = (isMap ? raw : {}) as Values;
  const type = String((isMap ? map.type : raw) ?? 'stars');
  const [open, setOpen] = useState(false);
  const write = (key: string, value: unknown) => {
    const next: Values = { type, ...map };
    if (value === undefined) delete next[key]; else next[key] = value;
    set(['background'], Object.keys(next).length === 1 && next.type ? next.type : next);
  };
  const problem = (key: string) => error(['background', key]);
  const limits = options.backgroundLimits;
  const reset = (key: string, name: string) => map[key] != null && <button type="button" className="reset" aria-label={`${t.reset}: ${name}`} onClick={() => write(key, undefined)}>↺ {t.reset}</button>;
  const image = map.image == null ? '' : String(map.image);

  return (
    <Panel title={t.title}>
      <Field label={t.type} group error={error(['background'], true) ?? problem('type')} help={type === 'color' ? t.colorHelp : undefined}>
        {(c) => <Radio id={c.id} aria-labelledby={c['aria-labelledby']} value={type} options={options.backgroundTypes.map((v) => ({ value: v, label: t.types[v] ?? v }))} onChange={(v) => write('type', v)} />}
      </Field>
      {type === 'stars' && (
        <>
          {(['density', 'speed'] as const).map((k) => (
            <Field key={k} label={t[k]} help={k === 'density' ? t.densityHelp : t.speedHelp} error={problem(k)} action={reset(k, t[k])}>
              {(c) => <Slider {...c} value={map[k] as number | undefined} fallback={limits[k].default} min={limits[k].min} max={limits[k].max} step={0.1} onChange={(v) => write(k, v)} />}
            </Field>
          ))}
          <Field label={t.pixel_size} help={t.pixelHelp} error={problem('pixel_size')}>
            {(c) => <NumberInput {...c} value={map.pixel_size as number | undefined} placeholder={t.auto} min={limits.pixel_size.min} max={limits.pixel_size.max} onChange={(v) => write('pixel_size', v)} />}
          </Field>
          <Field label={t.shooting} error={problem('shooting_stars')}>
            {(c) => <Switch {...c} value={map.shooting_stars as boolean | undefined} fallback onChange={(v) => write('shooting_stars', v)} />}
          </Field>
        </>
      )}
      {type === 'image' && (
        <>
          <Field label={t.image} help={t.imageHelp} required error={problem('image')}>
            {(c) => (
              <>
                {image && <img className="site-background" key={image} src={fileUrl(image)} alt="" onError={(e) => { e.currentTarget.hidden = true; }} />}
                <div className="row">
                  <Input {...c} value={image} autoComplete="off" onChange={(v) => write('image', v || undefined)} />
                  <Button aria-expanded={open || !image} onClick={() => setOpen(!open)}>{open ? t.close : t.choose}</Button>
                </div>
                {(open || !image) && <div className="site-sub"><ImagePicker folder="" value={image} onChoose={(name) => { write('image', name); setOpen(false); }} /></div>}
              </>
            )}
          </Field>
          <Field label={t.tile} help={t.tileHelp} error={problem('tile')}>
            {(c) => <Switch {...c} value={map.tile as boolean | undefined} fallback={false} onChange={(v) => write('tile', v)} />}
          </Field>
        </>
      )}
    </Panel>
  );
}
