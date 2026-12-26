import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { createTempleApp } from "../apps/server/src/app.ts";
import { resolvePublicAccess } from "../apps/server/src/access.ts";

const HOST = "game.example.com";
const ORIGIN = `https://${HOST}`;
const PASSWORD = "mat-khau-thu-nghiem";

async function withPublicApp(
  run: (tools: {
    call: (
      path: string,
      options?: {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
      },
    ) => Promise<{
      status: number;
      text: string;
      headers: http.IncomingHttpHeaders;
    }>;
    login: (password: string) => Promise<{ status: number; cookie: string }>;
    socket: (query: string, headers: Record<string, string>) => Promise<any>;
    advance: (ms: number) => void;
    port: number;
  }) => Promise<void>,
) {
  let now = 1_000_000;
  const temple = createTempleApp(":memory:", () => now, undefined, undefined, {
    hosts: [HOST],
    password: PASSWORD,
  });
  await new Promise<void>((ok) => temple.server.listen(0, "127.0.0.1", ok));
  const { port } = temple.server.address() as AddressInfo;
  const call: Parameters<typeof run>[0]["call"] = (path, options = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          port,
          path,
          host: "127.0.0.1",
          method: options.method ?? "GET",
          headers: { host: HOST, connection: "close", ...options.headers },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () =>
            resolve({ status: res.statusCode!, text, headers: res.headers }),
          );
        },
      );
      req.on("error", reject);
      req.end(options.body);
    });
  try {
    await run({
      call,
      login: async (password) => {
        const res = await call("/api/login", {
          method: "POST",
          headers: {
            origin: ORIGIN,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ password }).toString(),
        });
        const cookie = res.headers["set-cookie"]?.[0] ?? "";
        return { status: res.status, cookie };
      },
      socket: (query, headers) =>
        new Promise((resolve) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`, {
            headers: { host: HOST, ...headers },
          });
          ws.on("message", (data) => {
            resolve(JSON.parse(String(data)));
            ws.close();
          });
          ws.on("error", () => resolve("refused"));
        }),
      port,
      advance: (ms) => {
        now += ms;
      },
    });
  } finally {
    await temple.close();
  }
}

test("public mode is off on a PC and refuses to start without password, build or host", () => {
  assert.equal(resolvePublicAccess({}, true), undefined);
  assert.equal(
    resolvePublicAccess({ ADMIN_PASSWORD: PASSWORD }, true),
    undefined,
  );
  const render = { RENDER: "true", RENDER_EXTERNAL_HOSTNAME: HOST };
  assert.throws(() => resolvePublicAccess(render, true), /ADMIN_PASSWORD/);
  assert.throws(
    () => resolvePublicAccess({ ...render, ADMIN_PASSWORD: "ngan" }, true),
    /ADMIN_PASSWORD/,
  );
  assert.throws(
    () => resolvePublicAccess({ ...render, ADMIN_PASSWORD: PASSWORD }, false),
    /npm start/,
  );
  assert.throws(
    () =>
      resolvePublicAccess(
        { TUTIEN_PUBLIC: "1", ADMIN_PASSWORD: PASSWORD },
        true,
      ),
    /PUBLIC_HOSTS/,
  );
  assert.deepEqual(
    resolvePublicAccess({ ...render, ADMIN_PASSWORD: PASSWORD }, true),
    { hosts: [HOST], password: PASSWORD },
  );
});

test("without a login only the viewing routes answer; every control route is refused", async () => {
  await withPublicApp(async ({ call }) => {
    assert.equal((await call("/api/health")).status, 200);
    const state = await call("/api/state");
    assert.equal(state.status, 200);
    assert.ok(!("mappings" in JSON.parse(state.text)));
    assert.equal((await call("/")).headers.location, "/choi");
    assert.notEqual((await call("/choi")).status, 302);
    for (const path of ["/admin", "/index.html", "/gì-đó", "/Game/x"])
      assert.equal(
        (await call(encodeURI(path))).headers.location,
        "/login",
        path,
      );
    for (const path of [
      "/api/admin",
      "/api/tiktok",
      "/api/narrator",
      "/API/admin",
      "//api/admin",
      "/api/state/../admin",
    ]) {
      const res = await call(path);
      assert.ok(
        res.status === 401 || res.status === 302,
        `${path} ${res.status}`,
      );
      assert.ok(!res.text.includes("mappings"), path);
    }
    for (const [method, path] of [
      ["POST", "/api/events"],
      ["PUT", "/api/settings"],
      ["PUT", "/api/mappings"],
      ["PUT", "/api/tiktok"],
      ["POST", "/api/prayers/1"],
      ["POST", "/api/session/new"],
      ["POST", "/api/replay"],
      ["POST", "/api/connector"],
      ["PUT", "/api/play"],
      ["DELETE", "/api/play/players/web:abc"],
      ["POST", "/api/state"],
    ])
      assert.equal(
        (await call(path, { method, headers: { origin: ORIGIN } })).status,
        401,
        path,
      );
  });
});

test("the password opens a session cookie that reaches the admin API; TikTok stays off", async () => {
  await withPublicApp(async ({ call, login, advance }) => {
    const wrong = await login("sai-mat-khau-roi");
    assert.equal(wrong.status, 401);
    assert.equal(wrong.cookie, "");
    const ok = await login(PASSWORD);
    assert.equal(ok.status, 303);
    for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"])
      assert.ok(ok.cookie.includes(flag), flag);
    assert.ok(!ok.cookie.includes(PASSWORD));
    const cookie = ok.cookie.split(";")[0];
    const admin = await call("/api/admin", { headers: { cookie } });
    assert.equal(admin.status, 200);
    assert.ok("mappings" in JSON.parse(admin.text));
    const json = { cookie, "content-type": "application/json" };
    const reset = (headers: Record<string, string>) =>
      call("/api/session/new", { method: "POST", headers, body: "{}" });
    assert.equal((await reset({ ...json, origin: ORIGIN })).status, 200);
    // Có cookie mà yêu cầu đến từ trang khác, hoặc không rõ từ đâu, thì vẫn chặn.
    assert.equal(
      (await reset({ ...json, origin: "https://evil.example" })).status,
      403,
    );
    assert.equal((await reset(json)).status, 403);
    for (const [method, path, body] of [
      ["POST", "/api/connector", '{"mode":"tiktok"}'],
      ["PUT", "/api/tiktok", '{"username":"abc","signApiKey":"k"}'],
    ])
      assert.equal(
        (
          await call(path, {
            method,
            headers: { ...json, origin: ORIGIN },
            body,
          })
        ).status,
        403,
        path,
      );
    assert.equal(
      (await call("/api/admin", { headers: { cookie: `${cookie}x` } })).status,
      401,
    );
    advance(12 * 60 * 60 * 1000 + 1);
    assert.equal(
      (await call("/api/admin", { headers: { cookie } })).status,
      401,
    );
  });
});

test("ten wrong passwords lock logins for a minute, even with the right one", async () => {
  await withPublicApp(async ({ login, advance }) => {
    for (let n = 0; n < 10; n++)
      assert.equal((await login(`sai-lan-thu-${n}`)).status, 401);
    assert.equal((await login(PASSWORD)).status, 429);
    advance(60_001);
    assert.equal((await login(PASSWORD)).status, 303);
  });
});

test("sockets need the right host and origin, and the admin one needs a login", async () => {
  await withPublicApp(async ({ call, login, socket }) => {
    const viewer = await socket("", { origin: ORIGIN });
    assert.equal(viewer.type, "snapshot");
    assert.ok(!("mappings" in viewer.state));
    assert.equal(
      await socket("", { origin: "https://evil.example" }),
      "refused",
    );
    assert.equal(await socket("", {}), "refused");
    assert.equal(
      await socket("", { origin: ORIGIN, host: "evil.example" }),
      "refused",
    );
    assert.equal(await socket("?role=admin", { origin: ORIGIN }), "refused");
    const cookie = (await login(PASSWORD)).cookie.split(";")[0];
    const admin = await socket("?role=admin", { origin: ORIGIN, cookie });
    assert.ok("mappings" in admin.state);
    assert.equal(
      (await call("/api/state", { headers: { host: "evil.example" } })).status,
      403,
    );
  });
});

test("a friend joins over the open socket, but no message there reaches an admin action", async () => {
  await withPublicApp(async ({ call, login, port }) => {
    const errors: unknown[] = [];
    const heard = async (messages: string[]) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=play`, {
        headers: { host: HOST, origin: ORIGIN },
      });
      const replies: any[] = [];
      ws.on("message", (data) => {
        const message = JSON.parse(String(data));
        if (message.type === "play") replies.push(message.play);
        else if (message.type === "snapshot")
          assert.ok(
            !("mappings" in message.state) && !message.state.play.players,
          );
      });
      ws.on("error", (error) => errors.push(error));
      await new Promise((ok) => ws.once("open", ok));
      const closed = new Promise((ok) => ws.once("close", ok));
      for (const message of messages) ws.send(message);
      await Promise.race([closed, new Promise((ok) => setTimeout(ok, 150))]);
      const open = ws.readyState === WebSocket.OPEN;
      ws.terminate();
      return { replies, open };
    };
    const join = JSON.stringify({ type: "join", name: "Bông" });
    const { replies } = await heard([
      join,
      JSON.stringify({ type: "session/new" }),
      JSON.stringify({ type: "act", act: "danh", id: "web:khac" }),
      JSON.stringify({ type: "act", act: "ren" }),
    ]);
    assert.equal(replies[0].fighter.name, "Bông");
    assert.match(replies[0].token, /^[\w-]{43}$/);
    assert.deepEqual(
      replies.slice(1).map((r) => r.error),
      Array(3).fill("Yêu cầu không hợp lệ."),
    );

    // Gói quá 1 KB chỉ làm đứt kết nối đó, server vẫn chạy.
    assert.equal((await heard(["x".repeat(5000)])).open, false);
    assert.equal((await call("/api/health")).status, 200);

    const cookie = (await login(PASSWORD)).cookie.split(";")[0]!;
    const admin = (method: string, path: string, body?: string) =>
      call(path, {
        method,
        headers: {
          cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body,
      });
    const [player] = JSON.parse((await admin("GET", "/api/admin")).text).play
      .players;
    assert.equal(player.name, "Bông");
    assert.equal(
      (await admin("DELETE", `/api/play/players/${player.id}`)).status,
      200,
    );
    assert.match((await heard([join])).replies[0].error, /mời ra/);
    assert.equal(
      (await admin("PUT", "/api/play", '{"open":false}')).status,
      200,
    );
    assert.match((await heard([join])).replies[0].error, /đóng/);
    assert.equal((await call("/")).headers.location, "/game");
  });
});
