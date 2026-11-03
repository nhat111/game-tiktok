import { useEffect, useRef, useState } from "react";
import { Sparkles, Heart, Eye, Users, Volume2, VolumeX } from "lucide-react";
import {
  actionLabels,
  nextMilestone,
  type Action,
  type Snapshot,
} from "../../../packages/shared/src/index.ts";
import { TempleClient } from "./api";
import { mountGame } from "./game";
import { Soundscape } from "./audio";
import { StreamThanks } from "./Leaderboard";

export function TempleView({
  client,
  state,
  preview = false,
  overlay = false,
}: {
  client: TempleClient;
  state?: Snapshot;
  preview?: boolean;
  overlay?: boolean;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const sound = useRef<Soundscape | undefined>(undefined);
  const [audio, setAudio] = useState(false);
  const [error, setError] = useState("");
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [quietTipIndex, setQuietTipIndex] = useState(0);
  const [prayerSpotlightUntil, setPrayerSpotlightUntil] = useState(0);
  const clockAnchor = useRef<{ serverTime: number; localTime: number } | null>(
    null,
  );

  if (state && clockAnchor.current?.serverTime !== state.serverTime) {
    clockAnchor.current = {
      serverTime: state.serverTime,
      localTime: Date.now(),
    };
  }

  useEffect(() => {
    const game = mountGame(parent.current!, client);
    return () => game.destroy(true);
  }, [client]);

  useEffect(() => {
    if (preview) return;
    sound.current = new Soundscape();
    if (overlay && new URLSearchParams(location.search).get("audio") === "1") {
      void sound.current
        .enable()
        .then(() => setAudio(sound.current?.active ?? false))
        .catch(() => {});
    }
    return () => {
      void sound.current?.destroy();
      sound.current = undefined;
    };
  }, [preview, overlay]);

  useEffect(() => {
    if (state) sound.current?.update(state);
  }, [state, audio]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (
      new URLSearchParams(location.search).has("capture") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = window.setInterval(
      () => setQuietTipIndex((current) => current + 1),
      10000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const milestone = nextMilestone(state?.progress ?? 0);
  const progress = state?.progress ?? 0;
  const currentTime =
    state && clockAnchor.current
      ? clockAnchor.current.serverTime +
        (clockTick - clockAnchor.current.localTime)
      : clockTick;
  const freshCeremonies = (state?.ceremonies ?? []).filter((ceremony) => {
    const age = currentTime - ceremony.at;
    return age >= 0 && age <= 6000;
  });
  const prayer = state?.prayers.at(-1);
  useEffect(() => {
    if (prayer) setPrayerSpotlightUntil(Date.now() + 7000);
  }, [prayer?.id]);
  const freshAnnouncements = (state?.announcements ?? []).filter((item) => {
    const age = currentTime - item.at;
    return age >= 0 && age <= 6000;
  });
  const announcementPriority = (kind: string) =>
    kind === "gift"
      ? 1
      : kind === "audience-milestone" || kind === "breakthrough"
        ? 2
        : 3;
  const bestAnnouncement = [...freshAnnouncements].sort(
    (a, b) =>
      announcementPriority(a.kind) - announcementPriority(b.kind) ||
      b.at - a.at,
  )[0];
  const activeTribulation = freshCeremonies
    .filter(
      (ceremony) =>
        ceremony.action === "tribulation-success" ||
        ceremony.action === "tribulation-fail",
    )
    .sort((a, b) => b.at - a.at)[0];
  const activeMilestone = freshCeremonies
    .filter(
      (ceremony) =>
        ceremony.action === "milestone" ||
        ceremony.action === "audience-milestone",
    )
    .sort((a, b) => b.at - a.at)[0];
  const audienceAge =
    state?.audience.updatedAt != null
      ? currentTime - state.audience.updatedAt
      : Infinity;
  const audienceFresh =
    !!state &&
    client.connected &&
    state.connector.state === "connected" &&
    audienceAge >= 0 &&
    audienceAge <= 30000 &&
    state.audience.current !== null;
  const audienceLabel = audienceFresh
    ? `${state!.audience.current!.toLocaleString("vi-VN")} người xem`
    : "Đang chờ số người xem";

  const activeAction = freshCeremonies
    .slice()
    .reverse()
    .find((c) => c.action in actionLabels);
  const eventAnnouncement = bestAnnouncement;
  const eventKind = activeTribulation
    ? "ceremony"
    : eventAnnouncement?.kind === "gift"
      ? "gift"
      : activeMilestone ||
          eventAnnouncement?.kind === "audience-milestone" ||
          eventAnnouncement?.kind === "breakthrough"
        ? "milestone"
        : eventAnnouncement
          ? "community"
          : activeAction
            ? "action"
            : "quiet";
  const activeCeremony = activeTribulation ?? activeMilestone ?? activeAction;
  let eventTitle = "";
  let eventText = "";
  if (activeTribulation) {
    eventTitle = activeTribulation.name;
    eventText =
      activeTribulation.action === "tribulation-success"
        ? `Đột phá ${activeTribulation.realmName ?? "cảnh giới mới"}!`
        : "Hộ trận cản lôi · +20% cơ duyên";
  } else if (eventAnnouncement?.kind === "gift") {
    eventTitle = "Linh bảo dâng tặng";
    eventText = eventAnnouncement.text;
  } else if (activeMilestone) {
    eventTitle = activeMilestone.name;
    eventText =
      activeMilestone.action === "audience-milestone"
        ? `${activeMilestone.count.toLocaleString("vi-VN")} đạo hữu đồng tu`
        : "Linh mạch tông môn thăng hoa";
  } else if (eventAnnouncement) {
    eventTitle = "Truyền âm Linh Sơn";
    eventText = eventAnnouncement.text;
  } else if (activeAction) {
    eventTitle = activeAction.name;
    eventText = `${actionLabels[activeAction.action as Action]}${activeAction.realmName ? ` · ${activeAction.realmName}` : ""}`;
  }
  const connectionLabel =
    state?.connector.mode === "tiktok"
      ? !client.connected
        ? "Mất kết nối"
        : {
            connected: "TikTok LIVE",
            connecting: "Đang kết nối",
            disconnected: "Mất kết nối",
            error: "Lỗi kết nối",
          }[state.connector.state]
      : "Mô phỏng";

  return (
    <div
      className={`temple-stage ${preview ? "is-preview" : ""} ${overlay ? "is-overlay" : ""}`}
      aria-label="Không gian Đỉnh Linh Sơn"
    >
      <div ref={parent} className="game-canvas" />
      <div className="temple-vignette" />
      <div className="stream-hud" data-testid="stream-hud">
        <div className="temple-top">
          <span className="temple-mark">
            <Sparkles size={20} /> LINH SƠN
          </span>
          <span className="temple-mode">
            <i />
            {connectionLabel}
          </span>
        </div>
        <div className="temple-heading">
          <h2>Đỉnh Linh Sơn</h2>
          <p>Tụ linh vân hải, nhất niệm phi thăng.</p>
        </div>
        <div className="temple-metrics">
          <span className="temple-attendance">
            <Users size={14} /> {state?.visitors.length ?? 0} đạo hữu
          </span>
          <span className="temple-audience" aria-label="Số người xem đồng thời">
            <Eye size={14} />
            <span data-testid="audience-value">{audienceLabel}</span>
          </span>
          <div className="temple-progress">
            <span>Tụ Linh</span>
            <strong data-testid="progress-value">
              {progress.toLocaleString("vi-VN")} /{" "}
              {milestone.toLocaleString("vi-VN")}
            </strong>
            <div
              className="progress-track"
              role="progressbar"
              aria-label="Linh khí tông môn"
              aria-valuemin={0}
              aria-valuemax={milestone}
              aria-valuenow={progress}
            >
              <span
                style={{
                  width: `${Math.min(100, (progress / milestone) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
        <section
          className="stream-information"
          data-testid="stream-information"
          aria-live="polite"
        >
          {!client.connected ? (
            <div className="scene-connection" role="status">
              Đang kết nối lại máy chủ…
            </div>
          ) : eventKind !== "quiet" &&
            !new URLSearchParams(location.search).has("capture") ? (
            eventKind === "community" ? (
              <div
                className="live-announcement"
                role="status"
                key={eventAnnouncement?.id}
              >
                <Sparkles size={19} />
                <span>{eventText}</span>
              </div>
            ) : (
              <div
                className="offering-note"
                key={`${eventKind}-${activeCeremony?.id ?? eventAnnouncement?.id}`}
              >
                <Sparkles size={22} />
                <div>
                  <strong>{eventTitle}</strong>
                  <span
                    data-testid={
                      eventKind === "milestone" &&
                      activeMilestone?.action === "audience-milestone"
                        ? "audience-milestone"
                        : undefined
                    }
                    className={
                      eventKind === "milestone"
                        ? "audience-milestone-banner"
                        : undefined
                    }
                  >
                    {eventText}
                  </span>
                </div>
              </div>
            )
          ) : (
            <>
              {prayer &&
              (clockTick <= prayerSpotlightUntil || quietTipIndex % 2 === 1) ? (
                <div
                  className="public-prayer"
                  aria-label="Lời nguyện được duyệt"
                >
                  <Heart size={15} />
                  <p>
                    <span className="vow-excerpt">“{prayer.text}”</span>
                    <span className="vow-author">{prayer.userName}</span>
                  </p>
                </div>
              ) : (
                <>
                  <StreamThanks state={state} rotation={quietTipIndex} />
                  <p className="stream-comment-guide">
                    Bình luận bất kỳ để nhập môn · <b>!tu</b> vận công ·{" "}
                    <b>!dan</b> luyện đan
                    <span>
                      {quietTipIndex % 2 === 0 ? (
                        <>
                          <b>!dokiep</b> đột phá · <b>!phapbao</b> quà LIVE ·{" "}
                          <b>!daotam</b> chờ duyệt
                        </>
                      ) : (
                        <>Tu luyện miễn phí · lời thề cần chưởng môn duyệt</>
                      )}
                    </span>
                  </p>
                </>
              )}
            </>
          )}
        </section>
      </div>
      {!preview && !overlay && (
        <div className="viewer-audio-control">
          <button
            aria-label={audio ? "Tắt âm thanh" : "Bật âm thanh"}
            onClick={async () => {
              if (audio) {
                await sound.current?.destroy();
                sound.current = new Soundscape();
                setAudio(false);
              } else {
                try {
                  await sound.current?.enable();
                  setAudio(sound.current?.active ?? false);
                } catch {
                  setError("Trình duyệt chưa cho phép âm thanh. Thử bấm lại.");
                }
              }
            }}
          >
            {audio ? <Volume2 /> : <VolumeX />}
          </button>
        </div>
      )}
      {error && (
        <p className="scene-notice" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export const SectView = TempleView;
