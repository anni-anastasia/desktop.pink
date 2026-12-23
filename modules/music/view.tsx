import { useEffect, useState, type CSSProperties } from 'react';
import { FileBrowser, folderOf, Glyph } from '@kit';
import { ICONS } from './icons';
import { useClock, usePlayer, type MusicProps, type Player } from './player';
import './style.css';

const clock = (seconds: number) => {
  const s = Math.floor(seconds);
  const minutes = Math.floor(s / 60) % 60;
  const rest = String(s % 60).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};
// The part of a slider on the left of its handle.
const filled = (share: number) => ({ '--music-filled': `${Math.min(1, share) * 100}%` }) as CSSProperties;

function Seek({ player, label, disabled }: { player: Player; label: string; disabled: boolean }) {
  const { time, duration } = useClock(player);
  return (
    <div className="music-seek">
      <span>{clock(time)}</span>
      <input
        className="music-range" type="range" min={0} max={Math.max(1, Math.floor(duration))} step={1} value={Math.floor(time)}
        disabled={disabled} aria-label={label} aria-valuetext={`${clock(time)} / ${clock(duration)}`}
        style={filled(duration ? time / duration : 0)} onChange={(e) => player.seek(Number(e.target.value))}
      />
      <span>{clock(duration)}</span>
    </div>
  );
}

export default function Music(props: MusicProps) {
  const { site, strings } = props;
  const { player, state } = usePlayer(props);
  const { tracks, current, playing, volume, muted, shuffle, repeat } = state;
  const [folder, setFolder] = useState(current ? folderOf(current.path) : '');
  useEffect(() => { void player.load(); }, [player]);

  const empty = !tracks?.length;
  const loud = muted ? 0 : volume;
  return (
    <div className="music music-own">
      <section className="music-player" aria-label={strings.player}>
        <div className="music-now">
          {current?.cover
            ? <img className="music-cover" src={current.cover} alt="" draggable={false} />
            : <span className="music-cover" aria-hidden="true">♪</span>}
          <div className="music-text">
            <div className="music-title">{current?.title ?? strings.nothing}</div>
            <div className="music-artist">{[current?.artist, current?.album].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
        <Seek player={player} label={strings.seek} disabled={!current} />
        <div className="music-buttons">
          <button className="btn" aria-label={strings.previous} title={strings.previous} disabled={!current} onClick={player.previous}><Glyph icon={ICONS.previous} /></button>
          <button className="btn music-main" aria-label={playing ? strings.pause : strings.play} title={playing ? strings.pause : strings.play} disabled={empty} onClick={() => player.toggle(folder)}>
            <Glyph icon={playing ? ICONS.pause : ICONS.play} />
          </button>
          <button className="btn" aria-label={strings.next} title={strings.next} disabled={!current} onClick={player.next}><Glyph icon={ICONS.next} /></button>
          <button className="btn" aria-label={strings.shuffle} title={strings.shuffle} aria-pressed={shuffle} onClick={player.toggleShuffle}><Glyph icon={ICONS.shuffle} /></button>
          <button className="btn" aria-label={strings[`repeat_${repeat}`]} title={strings[`repeat_${repeat}`]} aria-pressed={repeat !== 'off'} onClick={player.toggleRepeat}>
            <Glyph icon={ICONS.repeat} />{repeat === 'one' && <span aria-hidden="true">1</span>}
          </button>
          <div className="music-volume">
            <button className="btn" aria-label={strings.mute} title={strings.mute} aria-pressed={muted} onClick={player.toggleMute}><Glyph icon={muted ? ICONS.muted : ICONS.sound} /></button>
            {!state.fixedVolume && (
              <input
                className="music-range" type="range" min={0} max={1} step={0.05} value={loud} aria-label={strings.volume}
                aria-valuetext={`${Math.round(loud * 100)} %`} style={filled(loud)} onChange={(e) => player.setVolume(Number(e.target.value))}
              />
            )}
          </div>
        </div>
        <p className="music-broken" role="status">{state.broken && `${strings.broken} ${state.broken}`}</p>
      </section>

      {tracks ? (
        <FileBrowser
          site={site} files={tracks} folder={folder} onFolder={setFolder} onOpen={(t) => player.choose(t)} icon={{ text: '♪' }}
          name={(t) => t.title} detail={(t) => [t.artist, t.album].filter(Boolean).join(' · ')}
          extra={(t) => t.duration !== null && clock(t.duration)} current={current?.path}
        />
      ) : state.loadFailed ? (
        <>
          <p>{strings.failed}</p>
          <button className="btn" onClick={player.load}>{strings.retry}</button>
        </>
      ) : <p className="empty">{site.strings.loading}</p>}
    </div>
  );
}
