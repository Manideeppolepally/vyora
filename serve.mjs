import http from "node:http"
import { randomBytes } from "node:crypto"
import service from "./worker/index.mjs"
import { localGym } from "./tests/local-gym.mjs"

// Local development only. Production uses the Worker with its persistent D1 binding.
const gym = localGym(process.env.VYORA_LOCAL_SETUP || randomBytes(24).toString("hex"))
for (const key of ["VYORA_GOOGLE_CLIENT_ID","VYORA_PUBLIC_URL","VYORA_OWNER_EMAIL","VYORA_MAIL_FROM","RESEND_API_KEY"]) {
  if (process.env[key]) gym[key] = process.env[key]
}
import { createReadStream, statSync } from "node:fs"
import { extname, resolve, sep } from "node:path"
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".md": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain",
}
const arg = (flag) => process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag)+1] : undefined
const base = resolve("dist/client"),
  port = Number(arg("--port") || process.env.PORT || 3000)
http
  .createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname)
      if (path.startsWith("/api/gym/")) {
        const request = new Request("http://localhost" + path, {
          method: req.method,
          headers: req.headers,
          body: req.method === "POST" ? req : undefined,
          duplex: "half",
        })
        const result = await service.fetch(request, gym)
        res.writeHead(result.status, Object.fromEntries(result.headers))
        res.end(await result.text())
        return
      }
      const file = resolve(base, "." + (path === "/" || path === "/gym-owner" ? "/index.html" : path))
      if (!file.startsWith(base + sep) || !statSync(file).isFile()) throw Error()
      res.writeHead(200, {
        "Content-Length": statSync(file).size,
        "Content-Type": types[extname(file)] || "application/octet-stream",
        "Cache-Control": path.startsWith("/_next/static/")
          ? "public,max-age=31536000,immutable"
          : "no-cache",
        "X-Content-Type-Options": "nosniff",
      })
      createReadStream(file).pipe(res)
    } catch {
      res.writeHead(404).end("Not found")
    }
  })
  .listen(port, arg("--host") || "127.0.0.1", () => console.log("vyora listening on " + port))
