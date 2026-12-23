import { useTexts } from '../lang';
import { Glyph } from '../ui';
import { Picture } from './Picture';
import { Input, str, type TextProps } from './widgets';

const texts = {
  en: { preview: 'Preview', iconHelp: 'A character like ♪, the name of a brand like github, or an image from configs/icons.' },
  de: { preview: 'Vorschau', iconHelp: 'Ein Zeichen wie ♪, der Name einer Marke wie github oder ein Bild aus configs/icons.' },
};

// Everything that is short enough is shown as a character. Names of brands and images are only checked by the server.
const isCharacter = (v: string) => [...new Intl.Segmenter().segment(v)].length <= 2;
export function IconInput({ value, onChange, fallback, ...rest }: TextProps) {
  const t = useTexts(texts);
  const shown = str(value || fallback);
  const image = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(shown);
  return (
    <>
      <div className="row">
        <span className="icon-preview" role="img" aria-label={t.preview}>
          {image ? <Picture path={`icons/${shown}`} /> : <Glyph icon={{ text: !shown ? '▣' : isCharacter(shown) ? shown : '…' }} />}
        </span>
        <Input {...rest} value={value} fallback={fallback} onChange={onChange} autoComplete="off" />
      </div>
      <p className="help">{t.iconHelp}</p>
    </>
  );
}
