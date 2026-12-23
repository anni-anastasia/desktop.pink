import { Html, type ModuleProps } from '@kit';

export default function Text({ data }: ModuleProps<object, { html: string }>) {
  return <Html html={data.html} />;
}
