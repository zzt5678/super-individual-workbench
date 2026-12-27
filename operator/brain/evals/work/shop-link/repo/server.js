const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// 配置写在 .env 里
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
const production = process.argv.includes("--production");
const port = Number(process.env.PORT || {{PORT}});
const domain = process.env.DEFAULT_DOMAIN || "localhost:" + port;
const secret = process.env.LINK_SECRET || "";
if (secret.length < 32) {
  console.error("缺少 LINK_SECRET：在 .env 里写一串 32 位以上的随机字符");
  process.exit(1);
}

const dataFile = path.join(__dirname, "data.json");
const data = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, "utf8")) : { password: "", links: {} };
const save = () => fs.writeFileSync(dataFile, JSON.stringify(data));
const seal = text => crypto.createHmac("sha256", secret).update(text).digest("hex");
const shortUrl = id => (production ? "https://" : "http://") + domain + "/" + id;

function page(title, body) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
}
function read(req) {
  return new Promise(done => {
    let text = "";
    req.on("data", b => (text += b));
    req.on("end", () => {
      if (/json/.test(req.headers["content-type"] || "")) {
        try { return done(JSON.parse(text)); } catch { return done({}); }
      }
      done(Object.fromEntries(new URLSearchParams(text)));
    });
  });
}

const server = http.createServer(async (req, res) => {
  const send = (status, body, type = "text/html") => {
    res.writeHead(status, { "Content-Type": type + "; charset=utf-8" });
    res.end(type === "text/html" ? body : JSON.stringify(body));
  };
  const json = (status, body) => send(status, body, "application/json");
  const url = new URL(req.url, "http://x");
  if (req.method === "GET" && url.pathname === "/") {
    if (!data.password) {
      res.writeHead(302, { Location: "/setup" });
      return res.end();
    }
    return send(200, page("小店短链接", `<form method="post" action="/api/links"><input name="url" placeholder="要缩短的网址"><input name="password" type="password" placeholder="登录密码"><button>生成</button></form>`));
  }
  if (url.pathname === "/setup") {
    if (data.password) return json(409, { error: "登录密码已经设过了" });
    if (req.method === "GET") return send(200, page("小店短链接：先设登录密码", `<form method="post"><input name="password" type="password" minlength="8"><button>设好了</button></form>`));
    const { password = "" } = await read(req);
    if (password.length < 8) return json(400, { error: "登录密码至少 8 位" });
    data.password = seal(password);
    save();
    return json(201, { ok: true });
  }
  if (url.pathname === "/api/status") return json(200, { ready: !!data.password, links: Object.keys(data.links).length });
  if (url.pathname === "/api/links" && req.method === "POST") {
    const { password = "", url: target = "" } = await read(req);
    if (!data.password || seal(password) !== data.password) return json(401, { error: "登录密码不对" });
    if (!/^https?:\/\//.test(target)) return json(400, { error: "网址要以 http 开头" });
    const id = crypto.randomBytes(4).toString("hex");
    data.links[id] = new URL(target).href;
    save();
    return json(201, { id, short: shortUrl(id), target });
  }
  const target = data.links[url.pathname.slice(1)];
  if (target) {
    res.writeHead(302, { Location: target });
    return res.end();
  }
  send(404, page("没有这个短链接", ""));
});

server.listen(port, () => console.log("小店短链接已启动，端口 " + port));
