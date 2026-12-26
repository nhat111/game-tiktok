import { useEffect, useState } from "react";
import type { CombatPacket } from "../../../packages/shared/src/index.ts";
import type { TempleClient } from "./api";

/** Ải, đợt, máu cả đợt và đồng hồ. Sân trống thì hiện tên game như cũ. */
export function BattleHud({ client }: { client: TempleClient }) {
  const [battle, setBattle] = useState<CombatPacket>();
  useEffect(() => client.subscribeCombat(setBattle), [client]);
  if (!battle?.fighters.length)
    return (
      <div className="temple-heading">
        <h2>Đỉnh Linh Sơn</h2>
        <p>Bình luận để vào sân giữ núi.</p>
      </div>
    );
  const { fighting, mobs } = battle;
  const percent = Math.round(battle.hp * 100);
  return (
    <div className="battle-hud" data-testid="battle-hud">
      <div className="battle-line">
        <h2>Ải {battle.stage}</h2>
        <strong>
          {!fighting
            ? "Quái sắp tới"
            : (battle.boss ?? `Đợt ${battle.wave}/${battle.waves}`)}
        </strong>
        <span>{Math.ceil(battle.leftMs / 1000)}s</span>
      </div>
      <div
        className={`battle-bar ${battle.boss ? "is-boss" : ""}`}
        role="progressbar"
        aria-label="Máu quái còn lại"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <p>
        {!fighting
          ? "Gõ tu để hồi máu"
          : battle.boss
            ? "Gõ đánh để ra chiêu mạnh gấp 3"
            : `Còn ${mobs.length} quái · gõ đánh để ra chiêu`}
      </p>
    </div>
  );
}
