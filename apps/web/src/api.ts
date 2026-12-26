import type {
  CombatPacket,
  PlayUpdate,
  Snapshot,
  SocketMessage,
} from "../../../packages/shared/src/index.ts";
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // Chỉ có ở bản mở trên mạng: phiên đăng nhập hết hạn hoặc server vừa khởi động lại.
  if (response.status === 401) location.assign("/login");
  const value = await response.json();
  if (!response.ok)
    throw new Error(
      value.error ?? "Chưa kết nối được máy chủ. Vui lòng thử lại.",
    );
  return value;
}
export class TempleClient {
  state?: Snapshot;
  connected = false;
  private listeners = new Set<() => void>();
  /** Ghế của người đang cầm máy ở trang chơi chung, để vẽ dấu chỉ trên đầu. */
  mySlot?: number;
  onPlay?: (update: PlayUpdate) => void;
  private combatListeners = new Set<(packet: CombatPacket) => void>();
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private closed = false;
  private attempt = 0;
  // Host miễn phí cho web ngủ sau 15 phút nếu máy xem không gửi gì lên.
  private keepAlive = setInterval(
    () => {
      if (
        document.visibilityState === "visible" &&
        this.socket?.readyState === WebSocket.OPEN
      )
        this.socket.send("ping");
    },
    4 * 60 * 1000,
  );
  constructor(private role?: "admin" | "play") {
    this.connect();
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  /** Gói trận đánh tới 5 lần mỗi giây nên đi đường riêng, không làm vẽ lại cả trang. */
  subscribeCombat = (listener: (packet: CombatPacket) => void) => {
    this.combatListeners.add(listener);
    return () => {
      this.combatListeners.delete(listener);
    };
  };
  private notify() {
    for (const listener of this.listeners) listener();
  }
  private connect() {
    this.socket = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws${this.role ? `?role=${this.role}` : ""}`,
    );
    this.socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as SocketMessage;
      if (message.type === "snapshot") {
        this.state = message.state;
        this.connected = true;
        this.attempt = 0;
        this.notify();
      } else if (message.type === "combat")
        for (const listener of this.combatListeners) listener(message.combat);
      else this.onPlay?.(message.play);
    };
    this.socket.onclose = () => {
      this.connected = false;
      this.notify();
      // WebSocket không báo lý do bị từ chối, nên hỏi API xem có cần đăng nhập lại không.
      if (this.role === "admin" && !this.closed)
        void api("admin", undefined, "GET").catch(() => {});
      if (!this.closed)
        this.retry = setTimeout(
          () => this.connect(),
          Math.min(10000, 500 * 2 ** this.attempt++),
        );
    };
    this.socket.onerror = () => this.socket?.close();
  }
  /** Gửi lệnh của trang chơi chung. Mất kết nối thì bỏ, không gửi bù. */
  sendPlay(
    message:
      | { type: "join"; name: string; token?: string }
      | { type: "act"; act: "danh" | "tu" | "dokiep" },
  ) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }
  destroy() {
    this.closed = true;
    clearTimeout(this.retry);
    clearInterval(this.keepAlive);
    this.socket?.close();
    this.listeners.clear();
    this.combatListeners.clear();
  }
}
