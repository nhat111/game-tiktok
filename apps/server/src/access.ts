import {
  createHash,
  randomBytes,
  timingSafeEqual,
  type BinaryLike,
} from "node:crypto";
import type { IncomingMessage } from "node:http";
import express from "express";

/** Có giá trị này nghĩa là game đang mở ra internet: mọi thứ trừ phần xem đều cần mật khẩu. */
export interface PublicAccess {
  hosts: string[];
  password: string;
}

const MIN_PASSWORD = 12;
const COOKIE = "__Host-linhson";
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_SESSIONS = 50;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 60 * 1000;
// /choi vào không cần mật khẩu, nhưng chỉ gửi được lệnh của chính mình qua WebSocket (play.ts).
const VIEW_PAGES = ["/game", "/overlay", "/choi"];
const VIEW_API = ["/api/health", "/api/state"];

/** Mặc định chỉ chạy trong máy. Trên Render, hoặc khi đặt TUTIEN_PUBLIC=1, thiếu mật khẩu thì ném lỗi để server không khởi động. */
export function resolvePublicAccess(
  env: NodeJS.ProcessEnv,
  production: boolean,
): PublicAccess | undefined {
  if (env.TUTIEN_PUBLIC !== "1" && env.RENDER !== "true") return undefined;
  if (!production)
    throw new Error("Chế độ công khai chỉ chạy với npm start, không chạy dev.");
  const password = env.ADMIN_PASSWORD?.trim() ?? "";
  if (password.length < MIN_PASSWORD)
    throw new Error(
      `Chế độ công khai cần biến môi trường ADMIN_PASSWORD dài ít nhất ${MIN_PASSWORD} ký tự.`,
    );
  const hosts = [
    env.RENDER_EXTERNAL_HOSTNAME,
    ...(env.PUBLIC_HOSTS ?? "").split(","),
  ]
    .map((host) => host?.trim().toLowerCase())
    .filter((host): host is string => !!host);
  if (!hosts.length)
    throw new Error(
      "Chế độ công khai cần biết tên miền: đặt PUBLIC_HOSTS, ví dụ game.example.com.",
    );
  return { hosts, password };
}

const digest = (value: BinaryLike) =>
  createHash("sha256").update(value).digest();

const loginPage = (error = "") => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Đăng nhập trang điều khiển</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d2224;color:#ecfdf5;font:17px/1.5 system-ui,sans-serif}
form{width:min(88vw,340px);display:grid;gap:12px}h1{font-size:22px;margin:0}
input,button{font:inherit;padding:12px;border-radius:10px;border:0}button{background:#6ee7b7;color:#06302a;font-weight:700}
p{margin:0;color:#ffb4a8}a{color:#a9cdc4}</style></head>
<body><form method="post" action="/api/login"><h1>Trang điều khiển</h1>
<label for="password">Mật khẩu</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
${error ? `<p role="alert">${error}</p>` : ""}<button>Đăng nhập</button><a href="/game">Chỉ xem game</a></form></body></html>`;

/** Mật khẩu, phiên đăng nhập và luật truy cập khi game mở ra internet. */
export class AccessGuard {
  private readonly expected: Buffer;
  private sessions = new Map<string, number>();
  // Đếm chung chứ không theo IP: đứng sau proxy thì IP trong header có thể bị giả.
  private failures = { count: 0, resetAt: 0 };

  constructor(
    private readonly access: PublicAccess,
    private readonly now: () => number = Date.now,
    private readonly home: () => string = () => "/game",
  ) {
    this.expected = digest(access.password);
  }

  private hostAllowed(host: string | undefined) {
    return this.access.hosts.includes(
      (host ?? "").toLowerCase().replace(/:\d+$/, ""),
    );
  }
  private originAllowed(origin: string | undefined) {
    return this.access.hosts.some((host) => origin === `https://${host}`);
  }
  isAdmin(req: IncomingMessage) {
    const token = (req.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    if (!token) return false;
    const expires = this.sessions.get(digest(token).toString("hex"));
    return expires !== undefined && expires > this.now();
  }
  /** WebSocket không theo luật cùng nguồn của trình duyệt nên phải tự kiểm tra Origin. */
  upgradeAllowed(req: IncomingMessage, admin: boolean) {
    return (
      this.hostAllowed(req.headers.host) &&
      this.originAllowed(req.headers.origin) &&
      (!admin || this.isAdmin(req))
    );
  }

  private login(input: unknown): "ok" | "wrong" | "locked" {
    const now = this.now();
    if (now >= this.failures.resetAt)
      this.failures = { count: 0, resetAt: now + FAILURE_WINDOW_MS };
    if (this.failures.count >= MAX_FAILURES) return "locked";
    const given = typeof input === "string" ? input.trim() : "";
    if (timingSafeEqual(digest(given), this.expected)) return "ok";
    this.failures.count++;
    return "wrong";
  }
  private openSession() {
    const now = this.now();
    for (const [key, expires] of this.sessions)
      if (expires <= now) this.sessions.delete(key);
    if (this.sessions.size >= MAX_SESSIONS)
      this.sessions.delete(this.sessions.keys().next().value!);
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(digest(token).toString("hex"), now + SESSION_MS);
    return token;
  }

  router() {
    const router = express.Router();
    router.use((req, res, next) => {
      res.set({
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        // "same-origin" chứ không phải "no-referrer": form đăng nhập cần gửi kèm Origin.
        "Referrer-Policy": "same-origin",
        "X-Robots-Tag": "noindex",
      });
      if (!this.hostAllowed(req.headers.host)) {
        res.status(403).json({ error: "Tên miền không hợp lệ." });
        return;
      }
      if (
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        !this.originAllowed(req.headers.origin)
      ) {
        res.status(403).json({ error: "Nguồn yêu cầu không hợp lệ." });
        return;
      }
      next();
    });
    router.get("/", (_req, res) => res.redirect(this.home()));
    router.get("/login", (req, res) => {
      if (this.isAdmin(req)) res.redirect("/admin");
      else res.set("Cache-Control", "no-store").send(loginPage());
    });
    router.post(
      "/api/login",
      express.urlencoded({ extended: false, limit: "2kb" }),
      (req, res) => {
        res.set("Cache-Control", "no-store");
        const result = this.login(req.body?.password);
        if (result === "locked")
          res
            .status(429)
            .send(loginPage("Sai quá nhiều lần. Chờ một phút rồi thử lại."));
        else if (result === "wrong")
          res.status(401).send(loginPage("Mật khẩu chưa đúng."));
        else {
          res.cookie(COOKIE, this.openSession(), {
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            path: "/",
          });
          res.redirect(303, "/admin");
        }
      },
    );
    // Mặc định là chặn: chỉ những đường dẫn để xem mới qua được khi chưa đăng nhập.
    router.use((req, res, next) => {
      const viewing =
        (req.method === "GET" || req.method === "HEAD") &&
        (VIEW_PAGES.includes(req.path) ||
          VIEW_API.includes(req.path) ||
          req.path.startsWith("/assets/") ||
          req.path.startsWith("/api/narration/"));
      if (viewing || this.isAdmin(req)) next();
      else if (req.path.startsWith("/api"))
        res.status(401).json({ error: "Cần đăng nhập trang điều khiển." });
      else res.redirect("/login");
    });
    return router;
  }
}
