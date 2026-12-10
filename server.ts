import express from "express";
import fs from "fs";
import path from "path";
import helmet from "helmet";
import compression from "compression";
import { createServer as createViteServer } from "vite";

const pkgJson = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "package.json"), "utf-8")
) as { version?: string };
const APP_VERSION = pkgJson.version || "3.3.0";

async function startServer() {
  const app = express();
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === "production";

  const strictStandalone = process.env.STANDALONE_STRICT_CSP === "true";
  const frameAncestors = strictStandalone
    ? ["'none'"]
    : [
        "'self'",
        "https://aistudio.google.com",
        "https://*.google.com",
        "https://*.usercontent.goog",
      ];

  app.disable("x-powered-by");
  app.use(compression());
  app.use(
    helmet({
      xFrameOptions: strictStandalone ? { action: "deny" } : false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            ...(isProd ? [] : ["'unsafe-inline'"]),
            "https://www.google.com",
            "https://www.gstatic.com",
            "https://apis.google.com",
          ],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: [
            "'self'",
            "data:",
            "blob:",
            "https://firebasestorage.googleapis.com",
            "https://*.firebasestorage.app",
            "https://storage.googleapis.com",
            "https://lh3.googleusercontent.com",
            "https://*.googleusercontent.com",
          ],
          connectSrc: [
            "'self'",
            "https://*.googleapis.com",
            "https://*.firebaseio.com",
            "https://*.firebasestorage.app",
            "https://*.firebaseapp.com",
            "https://*.web.app",
            "https://firestore.googleapis.com",
            "https://identitytoolkit.googleapis.com",
            "https://securetoken.googleapis.com",
            "https://firebasestorage.googleapis.com",
            "https://storage.googleapis.com",
            "https://*.cloudfunctions.net",
            "https://accounts.google.com",
            "https://apis.google.com",
            "https://www.google.com",
            "https://www.gstatic.com",
            ...(isProd ? [] : ["ws:", "wss:"]),
          ],
          workerSrc: ["'self'", "blob:"],
          frameSrc: [
            "'self'",
            "https://*.firebaseapp.com",
            "https://*.web.app",
            "https://accounts.google.com",
            "https://apis.google.com",
            "https://www.google.com",
          ],
          frameAncestors,
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: isProd ? [] : null,
        },
      },
    })
  );

  // API endpoints FIRST
  app.get("/api/system-info", (_req, res) => {
    res.json({
      status: "online",
      version: APP_VERSION,
    });
  });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
  });

  // Vite middleware for development / asset streaming
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), {
        maxAge: "1y",
        immutable: true,
      })
    );
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (path.basename(filePath) === "index.html") {
            res.setHeader("Cache-Control", "no-cache");
          }
        },
      })
    );

    // API/Assets 404 handler: if requesting a file with extension but not found in express.static
    app.use((req, res, next) => {
      if (req.path.includes(".")) {
        res.status(404).send("File not found");
      } else {
        next();
      }
    });

    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Prod-Ready Server] Running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
