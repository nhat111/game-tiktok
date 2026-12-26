import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import { createTempleApp } from "./app.ts";
import { resolvePublicAccess } from "./access.ts";
if (existsSync(".env")) process.loadEnvFile(".env");
const production = process.argv.includes("--production");
let access: ReturnType<typeof resolvePublicAccess>;
try {
  access = resolvePublicAccess(process.env, production);
} catch (error) {
  console.error(`Không khởi động: ${(error as Error).message}`);
  process.exit(1);
}
const temple = createTempleApp(
  undefined,
  undefined,
  undefined,
  undefined,
  access,
);
let vite:
  Awaited<ReturnType<(typeof import("vite"))["createServer"]>> | undefined;
if (production) {
  if (!existsSync("dist/web/index.html"))
    throw new Error("Run npm run build before npm start.");
  temple.app.use(express.static(resolve("dist/web")));
  temple.app.get("/{*path}", (_req, res) =>
    res.sendFile(resolve("dist/web/index.html")),
  );
} else {
  const { createServer } = await import("vite");
  vite = await createServer({
    configFile: resolve("apps/web/vite.config.ts"),
    server: { middlewareMode: true, hmr: { server: temple.server } },
    appType: "spa",
  });
  temple.app.use(vite.middlewares);
}
const port = Number(process.env.PORT ?? 3001);
// Mặc định chỉ máy này mở được. Chỉ nghe mọi địa chỉ khi đã có mật khẩu bảo vệ.
temple.server.listen(port, access ? "0.0.0.0" : "127.0.0.1", () =>
  console.log(
    `Tu Tiên Online LIVE · ${access ? `https://${access.hosts[0]}` : `http://127.0.0.1:${port}`}/admin`,
  ),
);
let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    await vite?.close();
    await temple.close();
    process.exit(0);
  });
