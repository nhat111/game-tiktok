/**
 * Mô phỏng số liệu đánh quái, chạy lại mỗi khi đổi số trong combat.ts:
 *   npx tsx scripts/sim-danh-quai.ts groups|first|gifts|progress [full]
 * Mặc định dùng luật bước 1; thêm "full" để dùng toàn bộ luật.
 */
import {
  Combat,
  CFG,
  FULL_RULES,
  STEP_1_RULES,
  newSave,
  stats,
  need,
  type Save,
  type School,
} from "../packages/shared/src/combat.ts";
const full = process.argv[3] === "full",
  RULES = full ? FULL_RULES : STEP_1_RULES;
const rngOf = (s: number) => () => (
  (s = (s + 0x6d2b79f5) | 0),
  ((t) =>
    ((t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)), (t ^ (t >>> 14)) >>> 0) /
    4294967296)(Math.imul(s ^ (s >>> 15), 1 | s))
);
export type Bot = {
  s: Save;
  every: number;
  gift?: { at: number; coins: number }[];
  pha?: number;
};
/** Chạy một phiên live. every = bao lâu gõ một lệnh (ms), 0 = chỉ gõ mỗi 5 phút cho khỏi rời sân. */
export function live(bots: Bot[], ms: number, seed: number) {
  const r = rngOf(seed),
    c = new Combat(r, RULES),
    next = new Map(bots.map((b) => [b.s.id, r() * (b.every || 3e5)]));
  const st = {
    waves: 0,
    lost: 0,
    boss: 0,
    bossLost: 0,
    clear: 0,
    bossClear: 0,
    best: 1,
    downs: 0,
    brk: 0,
    smash: 0,
    hist: [] as number[],
    drops: [0, 0, 0, 0, 0],
    maxGiftMs: 0,
    fast: 1e9,
  };
  bots.forEach((b) => c.join(b.s));
  let t0 = 0,
    isBoss = false;
  const lv = new Map<string, [number, number][]>();
  while (c.now < ms) {
    for (const b of bots) {
      if (c.now >= next.get(b.s.id)!) {
        next.set(b.s.id, c.now + (b.every || 3e5) * (0.7 + 0.6 * r()));
        c.join(c.field.get(b.s.id) ?? b.s);
        if (b.every) c.command(b.s.id, "danh");
        else c.join(b.s);
      }
      if (
        b.every &&
        c.charge &&
        !c.charge.who.has(b.s.id) &&
        r() < (b.pha ?? 0.03)
      )
        c.command(b.s.id, "pha");
      const f = c.field.get(b.s.id);
      if (
        f &&
        b.every &&
        f.level % 10 === 0 &&
        f.exp >= need(f.level) &&
        c.now % 10000 < 200
      )
        c.command(f.id, "dokiep");
      if (f && b.every && f.dust >= 5 && c.now % 30000 < 200)
        c.command(f.id, "ren");
      for (const g of b.gift ?? [])
        if (g.at >= c.now && g.at < c.now + CFG.tickMs) c.gift(b.s.id, g.coins);
    }
    for (const e of c.tick()) {
      if (e.t === "wave") {
        t0 = c.now;
        isBoss = e.boss;
      }
      if (e.t === "end") {
        const d = c.now - t0;
        if (isBoss) {
          st.boss++;
          if (!e.win) st.bossLost++;
          else st.bossClear += d;
        } else {
          st.waves++;
          if (!e.win) st.lost++;
          else {
            st.clear += d;
            st.fast = Math.min(st.fast, d);
          }
        }
        st.best = c.best;
        st.hist.push(c.stage);
      }
      if (e.t === "level") {
        const a = lv.get(e.id) ?? [];
        a.push([c.now, e.level!]);
        lv.set(e.id, a);
      }
      if (e.t === "rite" && e.ok) {
        const a = lv.get(e.id) ?? [];
        a.push([c.now, e.level]);
        lv.set(e.id, a);
      }
      if (e.t === "down") st.downs++;
      if (e.t === "break") st.brk++;
      if (e.t === "smash") st.smash++;
      if (e.t === "drop") st.drops[e.item.rarity]!++;
    }
  }
  for (const b of bots) {
    const f = c.field.get(b.s.id);
    if (f)
      Object.assign(b.s, {
        level: f.level,
        exp: f.exp,
        gear: f.gear,
        up: f.up,
        dust: f.dust,
        bossDry: f.bossDry,
        boostMs: f.boostMs,
        fails: f.fails,
      });
  }
  return {
    ...st,
    stage: c.stage,
    avgClear: st.clear / Math.max(1, st.waves - st.lost) / 1000,
    avgBoss: st.bossClear / Math.max(1, st.boss - st.bossLost) / 1000,
    lv,
    c,
  };
}
const sch: School[] = full ? ["kiem", "kiem", "giap", "moc", "kiem"] : ["kiem"];
export const team = (
  n: number,
  level: number,
  every = 30000,
  mix = true,
): Bot[] =>
  Array.from({ length: n }, (_, i) => ({
    s: newSave("u" + i, "u" + i, mix ? sch[i % sch.length]! : "kiem", level),
    every,
  }));
const H = 3600e3,
  f1 = (x: number) => x.toFixed(1);
if (process.argv[2] === "groups") {
  console.log(
    "n  lvl mix  | clear  boss | lostW lostB | best@3h | downs/wave brk/smash",
  );
  for (const mix of full ? [true, false] : [true])
    for (const [n, l] of [
      [1, 1],
      [3, 1],
      [5, 1],
      [10, 1],
      [15, 1],
      [40, 1],
      [15, 30],
      [40, 60],
    ] as const) {
      const rs = [1, 2, 3].map((s) => live(team(n, l, 30000, mix), 3 * H, s));
      const av = (g: (r: any) => number) =>
        rs.reduce((a, r) => a + g(r), 0) / rs.length;
      console.log(
        String(n).padEnd(3),
        String(l).padEnd(3),
        mix ? "mix " : "kiem",
        "|",
        f1(av((r) => r.avgClear)),
        f1(av((r) => r.avgBoss)),
        "|",
        f1(100 * av((r) => r.lost / r.waves)) + "%",
        f1(100 * av((r) => r.bossLost / Math.max(1, r.boss))) + "%",
        "|",
        f1(av((r) => r.best)),
        "|",
        f1(av((r) => r.downs / (r.waves + r.boss))),
        av((r) => r.brk).toFixed(0) + "/" + av((r) => r.smash).toFixed(0),
        "lvl",
        av((r) => {
          const f = [...r.c.field.values()];
          return f.reduce((a: number, x: any) => a + x.level, 0) / f.length;
        }).toFixed(0),
      );
    }
}
const lvOf = (b: Bot) =>
  b.s.level >= 100 ? 100 : b.s.level + Math.min(1, b.s.exp / need(b.s.level));
if (process.argv[2] === "progress") {
  // 15 người cùng sân, mỗi buổi live 2 giờ
  const mk = (): Bot[] => {
    const t = team(15, 1, 30000);
    t[0]!.every = 30000;
    t[1]!.every = 60000;
    t[2]!.every = 0;
    t[3]!.gift = [1, 2, 3, 4].map((i) => ({ at: i * 20 * 60e3, coins: 5 }));
    t[4]!.gift = [{ at: 600e3, coins: 500 }];
    return t;
  };
  const T = mk(),
    out: string[] = [];
  let hrs = 0;
  for (let d = 1; d <= 50; d++) {
    live(T, 2 * H, d);
    hrs += 2;
    if ([1, 2, 5, 10, 15, 25, 35, 50].includes(d))
      out.push(
        [
          hrs + "h",
          ...T.slice(0, 5).map((b) => f1(lvOf(b))),
          "gear",
          T[0]!.s.gear.weapon?.rarity,
          T[0]!.s.gear.robe?.rarity,
          T[0]!.s.gear.charm?.rarity,
          "up",
          Object.values(T[0]!.s.up).join("/"),
          "atkx" +
            (stats(T[0]!.s).atk / stats({ ...T[0]!.s, gear: {} }).atk).toFixed(
              2,
            ),
        ].join("\t"),
      );
  }
  console.log(
    "gio\tkiem30s\tkiem60s\tgiap-chi-xem\tmoc+20xu/buoi\tkiem+500xu/buoi\n" +
      out.join("\n"),
  );
}
if (process.argv[2] === "first") {
  // Người mới tinh vào sân 15 người cấp 30: bao lâu lên các mốc
  const g: Record<number, number[]> = {};
  for (let s = 1; s <= 20; s++) {
    const t = team(15, 30);
    t[0]!.s.level = 1;
    const r = live(t, 5 * H, s);
    for (const [at, l] of r.lv.get("u0") ?? []) (g[l] ??= []).push(at / 60e3);
  }
  for (const l of [2, 3, 5, 10, 11, 15, 20, 21, 30, 31])
    if (g[l])
      console.log(
        "cap",
        l,
        f1(g[l]!.sort((a, b) => a - b)[g[l]!.length >> 1]!),
        "phut",
        g[l]!.length,
      );
}
if (process.argv[2] === "gifts") {
  const cases: [string, { at: number; coins: number }[]][] = [
    ["khong qua", []],
    ["1 xu", [{ at: 6e4, coins: 1 }]],
    ["10 xu", [{ at: 6e4, coins: 10 }]],
    ["99 xu", [{ at: 6e4, coins: 99 }]],
    ["500 xu", [{ at: 6e4, coins: 500 }]],
    ["30.000 xu", [{ at: 6e4, coins: 30000 }]],
    [
      "100 x 99 xu trong 10 phut",
      Array.from({ length: 100 }, (_, i) => ({
        at: 6e4 + i * 6000,
        coins: 99,
      })),
    ],
  ];
  for (const [name, gift] of cases) {
    const a = Array.from({ length: 12 }, (_, s) => {
      const t = team(15, 1);
      t[0]!.gift = gift;
      const r = live(t, H, s + 1);
      return [
        lvOf(t[0]!),
        t.slice(1).reduce((x, b) => x + lvOf(b), 0) / 14,
        r.best,
        r.waves + r.boss,
        r.avgClear,
        r.drops.reduce((x, y) => x + y, 0) / 15,
        r.lost + r.bossLost,
      ];
    });
    console.log(
      name.padEnd(28),
      [
        "nguoi tang",
        "nguoi khac",
        "ai cao nhat",
        "so dot",
        "don dot",
        "do/nguoi",
        "thua",
      ]
        .map(
          (k, i) => k + " " + f1(a.reduce((x, y) => x + y[i]!, 0) / a.length),
        )
        .join(" | "),
    );
  }
}
