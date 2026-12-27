import Phaser from "phaser";
import type {
  CombatFx,
  CombatPacket,
} from "../../../packages/shared/src/index.ts";
import { mobSpot, type battleSeat } from "./discipleLayout";

type Seat = ReturnType<typeof battleSeat>;

interface Sheet {
  key: string;
  file: string;
  frame: number;
  idle: number[];
  attack: number;
  hurt: number;
  dead: number;
}
// Bước sau thêm loại quái thì thêm dòng ở đây.
const SHEETS: Record<string, Sheet> = {
  co: {
    key: "quai-co",
    file: "cao-lua.png",
    frame: 48,
    idle: [0, 1],
    attack: 3,
    hurt: 4,
    dead: 5,
  },
  boss: {
    key: "quai-boss",
    file: "ho-vuong.png",
    frame: 112,
    idle: [0],
    attack: 2,
    hurt: 3,
    dead: 4,
  },
};
const sheetOf = (kind: string) => SHEETS[kind] ?? SHEETS.co!;

interface MobArt {
  image: Phaser.GameObjects.Image;
  sheet: Sheet;
  boss: boolean;
  x: number;
  y: number;
  size: number;
  hp: number;
  index: number;
  bornAt: number;
  attackUntil: number;
  hurtUntil: number;
  dead: boolean;
  deadAt: number;
}
interface Ray {
  at: number;
  ms: number;
  x: number;
  y: number;
  toX: number;
  toY: number;
  color: number;
  width: number;
}
interface Pop {
  text: Phaser.GameObjects.Text;
  at: number;
  ms: number;
  y: number;
}

const DEPTH = { shadow: 990, mob: 1000, ray: 2510, bar: 2610, pop: 2700 };
const POPS = 16;
const MAX_RAYS = 60;
const MAX_BODIES = 6;
const SWORD = 0x7dd3fc;
const FIRE = 0xff8a5c;

/** Vẽ quái, tia kiếm, số sát thương và thanh máu từ gói trận đánh. Không tự tính thắng thua. */
export class BattleLayer {
  private scene!: Phaser.Scene;
  private bars!: Phaser.GameObjects.Graphics;
  private rays!: Phaser.GameObjects.Graphics;
  private shadows!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private bannerUntil = 0;
  private mobs = new Map<number, MobArt>();
  private shots: Ray[] = [];
  private pops: Pop[] = [];
  private poses = new Map<number, { pose: number; until: number }>();
  private packet?: CombatPacket;
  private time = 0;

  constructor(private readonly seatOf: (slot: number) => Seat | undefined) {}

  static preload(scene: Phaser.Scene) {
    for (const sheet of Object.values(SHEETS))
      scene.load.spritesheet(sheet.key, `/assets/quai/${sheet.file}`, {
        frameWidth: sheet.frame,
        frameHeight: sheet.frame,
      });
  }

  create(scene: Phaser.Scene) {
    this.scene = scene;
    // Quái là pixel art, phóng to phải giữ cạnh sắc.
    for (const sheet of Object.values(SHEETS))
      if (scene.textures.exists(sheet.key))
        scene.textures
          .get(sheet.key)
          .setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.shadows = scene.add.graphics().setDepth(DEPTH.shadow);
    this.rays = scene.add
      .graphics()
      .setDepth(DEPTH.ray)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.bars = scene.add.graphics().setDepth(DEPTH.bar);
    for (let i = 0; i < POPS; i++)
      this.pops.push({
        text: this.label(34).setDepth(DEPTH.pop).setVisible(false),
        at: 0,
        ms: 0,
        y: 0,
      });
    this.banner = this.label(56)
      .setPosition(540, 540)
      .setDepth(DEPTH.pop + 1)
      .setAlign("center")
      .setWordWrapWidth(960)
      .setVisible(false);
  }

  private label(size: number) {
    return this.scene.add
      .text(0, 0, "", {
        fontFamily: '"Be Vietnam Pro"',
        fontStyle: "600",
        fontSize: `${size}px`,
        color: "#ffffff",
        stroke: "#062021",
        strokeThickness: 8,
      })
      .setOrigin(0.5);
  }

  /** Có người trên sân thì cảnh chuyển sang trận đánh, lò luyện đan ẩn đi. */
  get active() {
    return !!this.packet?.fighters.length;
  }
  /** Khung hình tu sĩ đang ra đòn, hoặc undefined khi ngồi yên. */
  poseOf(slot: number) {
    const pose = this.poses.get(slot);
    return pose && pose.until > this.time ? pose.pose : undefined;
  }
  isDown(slot: number) {
    return !!this.packet?.fighters.some(([s, hp]) => s === slot && hp <= 0);
  }

  receive(packet: CombatPacket) {
    this.packet = packet;
    const alive = new Set(packet.mobs.map((m) => m.id));
    for (const [id, art] of this.mobs)
      if (!alive.has(id) && !art.dead) {
        art.dead = true;
        art.deadAt = this.time;
      }
    // Tab bị ẩn thì update() không chạy để dọn xác quái, nên dọn bớt ở đây.
    const bodies = [...this.mobs].filter(([, art]) => art.dead);
    for (const [id, art] of bodies.slice(0, -MAX_BODIES)) {
      art.image.destroy();
      this.mobs.delete(id);
    }
    packet.mobs.forEach((mob, index) => {
      let art = this.mobs.get(mob.id);
      if (!art) {
        const boss = mob.kind === "boss",
          sheet = sheetOf(mob.kind),
          spot = mobSpot(index, packet.mobs.length, boss);
        art = {
          image: this.scene.add
            .image(spot.x, spot.y, sheet.key, 0)
            .setOrigin(0.5, 1)
            .setDisplaySize(spot.size, spot.size)
            .setDepth(DEPTH.mob + spot.y / 10),
          sheet,
          boss,
          ...spot,
          hp: 1,
          index,
          bornAt: this.time,
          attackUntil: 0,
          hurtUntil: 0,
          dead: false,
          deadAt: 0,
        };
        this.mobs.set(mob.id, art);
      }
      art.hp = mob.hp;
      art.index = index;
    });
    for (const fx of packet.fx) this.play(fx);
  }

  /** Mất kết nối: bỏ hết quái, vì server chạy lại sẽ đếm mã quái từ đầu. */
  clear() {
    for (const art of this.mobs.values()) art.image.destroy();
    this.mobs.clear();
    this.shots = [];
    this.packet = undefined;
  }

  private shoot(ray: Omit<Ray, "at">) {
    if (this.shots.length < MAX_RAYS)
      this.shots.push({ at: this.time, ...ray });
  }
  private pop(text: string, x: number, y: number, color: string, size: number) {
    const free =
      this.pops.find((p) => !p.ms) ??
      this.pops.reduce((a, b) => (a.at <= b.at ? a : b));
    free.at = this.time;
    free.ms = 900;
    free.y = y;
    free.text
      .setText(text)
      .setFontSize(size)
      .setColor(color)
      .setPosition(x, y)
      .setAlpha(1)
      .setVisible(true);
  }
  private say(text: string, ms = 2200) {
    this.banner.setText(text).setVisible(true).setAlpha(1);
    this.bannerUntil = this.time + ms;
  }

  private play(fx: CombatFx) {
    if (fx.t === "hit") {
      const seat = this.seatOf(fx.from),
        mob = this.mobs.get(fx.to);
      if (!seat || !mob) return;
      this.poses.set(fx.from, {
        pose: fx.skill ? 3 : 2,
        until: this.time + (fx.skill ? 700 : 260),
      });
      this.shoot({
        ms: 260,
        x: seat.x,
        y: seat.y - seat.size * 0.8,
        toX: mob.x + (Math.random() - 0.5) * 80,
        toY: mob.y - mob.size * 0.45,
        color: SWORD,
        width: fx.skill ? 20 : 8,
      });
      mob.hurtUntil = this.time + 220;
      // Đòn thường không hiện số: 40 người mà hiện hết thì không đọc được.
      if (fx.skill || fx.crit)
        this.pop(
          fx.dmg.toLocaleString("vi-VN") + (fx.crit ? "!" : ""),
          mob.x + (Math.random() - 0.5) * 160,
          mob.y - mob.size * 0.7,
          fx.skill ? "#fff3b0" : "#ffffff",
          fx.skill ? 56 : 38,
        );
    } else if (fx.t === "hurt") {
      const mob = this.mobs.get(fx.from);
      if (!mob) return;
      mob.attackUntil = this.time + 380;
      for (const slot of fx.to) {
        const seat = this.seatOf(slot);
        if (seat)
          this.shoot({
            ms: 300,
            x: mob.x,
            y: mob.y - mob.size * 0.4,
            toX: seat.x,
            toY: seat.y - seat.size * 0.4,
            color: FIRE,
            width: 8,
          });
      }
    } else if (fx.t === "heal") {
      const seat = this.seatOf(fx.to);
      if (seat)
        this.pop(
          `+${fx.amount.toLocaleString("vi-VN")}`,
          seat.x,
          seat.y - seat.size * 0.6,
          "#86efac",
          34,
        );
    } else if (fx.t === "level") {
      const seat = this.seatOf(fx.slot);
      if (seat)
        this.pop(
          `Cấp ${fx.level}`,
          seat.x,
          seat.y - seat.size * 0.8,
          "#ffd166",
          36,
        );
    } else if (fx.t === "wave") {
      if (fx.boss)
        this.say(`${this.packet?.boss ?? "Yêu Vương"}\nBoss ải ${fx.stage}`);
    } else if (!fx.win) this.say(`Thua ải ${fx.stage}\nCả đội lùi một ải`);
    else if (fx.boss) {
      const best = Array.from(fx.best).slice(0, 18).join("");
      this.say(
        `Qua ải ${fx.stage}${best ? `\nĐánh mạnh nhất: ${best}` : ""}`,
        3000,
      );
    }
  }

  update(time: number, still: boolean, mine?: number) {
    this.time = time;
    this.bars.clear();
    this.rays.clear();
    this.shadows.clear();
    const count = this.packet?.mobs.length ?? 0;

    for (const [id, art] of this.mobs) {
      const { image, sheet } = art;
      if (art.dead) {
        const gone = (time - art.deadAt) / 650;
        if (gone >= 1) {
          image.destroy();
          this.mobs.delete(id);
        } else image.setFrame(sheet.dead).setAlpha(1 - gone);
        continue;
      }
      // Bớt quái thì quái còn lại dồn vào giữa.
      const spot = mobSpot(art.index, count, art.boss);
      art.x += (spot.x - art.x) * (still ? 1 : 0.12);
      art.y += (spot.y - art.y) * (still ? 1 : 0.12);
      const come = still ? 1 : Math.min(1, (time - art.bornAt) / 500);
      const y =
        art.y - (1 - come) * 160 + (still ? 0 : Math.sin(time / 420 + id) * 6);
      const frame =
        time < art.attackUntil
          ? sheet.attack
          : time < art.hurtUntil
            ? sheet.hurt
            : sheet.idle[
                still ? 0 : (Math.floor(time / 380) + id) % sheet.idle.length
              ]!;
      image.setFrame(frame).setPosition(art.x, y).setAlpha(come);
      this.shadows
        .fillStyle(0x062021, 0.33 * come)
        .fillEllipse(art.x, art.y - 6, art.size * 0.64, art.size * 0.14);
      // Máu boss đã có thanh lớn ở phía trên.
      if (!art.boss)
        this.bar(art.x, art.y + 10, 130, 12, art.hp, 0xff7a6b, come);
    }

    for (const [slot, hp] of this.packet?.fighters ?? []) {
      const seat = this.seatOf(slot);
      if (seat)
        this.bar(
          seat.x,
          seat.y + 2,
          seat.size * 0.62,
          8,
          hp / 100,
          hp < 35 ? 0xff7a6b : 0x6ee7b7,
          1,
        );
      if (seat && slot === mine) {
        const top = seat.y - seat.size - (still ? 0 : Math.sin(time / 250) * 6);
        this.bars
          .fillStyle(0x062021, 0.8)
          .fillTriangle(
            seat.x - 30,
            top - 40,
            seat.x + 30,
            top - 40,
            seat.x,
            top,
          )
          .fillStyle(0xfef08a, 1)
          .fillTriangle(
            seat.x - 22,
            top - 36,
            seat.x + 22,
            top - 36,
            seat.x,
            top - 8,
          );
      }
    }

    this.shots = this.shots.filter((ray) => time - ray.at < ray.ms);
    for (const ray of this.shots) {
      const t = (time - ray.at) / ray.ms,
        tail = Math.max(0, t - (ray.width > 10 ? 0.32 : 0.16));
      const at = (k: number): [number, number] => [
        ray.x + (ray.toX - ray.x) * k,
        ray.y + (ray.toY - ray.y) * k,
      ];
      const [x0, y0] = at(tail),
        [x1, y1] = at(t);
      this.rays
        .lineStyle(ray.width, ray.color, 0.9)
        .lineBetween(x0, y0, x1, y1)
        .lineStyle(Math.max(2, ray.width * 0.4), 0xffffff, 1)
        .lineBetween(x0, y0, x1, y1);
    }

    for (const pop of this.pops) {
      if (!pop.ms) continue;
      const t = (time - pop.at) / pop.ms;
      if (t >= 1) {
        pop.ms = 0;
        pop.text.setVisible(false);
      } else pop.text.setY(pop.y - t * 80).setAlpha(1 - t * t);
    }
    if (this.banner.visible) {
      const left = this.bannerUntil - time;
      if (left <= 0) this.banner.setVisible(false);
      else this.banner.setAlpha(Math.min(1, left / 400));
    }
  }

  private bar(
    x: number,
    y: number,
    width: number,
    height: number,
    ratio: number,
    color: number,
    alpha: number,
  ) {
    const full = Math.max(0, Math.min(1, ratio));
    this.bars
      .fillStyle(0x062021, 0.8 * alpha)
      .fillRect(x - width / 2, y, width, height)
      .fillStyle(color, alpha)
      .fillRect(x - width / 2 + 2, y + 2, (width - 4) * full, height - 4);
  }
}
