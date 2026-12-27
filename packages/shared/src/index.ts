import { z } from "zod";
import type { Kind } from "./combat.ts";

export const actionSchema = z.enum([
  "meditate",
  "elixir",
  "sword",
  "tribulation",
  "vow",
]);
export type Action = z.infer<typeof actionSchema>;

export interface RealmTier {
  index: number;
  id: string;
  name: string;
  minTuVi: number;
  baseChance: number;
  color: string;
}

export const REALMS: readonly RealmTier[] = [
  {
    index: 0,
    id: "pham-nhan",
    name: "Phàm Nhân",
    minTuVi: 0,
    baseChance: 1,
    color: "#cbd5e1",
  },
  {
    index: 1,
    id: "luyen-khi",
    name: "Luyện Khí",
    minTuVi: 10,
    baseChance: 0.95,
    color: "#6ee7b7",
  },
  {
    index: 2,
    id: "truc-co",
    name: "Trúc Cơ",
    minTuVi: 35,
    baseChance: 0.85,
    color: "#38bdf8",
  },
  {
    index: 3,
    id: "kim-dan",
    name: "Kim Đan",
    minTuVi: 80,
    baseChance: 0.75,
    color: "#fbbf24",
  },
  {
    index: 4,
    id: "nguyen-anh",
    name: "Nguyên Anh",
    minTuVi: 160,
    baseChance: 0.65,
    color: "#c084fc",
  },
  {
    index: 5,
    id: "hoa-than",
    name: "Hóa Thần",
    minTuVi: 280,
    baseChance: 0.55,
    color: "#fb7185",
  },
  {
    index: 6,
    id: "hop-the",
    name: "Hợp Thể",
    minTuVi: 450,
    baseChance: 0.5,
    color: "#34d399",
  },
  {
    index: 7,
    id: "dai-thua",
    name: "Đại Thừa",
    minTuVi: 700,
    baseChance: 0.45,
    color: "#fde047",
  },
  {
    index: 8,
    id: "do-kiep",
    name: "Độ Kiếp",
    minTuVi: 1050,
    baseChance: 0.4,
    color: "#e879f9",
  },
  {
    index: 9,
    id: "chan-tien",
    name: "Chân Tiên",
    minTuVi: 1500,
    baseChance: 0.35,
    color: "#fef08a",
  },
] as const;

export function getRealm(index: number): RealmTier {
  const clamped = Math.max(0, Math.min(REALMS.length - 1, Math.floor(index)));
  return REALMS[clamped]!;
}

export function nextRealm(index: number): RealmTier | undefined {
  if (index < REALMS.length - 1) {
    return REALMS[index + 1];
  }
  return undefined;
}

/** Cứ 10 cấp là một cảnh giới: cấp 1 đến 10 là Phàm Nhân, 11 đến 20 là Luyện Khí. */
export const realmOf = (level: number) =>
  Math.max(0, Math.min(REALMS.length - 1, Math.floor((level - 1) / 10)));

export interface CultivatorSummary {
  userId: string;
  userName: string;
  level: number;
  /** 0 đến 1, phần EXP đã có của cấp này. */
  expRatio: number;
  realmIndex: number;
  realmName: string;
}

const base = {
  id: z.string().min(1).max(200),
  timestamp: z.number().int().nonnegative(),
  source: z.enum(["mock", "tiktok", "replay"]),
  user: z.object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(60),
  }),
};

export const liveEventSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("join") }),
  z.object({ ...base, type: z.literal("share") }),
  z.object({
    id: base.id,
    timestamp: base.timestamp,
    source: base.source,
    type: z.literal("audience"),
    count: z.number().int().min(0).max(10000000),
  }),
  z.object({
    ...base,
    type: z.literal("comment"),
    text: z.string().min(1).max(500),
  }),
  z.object({
    ...base,
    type: z.literal("like"),
    count: z.number().int().min(1).max(100000),
  }),
  z.object({ ...base, type: z.literal("follow") }),
  z.object({
    ...base,
    type: z.literal("gift"),
    giftId: z.string().min(1).max(100),
    giftName: z.string().max(100),
    count: z.number().int().min(1).max(100000),
    streakId: z.string().min(1).max(200),
    final: z.boolean(),
  }),
]);
export type LiveEvent = z.infer<typeof liveEventSchema>;

export const narratorVoiceSchema = z.enum([
  "vi-VN-NamMinhNeural",
  "vi-VN-HoaiMyNeural",
]);
export type NarratorVoice = z.infer<typeof narratorVoiceSchema>;

export const settingsSchema = z.object({
  cooldownSeconds: z.number().int().min(0).max(300),
  camera: z.enum(["wide", "close"]),
  autoCamera: z.boolean(),
  ambientVolume: z.number().min(0).max(1),
  ceremonyVolume: z.number().min(0).max(1),
  narratorEnabled: z.boolean().default(true),
  narratorVolume: z.number().min(0).max(1).default(0.85),
  narratorVoice: narratorVoiceSchema.default("vi-VN-NamMinhNeural"),
});
export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  cooldownSeconds: 10,
  camera: "wide",
  autoCamera: false,
  ambientVolume: 0.2,
  ceremonyVolume: 0.45,
  narratorEnabled: true,
  narratorVolume: 0.85,
  narratorVoice: "vi-VN-NamMinhNeural",
};

export const tiktokUsernameSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/^@/, ""))
  .pipe(z.string().regex(/^([\w.]{1,64})?$/));

// signApiKey: omitted keeps the stored key, "" or null clears it.
export const tiktokConfigInputSchema = z.object({
  username: tiktokUsernameSchema,
  signApiKey: z.string().trim().max(200).nullable().optional(),
});
export interface TikTokConfig {
  username: string;
  hasSignKey: boolean;
}

export const mappingSchema = z.object({
  giftId: z.string().min(1).max(100),
  name: z.string().min(1).max(60),
  action: actionSchema,
  intensity: z.number().int().min(1).max(3),
  points: z.number().int().min(1).max(1000),
});
export type GiftMapping = z.infer<typeof mappingSchema>;

export interface Prayer {
  id: number;
  userName: string;
  text: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
}

export interface Visitor {
  id: string;
  name: string;
  slot: number;
  variant: number;
  joinedAt: number;
  action: Action | null;
  actionAt: number;
  expiresAt: number;
  realmIndex: number;
  realmName: string;
  level: number;
}

export interface Ceremony {
  id: string;
  action:
    | Action
    | "tribulation-success"
    | "tribulation-fail"
    | "milestone"
    | "like"
    | "follow"
    | "audience-milestone"
    | "share";
  name: string;
  userId?: string;
  realmName?: string;
  intensity: number;
  count: number;
  at: number;
}

export interface EventRecord {
  id: string;
  type: LiveEvent["type"];
  userName: string;
  source: LiveEvent["source"];
  at: number;
  result: string;
  giftId?: string;
}

export interface ConnectorStatus {
  mode: "mock" | "tiktok";
  state: "connected" | "connecting" | "disconnected" | "error";
  detail: string;
  attempt: number;
}

export interface LeaderboardEntry {
  userId: string;
  userName: string;
  score: number;
}

export interface Announcement {
  id: string;
  at: number;
  sessionId: string;
  kind:
    | "gift"
    | "follow"
    | "share"
    | "audience-milestone"
    | "share-prompt"
    | "breakthrough";
  text: string;
}

export interface Snapshot {
  announcements: Announcement[];
  audience: {
    current: number | null;
    peak: number;
    milestones: number[];
    updatedAt: number | null;
  };
  session: {
    id: string;
    startedAt: number;
    source: "mock" | "tiktok";
    gifts: LeaderboardEntry[];
    participation: LeaderboardEntry[];
  };
  seq: number;
  serverTime: number;
  progress: number;
  milestones: number[];
  totals: {
    visits: number;
    strikes: number;
    meditate: number;
    elixir: number;
    sword: number;
    breakthroughs: number;
    likes: number;
  };
  realms: CultivatorSummary[];
  settings: Settings;
  visitors: Visitor[];
  ceremonies: Ceremony[];
  prayers: Prayer[];
  recent: EventRecord[];
  connector: ConnectorStatus;
  /** Trang chơi chung, do server thêm vào lúc gửi. */
  play?: PlayStatus;
}

export interface AdminSnapshot extends Snapshot {
  mappings: GiftMapping[];
  pendingPrayers: Prayer[];
}

/** Hiệu ứng trong một nhịp đánh. slot là số ghế, -1 là người vừa rời sân. */
export type CombatFx =
  | {
      t: "hit";
      from: number;
      to: number;
      dmg: number;
      crit: boolean;
      skill: boolean;
    }
  | { t: "hurt"; from: number; to: number[] }
  | { t: "heal"; to: number; amount: number }
  | { t: "level"; slot: number; level: number }
  | { t: "wave"; stage: number; wave: number; boss: boolean }
  | { t: "end"; win: boolean; stage: number; boss: boolean; best: string };

/** Gửi 5 lần mỗi giây, tách khỏi Snapshot. */
export interface CombatPacket {
  stage: number;
  wave: number;
  waves: number;
  fighting: boolean;
  boss: string | null;
  /** 0 đến 1, máu còn lại của cả đợt. */
  hp: number;
  /** Đang đánh: thời gian còn lại của đợt. Đang nghỉ: bao lâu nữa quái tới. */
  leftMs: number;
  mobs: { id: number; kind: Kind; hp: number }[];
  /** [số ghế, phần trăm máu] */
  fighters: [number, number][];
  fx: CombatFx[];
}

/** Chỉ số của một người, cho trang chơi chung. Thời gian tính bằng mili giây còn lại. */
export interface FighterStatus {
  name: string;
  slot: number;
  level: number;
  realmName: string;
  exp: number;
  need: number;
  hp: number;
  maxHp: number;
  skillMs: number;
  healMs: number;
  reviveMs: number;
  riteReady: boolean;
}

export interface PlayStatus {
  open: boolean;
  /** Chỉ trang quản trị mới nhận danh sách này. */
  players?: { id: string; name: string; level: number }[];
}
/** Server trả lời riêng cho một người ở trang chơi chung. */
export interface PlayUpdate {
  /** Mã bí mật của nhân vật, trình duyệt giữ lại để lần sau nhận đúng nhân vật. */
  token?: string;
  /** null nghĩa là không còn trên sân. */
  fighter?: FighterStatus | null;
  result?: string;
  error?: string;
}

export type SocketMessage =
  | { type: "play"; play: PlayUpdate }
  | { type: "snapshot"; state: Snapshot | AdminSnapshot }
  | { type: "combat"; combat: CombatPacket };

export const actionLabels: Record<Action, string> = {
  meditate: "Vận công",
  elixir: "Luyện đan",
  sword: "Pháp bảo",
  tribulation: "Độ kiếp",
  vow: "Đạo tâm",
};

export function nextMilestone(progress: number) {
  return progress < 100
    ? 100
    : progress < 250
      ? 250
      : progress < 500
        ? 500
        : (Math.floor(progress / 500) + 1) * 500;
}
