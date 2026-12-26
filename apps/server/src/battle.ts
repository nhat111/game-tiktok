import {
  CFG,
  Combat,
  STEP_1_RULES,
  newSave,
  stats,
  need,
  toSave,
  type Ev,
} from "../../../packages/shared/src/combat.ts";
import {
  getRealm,
  realmOf,
  type Action,
  type CombatFx,
  type CombatPacket,
  type FighterStatus,
  type Visitor,
} from "../../../packages/shared/src/index.ts";
import { Players, type PlayerSource } from "./players.ts";
import type { Store } from "./store.ts";

interface Seat {
  slot: number;
  joinedAt: number;
  action: Action | null;
  actionAt: number;
}
export interface Rite {
  user: { id: string; name: string };
  ok: boolean;
  realmIndex: number;
}
export interface BattleStep {
  packet: CombatPacket;
  /** Danh sách tu sĩ hoặc cấp vừa đổi, cần gửi lại snapshot. */
  changed: boolean;
  rites: Rite[];
}

// Người mới ngồi gần giữa hàng trước.
const SEAT_ORDER = [2, 1, 3, 0, 4];

/** Giữ trận đánh trong RAM. Chỉ chạm vào SQLite lúc có người vào sân, rời sân và cuối mỗi đợt. */
export class Battle {
  readonly players: Players;
  private combat: Combat;
  private seats = new Map<string, Seat>();
  private source: PlayerSource;

  constructor(
    private readonly store: Store,
    private readonly now: () => number,
    private readonly rng: () => number,
    source: PlayerSource,
  ) {
    this.players = new Players(store);
    this.source = source;
    this.combat = new Combat(rng, STEP_1_RULES);
  }

  /** Phiên mới bắt đầu lại từ ải 1. Người đang đứng được giữ lại, trừ khi đổi giữa mô phỏng và TikTok. */
  reset(source: PlayerSource) {
    const staying =
      source === this.source ? this.combat.active.map(toSave) : [];
    this.flush();
    this.source = source;
    this.combat = new Combat(this.rng, STEP_1_RULES);
    if (!staying.length) this.seats.clear();
    for (const save of staying) this.combat.join(save);
  }

  /** Người máy lấp chỗ trống không được lưu. */
  private sourceOf(id: string) {
    return id.startsWith("web:")
      ? "web"
      : id.startsWith("bot:")
        ? undefined
        : this.source;
  }
  private saved(id: string) {
    const source = this.sourceOf(id);
    return source && this.players.get(source, id);
  }

  has(id: string) {
    return this.combat.field.has(id);
  }
  /** "new" là vừa vào sân, "full" là sân đầy và ai cũng còn mới gõ. */
  join(user: { id: string; name: string }): "new" | "here" | "full" {
    const here = this.combat.field.get(user.id);
    const save =
      here ??
      this.combat.gone.get(user.id) ??
      this.saved(user.id) ??
      newSave(user.id, user.name);
    if (!this.combat.join({ ...save, name: user.name })) return "full";
    if (here) return "here";
    this.dropEmptySeats();
    const taken = new Set([...this.seats.values()].map((seat) => seat.slot));
    let n = 0;
    const slotAt = (i: number) => Math.floor(i / 5) * 5 + SEAT_ORDER[i % 5]!;
    while (taken.has(slotAt(n))) n++;
    this.seats.set(user.id, {
      slot: slotAt(n),
      joinedAt: this.now(),
      action: null,
      actionAt: 0,
    });
    return "new";
  }
  leave(id: string) {
    this.combat.leave(id);
  }
  command(id: string, command: string) {
    return this.combat.command(id, command);
  }
  status(id: string): FighterStatus | null {
    const f = this.combat.field.get(id),
      seat = this.seats.get(id);
    if (!f || !seat) return null;
    const left = (until: number) => Math.max(0, until - this.combat.now);
    return {
      name: f.name,
      slot: seat.slot,
      level: f.level,
      realmName: getRealm(realmOf(f.level)).name,
      exp: Math.floor(f.exp),
      need: need(f.level),
      hp: Math.ceil(Math.max(0, f.hp)),
      maxHp: stats(f).hp,
      skillMs: left(f.skillAt + CFG.skillCdMs),
      healMs: left(f.healAt + CFG.healCdMs),
      reviveMs: f.hp > 0 ? 0 : left(f.downUntil),
      riteReady: f.level % 10 === 0 && f.level < 100 && f.exp >= need(f.level),
    };
  }
  /** Tư thế ngắn trên hình khi tặng quà hoặc gửi lời thề. */
  act(id: string, action: Action) {
    const seat = this.seats.get(id);
    if (seat) Object.assign(seat, { action, actionAt: this.now() });
  }
  private dropEmptySeats() {
    for (const id of this.seats.keys())
      if (!this.combat.field.has(id)) this.seats.delete(id);
  }

  visitors(): Visitor[] {
    const now = this.now();
    return this.combat.active.map((f) => {
      const seat = this.seats.get(f.id)!;
      const realmIndex = realmOf(f.level);
      return {
        id: f.id,
        name: f.name,
        slot: seat.slot,
        variant: seat.slot % 3,
        joinedAt: seat.joinedAt,
        action: seat.action,
        actionAt: seat.actionAt,
        expiresAt: now + CFG.leaveMs - (this.combat.now - f.lastSeen),
        realmIndex,
        realmName: getRealm(realmIndex).name,
        level: f.level,
      };
    });
  }
  top(limit: number) {
    return this.players.top(this.source, limit);
  }

  /** Lưu người vừa rời sân và người vừa đổi chỉ số. Lưu hỏng thì giữ nguyên hàng chờ để lần sau lưu lại. */
  flush() {
    const { gone, dirty, field } = this.combat;
    const list = [...gone.values()];
    for (const id of dirty) {
      const fighter = field.get(id);
      if (fighter) list.push(toSave(fighter));
    }
    if (!list.length) return;
    this.store.transaction(() => {
      for (const save of list) {
        const source = this.sourceOf(save.id);
        if (source) this.players.put(source, [save], this.now());
      }
    });
    gone.clear();
    dirty.clear();
  }

  tick(ms = CFG.tickMs): BattleStep {
    const slots = new Map([...this.seats].map(([id, seat]) => [id, seat.slot]));
    const names = new Map(this.combat.active.map((f) => [f.id, f.name]));
    const events = this.combat.tick(ms);
    const left = this.combat.gone.size > 0;
    if (left || events.some((e) => e.t === "end" || e.t === "rite"))
      this.flush();
    if (left) this.dropEmptySeats();
    return {
      packet: this.packet(events, slots, names),
      changed: left || events.some((e) => e.t === "end" || e.t === "rite"),
      rites: events.flatMap((e) =>
        e.t === "rite"
          ? [
              {
                user: { id: e.id, name: names.get(e.id) ?? e.id },
                ok: e.ok,
                realmIndex: realmOf(e.level),
              },
            ]
          : [],
      ),
    };
  }

  private packet(
    events: Ev[],
    slots: Map<string, number>,
    names: Map<string, string>,
  ): CombatPacket {
    const c = this.combat;
    const fighting = c.phase === "fight";
    const limit = c.boss ? CFG.bossLimitMs : CFG.waveLimitMs;
    return {
      stage: c.stage,
      wave: c.wave,
      waves: CFG.wavesPerStage,
      fighting,
      boss: (fighting && c.mobs.find((m) => m.kind === "boss")?.name) || null,
      hp:
        fighting && c.waveMax
          ? c.mobs.reduce((sum, m) => sum + m.hp, 0) / c.waveMax
          : 0,
      leftMs: Math.max(
        0,
        fighting ? limit - (c.now - c.waveStart) : c.nextWaveAt - c.now,
      ),
      mobs: c.mobs.map((m) => ({
        id: m.id,
        kind: m.kind,
        hp: Math.max(0, Math.round((m.hp / m.max) * 1000) / 1000),
      })),
      fighters: c.active.map((f) => [
        this.seats.get(f.id)!.slot,
        Math.round((100 * Math.max(0, f.hp)) / stats(f).hp),
      ]),
      fx: events.flatMap((e): CombatFx[] => {
        // Trong gói chỉ có số ghế, không có mã người xem.
        const slot = (id: string) => slots.get(id) ?? -1;
        switch (e.t) {
          case "hit":
            return [
              {
                t: "hit",
                from: slot(e.from),
                to: e.to,
                dmg: e.dmg,
                crit: e.crit,
                skill: e.skill,
              },
            ];
          case "hurt":
            return [{ t: "hurt", from: e.from, to: e.to.map(slot) }];
          case "heal":
            return [{ t: "heal", to: slot(e.to), amount: e.amount }];
          case "level":
            return [{ t: "level", slot: slot(e.id), level: e.level! }];
          case "wave":
            return [{ t: "wave", stage: e.stage, wave: e.wave, boss: e.boss }];
          case "end":
            return [
              {
                t: "end",
                win: e.win,
                stage: e.stage,
                boss: e.wave === CFG.wavesPerStage,
                best: e.top[0]?.dmg ? (names.get(e.top[0].id) ?? "") : "",
              },
            ];
          default:
            return [];
        }
      }),
    };
  }
}
