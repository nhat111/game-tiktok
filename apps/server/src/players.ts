import { newSave, type Save } from "../../../packages/shared/src/combat.ts";
import type { Store } from "./store.ts";

export type PlayerSource = "mock" | "tiktok";
interface Row {
  id: string;
  name: string;
  level: number;
  exp: number;
  data: string;
}

/** Người chơi nằm ở bảng riêng, chỉ ghi những người vừa đánh chứ không ghi lại cả phòng mỗi sự kiện. */
export class Players {
  constructor(private readonly store: Store) {}

  private toSave(row: Row): Save {
    const fresh = newSave(row.id, row.name);
    const data = JSON.parse(row.data) as Partial<Save>;
    return {
      ...fresh,
      ...data,
      up: { ...fresh.up, ...data.up },
      id: row.id,
      name: row.name,
      level: row.level,
      exp: row.exp,
    };
  }
  get(source: PlayerSource, id: string): Save | undefined {
    const row = this.store.db
      .prepare(
        "SELECT id,name,level,exp,data FROM players WHERE source=? AND id=?",
      )
      .get(source, id) as Row | undefined;
    return row && this.toSave(row);
  }
  top(source: PlayerSource, limit: number): Save[] {
    return (
      this.store.db
        .prepare(
          "SELECT id,name,level,exp,data FROM players WHERE source=? ORDER BY level DESC,exp DESC,id LIMIT ?",
        )
        .all(source, limit) as unknown as Row[]
    ).map((row) => this.toSave(row));
  }
  /** Gọi trong một transaction khi lưu nhiều người. */
  put(source: PlayerSource, list: Iterable<Save>, at: number) {
    const statement = this.store.db.prepare(
      `INSERT INTO players(source,id,name,level,exp,data,updated_at) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(source,id) DO UPDATE SET name=excluded.name,level=excluded.level,exp=excluded.exp,data=excluded.data,updated_at=excluded.updated_at`,
    );
    for (const { id, name, level, exp, ...data } of list)
      statement.run(source, id, name, level, exp, JSON.stringify(data), at);
  }
}
