import type { Ceremony, Snapshot } from "../../../packages/shared/src/index.ts";
import { Narrator } from "./narrator";
import { NOTES, nextPhrase, renderEcho, renderPluck } from "./pluck";

const MAX_VOICES = 14;
const MUSIC_LIFT = 1.75;
/** Số là vị trí trong NOTES, gảy lần lượt. */
const CHIMES: Partial<Record<Ceremony["action"], number[]>> = {
  like: [7],
  meditate: [5],
  vow: [5],
  follow: [4, 7],
  elixir: [4, 6],
  share: [4, 6],
  sword: [3, 5, 8],
  "tribulation-success": [2, 4, 5, 7],
  "tribulation-fail": [3, 1],
  milestone: [0, 2, 4, 5, 7],
  "audience-milestone": [0, 2, 4, 5, 7],
};

/** iPhone đang gạt im lặng thì chặn Web Audio, trừ khi trang nói rõ là đang phát nhạc. */
function setAudioSession(type: "playback" | "auto") {
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = type;
}

/** Nhạc nền, tiếng trên sân và lời đọc đi ba đường âm lượng riêng. */
export class Soundscape {
  private context?: AudioContext;
  private plucks = new Map<number, AudioBuffer>();
  private phraseTimer?: ReturnType<typeof setTimeout>;
  private master?: GainNode;
  private ambient?: GainNode;
  private effects?: GainNode;
  private voice?: GainNode;
  private narrator?: Narrator;
  private ambientVolume = 0;
  private ambientDucked = false;
  private narratorEnabled = true;
  private seenCeremonies = new Set<string>();
  private seenAnnouncements = new Set<string>();
  private bootstrapped = false;
  private sessionId?: string;
  private lastState?: Snapshot;
  private voices = 0;

  /** keepPlaying: nguồn OBS vẫn phải phát tiếng khi cửa sổ bị che. */
  constructor(private readonly keepPlaying = false) {}

  async enable() {
    setAudioSession("playback");
    this.ensureContext();
    await this.context!.resume();
    clearTimeout(this.phraseTimer);
    this.playMusic();
    this.ensureNarrator(this.lastState);
  }

  get active() {
    return this.context?.state === "running";
  }

  update(state: Snapshot) {
    const previousState = this.lastState;
    this.lastState = state;

    if (!this.bootstrapped) {
      this.bootstrapped = true;
      this.sessionId = state.session.id;
      this.seenCeremonies = new Set(state.ceremonies.map((item) => item.id));
      this.seenAnnouncements = new Set(
        state.announcements.map((item) => item.id),
      );
    } else if (state.session.id !== this.sessionId) {
      this.sessionId = state.session.id;
      this.narrator?.clear();
      this.narrator?.seed(
        state.session.id,
        state.announcements,
        state.serverTime,
      );
      this.seenAnnouncements = new Set(
        state.announcements.map((item) => item.id),
      );
      this.seenCeremonies = new Set(state.ceremonies.map((item) => item.id));
    }

    const newCeremonies = state.ceremonies.filter(
      (item) => !this.seenCeremonies.has(item.id),
    );
    for (const item of newCeremonies) this.seenCeremonies.add(item.id);

    const newAnnouncements = state.announcements.filter(
      (item) => !this.seenAnnouncements.has(item.id),
    );
    for (const item of newAnnouncements) this.seenAnnouncements.add(item.id);

    if (this.seenCeremonies.size > 512) {
      this.seenCeremonies = new Set(state.ceremonies.map((item) => item.id));
    }
    if (this.seenAnnouncements.size > 512) {
      this.seenAnnouncements = new Set(
        state.announcements.slice(-256).map((item) => item.id),
      );
    }

    this.narratorEnabled = state.settings.narratorEnabled;
    if (!this.narratorEnabled) this.narrator?.clear();
    if (this.narratorEnabled && this.active && !this.narrator) {
      this.ensureNarrator(previousState ?? state);
    }
    if (this.narratorEnabled && this.active && newAnnouncements.length) {
      this.narrator?.update(
        state.session.id,
        newAnnouncements,
        state.serverTime,
        true,
      );
    }

    if (!this.context || !this.ambient || !this.effects) return;
    const now = this.context.currentTime;
    this.ambientVolume = state.settings.ambientVolume;
    this.applyAmbient(0.3);
    this.effects.gain.setTargetAtTime(
      state.settings.ceremonyVolume ** 2,
      now,
      0.1,
    );
    if (this.voice) {
      this.voice.gain.setTargetAtTime(state.settings.narratorVolume, now, 0.1);
    }

    for (const ceremony of newCeremonies) {
      if (this.active && Math.abs(state.serverTime - ceremony.at) < 2500) {
        this.playCeremonySfx(ceremony);
      }
    }
  }

  async destroy() {
    this.narrator?.destroy();
    this.narrator = undefined;
    clearTimeout(this.phraseTimer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.context) setAudioSession("auto");
    await this.context?.close();
    this.context = undefined;
  }

  private ensureContext() {
    if (this.context) return;
    const context = (this.context = new AudioContext());
    this.master = context.createGain();
    this.master.gain.value = 0.4;

    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 12;
    this.master.connect(limiter);
    limiter.connect(context.destination);

    this.ambient = context.createGain();
    this.effects = context.createGain();
    this.voice = context.createGain();

    this.ambientVolume = this.lastState?.settings.ambientVolume ?? 0;
    this.ambient.gain.value = 0;
    this.effects.gain.value = 0;
    this.voice.gain.value = this.lastState?.settings.narratorVolume ?? 0.85;

    this.ambient.connect(this.master);
    this.effects.connect(this.master);
    this.voice.connect(this.master);

    const samples = renderEcho(context.sampleRate);
    const impulse = context.createBuffer(1, samples.length, context.sampleRate);
    impulse.copyToChannel(samples, 0);
    const echo = context.createConvolver();
    const echoLevel = context.createGain();
    echo.buffer = impulse;
    echoLevel.gain.value = 0.35;
    this.ambient.connect(echo);
    this.effects.connect(echo);
    echo.connect(echoLevel).connect(this.master);

    if (!this.keepPlaying)
      document.addEventListener("visibilitychange", this.onVisibility);
    this.applyAmbient(0.01);
  }

  private ensureNarrator(seedState?: Snapshot) {
    if (!this.context || !this.voice || !seedState || this.narrator) return;
    this.narrator = new Narrator(this.context, this.voice, (ducked) =>
      this.duck(ducked),
    );
    this.narrator.seed(
      seedState.session.id,
      seedState.announcements,
      seedState.serverTime,
    );
  }

  private duck(ducked: boolean) {
    this.ambientDucked = ducked;
    this.applyAmbient(0.2);
  }

  private applyAmbient(timeConstant: number) {
    if (!this.context || !this.ambient) return;
    this.ambient.gain.setTargetAtTime(
      MUSIC_LIFT * this.ambientVolume * (this.ambientDucked ? 0.25 : 1),
      this.context.currentTime,
      timeConstant,
    );
  }

  /** Mỗi việc trên sân là vài nốt gảy ngắn, cùng ngũ cung với nhạc nền nên không chỏi. */
  private playCeremonySfx(ceremony: Ceremony) {
    if (!this.effects) return;
    const chime = CHIMES[ceremony.action] ?? CHIMES.meditate!;
    chime.forEach((note, i) => this.pluck(note, i * 0.11, 0.8, this.effects!));
  }

  private pluck(note: number, delay: number, gain: number, bus: GainNode) {
    if (!this.context || this.voices >= MAX_VOICES) return;
    let buffer = this.plucks.get(note);
    if (!buffer) {
      const samples = renderPluck(NOTES[note]!, this.context.sampleRate);
      buffer = this.context.createBuffer(
        1,
        samples.length,
        this.context.sampleRate,
      );
      buffer.copyToChannel(samples, 0);
      this.plucks.set(note, buffer);
    }
    const source = this.context.createBufferSource();
    const level = this.context.createGain();
    source.buffer = buffer;
    level.gain.value = gain;
    source.connect(level).connect(bus);
    this.voices++;
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      this.voices--;
    };
    source.start(this.context.currentTime + delay);
  }

  private playMusic = () => {
    let wait = 1;
    if (this.active && this.ambientVolume > 0) {
      const phrase = nextPhrase();
      for (const { at, note, gain } of phrase.notes)
        this.pluck(note, at + 0.05, gain, this.ambient!);
      wait = phrase.length;
    }
    this.phraseTimer = setTimeout(this.playMusic, wait * 1000);
  };

  /** Chuyển sang app khác hoặc khoá máy thì im, quay lại thì phát tiếp. */
  private onVisibility = () => {
    if (document.hidden) void this.context?.suspend().catch(() => {});
    else void this.context?.resume().catch(() => {});
  };
}
