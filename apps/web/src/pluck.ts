/** Âm thanh của game đều được tính ra tại đây: tiếng gảy dây, không có tệp nhạc và không lấy của ai. */

// Ngũ cung Rê trưởng, từ La3 tới Mi5. Loa điện thoại phát rõ quãng này, còn nốt thấp hơn thì mất tiếng.
export const NOTES = [
  220, 246.94, 293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.26,
];

/** Dây đàn Karplus-Strong: tiếng gảy mềm rồi tự tắt dần, không ngân đều như còi. */
export function renderPluck(
  frequency: number,
  sampleRate: number,
  seconds = 3,
  rng: () => number = Math.random,
) {
  const out = new Float32Array(Math.floor(sampleRate * seconds));
  // Bộ lọc trung bình rút ngắn nửa mẫu, phần lẻ còn lại do bộ lọc thông tất bù cho đúng cao độ.
  const period = sampleRate / frequency + 0.5;
  const size = Math.floor(period - 0.1);
  const delay = period - size;
  const tune = (1 - delay) / (1 + delay);
  const string = Float32Array.from({ length: size }, () => rng() * 2 - 1);
  // Làm mềm móng gảy: bỏ bớt phần chói trước khi dây rung.
  for (let pass = 0; pass < 3; pass++) {
    let last = string[size - 1]!;
    for (let i = 0; i < size; i++)
      last = string[i] = last * 0.65 + string[i]! * 0.35;
  }
  const mean = string.reduce((sum, v) => sum + v, 0) / size;
  for (let i = 0; i < size; i++) string[i]! -= mean;

  const keep = 10 ** ((-3 * period) / (sampleRate * 2.6)); // giảm 60 dB sau 2,6 giây
  let heard = 0,
    tuned = 0,
    peak = 0;
  for (let i = 0; i < out.length; i++) {
    const p = i % size;
    const value = string[p]!;
    const next = 0.5 * keep * (value + string[(p + 1) % size]!);
    tuned = tune * next + heard - tune * tuned;
    heard = next;
    string[p] = tuned;
    const rise = Math.min(1, i / (sampleRate * 0.006));
    const fall = Math.min(1, (out.length - 1 - i) / (sampleRate * 0.3));
    out[i] = value * rise * fall;
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  if (peak) for (let i = 0; i < out.length; i++) out[i]! *= 0.8 / peak;
  return out;
}

export interface Note {
  /** Giây, tính từ đầu câu nhạc. */
  at: number;
  /** Vị trí trong NOTES. */
  note: number;
  gain: number;
}

/** Một câu nhạc 3 đến 5 nốt đi gần nhau, rồi nghỉ vài giây. Không lặp lại nên nghe lâu không bị nhàm. */
export function nextPhrase(rng: () => number = Math.random) {
  const notes: Note[] = [];
  let at = 0,
    note = 2 + Math.floor(rng() * 5);
  const count = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    notes.push({ at, note, gain: 0.55 + rng() * 0.45 });
    at += 0.45 + Math.floor(rng() * 3) * 0.3;
    const step = (1 + Math.floor(rng() * 2)) * (rng() < 0.5 ? -1 : 1);
    note =
      note + step < 0 || note + step >= NOTES.length
        ? note - step
        : note + step;
  }
  return { notes, length: at + 1.5 + rng() * 2 };
}

/** Tiếng vọng của núi: nhiễu tắt dần, đã lọc bớt phần chói. */
export function renderEcho(
  sampleRate: number,
  rng: () => number = Math.random,
) {
  const out = new Float32Array(Math.floor(sampleRate * 2.2));
  let soft = 0;
  for (let i = 0; i < out.length; i++) {
    soft += 0.18 * (rng() * 2 - 1 - soft);
    out[i] = soft * (1 - i / out.length) ** 3;
  }
  return out;
}
