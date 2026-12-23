import { type ModuleProps } from '@kit';
import './style.css';

interface Item { title: string; text: string }

export default function View({ settings, data, strings }: ModuleProps<{ intro: string }, { items: Item[] }>) {
  return (
    <>
      {settings.intro && <p>{settings.intro}</p>}
      {data.items.length === 0 && <p className="empty">{strings.empty}</p>}
      <ul className="list">
        {data.items.map((item, i) => (
          <li className="__CLASS__-item" key={i}>
            <strong>{item.title}</strong>
            <div>{item.text}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
