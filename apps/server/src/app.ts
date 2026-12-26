import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import {
  liveEventSchema,
  mappingSchema,
  settingsSchema,
  tiktokConfigInputSchema,
  type TikTokConfig,
} from "../../../packages/shared/src/index.ts";
import { CFG } from "../../../packages/shared/src/combat.ts";
import { Store } from "./store.ts";
import { Engine } from "./engine.ts";
import { Narrator } from "./narrator.ts";
import { PublicPlay, addressOf } from "./play.ts";
import { AccessGuard, type PublicAccess } from "./access.ts";
import {
  MockConnector,
  TikTokConnector,
  type LiveConnector,
} from "./connectors.ts";

const MAX_PUBLIC_VIEWERS = 100;
const MAX_VIEWERS_PER_ADDRESS = 20;

export function createTempleApp(
  dbPath = process.env.TUTIEN_DB ??
    process.env.TEMPLE_DB ??
    "data/tutien.sqlite",
  now: () => number = Date.now,
  rng: () => number = Math.random,
  narrator: Narrator = new Narrator(),
  access?: PublicAccess,
  // Trên PC thì tắt tới khi bật trong trang quản trị. Trên mạng thì mở sẵn, trừ khi đặt PUBLIC_PLAY=0.
  playByDefault = !!access && process.env.PUBLIC_PLAY !== "0",
) {
  const store = new Store(dbPath),
    engine = new Engine(store, now, rng),
    app = express(),
    server = createServer(app);
  const play = new PublicPlay(engine, playByDefault);
  const guard =
    access &&
    new AccessGuard(access, now, () => (play.open ? "/choi" : "/game"));
  const snapshot = (admin = false) => ({
    ...engine.snapshot(admin),
    play: play.status(admin),
  });
  app.disable("x-powered-by");
  if (guard) app.use(guard.router());
  app.use(express.json({ limit: "32kb" }));
  // A loopback service still rejects cross-origin browser mutations and DNS rebinding.
  app.use((req, res, next) => {
    if (guard) {
      next();
      return;
    }
    const hostname = req.hostname;
    if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(hostname)) {
      res.status(403).json({ error: "Chỉ hỗ trợ máy cục bộ." });
      return;
    }
    if (
      req.headers.origin &&
      req.headers.origin !== `http://${req.headers.host}`
    ) {
      res.status(403).json({ error: "Nguồn yêu cầu không hợp lệ." });
      return;
    }
    next();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const adminClients = new WeakSet<WebSocket>();
  const viewersAt = new Map<string, number>();
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const host = (req.headers.host ?? "").split(":")[0];
    const admin = url.searchParams.get("role") === "admin";
    const address = addressOf(req, !!guard);
    const allowed = guard
      ? guard.upgradeAllowed(req, admin) &&
        (admin ||
          (wss.clients.size < MAX_PUBLIC_VIEWERS &&
            (viewersAt.get(address) ?? 0) < MAX_VIEWERS_PER_ADDRESS))
      : ["localhost", "127.0.0.1"].includes(host) &&
        (!req.headers.origin ||
          req.headers.origin === `http://${req.headers.host}`);
    if (url.pathname !== "/ws" || !allowed) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Gói quá lớn hoặc sai định dạng thì ws báo "error". Không bắt thì cả server dừng.
      ws.on("error", () => ws.terminate());
      if (admin) adminClients.add(ws);
      else {
        viewersAt.set(address, (viewersAt.get(address) ?? 0) + 1);
        ws.on("close", () => {
          const left = (viewersAt.get(address) ?? 1) - 1;
          if (left) viewersAt.set(address, left);
          else viewersAt.delete(address);
        });
      }
      alive.add(ws);
      ws.on("pong", () => alive.add(ws));
      if (url.searchParams.get("role") === "play") {
        const player = play.connect(
          address,
          (update) => {
            if (ws.readyState === WebSocket.OPEN)
              ws.send(JSON.stringify({ type: "play", play: update }));
          },
          () => ws.close(1008),
        );
        ws.on("message", (data) => play.receive(player, String(data)));
        ws.on("close", () => play.disconnect(player));
      }
      wss.emit("connection", ws, req);
    });
  });
  const send = (ws: WebSocket) => {
    if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 1024 * 1024)
      ws.send(
        JSON.stringify({
          type: "snapshot",
          state: snapshot(adminClients.has(ws)),
        }),
      );
  };
  wss.on("connection", send);
  engine.onChange = () => {
    for (const client of wss.clients) send(client);
  };
  // Lỗi trong một nhịp, ví dụ đĩa đầy, không được làm dừng cả server.
  const safely = (task: () => void) => {
    try {
      task();
    } catch (error) {
      console.error(
        "Một nhịp của game gặp lỗi:",
        error instanceof Error ? error.message : "UnknownError",
      );
    }
  };
  const heartbeat = setInterval(() => {
    safely(() => engine.tick());
    for (const client of wss.clients) send(client);
  }, 2000);
  heartbeat.unref();
  const playTimer = setInterval(() => safely(() => play.tick()), 1000);
  playTimer.unref();
  // Điện thoại mất sóng không báo đóng kết nối, nên phải hỏi thăm để dọn.
  const alive = new WeakSet<WebSocket>();
  const pingTimer = setInterval(() => {
    for (const client of wss.clients)
      if (alive.delete(client)) client.ping();
      else client.terminate();
  }, 20_000);
  pingTimer.unref();
  let idleTicks = 0,
    combatFailed = false;
  const combatTimer = setInterval(() => {
    try {
      const combat = engine.advance();
      combatFailed = false;
      // Sân trống thì chỉ báo hai giây một lần.
      if (!combat.fighters.length && ++idleTicks % 10) return;
      const message = JSON.stringify({ type: "combat", combat });
      for (const client of wss.clients)
        // Máy xem bị chậm thì bỏ gói này, gói sau có đủ trạng thái mới.
        if (
          client.readyState === WebSocket.OPEN &&
          client.bufferedAmount < 64 * 1024
        )
          client.send(message);
    } catch (error) {
      if (!combatFailed)
        console.error(
          "Trận đánh gặp lỗi, sẽ thử lại:",
          error instanceof Error ? error.message : "UnknownError",
        );
      combatFailed = true;
    }
  }, CFG.tickMs);
  combatTimer.unref();
  let connector: LiveConnector = new MockConnector((e) => engine.ingest(e));
  let switching = false;
  app.get("/api/narrator", async (_req, res) =>
    res.json(await narrator.status(engine.snapshot().settings.narratorVoice)),
  );
  app.get(
    ["/api/narration/:id/audio", "/api/narration/:id.wav"],
    async (req, res) => {
      const id = req.params.id;
      if (
        typeof id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          id,
        )
      ) {
        res.status(404).json({ error: "Không tìm thấy lời tri ân." });
        return;
      }
      const announcement = engine.announcement(id);
      if (!announcement) {
        res.status(410).json({ error: "Lời tri ân đã hết hạn." });
        return;
      }
      if (req.path.endsWith(".wav") && narrator.contentType !== "audio/wav") {
        res
          .status(406)
          .json({ error: "Giọng đọc này không hỗ trợ định dạng WAV." });
        return;
      }
      const voice = engine.snapshot().settings.narratorVoice;
      const controller = new AbortController();
      const disconnected = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on("close", disconnected);
      try {
        const status = await narrator.status(voice);
        if (controller.signal.aborted || res.destroyed) return;
        if (!status.available) {
          res.status(503).json({ error: "Giọng đọc chưa khả dụng." });
          return;
        }
        const audio = await narrator.audio(
          announcement,
          voice,
          controller.signal,
        );
        if (controller.signal.aborted || res.destroyed) return;
        if (!engine.announcement(id)) {
          res.status(410).json({ error: "Lời tri ân đã hết hạn." });
          return;
        }
        res.type(audio.contentType).send(audio.bytes);
      } catch {
        if (!controller.signal.aborted && !res.destroyed)
          res.status(503).json({ error: "Không thể tạo lời đọc lúc này." });
      } finally {
        res.off("close", disconnected);
      }
    },
  );
  app.get("/api/health", (_req, res) =>
    res.json({ ok: true, app: "tu-tien-online", version: 1 }),
  );
  app.get("/api/state", (_req, res) => res.json(snapshot()));
  app.get("/api/admin", (_req, res) => res.json(snapshot(true)));
  app.post("/api/events", (req, res) => {
    const event = liveEventSchema.parse(req.body);
    if (event.source !== "mock") {
      res.status(400).json({ error: "Chỉ nhận sự kiện mô phỏng tại đây." });
      return;
    }
    res.json(engine.ingest(event));
  });
  app.put("/api/play", (req, res) => {
    const { open } = z.object({ open: z.boolean() }).parse(req.body);
    if (open && engine.isLiveSession) {
      res.status(409).json({
        error: "Đây là phiên TikTok. Về mô phỏng và bắt đầu phiên mới rồi mở.",
      });
      return;
    }
    play.setOpen(open);
    res.json(snapshot(true));
  });
  app.delete("/api/play/players/:id", (req, res) => {
    if (play.kick(req.params.id)) res.json(snapshot(true));
    else res.status(404).json({ error: "Người này không còn trên sân." });
  });
  app.put("/api/settings", (req, res) => {
    engine.updateSettings(settingsSchema.parse(req.body));
    res.json(engine.snapshot(true));
  });
  // The sign key is write-only: it never appears in any response or snapshot.
  const tiktokUsername = () =>
    (
      store.getConfig("tiktok.username") ??
      process.env.TIKTOK_USERNAME ??
      ""
    ).replace(/^@/, "");
  const tiktokConfig = (): TikTokConfig => ({
    username: tiktokUsername(),
    hasSignKey: !!store.getConfig("tiktok.signApiKey"),
  });
  const tiktokOff =
    "Bản mở trên mạng chỉ chạy mô phỏng. Muốn nối TikTok thì chạy game trên PC.";
  app.get("/api/tiktok", (_req, res) => res.json(tiktokConfig()));
  app.put("/api/tiktok", (req, res) => {
    if (guard) {
      res.status(403).json({ error: tiktokOff });
      return;
    }
    const input = tiktokConfigInputSchema.parse(req.body);
    store.setConfig("tiktok.username", input.username);
    if (input.signApiKey !== undefined)
      store.setConfig("tiktok.signApiKey", input.signApiKey);
    res.json(tiktokConfig());
  });
  app.put("/api/mappings", (req, res) => {
    const mappings = z.array(mappingSchema).max(100).parse(req.body);
    if (new Set(mappings.map((m) => m.giftId)).size !== mappings.length) {
      res.status(400).json({ error: "Mã quà tặng bị trùng." });
      return;
    }
    engine.updateMappings(mappings);
    res.json(engine.snapshot(true));
  });
  const handleModeratePrayer = (
    req: express.Request,
    res: express.Response,
  ) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { status } = z
      .object({ status: z.enum(["approved", "rejected"]) })
      .parse(req.body);
    if (!engine.moderate(id, status)) {
      res
        .status(404)
        .json({ error: "Lời nguyện đã xử lý hoặc không tồn tại." });
      return;
    }
    res.json({ ok: true });
  };
  app.post("/api/prayers/:id", handleModeratePrayer);
  app.post("/api/vows/:id", handleModeratePrayer);

  app.post("/api/session/new", (_req, res) => {
    engine.newSession();
    res.json(engine.snapshot(true));
  });
  app.post("/api/replay", (req, res) => {
    const { limit } = z
      .object({ limit: z.number().int().min(1).max(40).default(20) })
      .parse(req.body);
    res.json({ replayed: engine.replay(limit) });
  });
  app.post("/api/connector", async (req, res, next) => {
    try {
      const { mode } = z
        .object({ mode: z.enum(["mock", "tiktok"]) })
        .parse(req.body);
      if (guard && mode === "tiktok") {
        res.status(403).json({ error: tiktokOff });
        return;
      }
      if (switching) {
        res.status(409).json({ error: "Đang chuyển kết nối. Vui lòng chờ." });
        return;
      }
      // Settings win; .env stays a fallback for existing setups.
      const username = tiktokUsername();
      const signApiKey =
        store.getConfig("tiktok.signApiKey") ||
        process.env.TIKTOK_SIGN_API_KEY ||
        undefined;
      if (mode === "tiktok" && !/^[\w.]{1,64}$/.test(username)) {
        res.status(400).json({
          error: "Nhập tên tài khoản TikTok trong Cài đặt trước khi kết nối.",
        });
        return;
      }
      switching = true;
      try {
        await connector.stop();
        if (mode === "mock") {
          connector = new MockConnector((e) => engine.ingest(e));
          engine.setConnector({
            mode,
            state: "connected",
            detail: "Mô phỏng cục bộ",
            attempt: 0,
          });
        } else {
          connector = new TikTokConnector(
            username,
            signApiKey,
            (event) => {
              const parsed = liveEventSchema.safeParse(event);
              if (parsed.success) engine.ingest(parsed.data);
            },
            (status) => engine.setConnector(status),
          );
          engine.setConnector({
            mode,
            state: "connecting",
            detail: "Đang kết nối TikTok…",
            attempt: 0,
          });
          void connector.start();
        }
        res.json(engine.snapshot(true));
      } finally {
        switching = false;
      }
    } catch (error) {
      next(error);
    }
  });
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Không tìm thấy API." }),
  );
  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const validation =
        error instanceof z.ZodError || error instanceof SyntaxError;
      res.status(validation ? 400 : 500).json({
        error: validation
          ? "Dữ liệu chưa hợp lệ. Kiểm tra giá trị và thử lại."
          : "Máy chủ chưa xử lý được. Kiểm tra dung lượng và quyền ghi cơ sở dữ liệu.",
      });
      if (!validation)
        console.error(
          "Tu Tien request failed:",
          error instanceof Error ? error.name : "UnknownError",
        );
    },
  );
  return {
    app,
    server,
    engine,
    store,
    play,
    wss,
    async close() {
      clearInterval(heartbeat);
      clearInterval(combatTimer);
      clearInterval(playTimer);
      clearInterval(pingTimer);
      await narrator.close();
      await connector.stop();
      for (const client of wss.clients) client.terminate();
      wss.close();
      if (server.listening)
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve())),
        );
      else server.close();
      engine.battle.flush();
      store.close();
    },
  };
}

export const createSectApp = createTempleApp;
