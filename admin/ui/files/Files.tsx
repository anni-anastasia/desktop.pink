import type { FileArea } from '../types';
import { Panel } from '../ui';

export interface FilesProps {
  /** Folder in configs/ that contains area.folder, for example "music". '' for configs/ itself. */
  root: string;
  area: FileArea;
}

/** File manager for one folder. Placeholder, agent 7 replaces it. */
export function Files({ area }: FilesProps) {
  return <Panel title={area.title} help={area.help}>{area.folder}/</Panel>;
}
