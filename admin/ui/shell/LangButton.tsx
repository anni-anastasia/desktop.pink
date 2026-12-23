import { setLang, useLang } from '../lang';
import { Button } from '../ui';

/** Switches to the other language, and is written in it. */
export function LangButton() {
  const other = useLang() === 'en' ? 'de' : 'en';
  return <Button lang={other} onClick={() => setLang(other)}>{{ en: 'English', de: 'Deutsch' }[other]}</Button>;
}
