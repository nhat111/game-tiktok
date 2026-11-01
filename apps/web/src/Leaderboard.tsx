import { useEffect, useState } from "react";
import type {
  CultivatorSummary,
  LeaderboardEntry,
  Snapshot,
} from "../../../packages/shared/src/index.ts";

type BoardKind = "gifts" | "participation" | "realms";

const titles: Record<BoardKind, string> = {
  gifts: "Công huân · linh bảo",
  participation: "Tinh tấn · tu luyện",
  realms: "Phong thần · cảnh giới",
};

function LeaderboardRows({
  entries,
  limit = 5,
}: {
  entries: LeaderboardEntry[];
  limit?: number;
}) {
  if (!entries.length) {
    return <p className="thanks-empty">Chưa có lượt ghi nhận trong phiên.</p>;
  }
  return (
    <ol className="thanks-list">
      {entries.slice(0, limit).map((entry, index) => (
        <li key={entry.userId}>
          <span className="thanks-rank">{index + 1}</span>
          <span className="thanks-name">{entry.userName}</span>
          <strong>{entry.score.toLocaleString("vi-VN")}</strong>
        </li>
      ))}
    </ol>
  );
}

function RealmRows({ realms }: { realms: CultivatorSummary[] }) {
  if (!realms.length) {
    return <p className="thanks-empty">Chưa có lượt ghi nhận trong phiên.</p>;
  }
  return (
    <ol className="thanks-list">
      {realms.slice(0, 3).map((cultivator, index) => (
        <li key={cultivator.userId}>
          <span className="thanks-rank">{index + 1}</span>
          <span className="thanks-name">
            {cultivator.userName}
            <small className="stream-realm-name">{cultivator.realmName}</small>
          </span>
          <strong>{cultivator.tuVi.toLocaleString("vi-VN")}</strong>
        </li>
      ))}
    </ol>
  );
}

/** Compact stream board (Thiên Bảng); rotates across 3 views when motion is permitted */
export function StreamThanks({ state }: { state?: Snapshot }) {
  const [kind, setKind] = useState<BoardKind>("gifts");

  useEffect(() => {
    const timer = window.setInterval(() => {
      setKind((current) =>
        current === "gifts"
          ? "participation"
          : current === "participation"
            ? "realms"
            : "gifts",
      );
    }, 10000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className="stream-thanks" aria-label="Bảng tri ân">
      <div className="stream-thanks-heading">
        <strong>Thiên Bảng</strong>
        <span>{titles[kind]}</span>
      </div>
      {kind === "realms" ? (
        <RealmRows realms={state?.realms ?? []} />
      ) : (
        <LeaderboardRows
          limit={3}
          entries={
            kind === "gifts"
              ? (state?.session.gifts ?? [])
              : (state?.session.participation ?? [])
          }
        />
      )}
      <small>
        {state?.session.source === "tiktok"
          ? "Phiên TikTok LIVE"
          : "Phiên mô phỏng"}
      </small>
    </section>
  );
}

export function AdminLeaderboards({ state }: { state?: Snapshot }) {
  const realms = state?.realms ?? [];

  return (
    <section
      className="panel admin-thanks"
      aria-labelledby="admin-thanks-title"
    >
      <div className="panel-heading">
        <h2 id="admin-thanks-title">Thiên Bảng Phiên LIVE</h2>
        <span className="tag">
          {state?.session.source === "tiktok" ? "TikTok LIVE" : "Mô phỏng"}
        </span>
      </div>
      <p className="description">
        Phiên bắt đầu{" "}
        {state
          ? new Date(state.session.startedAt).toLocaleString("vi-VN")
          : "—"}
        . Điểm cống hiến tính theo điểm linh bảo và công phu tu luyện đã cấu
        hình.
      </p>
      <div className="admin-thanks-columns">
        <div>
          <h3>Công huân · linh bảo</h3>
          <LeaderboardRows entries={state?.session.gifts ?? []} />
        </div>
        <div>
          <h3>Tinh tấn · tu luyện</h3>
          <LeaderboardRows entries={state?.session.participation ?? []} />
        </div>
        <div>
          <h3>Bảng Phong Thần Cảnh Giới</h3>
          {!realms.length ? (
            <p className="thanks-empty">Chưa có đệ tử nhập bảng.</p>
          ) : (
            <ol className="thanks-list">
              {realms.slice(0, 5).map((entry, idx) => (
                <li key={entry.userId}>
                  <span className="thanks-rank">{idx + 1}</span>
                  <span className="thanks-name">
                    {entry.userName}
                    <small
                      style={{
                        display: "block",
                        fontSize: "11px",
                        color: "#16534e",
                      }}
                    >
                      {entry.realmName} ·{" "}
                      {Math.round(entry.breakthroughChance * 100)}%
                    </small>
                  </span>
                  <strong>{entry.tuVi.toLocaleString("vi-VN")}</strong>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
