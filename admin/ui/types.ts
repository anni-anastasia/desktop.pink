// Shapes of the API, see admin/CONTRACT.md.
export type Lang = 'en' | 'de';
export type Values = Record<string, unknown>;
export type Path = (string | number)[];
export interface Change { path: Path; value: unknown }
export interface Problem { path: Path; message: string }

export interface Session { state: 'login' | 'change-password' | 'ok'; secure: boolean; twoFactor?: boolean; key?: string }

export interface Status {
  state: 'building' | 'ok' | 'error' | 'unknown';
  change?: string | null;
  time?: string;
  summary?: string;
  problems?: string[];
  warnings?: string[];
}

export type FieldType = 'text' | 'number' | 'bool' | 'choice' | 'link' | 'icon' | 'image' | 'date' | 'markdown' | 'color' | 'list' | 'map';
export type Widget =
  | 'input' | 'textarea' | 'markdown' | 'number' | 'slider' | 'switch' | 'select' | 'radio' | 'link' | 'date'
  | 'icon' | 'image' | 'file' | 'color' | 'tags' | 'list';

export interface FieldInfo {
  /** Where the value is, relative to the values of the form. In a list entry: relative to the entry. */
  path: string[];
  type: FieldType;
  widget: Widget;
  label: string;
  help?: string;
  placeholder?: string;
  show: boolean;
  required: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: { value: string; label: string }[];
  /** For the widgets file and image: folder in the config folder. */
  folder?: string;
  /** type list: description of one entry. Its path is empty. */
  of?: FieldInfo;
  /** type map */
  fields?: FieldInfo[];
}

export interface SectionInfo { title?: string; help?: string; collapsed?: boolean; fields: FieldInfo[] }
export interface FileArea { folder: string; title: string; help?: string; accept: string[]; folders: boolean; view: 'list' | 'grid' }
export interface DocumentArea { folder: string; title: string; help?: string; header: FieldInfo[]; body: boolean }
export interface TextArea { file: string; title: string; help?: string }

/** Finished description of the page of an icon. The paths of the fields start at "settings" in config.yaml. */
export interface PageInfo {
  description?: string;
  sections: SectionInfo[];
  files: FileArea[];
  documents: DocumentArea[];
  texts: TextArea[];
  /** The module has an admin.tsx. */
  custom: boolean;
  notice?: string;
}

export interface FileEntry { name: string; path: string; dir: boolean; size: number; mtime: number }
export type IconValue = { path: string } | { img: string } | { text: string };
export interface IconEntry { id: string; use: string; label: string; icon: IconValue; state: 'shown' | 'hidden' | 'off'; problem?: string }

/** What admin.tsx of a module receives. */
export interface AdminProps {
  id: string;
  /** "settings" of config.yaml, with changes that are not saved yet. */
  values: Values;
  page: PageInfo;
  change: (values: Values) => void;
  save: () => Promise<void>;
  saving: boolean;
  dirty: boolean;
  lang: Lang;
  api: Api;
  toast: (text: string) => void;
}

export interface Api {
  get: <T>(path: string) => Promise<T>;
  post: <T>(path: string, body?: unknown) => Promise<T>;
  put: <T>(path: string, body?: unknown) => Promise<T>;
  delete: <T>(path: string) => Promise<T>;
  upload: <T>(path: string, file: Blob, options?: { overwrite?: boolean; onProgress?: (part: number) => void; signal?: AbortSignal }) => Promise<T>;
}
