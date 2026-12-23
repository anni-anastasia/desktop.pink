// The state of the player. Window and taskbar share it, so the music goes on without an open window.
import { useSyncExternalStore } from 'react';
import { folderOf, type ModuleProps, type Storage } from '@kit';

export interface Track {
  path: string; src: string; title: string;
  artist: string | null; album: string | null; track: number | null; duration: number | null; cover: string | null;
}
export interface Settings { background: { enabled: boolean; play: string; volume: number; shuffle: boolean } }
export interface Data { tracks: string; play: string | null }
export type Repeat = 'off' | 'all' | 'one';
export type MusicProps = ModuleProps<Settings, Data>;

interface State {
  tracks: Track[] | null;
  loadFailed: boolean;
  current: Track | null;
  playing: boolean;
  /** Title of a track that could not be played. */
  broken: string | null;
  volume: number;
  /** iPhones only have the volume of the device. */
  fixedVolume: boolean;
  muted: boolean;
  shuffle: boolean;
  repeat: Repeat;
}

const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;
const MAX_FAILURES = 5;

const mix = <T,>(list: T[]) => {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

// Several music icons are possible, but only one of them plays.
let playingNow: Player | null = null;

export class Player {
  state: State;
  // Separate, because it changes several times per second.
  clock = { time: 0, duration: 0 };

  private listeners = new Set<() => void>();
  private audio: HTMLAudioElement | null = null;
  private loading: Promise<void> | null = null;
  private queue: Track[] = []; // in the order of the folder
  private order: Track[] = []; // in the order of playing
  private isBackground = false;
  private failures = 0;
  private armed = false;

  constructor(private data: Data, private settings: Settings, private storage: Storage) {
    const { background } = settings;
    this.state = {
      tracks: null, loadFailed: false, current: null, playing: false, broken: null, fixedVolume: false,
      volume: storage.get('volume', data.play === null ? 0.8 : background.volume),
      muted: storage.get('muted', false),
      shuffle: storage.get('shuffle', false),
      repeat: storage.get<Repeat>('repeat', 'off'),
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private emit() { for (const l of this.listeners) l(); }
  private set(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.emit();
  }

  load = (): Promise<void> => {
    this.loading ??= fetch(this.data.tracks)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((tracks: Track[]) => this.set({ tracks, loadFailed: false }))
      .catch(() => {
        this.loading = null;
        this.set({ loadFailed: true });
      });
    return this.loading;
  };

  /* ---------- Background music ---------- */

  // Browsers allow sound only after an interaction. For touch that is the end of it, so this tries until it works.
  arm() {
    if (this.armed || this.state.current || playingNow || this.data.play === null) return;
    if (this.state.muted || this.storage.get('background_off', false)) return;
    this.armed = true;
    void this.load();
    for (const g of GESTURES) document.addEventListener(g, this.onGesture, true);
  }
  disarm() {
    this.armed = false;
    for (const g of GESTURES) document.removeEventListener(g, this.onGesture, true);
  }
  private onGesture = (e: Event) => {
    // The controls of a player decide themselves what happens.
    if (e.target instanceof Element && e.target.closest('.music-own')) return;
    if (playingNow && playingNow !== this) this.disarm();
    else if (this.state.tracks) this.startBackground();
  };
  private startBackground() {
    const { play } = this.data;
    if (play === null) return;
    if (!this.isBackground) {
      const queue = this.state.tracks!.filter((t) => !play || t.path === play || t.path.startsWith(`${play}/`));
      if (!queue.length) return;
      this.isBackground = true;
      this.fill(queue, null, this.settings.background.shuffle, 'all');
    }
    this.start();
  }

  /* ---------- Queue ---------- */

  private fill(queue: Track[], first: Track | null, shuffle: boolean, repeat: Repeat) {
    this.queue = queue;
    this.set({ shuffle: this.storage.get('shuffle', shuffle), repeat: this.storage.get('repeat', repeat), broken: null });
    this.sort(first);
    this.failures = 0;
    this.select(first ?? this.order[0]);
  }
  // With "first", a mixed queue starts with this track.
  private sort(first: Track | null) {
    if (!this.state.shuffle) this.order = this.queue;
    else this.order = first ? [first, ...mix(this.queue.filter((t) => t !== first))] : mix(this.queue);
  }
  private select(track: Track) {
    const audio = this.element();
    audio.src = track.src;
    this.clock = { time: 0, duration: track.duration ?? 0 };
    this.set({ current: track });
  }
  // Returns false at the end of the queue.
  private move(step: 1 | -1, wrap: boolean) {
    let i = this.order.indexOf(this.state.current!) + step;
    if (i < 0 || i >= this.order.length) {
      if (!wrap) return false;
      if (step === 1) this.sort(null);
      i = step === 1 ? 0 : this.order.length - 1;
    }
    this.select(this.order[i]);
    return true;
  }

  /* ---------- Audio ---------- */

  private element() {
    if (this.audio) return this.audio;
    const audio = new Audio();
    this.audio = audio;
    audio.preload = 'none';
    audio.volume = this.state.volume;
    audio.muted = this.state.muted;
    if (Math.abs(audio.volume - this.state.volume) > 0.01) this.set({ fixedVolume: true });

    const tick = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : this.state.current?.duration ?? 0;
      this.clock = { time: audio.currentTime, duration };
      this.emit();
    };
    audio.addEventListener('timeupdate', tick);
    audio.addEventListener('durationchange', () => { tick(); this.showPosition(); });
    audio.addEventListener('seeked', () => this.showPosition());
    audio.addEventListener('play', () => this.set({ playing: true }));
    audio.addEventListener('playing', () => { this.failures = 0; this.showPosition(); });
    audio.addEventListener('pause', () => { if (!audio.ended) this.set({ playing: false }); });
    audio.addEventListener('ended', () => {
      this.set({ broken: null });
      if (this.state.repeat === 'one' || this.move(1, this.state.repeat === 'all')) this.start();
      else this.set({ playing: false });
    });
    audio.addEventListener('error', () => {
      this.set({ broken: this.state.current?.title ?? null });
      this.failures++;
      // Skip it, but give up if nothing works, for example without a connection.
      const go = this.failures < Math.min(this.queue.length, MAX_FAILURES) && this.move(1, this.state.repeat !== 'off');
      if (go) this.start();
      else {
        audio.pause();
        this.failures = 0;
        this.set({ playing: false });
      }
    });
    return audio;
  }

  private start() {
    const audio = this.element();
    const before = playingNow;
    if (before !== this) before?.pause();
    playingNow = this;
    if (audio.error) audio.load();
    this.showTrack();
    audio.play().then(() => this.disarm(), (e: DOMException) => {
      // Other reasons: another track was chosen meanwhile, or the "error" event above deals with it.
      if (e.name !== 'NotAllowedError') return;
      if (playingNow === this) playingNow = null;
      this.set({ playing: false });
    });
  }

  /* ---------- Controls ---------- */

  choose(track: Track) {
    if (track === this.state.current) return this.toggle();
    this.disarm();
    this.isBackground = false;
    const folder = folderOf(track.path);
    this.fill(this.state.tracks!.filter((t) => folderOf(t.path) === folder), track, false, 'off');
    this.start();
  }
  /** Without a chosen track it starts the background music, or the first track of the folder. */
  toggle = async (folder = '') => {
    const { current, playing } = this.state;
    if (playing) {
      if (this.isBackground) this.storage.set('background_off', true);
      this.pause();
      return;
    }
    this.disarm();
    if (current) {
      if (this.isBackground) this.storage.set('background_off', false);
      this.start();
      return;
    }
    await this.load();
    const { tracks } = this.state;
    if (!tracks?.length || this.state.current) return;
    if (this.data.play !== null && !folder) {
      this.storage.set('background_off', false);
      this.startBackground();
    } else this.choose(tracks.find((t) => t.path.startsWith(folder && `${folder}/`)) ?? tracks[0]);
  };
  pause = () => { this.audio?.pause(); };
  next = () => {
    if (!this.state.current) return;
    this.set({ broken: null });
    this.move(1, true);
    this.start();
  };
  previous = () => {
    if (!this.state.current) return;
    this.set({ broken: null });
    if (this.clock.time > 3) this.seek(0);
    else this.move(-1, true);
    this.start();
  };
  seek = (time: number) => {
    if (!this.audio || !this.state.current) return;
    this.audio.currentTime = time;
    this.clock = { ...this.clock, time };
    this.emit();
  };
  setVolume = (volume: number) => {
    if (this.audio) this.audio.volume = volume;
    this.storage.set('volume', volume);
    this.set({ volume });
    if (this.state.muted && volume > 0) this.toggleMute();
  };
  toggleMute = () => {
    const muted = !this.state.muted;
    if (this.audio) this.audio.muted = muted;
    this.storage.set('muted', muted);
    this.set({ muted });
    if (muted) this.disarm();
  };
  toggleShuffle = () => {
    const shuffle = !this.state.shuffle;
    this.storage.set('shuffle', shuffle);
    this.set({ shuffle });
    this.sort(this.state.current);
  };
  toggleRepeat = () => {
    const repeat = ({ off: 'all', all: 'one', one: 'off' } as const)[this.state.repeat];
    this.storage.set('repeat', repeat);
    this.set({ repeat });
  };

  /* ---------- Media keys and lock screen ---------- */

  private showTrack() {
    const { current } = this.state;
    if (!current || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    if ('MediaMetadata' in window) {
      session.metadata = new MediaMetadata({
        title: current.title, artist: current.artist ?? '', album: current.album ?? '',
        artwork: current.cover ? [{ src: new URL(current.cover, location.href).href, sizes: '256x256', type: 'image/webp' }] : [],
      });
    }
    const on = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        session.setActionHandler(action, handler);
      } catch { /* this browser does not know the action */ }
    };
    on('play', () => this.start());
    on('pause', () => this.pause());
    on('previoustrack', () => this.previous());
    on('nexttrack', () => this.next());
    on('seekto', ({ seekTime }) => { if (seekTime != null) this.seek(seekTime); });
  }
  private showPosition() {
    const { audio } = this;
    if (playingNow !== this || !audio || !Number.isFinite(audio.duration)) return;
    try {
      navigator.mediaSession?.setPositionState?.({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration) });
    } catch { /* only a nice extra */ }
  }
}

const players = new Map<string, Player>();

export function usePlayer({ app, data, settings, storage }: MusicProps) {
  let player = players.get(app.id);
  if (!player) players.set(app.id, player = new Player(data, settings, storage));
  const p = player;
  return { player, state: useSyncExternalStore(p.subscribe, () => p.state) };
}
export const useClock = (player: Player) => useSyncExternalStore(player.subscribe, () => player.clock);
