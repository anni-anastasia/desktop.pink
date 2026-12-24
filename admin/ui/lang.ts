import { createState, remember, remembered } from './state';
import type { Lang } from './types';

const isLang = (v: unknown): v is Lang => v === 'en' || v === 'de';
const first = remembered('lang');
const state = createState<Lang>(isLang(first) ? first : navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');
document.documentElement.lang = state.get();

export const getLang = state.get;
export const useLang = state.use;
export function setLang(lang: Lang) {
  remember('lang', lang);
  document.documentElement.lang = lang;
  state.set(lang);
}

/** const t = useTexts({ en: { save: 'Save' }, de: { save: 'Speichern' } }); t.save. Define the texts outside of the component. */
export const useTexts = <T,>(texts: { en: T; de: NoInfer<T> }): T => texts[useLang()];
