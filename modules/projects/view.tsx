import { external, Glyph, type Icon, type ModuleProps } from '@kit';
import './style.css';

interface Project { name: string; url: string | null; description: string; tags: string[]; icon: Icon | null }

export default function Projects({ settings, strings }: ModuleProps<{ items: Project[] }>) {
  if (!settings.items.length) return <p className="empty">{strings.empty}</p>;
  return (
    <ul className="list">
      {settings.items.map((p, i) => (
        <li className="proj" key={i}>
          <Glyph icon={p.icon ?? { text: '▤' }} />
          <div>
            <div className="name">{p.url ? <a href={p.url} {...external(p.url)}>{p.name}</a> : p.name}</div>
            <div className="desc">{p.description}</div>
            {p.tags.length > 0 && <div className="tags">{p.tags.map((t) => `#${t}`).join(' ')}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
