import { useEffect, useRef, useState } from "react";
import { Share2, Users } from "lucide-react";
import type { FighterStatus } from "../../../packages/shared/src/index.ts";
import { BattleHud } from "./BattleHud";
import { mountGame } from "./game";
import { SoundButton, useSound } from "./sound";
import { useTemple } from "./useTemple";

const results: Record<string, string> = {
  skill: "Ra chiêu, sát thương gấp 3!",
  heal: "Đã hồi một phần tư máu.",
  down: "Đang trọng thương, chờ đứng dậy.",
  cooldown: "Chiêu chưa hồi xong.",
  "no-target": "Chưa có quái, chờ đợt sau.",
  "not-ready": "Chưa đủ cấp hoặc EXP để độ kiếp.",
  "rite-ok": "Độ kiếp thành công!",
  "rite-fail": "Độ kiếp hụt, lần sau dễ hơn.",
};

/** Safari ở chế độ riêng tư có thể chặn bộ nhớ, khi đó vẫn chơi được nhưng không nhớ nhân vật. */
const memory = {
  get(key: string) {
    try {
      return localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* không lưu được thì thôi */
    }
  },
};

/** Trang chơi chung trên điện thoại. Mọi nút chỉ gửi yêu cầu, server quyết định kết quả. */
export function Play() {
  const { client, state, connected } = useTemple("play");
  const sound = useSound(state);
  const canvas = useRef<HTMLDivElement>(null);
  const token = useRef(memory.get("choi-ma"));
  const playing = useRef(false);
  const [name, setName] = useState(() => memory.get("choi-ten"));
  const [seen, setSeen] = useState<{ fighter: FighterStatus; at: number }>();
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const fighter = seen?.fighter;
  const left = (ms: number) =>
    seen ? Math.max(0, Math.ceil((ms - (now - seen.at)) / 1000)) : 0;

  useEffect(() => {
    const game = mountGame(canvas.current!, client);
    client.onPlay = (update) => {
      if (update.token) {
        token.current = update.token;
        memory.set("choi-ma", update.token);
      }
      if (update.fighter) {
        playing.current = true;
        client.mySlot = update.fighter.slot;
        setSeen({ fighter: update.fighter, at: Date.now() });
      } else if (update.fighter === null) {
        playing.current = false;
        client.mySlot = undefined;
        setSeen(undefined);
      }
      if (update.error) setMessage(update.error);
      else if (update.result) setMessage(results[update.result] ?? "");
      else if (update.token) setMessage("");
    };
    return () => {
      client.onPlay = undefined;
      game.destroy(true);
    };
  }, [client]);

  const join = () =>
    client.sendPlay({
      type: "join",
      name: name.trim(),
      ...(token.current ? { token: token.current } : {}),
    });

  // Có mạng lại hoặc vừa mở khoá máy: nhận lại nhân vật đang chơi dở.
  useEffect(() => {
    if (connected && playing.current) join();
  }, [connected]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  async function invite() {
    const url = `${location.origin}/choi`;
    try {
      if (navigator.share)
        await navigator.share({ title: "Giữ núi Linh Sơn", url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage("Đã sao chép link, gửi cho bạn bè nhé.");
      }
    } catch {
      /* người chơi bấm huỷ */
    }
  }

  const closed = !!state && !state.play?.open;
  const ready = connected && !closed;
  const down = !!fighter && fighter.hp <= 0;
  const skill = left(fighter?.skillMs ?? 0);
  const heal = left(fighter?.healMs ?? 0);
  const count = state?.visitors.length ?? 0;
  const status = !connected
    ? "Đang kết nối máy chủ…"
    : closed
      ? "Trang chơi chung đang đóng, chờ chủ game mở lại."
      : down
        ? `Trọng thương, đứng dậy sau ${left(fighter.reviveMs) || 1} giây.`
        : message;

  return (
    <main className="play">
      <section className="play-scene" aria-label="Trận đánh">
        {/* Càng nhiều hàng người thì kéo cảnh lên càng cao để thấy đủ chân hàng cuối. */}
        <div
          ref={canvas}
          className="play-canvas"
          style={{ bottom: count > 15 ? 0 : count > 10 ? "-22cqw" : "-37cqw" }}
        />
        <BattleHud client={client} />
        {ready && !count && (
          <div className="empty-field">
            <strong>Sân đang trống</strong>
            <p>
              Nhập tên ở dưới rồi bấm <b>Vào sân</b>. Quái tới ngay sau đó.
            </p>
          </div>
        )}
      </section>

      <section className="play-panel">
        {fighter ? (
          <>
            <div className="play-me">
              <strong>{fighter.name}</strong>
              <span>
                Cấp {fighter.level} · {fighter.realmName}
              </span>
            </div>
            <Meter
              label="Máu"
              value={fighter.hp}
              max={fighter.maxHp}
              className={fighter.hp < fighter.maxHp * 0.35 ? "is-low" : "is-hp"}
            />
            <Meter
              label="EXP"
              value={Math.min(fighter.exp, fighter.need)}
              max={fighter.need}
              className="is-exp"
            />
            <div className="play-actions">
              <button
                className="is-main"
                disabled={!ready || down || skill > 0}
                onClick={() => client.sendPlay({ type: "act", act: "danh" })}
              >
                Đánh
                <small>{skill ? `chờ ${skill} giây` : "ra chiêu"}</small>
              </button>
              <button
                disabled={!ready || down || heal > 0}
                onClick={() => client.sendPlay({ type: "act", act: "tu" })}
              >
                Tu<small>{heal ? `chờ ${heal} giây` : "hồi máu"}</small>
              </button>
              <button
                disabled={!ready || !fighter.riteReady}
                onClick={() => client.sendPlay({ type: "act", act: "dokiep" })}
              >
                Độ kiếp
                <small>
                  {fighter.riteReady
                    ? "sẵn sàng"
                    : fighter.level >= 100
                      ? "đã hết cấp"
                      : fighter.level % 10
                        ? `cần cấp ${Math.ceil(fighter.level / 10) * 10}`
                        : "chờ đủ EXP"}
                </small>
              </button>
            </div>
          </>
        ) : (
          <form
            className="play-join"
            onSubmit={(event) => {
              event.preventDefault();
              memory.set("choi-ten", name.trim());
              join();
            }}
          >
            <label htmlFor="play-name">Tên của bạn trên sân</label>
            <input
              id="play-name"
              value={name}
              maxLength={16}
              autoComplete="off"
              enterKeyHint="go"
              placeholder="Ví dụ: Bông"
              onChange={(event) => setName(event.target.value)}
            />
            <button disabled={!ready || name.trim().length < 2}>Vào sân</button>
          </form>
        )}
        <p className="play-message" role="status">
          {status}
        </p>
        <div className="play-tools">
          <button type="button" onClick={() => void invite()}>
            <Share2 size={18} /> Mời bạn bè
          </button>
          <SoundButton {...sound} />
          <span aria-label={`${count} người trên sân`}>
            <Users size={16} /> {count}
          </span>
        </div>
        {sound.error && <p role="alert">{sound.error}</p>}
      </section>
    </main>
  );
}

function Meter({
  label,
  value,
  max,
  className,
}: {
  label: string;
  value: number;
  max: number;
  className: string;
}) {
  return (
    <div className={`play-meter ${className}`}>
      <span>{label}</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <i style={{ width: `${Math.min(100, (100 * value) / max)}%` }} />
      </div>
      <b>
        {value.toLocaleString("vi-VN")}/{max.toLocaleString("vi-VN")}
      </b>
    </div>
  );
}
