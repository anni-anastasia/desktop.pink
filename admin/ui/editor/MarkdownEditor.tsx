import { Textarea } from '../form/widgets';
import type { ControlProps } from '../ui';

export interface MarkdownEditorProps extends ControlProps {
  value: string;
  onChange: (value: string) => void;
  /** Icon the text belongs to, for the preview. */
  icon?: string;
  /** Folder in configs/ for images that are pasted or dropped, and for relative addresses. */
  folder?: string;
  /** Smaller, for a field in a form. */
  compact?: boolean;
  placeholder?: string;
}

/** Placeholder, agent 7 replaces it. */
export function MarkdownEditor({ icon: _, folder: _f, compact, ...rest }: MarkdownEditorProps) {
  return <Textarea {...rest} rows={compact ? 8 : 24} onChange={(v) => rest.onChange(v ?? '')} />;
}
