import type { TextArea } from '../types';
import { Panel } from '../ui';

export interface TextFileProps {
  /** Icon, for example "about". */
  id: string;
  area: TextArea;
}

/** One Markdown file like content.md. Placeholder, agent 7 replaces it. */
export function TextFile({ area }: TextFileProps) {
  return <Panel title={area.title} help={area.help}>{area.file}</Panel>;
}
