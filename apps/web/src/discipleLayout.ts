/** Native 1080×1920 coordinates, shared by character rendering and targeted FX.
 * Each row reserves room below the opaque seated art for its own nameplate. */
export function discipleSeat(slot: number) {
  const row = Math.floor(slot / 5);
  const spread = 146 + row * 9;
  return {
    x: 540 + ((slot % 5) - 2) * spread,
    y: 1138 + row * 106,
    size: 96 + row,
    labelWidth: spread - 14,
  };
}

/** Còn chỗ trong ba hàng đầu thì vẽ tu sĩ to, tên dễ đọc trên điện thoại. */
export const ROOMY_SLOTS = 15;

export function battleSeat(slot: number, roomy: boolean) {
  const row = Math.floor(slot / 5);
  // Thanh máu nằm giữa hình và tên, nên hàng cuối phải nhích lên cho đủ chỗ.
  if (!roomy) return { ...discipleSeat(slot), y: 1130 + row * 104 };
  const spread = 190 + row * 8;
  return {
    x: 540 + ((slot % 5) - 2) * spread,
    y: 1200 + row * 190,
    size: 186,
    labelWidth: spread - 14,
  };
}

/** Chỗ đứng của quái, boss đứng giữa và thấp hơn một chút. y là mặt đất dưới chân. */
export function mobSpot(index: number, count: number, boss: boolean) {
  if (boss) return { x: 540, y: 1055, size: 605 };
  return {
    x: 540 + (index - (count - 1) / 2) * (count > 3 ? 215 : 270),
    y: 985 + (index % 2) * 55,
    size: 260,
  };
}
