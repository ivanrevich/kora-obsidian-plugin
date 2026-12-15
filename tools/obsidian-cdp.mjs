// Drive a running Obsidian (started with --remote-debugging-port=9333) for manual end-to-end checks.
// node tools/obsidian-cdp.mjs eval '<js returning a value>' | evalfile <file.js> | shot <file.png>
// TARGET=<window title prefix> picks a window; default: the first non-Settings window.
const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const pages = list.filter((t) => t.type === "page"); const page = pages.find((t) => process.env.TARGET ? t.title.startsWith(process.env.TARGET) : !t.title.startsWith("Settings")) ?? pages[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const [cmd, arg] = process.argv.slice(2);
if (cmd === "evalfile") { const { readFileSync } = await import("node:fs"); const code = readFileSync(arg, "utf8"); const r = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) console.log("EXC", JSON.stringify(r.result.exceptionDetails).slice(0, 1500)); else console.log(JSON.stringify(r.result?.result?.value)); } else if (cmd === "eval") {
  const r = await send("Runtime.evaluate", { expression: `(async () => { ${arg} })()`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) console.log("EXC", JSON.stringify(r.result.exceptionDetails).slice(0, 1500));
  else console.log(JSON.stringify(r.result?.result?.value));
} else if (cmd === "shot") {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(arg, Buffer.from(r.result.data, "base64"));
  console.log("saved", arg);
}
ws.close();
process.exit(0);
