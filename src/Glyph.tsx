import type { Icon } from './types';

export function Glyph({ icon }: { icon: Icon }) {
  return (
    <span className="glyph" aria-hidden="true">
      {'path' in icon ? <svg viewBox="0 0 24 24"><path d={icon.path} /></svg>
        : 'img' in icon ? <img src={icon.img} alt="" draggable={false} />
          : icon.text}
    </span>
  );
}
