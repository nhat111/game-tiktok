import { randomUUID } from "node:crypto";
import {
  defaultSettings,
  actionLabels,
  getRealm,
  realmOf,
  type Action,
  type Announcement,
  type AdminSnapshot,
  type ConnectorStatus,
  type CultivatorSummary,
  type GiftMapping,
  type LiveEvent,
  type LeaderboardEntry,
  type Prayer,
  type Settings,
  type Snapshot,
} from "../../../packages/shared/src/index.ts";
import {
  need,
  newSave,
  parseCommand,
  type Save,
} from "../../../packages/shared/src/combat.ts";
import { Battle, type Rite } from "./battle.ts";
import { Store } from "./store.ts";

/** Dạng cũ, chỉ còn đọc một lần để chuyển người chơi sang bảng players. */
interface LegacyCultivator {
  userId: string;
  userName: string;
  realmIndex?: number;
}

interface DurableState {
  version: 1;
  seq: number;
  progress: number;
  milestones: number[];
  totals: Snapshot["totals"];
  settings: Settings;
  ceremonies: Snapshot["ceremonies"];
  recent: Snapshot["recent"];
  prayers: Prayer[];
  mappings: GiftMapping[];
  cooldowns: Record<string, number>;
  streaks: Record<string, number>;
  announcements: Announcement[];
  thankedStreaks: Record<string, boolean>;
  followThanks: Record<string, number>;
  audience: Snapshot["audience"];
  shareThanks: Record<string, number>;
  lastSharePrompt: number;
  lastAudienceCelebration: number | null;
  prayerId: number;
  session: {
    id: string;
    startedAt: number;
    source: "mock" | "tiktok";
    gifts: Record<string, LeaderboardEntry>;
    participation: Record<string, LeaderboardEntry>;
  };
  prayerCredits: Record<
    string,
    {
      userId: string;
      userName: string;
      sessionId: string;
      source: LiveEvent["source"];
    }
  >;
}

const defaultMappings: GiftMapping[] = [
  {
    giftId: "mock-linh-thach",
    name: "Linh Thạch Hạ Phẩm",
    action: "meditate",
    intensity: 1,
    points: 10,
  },
  {
    giftId: "mock-tien-dan",
    name: "Cửu Chuyển Kim Đan",
    action: "elixir",
    intensity: 2,
    points: 25,
  },
  {
    giftId: "mock-phi-kiem",
    name: "Thái Ất Phi Kiếm",
    action: "sword",
    intensity: 3,
    points: 50,
  },
];

const initial = (now: number): DurableState => ({
  version: 1,
  seq: 0,
  progress: 0,
  milestones: [],
  totals: {
    visits: 0,
    strikes: 0,
    meditate: 0,
    elixir: 0,
    sword: 0,
    breakthroughs: 0,
    likes: 0,
  },
  settings: { ...defaultSettings },
  ceremonies: [],
  recent: [],
  prayers: [],
  mappings: [...defaultMappings],
  cooldowns: {},
  streaks: {},
  announcements: [],
  thankedStreaks: {},
  followThanks: {},
  audience: { current: null, peak: 0, milestones: [], updatedAt: null },
  shareThanks: {},
  lastSharePrompt: now,
  lastAudienceCelebration: null,
  prayerId: 0,
  session: {
    id: randomUUID(),
    startedAt: now,
    source: "mock",
    gifts: {},
    participation: {},
  },
  prayerCredits: {},
});

/** Các lệnh đánh đã mở ở bước 1. Lệnh còn lại trả "not-yet". */
const STEP_1_COMMANDS = ["danh", "pha", "tu", "dokiep"];

export class Engine {
  private state: DurableState;
  connector: ConnectorStatus = {
    mode: "mock",
    state: "connected",
    detail: "Mô phỏng cục bộ",
    attempt: 0,
  };
  readonly battle: Battle;
  /** Lượt ra chiêu và hồi máu từ trang web, gộp lại rồi lưu mỗi 2 giây thay vì mỗi lần bấm. */
  private fromWeb = new Map<
    string,
    { name: string; skill: number; heal: number; visits: number }
  >();
  onChange = () => {};

  constructor(
    readonly store: Store,
    readonly now: () => number = Date.now,
    readonly rng: () => number = Math.random,
  ) {
    this.state = store.load<DurableState>() ?? initial(this.now());
    this.state.session ??= {
      id: randomUUID(),
      startedAt: this.now(),
      source: "mock",
      gifts: {},
      participation: {},
    };
    this.state.prayerCredits ??= {};
    this.state.settings = { ...defaultSettings, ...this.state.settings };
    this.state.announcements ??= [];
    this.state.thankedStreaks ??= {};
    this.state.followThanks ??= {};
    this.state.audience ??= {
      current: null,
      peak: 0,
      milestones: [],
      updatedAt: null,
    };
    this.state.audience.current = null;
    this.state.audience.updatedAt = null;
    this.state.shareThanks ??= {};
    this.state.lastSharePrompt ??= this.state.session.startedAt;
    this.state.lastAudienceCelebration ??= null;
    this.state.totals ??= {
      visits: 0,
      strikes: 0,
      meditate: 0,
      elixir: 0,
      sword: 0,
      breakthroughs: 0,
      likes: 0,
    };
    this.state.totals.visits ??= 0;
    this.state.totals.strikes ??= 0;
    this.state.totals.meditate ??= 0;
    this.state.totals.elixir ??= 0;
    this.state.totals.sword ??= 0;
    this.state.totals.breakthroughs ??= 0;
    this.state.totals.likes ??= 0;

    if (!this.state.mappings?.length) {
      this.state.mappings = [...defaultMappings];
    }
    if (this.state.version !== 1)
      throw new Error("Unsupported database version");
    this.battle = new Battle(
      store,
      this.now,
      this.rng,
      this.state.session.source,
    );
    store.transaction(() => {
      this.migratePlayers();
      store.save(this.state);
    });
  }

  private migratePlayers() {
    const old = this.state as DurableState & {
      cultivators?: Record<string, LegacyCultivator>;
      visitors?: unknown;
    };
    const list: Save[] = Object.values(old.cultivators ?? {}).map((c) =>
      newSave(c.userId, c.userName, "kiem", (c.realmIndex ?? 0) * 10 + 1),
    );
    this.battle.players.put(this.state.session.source, list, this.now());
    delete old.cultivators;
    delete old.visitors;
  }

  private topRealms(): CultivatorSummary[] {
    return this.battle.top(5).map((p) => {
      const realmIndex = realmOf(p.level);
      return {
        userId: p.id,
        userName: p.name,
        level: p.level,
        expRatio: Math.min(1, p.exp / need(p.level)),
        realmIndex,
        realmName: getRealm(realmIndex).name,
      };
    });
  }

  snapshot(admin = false): Snapshot | AdminSnapshot {
    const s = this.state,
      now = this.now();
    const publicState: Snapshot = {
      audience: {
        ...s.audience,
        current:
          s.audience.updatedAt !== null && now - s.audience.updatedAt < 30000
            ? s.audience.current
            : null,
        milestones: [...s.audience.milestones],
      },
      announcements: s.announcements
        .filter(
          (a) =>
            a.sessionId === s.session.id && now - a.at < 30000 && now >= a.at,
        )
        .map((a) => ({ ...a })),
      session: {
        ...s.session,
        gifts: this.top(s.session.gifts),
        participation: this.top(s.session.participation),
      },
      seq: s.seq,
      serverTime: now,
      progress: s.progress,
      milestones: [...s.milestones],
      totals: { ...s.totals },
      realms: this.topRealms(),
      settings: { ...s.settings },
      visitors: this.battle.visitors(),
      ceremonies: s.ceremonies
        .filter((c) => now - c.at < 12000)
        .map((c) => ({ ...c })),
      prayers: s.prayers
        .filter((p) => p.status === "approved")
        .slice(-10)
        .map((p) => ({ ...p })),
      recent: admin ? s.recent.map((r) => ({ ...r })) : [],
      connector: { ...this.connector },
    };
    return admin
      ? {
          ...publicState,
          mappings: structuredClone(s.mappings),
          pendingPrayers: s.prayers
            .filter((p) => p.status === "pending")
            .map((p) => ({ ...p })),
        }
      : publicState;
  }

  announcement(id: string): Announcement | undefined {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    )
      return undefined;
    return this.snapshot().announcements.find((a) => a.id === id);
  }

  private announce(kind: Announcement["kind"], text: string) {
    const now = this.now();
    this.state.announcements = this.state.announcements
      .filter(
        (a) => now - a.at < 30000 && a.sessionId === this.state.session.id,
      )
      .slice(-23);
    this.state.announcements.push({
      id: randomUUID(),
      at: now,
      sessionId: this.state.session.id,
      kind,
      text,
    });
  }

  private safeName(name: string) {
    return (
      [
        ...name
          .normalize("NFC")
          .replace(/[^\p{L}\p{N}\s]/gu, " ")
          .replace(/\s+/g, " ")
          .trim(),
      ]
        .slice(0, 40)
        .join("")
        .trim() || "đồng đạo"
    );
  }

  private top(board: Record<string, LeaderboardEntry>): LeaderboardEntry[] {
    return Object.values(board)
      .sort(
        (a, b) => b.score - a.score || a.userId.localeCompare(b.userId, "en"),
      )
      .slice(0, 5)
      .map((entry) => ({ ...entry }));
  }

  private score(
    board: Record<string, LeaderboardEntry>,
    user: { id: string; name: string },
    points: number,
  ) {
    const entry = Object.hasOwn(board, user.id)
      ? board[user.id]
      : { userId: user.id, userName: user.name, score: 0 };
    entry.userName = user.name;
    entry.score += points;
    Object.defineProperty(board, user.id, {
      value: entry,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  newSession(source = this.connector.mode) {
    this.battle.reset(source);
    this.commit(() => {
      this.state.audience = {
        current: null,
        peak: 0,
        milestones: [],
        updatedAt: null,
      };
      this.state.shareThanks = {};
      this.state.lastSharePrompt = this.now();
      this.state.lastAudienceCelebration = null;
      this.state.announcements = [];
      this.state.thankedStreaks = {};
      this.state.followThanks = {};
      this.state.session = {
        id: randomUUID(),
        startedAt: this.now(),
        source,
        gifts: {},
        participation: {},
      };
    });
  }

  private commit(fn: () => void, notify = true) {
    const previous = structuredClone(this.state);
    try {
      this.store.transaction(() => {
        fn();
        this.state.seq++;
        this.store.save(this.state);
      });
    } catch (error) {
      this.state = previous;
      throw error;
    }
    if (notify) this.onChange();
  }

  /** Phiên này là của buổi live TikTok, kể cả khi vừa mở lại game và chưa nối lại. */
  get isLiveSession() {
    return (
      this.connector.mode === "tiktok" || this.state.session.source === "tiktok"
    );
  }

  private noteFromWeb(
    { id, name }: { id: string; name: string },
    kind: "skill" | "heal" | "visits",
  ) {
    const note = this.fromWeb.get(id) ?? { name, skill: 0, heal: 0, visits: 0 };
    note[kind]++;
    this.fromWeb.set(id, note);
  }
  enterFromWeb(user: { id: string; name: string }) {
    const entry = this.battle.join(user);
    if (entry === "new") this.noteFromWeb(user, "visits");
    return entry;
  }
  actFromWeb(user: { id: string; name: string }, command: string) {
    const result = this.battle.command(user.id, command);
    if (result === "skill" || result === "heal") this.noteFromWeb(user, result);
    return result;
  }
  private saveFromWeb() {
    if (!this.fromWeb.size) return;
    const notes = [...this.fromWeb];
    this.fromWeb.clear();
    this.commit(() => {
      const s = this.state,
        before = s.progress,
        board = s.session.participation;
      for (const [id, { name, skill, heal, visits }] of notes) {
        const points = skill + heal;
        s.totals.visits += visits;
        s.totals.strikes += skill;
        s.totals.meditate += heal;
        s.progress += points;
        if (
          points &&
          s.session.source === "mock" &&
          (Object.hasOwn(board, id) || Object.keys(board).length < 5000)
        )
          this.score(board, { id, name }, points);
      }
      this.checkMilestones(before, s.progress);
    }, false);
  }

  private ceremony(
    action: Snapshot["ceremonies"][number]["action"],
    name: string,
    intensity: number,
    count = 1,
    userId?: string,
    realmName?: string,
  ) {
    this.state.ceremonies.push({
      id: randomUUID(),
      action,
      name,
      intensity,
      count,
      at: this.now(),
      ...(userId !== undefined ? { userId } : {}),
      ...(realmName !== undefined ? { realmName } : {}),
    });
    this.state.ceremonies = this.state.ceremonies
      .filter((c) => this.now() - c.at < 12000)
      .slice(-16);
  }

  /** Sự kiện thử không được vào sân của buổi live TikTok thật. */
  private canFight(event: LiveEvent) {
    const source = this.state.session.source;
    return event.source === source || source === "mock";
  }

  /** Trận đánh chạy bằng nhịp riêng, gọi đều mỗi CFG.tickMs. */
  advance() {
    const { packet, changed, rites } = this.battle.tick();
    if (rites.length) this.commit(() => rites.forEach((r) => this.rite(r)));
    else if (changed) this.onChange();
    return packet;
  }

  private rite({ user, ok, realmIndex }: Rite) {
    const s = this.state,
      realm = getRealm(realmIndex).name,
      points = ok ? 5 : 1;
    this.battle.act(user.id, "tribulation");
    this.score(s.session.participation, user, ok ? 2 : 1);
    s.progress += points;
    if (ok) s.totals.breakthroughs += 1;
    this.ceremony(
      ok ? "tribulation-success" : "tribulation-fail",
      user.name,
      ok && realmIndex >= 3 ? 3 : 2,
      1,
      user.id,
      realm,
    );
    if (ok && realmIndex >= 3)
      this.announce(
        "breakthrough",
        `Chúc mừng đạo hữu ${this.safeName(user.name)} vượt qua thiên kiếp, đột phá cảnh giới ${realm}.`,
      );
    this.checkMilestones(s.progress - points, s.progress);
  }

  ingest(event: LiveEvent) {
    if (this.store.hasEvent(event.id)) return { result: "duplicate" };
    if (event.type === "audience" || event.type === "share") {
      let result = "ignored";
      this.commit(() => {
        const s = this.state,
          now = this.now();
        if (event.source === s.session.source) {
          if (event.type === "audience") {
            const previousPeak = s.audience.peak;
            s.audience.current = event.count;
            s.audience.updatedAt = now;
            s.audience.peak = Math.max(previousPeak, event.count);
            const candidates = [100, 250, 500].filter(
              (n) => n > previousPeak && n <= event.count,
            );
            const last = Math.floor(event.count / 1000) * 1000;
            for (
              let n = Math.max(
                1000,
                Math.floor(previousPeak / 1000 + 1) * 1000,
                last - 63000,
              );
              n <= last;
              n += 1000
            )
              candidates.push(n);
            if (candidates.length) {
              s.audience.milestones = [
                ...s.audience.milestones,
                ...candidates,
              ].slice(-64);
              const milestone = candidates.at(-1)!;
              this.ceremony(
                "audience-milestone",
                `Hội tụ ${milestone} đạo hữu đồng tu`,
                milestone === 100 ? 1 : milestone < 1000 ? 2 : 3,
                milestone,
              );
              this.announce(
                "audience-milestone",
                `Đỉnh Linh Sơn hội tụ ${milestone} đạo hữu cùng ngộ đạo tu tiên.`,
              );
              s.lastAudienceCelebration = now;
            }
            result = "audience";
          } else {
            this.ceremony("share", event.user.name, 1);
            const key = JSON.stringify([event.source, event.user.id]);
            if (
              s.shareThanks[key] === undefined ||
              now - s.shareThanks[key] >= 60000
            ) {
              s.shareThanks[key] = now;
              this.announce(
                "share",
                `Linh Sơn đa tạ đạo hữu ${this.safeName(event.user.name)} đã truyền âm triệu tập đồng đạo.`,
              );
            }
            const keys = Object.keys(s.shareThanks);
            if (keys.length > 20000)
              for (const key of keys.slice(0, keys.length - 20000))
                delete s.shareThanks[key];
            result = "share";
          }
        }
        this.store.record(event, result, now);
      });
      return { result };
    }

    let result = "received";
    this.commit(() => {
      const s = this.state,
        now = this.now();
      // Bình luận bất kỳ hoặc quà là vào sân. Like, follow, vào phòng thì không.
      const entry =
        (event.type === "comment" || event.type === "gift") &&
        this.canFight(event)
          ? this.battle.join(event.user)
          : undefined;
      if (entry === "new") s.totals.visits++;
      let action: Action | undefined,
        count = 1,
        points = 1,
        intensity = 1;

      if (event.type === "comment") {
        const [command, ...words] = event.text.trim().split(/\s+/);
        const normalizedCommand = command.toLowerCase();
        const fightCommand = parseCommand(event.text);

        if (
          normalizedCommand === "!phapbao" ||
          normalizedCommand === "!linhdan"
        ) {
          result = "gift-required";
        } else if (
          normalizedCommand === "!daotam" ||
          normalizedCommand === "!nguyen"
        ) {
          result = this.vow(event, words.join(" ").trim());
        } else if (!fightCommand || !entry) {
          result = "ignored";
        } else if (entry === "full") {
          result = "field-full";
        } else if (!STEP_1_COMMANDS.includes(fightCommand)) {
          result = "not-yet";
        } else {
          result = this.battle.command(event.user.id, fightCommand);
          // Độ kiếp được ghi nhận trong rite(), chung với lúc game tự độ kiếp.
          if (result === "skill" || result === "heal") {
            s.progress += 1;
            if (result === "skill") s.totals.strikes += 1;
            else s.totals.meditate += 1;
            if (event.source === s.session.source)
              this.score(s.session.participation, event.user, 1);
            this.checkMilestones(s.progress - 1, s.progress);
          }
        }
      } else if (event.type === "gift") {
        const key = JSON.stringify([
          event.source,
          event.user.id,
          event.giftId,
          event.streakId,
        ]);
        count = Math.max(0, event.count - (s.streaks[key] ?? 0));
        s.streaks[key] = Math.max(event.count, s.streaks[key] ?? 0);
        if (
          event.final &&
          event.source === s.session.source &&
          !s.thankedStreaks[key]
        ) {
          s.thankedStreaks[key] = true;
          this.announce(
            "gift",
            `Tiên môn đa tạ đạo hữu ${this.safeName(event.user.name)} đã ban tặng ${s.streaks[key]} phần linh bảo trợ đạo.`,
          );
        }
        if (!count) result = "streak-already-counted";
        else {
          const mapping = s.mappings.find((m) => m.giftId === event.giftId);
          action = mapping?.action ?? "elixir";
          points = mapping?.points ?? 1;
          intensity = mapping?.intensity ?? 1;

          if (event.source === s.session.source)
            this.score(s.session.gifts, event.user, points * count);

          // Bước 1: quà chỉ để cảm ơn, chưa đổi cấp hay sức đánh.
          this.battle.act(event.user.id, action);
          s.progress += points * count;
          if (action === "meditate") s.totals.meditate += count;
          else if (action === "elixir") s.totals.elixir += count;
          else if (action === "sword") s.totals.sword += count;

          this.ceremony(
            action,
            event.user.name,
            intensity,
            count,
            event.user.id,
          );
          result = action;
          this.checkMilestones(s.progress - points * count, s.progress);
          action = undefined;
        }
      } else if (event.type === "like") {
        s.totals.likes += event.count;
        this.ceremony("like", event.user.name, 1, event.count, event.user.id);
      } else if (event.type === "follow") {
        this.ceremony("follow", event.user.name, 1, 1, event.user.id);
        const key = JSON.stringify([event.source, event.user.id]);
        if (
          event.source === s.session.source &&
          (s.followThanks[key] === undefined ||
            now - s.followThanks[key] >= 30000)
        ) {
          s.followThanks[key] = now;
          this.announce(
            "follow",
            `Chào mừng đạo hữu ${this.safeName(event.user.name)} bái nhập Đỉnh Linh Sơn tu luyện.`,
          );
        }
      }

      // Memory bounds
      for (const map of [
        s.cooldowns,
        s.streaks,
        s.thankedStreaks,
        s.followThanks,
      ]) {
        const keys = Object.keys(map);
        if (keys.length > 20000)
          for (const key of keys.slice(0, keys.length - 20000)) delete map[key];
      }

      s.prayers = s.prayers
        .filter((p) => p.status === "pending")
        .concat(s.prayers.filter((p) => p.status !== "pending").slice(-500))
        .sort((a, b) => a.id - b.id);
      s.recent = [
        {
          id: event.id,
          type: event.type,
          userName: event.user.name,
          source: event.source,
          at: now,
          result,
          ...(event.type === "gift" ? { giftId: event.giftId } : {}),
        },
        ...s.recent,
      ].slice(0, 40);
      this.store.record(event, result, now);
    });
    return { result };
  }

  private vow(event: LiveEvent & { type: "comment" }, text: string) {
    const s = this.state,
      now = this.now(),
      key = `viewer:${event.user.id}`;
    if (!text) return "empty-prayer";
    if (
      s.cooldowns[key] !== undefined &&
      now - s.cooldowns[key] < s.settings.cooldownSeconds * 1000
    )
      return "cooldown";
    s.cooldowns[key] = now;
    if (s.prayers.filter((p) => p.status === "pending").length >= 200)
      return "prayer-queue-full";
    s.prayers.push({
      id: ++s.prayerId,
      userName: event.user.name,
      text: [...text].slice(0, 240).join(""),
      status: "pending",
      createdAt: now,
    });
    s.prayerCredits[String(s.prayerId)] = {
      userId: event.user.id,
      userName: event.user.name,
      sessionId: s.session.id,
      source: event.source,
    };
    this.battle.act(event.user.id, "vow");
    this.ceremony("vow", event.user.name, 1, 1, event.user.id);
    s.progress += 1;
    this.checkMilestones(s.progress - 1, s.progress);
    return "pending-approval";
  }

  private checkMilestones(previousProgress: number, currentProgress: number) {
    const s = this.state;
    const crossed = [100, 250, 500];
    const latestRepeat = Math.floor(currentProgress / 500) * 500;
    if (latestRepeat >= 1000 && latestRepeat > previousProgress)
      crossed.push(latestRepeat);
    const newMilestones = crossed.filter(
      (n) =>
        n > previousProgress &&
        n <= currentProgress &&
        !s.milestones.includes(n),
    );
    s.milestones.push(...newMilestones);
    s.milestones = [
      ...s.milestones.filter((n) => n <= 500),
      ...s.milestones.filter((n) => n > 500).slice(-64),
    ];
    if (newMilestones.length)
      this.ceremony(
        "milestone",
        `Linh mạch khai mở · ${newMilestones.at(-1)}`,
        3,
      );
  }

  updateSettings(settings: Settings) {
    this.commit(() => {
      this.state.settings = settings;
    });
  }

  updateMappings(mappings: GiftMapping[]) {
    this.commit(() => {
      this.state.mappings = mappings;
    });
  }

  moderate(id: number, status: "approved" | "rejected") {
    const prayer = this.state.prayers.find(
      (p) => p.id === id && p.status === "pending",
    );
    if (!prayer) return false;
    this.commit(() => {
      prayer.status = status;
      const credit = this.state.prayerCredits[String(id)];
      if (status === "approved" && credit) {
        if (
          credit.sessionId === this.state.session.id &&
          credit.source === this.state.session.source
        ) {
          this.score(
            this.state.session.participation,
            { id: credit.userId, name: credit.userName },
            1,
          );
        }
      }
      delete this.state.prayerCredits[String(id)];
    });
    return true;
  }

  tick() {
    this.saveFromWeb();
    const s = this.state,
      now = this.now();
    if (
      this.connector.state !== "connected" ||
      this.connector.mode !== s.session.source ||
      s.audience.current === null ||
      s.audience.current <= 0 ||
      s.audience.updatedAt === null ||
      now - s.audience.updatedAt >= 30000 ||
      now - s.lastSharePrompt < 300000 ||
      (s.lastAudienceCelebration !== null &&
        now - s.lastAudienceCelebration < 20000)
    )
      return;
    this.commit(() => {
      this.state.lastSharePrompt = now;
      this.announce(
        "share-prompt",
        "Mời chư vị đạo hữu chia sẻ truyền âm để hội tụ linh khí cho tông môn.",
      );
    });
  }

  setConnector(status: ConnectorStatus) {
    const changedMode = this.state.session.source !== status.mode;
    this.connector = status;
    if (changedMode) this.newSession(status.mode);
    else
      this.commit(() => {
        if (status.state !== "connected") {
          this.state.audience.current = null;
          this.state.audience.updatedAt = null;
        }
      });
  }

  replay(limit: number) {
    const events = this.store.replayEvents(limit),
      prefix = randomUUID();
    for (const event of events)
      this.ingest({
        ...event,
        id: `${prefix}:${event.id}`.slice(0, 200),
        source: "replay",
        timestamp: this.now(),
        ...(event.type === "gift"
          ? { streakId: `${prefix}:${event.streakId}`.slice(0, 200) }
          : {}),
      });
    return events.length;
  }
}
export { actionLabels };
