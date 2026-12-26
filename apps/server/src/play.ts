import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import type {
  PlayStatus,
  PlayUpdate,
} from "../../../packages/shared/src/index.ts";
import { CFG } from "../../../packages/shared/src/combat.ts";
import type { Engine } from "./engine.ts";
import { checkName, sameNameKey } from "./names.ts";

export const PLAY_LIMITS = {
  /** Mỗi kết nối: gửi dồn được 8 lần, sau đó 0,4 giây một lần. */
  burst: 8,
  refillMs: 400,
  /** Gửi quá mức chừng này lần thì ngắt kết nối. */
  strikes: 20,
  // Người chung wifi hoặc chung mạng di động có cùng địa chỉ, nên mức theo địa chỉ để rộng hơn.
  addressBurst: 40,
  addressRefillMs: 80,
  playersPerAddress: 8,
  joinsPerAddress: 10,
  joinsInAll: 60,
  joinWindowMs: 60_000,
  /** Mất mạng hoặc khoá máy: giữ chỗ chừng này rồi mới rời sân. */
  graceMs: 20_000,
  kickMs: 5 * 60_000,
};
const FILL_TO = 5;
const BOT_NAMES = ["Vân Tiêu", "Thanh Huyền", "Lăng Phong", "Lạc Tuyết"];
export const isWebPlayer = (id: string) => id.startsWith("web:");
const isBot = (id: string) => id.startsWith("bot:");

const messageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("join"),
    name: z.string().max(100),
    token: z.string().max(100).optional(),
  }),
  z.strictObject({
    type: z.literal("act"),
    act: z.enum(["danh", "tu", "dokiep"]),
  }),
]);

/**
 * Địa chỉ của người mở trang. Sau proxy của Render thì chỉ biết qua header, mà header có thể bị giả,
 * nên mức giới hạn chung (40 chỗ trên sân, tổng số lượt vào, tổng số kết nối) không dựa vào giá trị này.
 */
export function addressOf(req: IncomingMessage, proxied: boolean) {
  const header = (name: string) =>
    String(req.headers[name] ?? "")
      .split(",")[0]!
      .trim()
      .slice(0, 64);
  const address =
    (proxied &&
      (header("true-client-ip") ||
        header("cf-connecting-ip") ||
        header("x-forwarded-for"))) ||
    req.socket.remoteAddress ||
    "?";
  // Một nhà dùng IPv6 có cả dải /64, nên tính chung bốn nhóm đầu.
  return address.includes(":") && !address.includes(".")
    ? address.split(":").slice(0, 4).join(":")
    : address;
}

/** Thùng đựng lượt gửi: đầy dần theo thời gian, mỗi lần gửi lấy ra một lượt. */
class Bucket {
  private left: number;
  constructor(
    private readonly size: number,
    private readonly refillMs: number,
    private at: number,
  ) {
    this.left = size;
  }
  private fill(now: number) {
    this.left = Math.min(
      this.size,
      this.left + (now - this.at) / this.refillMs,
    );
    this.at = now;
  }
  take(now: number) {
    this.fill(now);
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
  isFull(now: number) {
    this.fill(now);
    return this.left >= this.size;
  }
}

export interface PlayConnection {
  readonly address: string;
  readonly send: (update: PlayUpdate) => void;
  readonly close: () => void;
  readonly bucket: Bucket;
  strikes: number;
  id?: string;
}

/**
 * Người chơi vào từ trang web, không cần mật khẩu. Mỗi kết nối chỉ điều khiển được nhân vật của mã
 * bí mật mà nó giữ, và chỉ bằng ba lệnh: đánh, tu, độ kiếp.
 */
export class PublicPlay {
  private connections = new Set<PlayConnection>();
  private buckets = new Map<string, Bucket>();
  private joins = new Map<string, Bucket>();
  private allJoins: Bucket;
  /** Nhân vật đang đứng trên sân được mở từ địa chỉ nào. */
  private homes = new Map<string, string>();
  private leaving = new Map<string, number>();
  private kickedPlayers = new Set<string>();
  private kickedAddresses = new Map<string, number>();
  private bots: string[] = [];
  private wanted: boolean;

  constructor(
    private readonly engine: Engine,
    openByDefault: boolean,
  ) {
    const saved = engine.store.getConfig("play.open");
    this.wanted = saved === undefined ? openByDefault : saved === "1";
    this.allJoins = this.joinBucket(PLAY_LIMITS.joinsInAll);
  }

  private get now() {
    return this.engine.now();
  }
  private get battle() {
    return this.engine.battle;
  }
  private joinBucket(size: number) {
    return new Bucket(size, PLAY_LIMITS.joinWindowMs / size, this.now);
  }

  /** Đang live TikTok thì sân dành cho người xem live. */
  get open() {
    return this.wanted && !this.engine.isLiveSession;
  }
  setOpen(open: boolean) {
    this.wanted = open;
    this.engine.store.setConfig("play.open", open ? "1" : "0");
    this.tick();
    this.engine.onChange();
  }

  status(admin: boolean): PlayStatus {
    return {
      open: this.open,
      ...(admin
        ? {
            players: this.battle
              .visitors()
              .filter((v) => isWebPlayer(v.id))
              .map(({ id, name, level }) => ({ id, name, level })),
          }
        : {}),
    };
  }

  connect(
    address: string,
    send: PlayConnection["send"],
    close: PlayConnection["close"],
  ) {
    const connection: PlayConnection = {
      address,
      send,
      close,
      bucket: new Bucket(PLAY_LIMITS.burst, PLAY_LIMITS.refillMs, this.now),
      strikes: 0,
    };
    this.connections.add(connection);
    return connection;
  }

  disconnect(connection: PlayConnection) {
    this.connections.delete(connection);
    const { id } = connection;
    if (id && this.battle.has(id) && !this.isWatched(id))
      this.leaving.set(id, this.now + PLAY_LIMITS.graceMs);
  }
  private isWatched(id: string) {
    return [...this.connections].some((c) => c.id === id);
  }

  receive(connection: PlayConnection, raw: string) {
    if (!this.connections.has(connection)) return;
    const { address } = connection;
    let shared = this.buckets.get(address);
    if (!shared) {
      shared = new Bucket(
        PLAY_LIMITS.addressBurst,
        PLAY_LIMITS.addressRefillMs,
        this.now,
      );
      this.buckets.set(address, shared);
    }
    if (!connection.bucket.take(this.now) || !shared.take(this.now)) {
      if (++connection.strikes === 1)
        connection.send({ error: "Bạn bấm nhanh quá, chờ một chút." });
      else if (connection.strikes > PLAY_LIMITS.strikes) connection.close();
      return;
    }
    if (raw === "ping") return;
    let message: z.infer<typeof messageSchema>;
    try {
      message = messageSchema.parse(JSON.parse(raw));
    } catch {
      connection.send({ error: "Yêu cầu không hợp lệ." });
      return;
    }
    connection.send(
      message.type === "join"
        ? this.join(connection, message.name, message.token)
        : this.act(connection, message.act),
    );
  }

  private join(
    connection: PlayConnection,
    rawName: string,
    given?: string,
  ): PlayUpdate {
    const { address } = connection;
    if (!this.open)
      return {
        fighter: null,
        error: "Chủ game đang tạm đóng trang chơi chung.",
      };
    if (connection.id && this.battle.has(connection.id))
      return { fighter: this.battle.status(connection.id) };

    // Mã nhân vật tính từ mã bí mật. Ai cũng thấy mã nhân vật, nhưng không suy ngược ra mã bí mật được.
    const token =
      given && /^[\w-]{43}$/.test(given)
        ? given
        : randomBytes(32).toString("base64url");
    const id = `web:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`;
    if (
      this.kickedPlayers.has(id) ||
      (this.kickedAddresses.get(address) ?? 0) > this.now
    )
      return { fighter: null, error: "Bạn vừa bị mời ra, thử lại sau 5 phút." };

    if (this.battle.has(id)) {
      // Mở lại trang hoặc có mạng lại: nhận lại đúng nhân vật đang đứng.
      connection.id = id;
      this.leaving.delete(id);
      return { token, fighter: this.battle.status(id) };
    }
    const checked = checkName(rawName);
    if ("error" in checked) return { fighter: null, error: checked.error };
    const { name } = checked;
    const here = this.battle.visitors();
    if (here.some((v) => sameNameKey(v.name) === sameNameKey(name)))
      return {
        fighter: null,
        error: "Trên sân đã có người tên này, chọn tên khác.",
      };
    const neighbours = here.filter((v) => this.homes.get(v.id) === address);
    let joins = this.joins.get(address);
    if (!joins) {
      joins = this.joinBucket(PLAY_LIMITS.joinsPerAddress);
      this.joins.set(address, joins);
    }
    if (
      neighbours.length >= PLAY_LIMITS.playersPerAddress ||
      !joins.take(this.now)
    )
      return {
        fighter: null,
        error: "Mạng của bạn đang có quá nhiều người vào, chờ một phút.",
      };
    if (!this.allJoins.take(this.now))
      return {
        fighter: null,
        error: "Đang có quá đông người vào cùng lúc, chờ một phút.",
      };
    if (this.engine.enterFromWeb({ id, name }) === "full")
      return {
        fighter: null,
        error: `Sân đã đủ ${CFG.maxField} người, chờ có người ra rồi thử lại.`,
      };
    connection.id = id;
    this.homes.set(id, address);
    this.leaving.delete(id);
    this.fillWithBots();
    this.engine.onChange();
    return { token, fighter: this.battle.status(id) };
  }

  private act(
    connection: PlayConnection,
    act: "danh" | "tu" | "dokiep",
  ): PlayUpdate {
    const { id } = connection;
    const fighter = id && this.open ? this.battle.status(id) : null;
    if (!id || !fighter)
      return { fighter: null, error: "Bạn chưa ở trên sân." };
    const result = this.engine.actFromWeb({ id, name: fighter.name }, act);
    return { result, fighter: this.battle.status(id) };
  }

  /** Mời một người ra: mã đó không vào lại được, và mạng đó chờ 5 phút mới có người vào thêm. */
  kick(id: string) {
    if (!isWebPlayer(id) || !this.battle.has(id)) return false;
    const address = this.homes.get(id);
    this.kickedPlayers.add(id);
    if (address)
      this.kickedAddresses.set(address, this.now + PLAY_LIMITS.kickMs);
    this.remove(id, "Chủ game đã mời bạn ra khỏi sân.");
    this.engine.onChange();
    return true;
  }

  private remove(id: string, reason: string) {
    this.battle.leave(id);
    this.homes.delete(id);
    this.leaving.delete(id);
    for (const connection of this.connections)
      if (connection.id === id) {
        connection.id = undefined;
        connection.send({ fighter: null, error: reason });
      }
  }

  /** Sân vắng thì thêm người máy cho đủ 5, người thật vào thì người máy nhường chỗ. */
  private fillWithBots() {
    const real = this.battle.visitors().filter((v) => !isBot(v.id));
    const count = real.some((v) => isWebPlayer(v.id))
      ? Math.max(0, FILL_TO - real.length)
      : 0;
    while (this.bots.length > count) this.battle.leave(this.bots.pop()!);
    BOT_NAMES.slice(0, count).forEach((name, i) => {
      const id = `bot:${i}`;
      // Đứng yên 8 phút hoặc đổi phiên thì người máy cũng rời sân, nên mỗi lần đều xem lại.
      if (!this.battle.has(id)) this.battle.join({ id, name: `${name} (máy)` });
      if (!this.bots.includes(id)) this.bots.push(id);
    });
  }

  /** Gọi mỗi giây. */
  tick() {
    const { now } = this;
    const before = this.battle.visitors().length;
    if (!this.open)
      for (const { id } of this.battle.visitors())
        if (isWebPlayer(id))
          this.remove(id, "Chủ game đang tạm đóng trang chơi chung.");
    for (const [id, at] of this.leaving)
      if (now >= at) this.remove(id, "Bạn đã rời sân.");
    this.fillWithBots();
    for (const id of this.bots)
      if (this.engine.rng() < 0.12) {
        const bot = this.battle.status(id);
        if (bot)
          this.battle.command(id, bot.hp < bot.maxHp / 2 ? "tu" : "danh");
      }
    for (const connection of this.connections) {
      const { id } = connection;
      if (!id) continue;
      const fighter = this.battle.status(id);
      if (fighter) connection.send({ fighter });
      else this.remove(id, "Bạn đã rời sân vì lâu không bấm gì. Vào lại nhé.");
    }
    if (this.battle.visitors().length !== before) this.engine.onChange();

    for (const id of this.homes.keys())
      if (!this.battle.has(id)) this.homes.delete(id);
    for (const map of [this.buckets, this.joins])
      for (const [address, bucket] of map)
        if (bucket.isFull(now)) map.delete(address);
    for (const [address, until] of this.kickedAddresses)
      if (until <= now) this.kickedAddresses.delete(address);
    if (this.kickedPlayers.size > 1000)
      this.kickedPlayers.delete(this.kickedPlayers.values().next().value!);
  }
}
