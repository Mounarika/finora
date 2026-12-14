const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Data = require("./js/data.js");
const RiskEngine = require("./js/riskEngine.js");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const USER_STORE_DIR = path.join(ROOT, ".finora-user-store");
const SESSION_COOKIE = "finora_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();
const demoStates = new Map();
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};
const INITIAL_STATE = {
  trustedList: Data.INITIAL_TRUSTED,
  communityList: Data.COMMUNITY_REPORTED_IDS,
  history: [{
    upiId: "apollo.pharmacy@icici",
    amount: 680,
    level: "low",
    outcome: "Direct UPI Handoff",
    time: "Yesterday, 6:15 PM"
  }]
};

function readState(session) {
  if (session.demo) {
    const state = demoStates.get(session.token);
    return JSON.parse(JSON.stringify(state || INITIAL_STATE));
  }
  const storePath = path.join(USER_STORE_DIR, `${session.accountId}.json`);
  if (!fs.existsSync(storePath)) {
    return JSON.parse(JSON.stringify(INITIAL_STATE));
  }
  const state = JSON.parse(fs.readFileSync(storePath, "utf8"));
  if (!Array.isArray(state.trustedList) || !Array.isArray(state.communityList) || !Array.isArray(state.history)) {
    throw new Error("Stored account data has an invalid format.");
  }
  return state;
}

function writeState(session, state) {
  if (session.demo) {
    demoStates.set(session.token, JSON.parse(JSON.stringify(state)));
    return;
  }
  fs.mkdirSync(USER_STORE_DIR, { recursive: true });
  const storePath = path.join(USER_STORE_DIR, `${session.accountId}.json`);
  fs.writeFileSync(storePath, JSON.stringify(state, null, 2));
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return;
      body += chunk;
      if (body.length > 64 * 1024) {
        tooLarge = true;
        body = "";
      }
    });
    req.on("end", () => {
      if (tooLarge) {
        reject(Object.assign(new Error("Request body is too large."), { status: 413 }));
        return;
      }
      try {
        const parsed = body ? JSON.parse(body) : {};
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(Object.assign(new Error("Request body must be a JSON object."), { status: 400 }));
          return;
        }
        resolve(parsed);
      } catch (_) {
        reject(Object.assign(new Error("Request body must be a valid JSON object."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function readSession(req) {
  const cookies = (req.headers.cookie || "").split(";");
  const cookie = cookies.map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) return null;
  const token = cookie.slice(SESSION_COOKIE.length + 1);
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    demoStates.delete(token);
    return null;
  }
  return { token, ...session };
}

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`
  );
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

async function handleApi(req, res, url, session) {
  const pathname = url.pathname;
  if (req.method === "POST" && pathname === "/api/demo/session") {
    const input = await readJsonBody(req);
    const role = String(input.role || "");
    if (!["user", "guardian", "both"].includes(role)) {
      return sendJson(res, 400, { error: "Choose a User, Guardian, or combined demo view." });
    }

    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = Date.now() + SESSION_TTL_MS;
    sessions.set(token, { accountId: `demo-${role}`, role, expiresAt, demo: true });
    setSessionCookie(res, token);
    return sendJson(res, 200, { role, demo: true, expiresAt: new Date(expiresAt).toISOString() });
  }

  if (req.method === "GET" && pathname === "/api/demo/session") {
    if (!session) return sendJson(res, 401, { error: "Choose a demo to continue." });
    return sendJson(res, 200, { role: session.role, demo: true, expiresAt: new Date(session.expiresAt).toISOString() });
  }

  if (req.method === "POST" && pathname === "/api/demo/logout") {
    if (session) {
      sessions.delete(session.token);
      demoStates.delete(session.token);
    }
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  if (!session) {
    return sendJson(res, 401, { error: "Choose a demo to continue." });
  }

  if (req.method === "GET" && pathname === "/api/state") {
    return sendJson(res, 200, readState(session));
  }

  if (req.method === "POST" && pathname === "/api/risk-check") {
    const input = await readJsonBody(req);
    if (!input.upiId || !Number.isFinite(Number(input.amount)) || Number(input.amount) <= 0) {
      return sendJson(res, 400, { error: "Enter a UPI ID and a positive amount." });
    }
    const state = readState(session);
    const result = RiskEngine.evaluateRisk(input, state.trustedList, state.communityList);
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && pathname === "/api/trusted-payees") {
    const payee = await readJsonBody(req);
    const upiId = String(payee.upiId || "").trim().toLowerCase();
    const name = String(payee.name || "").trim();
    const limit = Number(payee.limit);
    if (!RiskEngine.validateUpiId(upiId).valid || !name || !Number.isFinite(limit) || limit <= 0) {
      return sendJson(res, 400, { error: "Provide a valid UPI ID, name, and positive payment limit." });
    }
    const state = readState(session);
    if (state.trustedList.some((item) => item.upiId.toLowerCase() === upiId)) {
      return sendJson(res, 409, { error: "This UPI ID is already a trusted payee." });
    }
    const saved = { upiId, name, type: payee.type || "Person", limit };
    state.trustedList.push(saved);
    writeState(session, state);
    return sendJson(res, 201, saved);
  }

  if (req.method === "DELETE" && pathname === "/api/trusted-payees") {
    const upiId = (url.searchParams.get("upiId") || "").trim().toLowerCase();
    const state = readState(session);
    const existingIndex = state.trustedList.findIndex((item) => item.upiId.toLowerCase() === upiId);
    if (existingIndex < 0) {
      return sendJson(res, 404, { error: "Trusted payee was not found." });
    }
    state.trustedList.splice(existingIndex, 1);
    writeState(session, state);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname === "/api/history") {
    const entry = await readJsonBody(req);
    if (!entry.upiId || !Number.isFinite(Number(entry.amount)) || !entry.level || !entry.outcome) {
      return sendJson(res, 400, { error: "History entry is incomplete." });
    }
    const state = readState(session);
    const saved = {
      upiId: String(entry.upiId),
      amount: Number(entry.amount),
      level: String(entry.level),
      outcome: String(entry.outcome),
      time: String(entry.time || "Just now")
    };
    state.history.unshift(saved);
    state.history = state.history.slice(0, 100);
    writeState(session, state);
    return sendJson(res, 201, saved);
  }

  if (req.method === "POST" && pathname === "/api/community-reports") {
    const report = await readJsonBody(req);
    const upiId = String(report.upiId || "").trim().toLowerCase();
    if (!RiskEngine.validateUpiId(upiId).valid) {
      return sendJson(res, 400, { error: "Provide a valid UPI ID to report." });
    }
    const state = readState(session);
    if (!state.communityList.includes(upiId)) {
      state.communityList.push(upiId);
      writeState(session, state);
    }
    return sendJson(res, 201, { ok: true });
  }

  return sendJson(res, 404, { error: "API endpoint not found." });
}

function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end("Method Not Allowed");
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (_) {
    res.writeHead(400);
    return res.end("Bad Request");
  }
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^[/\\]+/, "");
  const filePath = path.resolve(ROOT, relativePath);
  const hasHiddenPath = relativePath.split(/[\\/]+/).some((part) => part.startsWith("."));
  if (!filePath.startsWith(ROOT + path.sep) || hasHiddenPath) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not Found");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res, url, readSession(req));
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      const status = error.status || 500;
      if (status === 500) console.error("API request failed:", error);
      sendJson(res, status, { error: status === 500 ? "The server could not complete the request." : error.message });
    }
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Finora website running at http://127.0.0.1:${PORT}`);
});
