import { external, Glyph, type Icon, type ModuleProps } from '@kit';
import './style.css';

interface Social { name: string; url: string; icon: Icon | null }

export default function Socials({ settings, data, strings }: ModuleProps<{ items: Social[] }, string[]>) {
  if (!settings.items.length) return <p className="empty">{strings.empty}</p>;
  return (
    <ul className="list">
      {settings.items.map((s, i) => (
        <li key={i}>
          <a className="social-row" href={s.url} {...external(s.url)}>
            <Glyph icon={s.icon ?? { text: '✶' }} />
            <span className="net">{s.name}</span>
            <span className="handle">{data[i]}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
