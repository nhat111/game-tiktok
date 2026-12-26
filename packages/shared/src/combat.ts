/**
 * Lõi đánh quái cho Tu Tiên Online LIVE.
 * Thuần tính toán: không đọc đồng hồ, không đụng DB, không import gì. Cùng một file chạy trên
 * server, trong test, trong mô phỏng số liệu và trong trang demo.
 * Mọi con số trong CFG là số khởi điểm tự chọn, đã thử bằng scripts/sim-danh-quai.ts, chưa thử trên live thật.
 */
export type School = "kiem" | "giap" | "moc";
export type Slot = "weapon" | "robe" | "charm";
export type Kind = "co" | "den" | "doi" | "su" | "xa" | "boss";

export const CFG = {
  tickMs: 200,
  maxField: 40,
  attackMs: 1500,
  skillMult: 3,
  skillCdMs: 10_000,
  healCdMs: 20_000,
  critBase: 0.05,
  critMult: 1.6,
  // Đợt và ải
  wavesPerStage: 5, // đợt 5 là boss
  waveSeconds: 26,
  bossSeconds: 55,
  waveLimitMs: 75_000,
  bossLimitMs: 150_000,
  minWaveMs: 24_000, // đợt dọn nhanh hơn thì chờ cho đủ, để quà không đẩy nhanh cấp
  restMs: 4_000,
  diffBase: 0.9,
  diffGrow: 1.04,
  holdWins: 2, // thua thì lùi một ải và phải thắng chừng này boss mới được lên tiếp
  // Trọng thương
  reviveMs: 15_000,
  reviveHp: 0.5,
  // Phá chiêu boss
  chargeAt: [0.7, 0.35],
  chargeMs: 15_000, // hình live tới người xem trễ vài giây nên cửa sổ phải dài
  chargeNeed: 0.25,
  chargeNeedMax: 8,
  chargeHit: 0.45,
  stunMs: 6_000,
  stunBonus: 1.5,
  // Kinh nghiệm
  expWin: 10,
  expBoss: 20,
  expLossRate: 0.4,
  expActive: 2, // có gõ lệnh trong đợt
  fullExpMs: 3 * 60_000, // không gõ gì quá 3 phút: nửa EXP
  leaveMs: 8 * 60_000, // quá 8 phút: rời sân
  // Quà
  boostRate: 0.5,
  boostMsPerCoin: 60_000,
  boostMaxMs: 60 * 60_000,
  rallyMs: 30_000,
  rallyAtk: 0.15,
  rallyHeal: 0.4,
  swordShare: 0.2,
  swordCap: 0.5, // tổng sát thương từ quà trong một đợt
  beastMs: 180_000,
  beastDps: 0.25,
  // Đồ
  dropWave: 0.1,
  pity: 12,
  upMax: 10,
  upStep: 0.05,
};

export const RARITY = [
  { id: "pham", name: "Phàm", bonus: 0.06, dust: 1, color: "#cbd5e1" },
  { id: "linh", name: "Linh", bonus: 0.12, dust: 3, color: "#6ee7b7" },
  { id: "huyen", name: "Huyền", bonus: 0.2, dust: 8, color: "#38bdf8" },
  { id: "dia", name: "Địa", bonus: 0.3, dust: 20, color: "#c084fc" },
  { id: "thien", name: "Thiên", bonus: 0.42, dust: 60, color: "#fbbf24" },
] as const;
export const DROP_WAVE = [0.7, 0.25, 0.05, 0, 0];
export const DROP_BOSS = [0, 0.62, 0.28, 0.09, 0.01];
export const SLOTS: Slot[] = ["weapon", "robe", "charm"];

export const SCHOOLS: Record<
  School,
  { name: string; atk: number; hp: number; def: number; aggro: number }
> = {
  kiem: { name: "Vân Kiếm", atk: 1.15, hp: 0.9, def: 0.9, aggro: 1 },
  giap: { name: "Thạch Giáp", atk: 0.8, hp: 1.5, def: 1.8, aggro: 4 },
  moc: { name: "Thanh Mộc", atk: 0.75, hp: 1, def: 1, aggro: 1 },
};

/** share: phần máu của đợt; hit: % máu chuẩn mỗi đòn; every: ms giữa hai đòn; targets: số người trúng. */
export const KINDS: Record<
  Kind,
  {
    name: string;
    hit: number;
    every: number;
    targets: number;
    armor: number;
    low?: boolean;
  }
> = {
  co: { name: "Cáo Lửa", hit: 0.13, every: 2600, targets: 1, armor: 0 },
  den: { name: "Đèn Quỷ", hit: 0.08, every: 3400, targets: 3, armor: 0 },
  doi: {
    name: "Dơi Sừng",
    hit: 0.12,
    every: 2200,
    targets: 1,
    armor: 0,
    low: true,
  },
  su: { name: "Sư Đá", hit: 0.24, every: 4200, targets: 1, armor: 0.3 },
  xa: { name: "Xà Nữ", hit: 0.1, every: 3000, targets: 2, armor: 0 },
  boss: { name: "Yêu Vương", hit: 0.2, every: 2800, targets: 3, armor: 0 },
};
const WAVES: Kind[][] = [
  ["co", "co", "co"],
  ["den", "co", "den"],
  ["doi", "doi", "co", "xa"],
  ["su", "den", "xa"],
];
export const BOSSES = [
  "Hổ Vương Tuyết Nha",
  "Quy Tướng Hắc Giáp",
  "Hỏa Vũ Yêu Điểu",
];

/** Phần luật đang bật. Bản thiết kế chia làm nhiều bước, mỗi bước bật thêm một phần. */
export interface Rules {
  waves: Kind[][];
  bosses: string[];
  charge: boolean;
  drops: boolean;
  bossHit: number;
}
export const FULL_RULES: Rules = {
  waves: WAVES,
  bosses: BOSSES,
  charge: true,
  drops: true,
  bossHit: 1,
};
/** Bước 1: chỉ Vân Kiếm, Cáo Lửa và Hổ Vương; chưa có phá chiêu, chưa rơi đồ. */
export const STEP_1_RULES: Rules = {
  waves: [
    ["co", "co", "co"],
    ["co", "co", "co"],
    ["co", "co", "co", "co"],
    ["co", "co", "co", "co"],
  ],
  bosses: BOSSES.slice(0, 1),
  charge: false,
  drops: false,
  bossHit: 0.5, // chưa có Thạch Giáp đỡ đòn và Thanh Mộc hồi máu nên boss đánh nhẹ hơn
};

export interface Item {
  rarity: number;
  ilvl: number;
}
/** Đúng những gì cần lưu vào bảng players. */
export interface Save {
  id: string;
  name: string;
  school: School;
  level: number;
  exp: number;
  gear: Partial<Record<Slot, Item>>;
  up: Record<Slot, number>;
  dust: number;
  bossDry: number;
  boostMs: number;
  fails: number;
}
export interface Fighter extends Save {
  hp: number;
  downUntil: number;
  nextAtk: number;
  skillAt: number;
  healAt: number;
  lastSeen: number;
  acted: boolean;
  joined: number;
  dmg: number;
  shieldUntil: number;
}
export interface Monster {
  id: number;
  kind: Kind;
  name: string;
  hp: number;
  max: number;
  next: number;
}
export type Ev =
  | {
      t: "hit";
      from: string;
      to: number;
      dmg: number;
      crit: boolean;
      skill: boolean;
    }
  | { t: "hurt"; from: number; to: string[]; dmg: number[] }
  | { t: "heal"; from: string; to: string; amount: number }
  | { t: "down" | "up" | "level"; id: string; level?: number }
  | { t: "die"; id: number }
  | { t: "wave"; stage: number; wave: number; boss: boolean }
  | {
      t: "end";
      win: boolean;
      stage: number;
      wave: number;
      top: { id: string; dmg: number }[];
    }
  | { t: "drop"; id: string; slot: Slot; item: Item; worn: boolean }
  | { t: "charge"; need: number; until: number }
  | { t: "break" | "smash" }
  | { t: "gift"; id: string; tier: number; coins: number }
  | { t: "rite"; id: string; ok: boolean; level: number };

export const newSave = (
  id: string,
  name: string,
  school: School = "kiem",
  level = 1,
): Save => ({
  id,
  name,
  school,
  level,
  exp: 0,
  gear: {},
  up: { weapon: 0, robe: 0, charm: 0 },
  dust: 0,
  bossDry: 0,
  boostMs: 0,
  fails: 0,
});

export const toSave = (f: Save): Save =>
  structuredClone({
    id: f.id,
    name: f.name,
    school: f.school,
    level: f.level,
    exp: f.exp,
    gear: f.gear,
    up: f.up,
    dust: f.dust,
    bossDry: f.bossDry,
    boostMs: f.boostMs,
    fails: f.fails,
  });

// ---- Chỉ số ----
export const base = (l: number) => ({
  atk: 16 + 4 * l,
  hp: 160 + 40 * l,
  def: 8 + 2 * l,
  k: 80 + 20 * l,
});
export const refDps = (l: number) => base(l).atk / (CFG.attackMs / 1000);
export const need = (l: number) => Math.round(10 + 0.5 * l * l);
export const diffOf = (stage: number) =>
  CFG.diffBase * CFG.diffGrow ** (stage - 1);
const itemPct = (s: Save, slot: Slot) => {
  const it = s.gear[slot];
  return it ? RARITY[it.rarity]!.bonus * (1 + CFG.upStep * s.up[slot]) : 0;
};
export function stats(s: Save) {
  const b = base(s.level),
    c = SCHOOLS[s.school];
  const at = (slot: Slot) => base(s.gear[slot]?.ilvl ?? 1);
  const w = itemPct(s, "weapon"),
    r = itemPct(s, "robe"),
    h = itemPct(s, "charm");
  return {
    atk: b.atk * c.atk + w * at("weapon").atk,
    hp: Math.round(b.hp * c.hp + r * at("robe").hp),
    def: b.def * c.def + 2 * r * at("robe").def,
    k: b.k,
    crit: CFG.critBase + h / 3,
    skill: CFG.skillMult * (1 + h),
  };
}
const itemScore = (slot: Slot, i?: Item) => {
  if (!i) return 0;
  const b = base(i.ilvl);
  return (
    RARITY[i.rarity]!.bonus *
    (slot === "charm" ? 1 : slot === "weapon" ? b.atk : b.hp)
  );
};

// ---- Trận ----
export class Combat {
  now = 0;
  stage = 1;
  best = 1;
  wave = 0;
  hold = 0;
  phase: "rest" | "fight" = "rest";
  field = new Map<string, Fighter>();
  mobs: Monster[] = [];
  waveMax = 0;
  waveStart = 0;
  nextWaveAt = 1000;
  charge: { need: number; until: number; who: Set<string> } | null = null;
  charged = 0;
  stunUntil = 0;
  rallyUntil = 0;
  beastUntil = 0;
  giftUsed = 0;
  swords = 0;
  dirty = new Set<string>();
  /** Người vừa rời sân, chờ lưu. Ai quay lại trước khi lưu thì lấy từ đây. */
  gone = new Map<string, Save>();
  private ev: Ev[] = [];
  private mid = 0;
  rng: () => number;
  readonly rules: Rules;
  constructor(rng: () => number = Math.random, rules: Rules = FULL_RULES) {
    this.rng = rng;
    this.rules = rules;
  }

  get active() {
    return [...this.field.values()];
  }
  get boss() {
    return this.wave === CFG.wavesPerStage;
  }
  alive() {
    return this.active.filter((f) => f.hp > 0);
  }

  /** Bình luận bất kỳ gọi hàm này. Trả false khi sân đầy và ai cũng còn mới gõ. */
  join(s: Save): boolean {
    const f = this.field.get(s.id);
    if (f) {
      f.lastSeen = this.now;
      f.name = s.name;
      return true;
    }
    if (this.field.size >= CFG.maxField) {
      const old = this.active.sort((a, b) => a.lastSeen - b.lastSeen)[0]!;
      if (this.now - old.lastSeen < 60_000) return false;
      this.leave(old.id);
    }
    this.gone.delete(s.id);
    this.field.set(s.id, {
      ...structuredClone(s),
      hp: stats(s).hp,
      downUntil: 0,
      nextAtk: this.now + this.rng() * CFG.attackMs,
      skillAt: -1e9,
      healAt: -1e9,
      lastSeen: this.now,
      acted: false,
      joined: this.now,
      dmg: 0,
      shieldUntil: 0,
    });
    return true;
  }
  leave(id: string) {
    const f = this.field.get(id);
    if (!f) return;
    this.gone.set(id, toSave(f));
    this.field.delete(id);
    this.dirty.delete(id);
  }

  /** Lệnh đã chuẩn hoá: danh | pha | tu | kiem | giap | moc | ren | dokiep. */
  command(id: string, cmd: string): string {
    const f = this.field.get(id);
    if (!f) return "not-on-field";
    f.lastSeen = this.now;
    if (cmd in SCHOOLS) {
      if (f.school === cmd) return "same-school";
      f.school = cmd as School;
      f.hp = Math.min(f.hp, stats(f).hp);
      this.dirty.add(id);
      return "school";
    }
    if (cmd === "ren") return this.upgrade(f);
    if (cmd === "dokiep") return this.rite(f);
    if (cmd === "tu") {
      if (f.hp <= 0) return "down";
      if (this.now - f.healAt < CFG.healCdMs) return "cooldown";
      f.healAt = this.now;
      f.acted = true;
      this.heal(f, f, 0.25);
      return "heal";
    }
    if (cmd === "danh" || cmd === "pha") {
      f.acted = true;
      if (this.charge && !this.charge.who.has(id)) this.charge.who.add(id);
      if (f.hp <= 0) return "down";
      if (this.now - f.skillAt < CFG.skillCdMs) return "cooldown";
      if (this.phase !== "fight" || !this.mobs.length) return "no-target";
      f.skillAt = this.now;
      if (f.school === "giap") f.shieldUntil = this.now + 6000;
      if (f.school === "moc")
        this.lowest(3).forEach((t) => this.heal(f, t, 0.18));
      this.strike(f, stats(f).skill * (f.school === "kiem" ? 1 : 0.6), true);
      return "skill";
    }
    return "ignored";
  }

  /** coins = xu của phần quà MỚI (đã trừ phần combo đếm rồi). Hiệu ứng cố định, không quay ngẫu nhiên. */
  gift(id: string, coins: number): number {
    const tier = coins >= 500 ? 4 : coins >= 99 ? 3 : coins >= 10 ? 2 : 1;
    const f = this.field.get(id);
    if (f) {
      f.lastSeen = this.now;
      f.boostMs = Math.min(
        CFG.boostMaxMs,
        f.boostMs + coins * CFG.boostMsPerCoin,
      );
      f.hp = stats(f).hp;
      f.downUntil = 0;
      this.dirty.add(id);
    }
    if (tier >= 2) {
      this.rallyUntil = Math.max(this.rallyUntil, this.now) + CFG.rallyMs;
      this.rallyUntil = Math.min(this.rallyUntil, this.now + 180_000);
      for (const a of this.active) {
        const max = stats(a).hp;
        a.hp = Math.min(max, Math.max(a.hp, 0) + max * CFG.rallyHeal);
        a.downUntil = 0;
      }
    }
    if (tier >= 3) this.swords = Math.min(20, this.swords + 1);
    if (tier >= 4)
      this.beastUntil = Math.min(
        this.now + 600_000,
        Math.max(this.beastUntil, this.now) + CFG.beastMs,
      );
    this.ev.push({ t: "gift", id, tier, coins });
    return tier;
  }

  private upgrade(f: Fighter): string {
    const slot = [...SLOTS].sort((a, b) => f.up[a] - f.up[b])[0]!;
    const cost = 5 * (f.up[slot] + 1);
    if (f.up[slot] >= CFG.upMax) return "max";
    if (f.dust < cost) return "need-dust";
    f.dust -= cost;
    f.up[slot]++;
    this.dirty.add(f.id);
    return "upgrade";
  }
  static readonly riteChance = [
    1, 0.95, 0.85, 0.75, 0.65, 0.55, 0.5, 0.45, 0.4, 0.35,
  ];
  private rite(f: Fighter): string {
    if (f.level % 10 || f.level >= 100 || f.exp < need(f.level))
      return "not-ready";
    const ok = this.rng() < Combat.riteChance[f.level / 10]! + 0.2 * f.fails;
    if (ok) {
      f.exp -= need(f.level);
      f.level++;
      f.fails = 0;
    } else f.fails++;
    this.dirty.add(f.id);
    this.ev.push({ t: "rite", id: f.id, ok, level: f.level });
    return ok ? "rite-ok" : "rite-fail";
  }
  private addExp(f: Fighter, exp: number) {
    f.exp += exp;
    while (f.level < 100 && f.exp >= need(f.level) && f.level % 10) {
      f.exp -= need(f.level);
      f.level++;
      this.ev.push({ t: "level", id: f.id, level: f.level });
    }
    // Đang chờ độ kiếp thì chỉ giữ thêm tối đa một cấp EXP.
    if (f.level % 10 === 0) f.exp = Math.min(f.exp, 2 * need(f.level));
  }

  private lowest(n: number) {
    return this.alive()
      .map((f) => ({ f, r: f.hp / stats(f).hp }))
      .sort((a, b) => a.r - b.r)
      .slice(0, n)
      .map((x) => x.f);
  }
  private heal(from: Fighter, to: Fighter, pct: number) {
    const max = stats(to).hp,
      amount = Math.min(max - to.hp, max * pct);
    if (amount <= 0) return;
    to.hp += amount;
    this.ev.push({
      t: "heal",
      from: from.id,
      to: to.id,
      amount: Math.round(amount),
    });
  }
  private wound(m: Monster, dmg: number) {
    m.hp -= dmg;
    if (m.hp <= 0) {
      this.mobs = this.mobs.filter((x) => x !== m);
      this.ev.push({ t: "die", id: m.id });
    }
  }
  private strike(f: Fighter, mult: number, skill: boolean) {
    const m = this.mobs[0];
    if (!m) return;
    const s = stats(f),
      crit = this.rng() < s.crit;
    let d = s.atk * mult * (0.9 + 0.2 * this.rng()) * (crit ? CFG.critMult : 1);
    if (!skill) d *= 1 - KINDS[m.kind].armor;
    if (this.now < this.rallyUntil) d *= 1 + CFG.rallyAtk;
    if (this.now < this.stunUntil) d *= CFG.stunBonus;
    d = Math.min(Math.max(1, Math.round(d)), Math.ceil(m.hp));
    f.dmg += d;
    this.ev.push({ t: "hit", from: f.id, to: m.id, dmg: d, crit, skill });
    this.wound(m, d);
  }
  private hurt(f: Fighter, pct: number): number {
    const s = stats(f);
    let d =
      pct *
      base(f.level).hp *
      diffOf(this.stage) *
      (s.k / (s.k + s.def)) *
      (0.9 + 0.2 * this.rng());
    if (this.now < f.shieldUntil) d *= 0.5;
    d = Math.max(1, Math.round(d));
    f.hp -= d;
    if (f.hp <= 0) {
      f.hp = 0;
      f.downUntil = this.now + CFG.reviveMs;
      this.ev.push({ t: "down", id: f.id });
    }
    return d;
  }
  private targets(n: number, low?: boolean): Fighter[] {
    if (low) return this.lowest(n);
    const pool = this.alive(),
      out: Fighter[] = [];
    while (out.length < n && pool.length) {
      const w = pool.map(
        (f) => SCHOOLS[f.school].aggro * (this.now < f.shieldUntil ? 3 : 1),
      );
      let r = this.rng() * w.reduce((a, b) => a + b, 0),
        i = 0;
      while (i < pool.length - 1 && (r -= w[i]!) > 0) i++;
      out.push(pool.splice(i, 1)[0]!);
    }
    return out;
  }

  private spawn() {
    this.wave = this.wave >= CFG.wavesPerStage ? 1 : this.wave + 1;
    const boss = this.boss;
    // Máu đợt = tổng sức chuẩn theo CẤP của người đang đứng, không tính đồ. Người cấp 1 vào không kéo đội xuống.
    const power = this.active.reduce((a, f) => a + refDps(f.level), 0);
    const total =
      power * (boss ? CFG.bossSeconds : CFG.waveSeconds) * diffOf(this.stage);
    const kinds: Kind[] = boss
      ? ["boss"]
      : this.rules.waves[(this.wave - 1) % this.rules.waves.length]!;
    this.mobs = kinds.map((kind, i) => ({
      id: ++this.mid,
      kind,
      name: boss
        ? this.rules.bosses[(this.stage - 1) % this.rules.bosses.length]!
        : KINDS[kind].name,
      hp: total / kinds.length,
      max: total / kinds.length,
      next: this.now + 1500 + i * 700,
    }));
    this.waveMax = total;
    this.waveStart = this.now;
    this.phase = "fight";
    this.charge = null;
    this.charged = 0;
    this.stunUntil = 0;
    this.giftUsed = 0;
    for (const f of this.active) {
      f.dmg = 0;
      f.acted = false;
      f.hp = stats(f).hp;
      f.downUntil = 0;
    }
    this.ev.push({ t: "wave", stage: this.stage, wave: this.wave, boss });
  }
  private drop(f: Fighter, table: number[], pity: boolean) {
    let r = this.rng(),
      rarity = 0;
    while (rarity < 4 && (r -= table[rarity]!) > 0) rarity++;
    if (pity) {
      if (rarity >= 3) f.bossDry = 0;
      else if (++f.bossDry >= CFG.pity) {
        rarity = 3;
        f.bossDry = 0;
      }
    }
    const slot = SLOTS[Math.floor(this.rng() * 3)]!,
      item = { rarity, ilvl: f.level };
    const worn = itemScore(slot, item) > itemScore(slot, f.gear[slot]);
    const waste = worn ? f.gear[slot] : item;
    if (worn) f.gear[slot] = item;
    if (waste) f.dust += RARITY[waste.rarity]!.dust;
    this.ev.push({ t: "drop", id: f.id, slot, item, worn });
  }
  private finish(win: boolean) {
    const boss = this.boss,
      stage = this.stage,
      wave = this.wave,
      took = this.now - this.waveStart;
    const top = this.active
      .sort((a, b) => b.dmg - a.dmg)
      .slice(0, 3)
      .map((f) => ({ id: f.id, dmg: f.dmg }));
    for (const f of this.active) {
      let exp =
        (boss ? CFG.expBoss : CFG.expWin) * (win ? 1 : CFG.expLossRate) +
        (f.acted ? CFG.expActive : 0);
      if (this.now - f.joined < took / 2) exp *= 0.5;
      if (this.now - f.lastSeen > CFG.fullExpMs) exp *= 0.5;
      if (f.boostMs > 0) exp *= 1 + CFG.boostRate;
      this.addExp(f, exp);
      if (!this.rules.drops) {
        /* chưa bật rơi đồ */
      } else if (win && boss) this.drop(f, DROP_BOSS, true);
      else if (win && this.rng() < CFG.dropWave) this.drop(f, DROP_WAVE, false);
      // Người chỉ ngồi xem: EXP chờ đầy hai cấp thì tự độ kiếp mỗi đợt một lần.
      if (f.level % 10 === 0 && f.exp >= 2 * need(f.level)) this.rite(f);
      this.dirty.add(f.id);
    }
    this.ev.push({ t: "end", win, stage, wave, top });
    if (!win) {
      this.stage = Math.max(1, this.stage - 1);
      this.wave = 0;
      this.hold = CFG.holdWins;
    } else if (boss && this.hold > 0) this.hold--;
    else if (boss) {
      this.stage++;
      this.best = Math.max(this.best, this.stage);
    }
    this.mobs = [];
    this.charge = null;
    this.phase = "rest";
    this.nextWaveAt = Math.max(
      this.now + CFG.restMs,
      this.waveStart + CFG.minWaveMs,
    );
  }

  /** Gọi đều mỗi CFG.tickMs. Trả sự kiện để vẽ; state nằm trong field/mobs. */
  tick(ms = CFG.tickMs): Ev[] {
    this.now += ms;
    for (const f of this.active) {
      if (f.boostMs > 0 && this.phase === "fight")
        f.boostMs = Math.max(0, f.boostMs - ms);
      if (this.now - f.lastSeen > CFG.leaveMs) this.leave(f.id);
    }
    if (this.phase === "rest") {
      if (this.field.size && this.now >= this.nextWaveAt) this.spawn();
    } else this.fight(ms);
    const out = this.ev;
    this.ev = [];
    return out;
  }
  private fight(ms: number) {
    const boss = this.mobs.find((m) => m.kind === "boss");
    // Thiên Kiếm từ quà, có trần mỗi đợt
    if (
      this.swords > 0 &&
      this.giftUsed + CFG.swordShare <= CFG.swordCap + 1e-9 &&
      this.now - this.waveStart > 2000
    ) {
      this.swords--;
      this.giftUsed += CFG.swordShare;
      let d = this.waveMax * CFG.swordShare;
      for (const m of [...this.mobs]) {
        const x = Math.min(d, m.hp);
        d -= x;
        this.wound(m, x);
        if (d <= 0) break;
      }
    }
    if (this.now < this.beastUntil && this.mobs[0]) {
      const p = this.active.reduce((a, f) => a + refDps(f.level), 0);
      this.wound(this.mobs[0], (p * CFG.beastDps * ms) / 1000);
    }
    for (const f of this.active) {
      if (f.hp <= 0) {
        if (this.now >= f.downUntil) {
          f.hp = stats(f).hp * CFG.reviveHp;
          this.ev.push({ t: "up", id: f.id });
        }
        continue;
      }
      if (this.now >= f.nextAtk) {
        f.nextAtk = Math.max(this.now, f.nextAtk + CFG.attackMs);
        this.strike(f, 1, false);
        if (f.school === "moc") {
          const t = this.lowest(1)[0];
          if (t) this.heal(f, t, 0.05);
        }
      }
    }
    if (boss && boss.hp > 0) {
      if (
        this.rules.charge &&
        !this.charge &&
        this.charged < CFG.chargeAt.length &&
        boss.hp / boss.max <= CFG.chargeAt[this.charged]!
      ) {
        this.charged++;
        const n = Math.max(
          1,
          Math.min(
            CFG.chargeNeedMax,
            Math.ceil(this.field.size * CFG.chargeNeed),
          ),
        );
        this.charge = {
          need: n,
          until: this.now + CFG.chargeMs,
          who: new Set(),
        };
        this.ev.push({ t: "charge", need: n, until: this.charge.until });
      }
      if (this.charge) {
        if (this.charge.who.size >= this.charge.need) {
          this.charge = null;
          this.stunUntil = this.now + CFG.stunMs;
          this.ev.push({ t: "break" });
        } else if (this.now >= this.charge.until) {
          this.charge = null;
          this.ev.push({ t: "smash" });
          const t = this.alive();
          this.ev.push({
            t: "hurt",
            from: boss.id,
            to: t.map((f) => f.id),
            dmg: t.map((f) => this.hurt(f, CFG.chargeHit)),
          });
        }
      }
    }
    // Mỗi người chịu đòn như nhau dù sân có 1 hay 40 người. Mốc chuẩn là 5 người:
    // đông hơn thì trúng nhiều người hơn, vắng hơn thì quái ra đòn thưa hơn.
    const n = this.alive().length,
      size = this.field.size;
    if (n)
      for (const m of this.mobs) {
        if (this.now < m.next) continue;
        const k = KINDS[m.kind],
          hits =
            size >= 5
              ? Math.round((k.targets * size) / 5)
              : Math.min(size, k.targets);
        m.next =
          this.now +
          (size >= 5 ? k.every : (k.every * hits * 5) / (k.targets * size));
        if (this.now < this.stunUntil || (m.kind === "boss" && this.charge))
          continue;
        const t = this.targets(hits, k.low);
        this.ev.push({
          t: "hurt",
          from: m.id,
          to: t.map((f) => f.id),
          dmg: t.map((f) =>
            this.hurt(f, k.hit * (m.kind === "boss" ? this.rules.bossHit : 1)),
          ),
        });
      }
    const limit = this.boss ? CFG.bossLimitMs : CFG.waveLimitMs;
    if (!this.mobs.length) this.finish(true);
    else if (!this.alive().length || this.now - this.waveStart > limit)
      this.finish(false);
  }
}

/** "  Đánh ! " -> "danh". Chỉ khớp khi CẢ bình luận là lệnh, để câu chat thường không kích hoạt. */
const ALIAS: Record<string, string> = {
  danh: "danh",
  d: "danh",
  chem: "danh",
  pha: "pha",
  tu: "tu",
  hoi: "tu",
  dan: "tu",
  tuluyen: "tu",
  linhkhi: "tu",
  kiem: "kiem",
  giap: "giap",
  moc: "moc",
  ren: "ren",
  dokiep: "dokiep",
  dotpha: "dokiep",
  tui: "tui",
  xem: "tui",
};
export function parseCommand(text: string): string | undefined {
  const w = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return Object.hasOwn(ALIAS, w) ? ALIAS[w] : undefined;
}
