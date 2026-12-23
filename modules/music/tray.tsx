import { useEffect } from 'react';
import { Glyph } from '@kit';
import { ICONS } from './icons';
import { usePlayer, type MusicProps } from './player';
import './style.css';

export default function MusicTray(props: MusicProps) {
  const { app, data, strings, open } = props;
  const { player, state: { current, playing } } = usePlayer(props);
  useEffect(() => {
    player.arm();
    return () => player.disarm();
  }, [player]);

  if (data.play === null && !current) return null;
  const title = current ? [current.title, current.artist].filter(Boolean).join(' – ') : app.label;
  const action = playing ? strings.pause : strings.play;
  return (
    <div className="music-tray music-own" role="group" aria-label={app.label}>
      <button className="btn" aria-label={current ? `${action}: ${title}` : `${action}: ${app.label}`} title={title} onClick={() => player.toggle()}>
        <Glyph icon={playing ? ICONS.pause : ICONS.play} />
      </button>
      <button className="music-tray-title" aria-label={`${strings.open}: ${title}`} title={title} onClick={() => open(app.id)}>
        <span aria-hidden="true">♪</span> {current?.title ?? app.label}
      </button>
    </div>
  );
}
