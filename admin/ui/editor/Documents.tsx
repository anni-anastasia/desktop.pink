import type { DocumentArea } from '../types';
import { Panel } from '../ui';

export interface DocumentsProps {
  /** Icon, for example "blog". */
  id: string;
  area: DocumentArea;
  /** Slug of the open document, from the address #/icons/<id>/<folder>/<slug>. */
  open?: string;
}

/** List of the documents of a folder, or one of them in the editor. Placeholder, agent 7 replaces it. */
export function Documents({ area }: DocumentsProps) {
  return <Panel title={area.title} help={area.help}>{area.folder}/</Panel>;
}
