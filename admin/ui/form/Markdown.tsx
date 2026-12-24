import type { CSSProperties } from 'react';
import { MarkdownEditor } from '../editor/MarkdownEditor';
import type { WidgetProps } from './widgets';
import { str } from './widgets';

export interface MarkdownProps extends WidgetProps<string> {
  /** Folder of the icon in configs/, for images and the preview. */
  fileRoot?: string;
  rows?: number;
}

/** The widget "markdown": the editor in its small form. */
export function MarkdownInput({ fileRoot, rows = 8, value, fallback, placeholder, onChange, ...rest }: MarkdownProps) {
  return (
    <div style={{ '--editor-rows': rows } as CSSProperties}>
      <MarkdownEditor {...rest} compact icon={fileRoot} folder={fileRoot} value={str(value)} placeholder={placeholder ?? (str(fallback) || undefined)} onChange={onChange} />
    </div>
  );
}
