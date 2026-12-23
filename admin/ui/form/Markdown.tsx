import type { WidgetProps } from './widgets';
import { Textarea } from './widgets';

export interface MarkdownProps extends WidgetProps<string> {
  /** Folder of the icon in configs/, for images and the preview. */
  fileRoot?: string;
  rows?: number;
}

/** The widget "markdown". Only a text field for now: the real editor replaces this component and keeps the props. */
export function MarkdownInput({ fileRoot: _, rows = 8, ...rest }: MarkdownProps) {
  return <Textarea {...rest} rows={rows} />;
}
