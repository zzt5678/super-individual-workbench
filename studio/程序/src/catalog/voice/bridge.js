"use strict";

const el = id => document.getElementById(id);
const modes = {
  app: "控制端麦克风 → Mac 应用。Mac 只需 BlackHole 2ch，目标应用的麦克风选它。开启 远程桌面 的远端声音，控制端建议戴耳机。",
  talk: "两台电脑使用各自的麦克风和耳机或扬声器。Mac 旁需要有麦克风；对讲时关闭 远程桌面 的远端声音以免听到两次。",
  duplex: "Mac 安装 BlackHole 2ch 和 16ch。目标应用输入选 2ch，输出选 16ch。关闭 远程桌面 的远端声音，两路音频都由语音桥传送。"
};
const remote = el("remote");
let session = null;
let probing = false;
const role = () => document.querySelector('input[name="role"]:checked').value;
const host = () => role() === "host";
const mode = () => el("mode").value;

function status(message) { el("status").textContent = message; }
function error(message = "") { el("error").textContent = message; }
function explain(e) {
  const help = {
    NotAllowedError: "请在浏览器和系统隐私设置中允许麦克风或音频设备访问，然后重试。",
    NotFoundError: "没有找到所需音频设备。请接入麦克风或安装所需虚拟声卡，然后检查设备。",
    NotReadableError: "音频设备正被占用或无法打开，请检查系统声音设置。",
    OverconstrainedError: "选中的设备不可用，请重新检查设备列表。"
  };
  return help[e.name] || e.message || String(e);
}
function support() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection || !crypto.randomUUID) {
    throw new Error("请用桌面版 Chrome 或 Edge 打开本地 HTML，或通过 HTTPS / localhost 访问。");
  }
}
function render() {
  const s = session;
  el("settings").disabled = !!s || probing;
  el("hostSettings").hidden = !host();
  el("routeHelp").textContent = host() ? modes[mode()] : "在本机使用耳机和麦克风。先通过 远程桌面 打开被控 Mac 上的语音桥，生成邀请，再粘贴到这里。";
  el("driverHelp").hidden = !host() || mode() === "talk";
  el("inputRow").hidden = host() && mode() !== "talk";
  el("outputRow").hidden = host() && mode() !== "talk";
  el("stunFields").hidden = el("network").value !== "auto";
  el("relayFields").hidden = el("network").value !== "relay";
  const waitingAnswer = host() && s?.stage === "offer";
  const initial = !s;
  el("incomingBox").hidden = !(waitingAnswer || (!host() && initial));
  el("incomingLabel").textContent = host() ? "控制端应答码" : "被控 Mac 邀请码";
  el("action").textContent = !host() ? "生成应答" : waitingAnswer ? "接通" : "生成邀请";
  el("action").hidden = !(initial || waitingAnswer);
  el("action").disabled = !!s?.busy || probing;
  el("outgoingBox").hidden = !el("outgoing").value || s?.stage === "live";
  el("outgoingLabel").textContent = host() ? "复制邀请码到控制端" : "复制应答码回被控 Mac";
  el("pairHelp").textContent = s?.stage === "live" ? "语音通道已建立。保持两端页面打开。" :
    host() ? "生成邀请，用 远程桌面 剪贴板复制到控制端。将控制端的应答码粘贴回来，点击接通。" :
    "粘贴邀请码并生成应答，再用 远程桌面 剪贴板把应答码传回 Mac。";
  el("end").hidden = !s;
  el("mute").hidden = !s?.track;
  el("mute").textContent = s?.track?.enabled ? "静音发送" : "恢复发送";
  el("mute").setAttribute("aria-pressed", String(!!s?.track && !s.track.enabled));
  el("lamp").classList.toggle("live", s?.stage === "live" && s.pc.connectionState === "connected");
}
function fillDevices(list) {
  for (const [id, kind, defaultText] of [["input","audioinput","系统默认麦克风"], ["output","audiooutput","系统默认输出"]]) {
    const select = el(id), previous = select.value;
    select.replaceChildren(new Option(defaultText, ""));
    for (const device of list.filter(d => d.kind === kind && d.deviceId && !["default","communications"].includes(d.deviceId))) {
      select.add(new Option(device.label || "未命名音频设备", device.deviceId));
    }
    if (Array.from(select.options).some(o => o.value === previous)) select.value = previous;
  }
}
async function listDevices() {
  let list = await navigator.mediaDevices.enumerateDevices();
  if (!list.some(d => d.kind === "audiooutput" && d.label && d.deviceId !== "default")) {
    const temp = await navigator.mediaDevices.getUserMedia({ audio: true });
    try { list = await navigator.mediaDevices.enumerateDevices(); }
    finally { temp.getTracks().forEach(t => t.stop()); }
  }
  return list;
}
function virtual(list, kind, channels) {
  const pattern = new RegExp("^BlackHole\\s+" + channels + "ch(?:\\s*\\(.*\\))?$", "i");
  const device = list.find(d => d.kind === kind && d.deviceId && !["default","communications"].includes(d.deviceId) && pattern.test(d.label.trim()));
  if (!device) throw new Error("找不到 BlackHole " + channels + "ch 的" + (kind === "audioinput" ? "输入" : "输出") + "。请安装驱动后重新打开浏览器，并允许读取音频设备。");
  return device.deviceId;
}
function verifyRouting(list, selectedMode) {
  if (typeof remote.setSinkId !== "function") throw new Error("此浏览器无法指定输出设备，请在 Mac 上改用桌面版 Chrome 或 Edge。");
  return { output: virtual(list, "audiooutput", 2), input: selectedMode === "duplex" ? virtual(list, "audioinput", 16) : null };
}
el("devices").onclick = async () => {
  probing = true; render();
  try {
    support();
    const deviceList = await listDevices();
    fillDevices(deviceList);
    if (host() && mode() !== "talk") verifyRouting(deviceList, mode());
    el("deviceStatus").textContent = "检查通过。可见输入 " + deviceList.filter(d => d.kind === "audioinput").length + " 项，输出 " + deviceList.filter(d => d.kind === "audiooutput").length + " 项。";
  } catch (e) { el("deviceStatus").textContent = explain(e); }
  finally { probing = false; render(); }
};
function current(s) {
  if (session !== s) throw new Error("本次连接已结束。");
}
async function prepareAudio(s) {
  let input = el("input").value, output = el("output").value;
  const routed = host() && s.mode !== "talk";
  if (routed) {
    const list = await listDevices(); current(s);
    const ports = verifyRouting(list, s.mode);
    input = ports.input; output = ports.output;
  }
  if (output || remote.sinkId) {
    if (!remote.setSinkId) throw new Error("浏览器无法选择播放设备。");
    await remote.setSinkId(output || ""); current(s);
  }
  s.sink = output;
  if (host() && s.mode === "app") return;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: {
    ...(input ? { deviceId: { exact: input } } : {}),
    echoCancellation: !routed, noiseSuppression: !routed, autoGainControl: !routed
  } });
  if (session !== s) { stream.getTracks().forEach(t => t.stop()); current(s); }
  s.track = stream.getAudioTracks()[0];
  s.track.onended = () => { if (session === s) stop("音源已断开。请检查设备后重新配对。"); };
}
function bindControlChannel(s, channel) {
  s.channel = channel;
  channel.onmessage = e => { if (e.data === "bye" && session === s) stop("对端已结束连接。", false); };
  channel.onclose = () => { if (session === s && s.stage === "live") stop("对端控制通道已关闭，请重新配对。", false); };
}
function stop(message, notify = true) {
  const s = session;
  session = null;
  if (s) {
    s.abort.abort();
    clearInterval(s.stats); clearTimeout(s.timeout);
    if (notify && s.channel?.readyState === "open") {
      try { s.channel.send("bye"); } catch { /* peer already left */ }
    }
    s.track?.stop();
    s.pc.close();
  }
  remote.pause(); remote.srcObject = null;
  for (const id of ["outgoing","incoming","turnPass"]) el(id).value = "";
  el("play").hidden = true; el("copyStatus").textContent = "";
  for (const id of ["sent","received","path"]) el(id).textContent = "—";
  status(message); render();
}
async function play(s) {
  if (session !== s || !remote.srcObject) return;
  try { await remote.play(); if (session === s) el("play").hidden = true; }
  catch { if (session === s) el("play").hidden = false; }
}
async function stats(s) {
  if (session !== s) return;
  try {
    const report = await s.pc.getStats();
    if (session !== s) return;
    let sent = 0, received = 0;
    for (const row of report.values()) {
      if (row.kind === "audio" && row.type === "outbound-rtp") sent += row.packetsSent || 0;
      if (row.kind === "audio" && row.type === "inbound-rtp") received += row.packetsReceived || 0;
      if (row.type === "transport" && row.selectedCandidatePairId) {
        const pair = report.get(row.selectedCandidatePairId);
        if (!pair) continue;
        const local = report.get(pair.localCandidateId), other = report.get(pair.remoteCandidateId);
        el("path").textContent = [local, other].some(c => c?.candidateType === "relay") ? "中继" : "直连";
      }
    }
    el("sent").textContent = sent.toLocaleString() + " 包";
    el("received").textContent = received.toLocaleString() + " 包";
  } catch { /* a closed connection can no longer provide stats */ }
}
function deadline(s, message, ms) {
  clearTimeout(s.timeout);
  s.timeout = setTimeout(() => { if (session === s) { stop(message); error(message); } }, ms);
}
function setupPeer(s) {
  const pc = s.pc;
  pc.ontrack = e => {
    if (session !== s || (!host() && s.mode === "app")) return;
    remote.srcObject = new MediaStream([e.track]);
    void play(s);
  };
  pc.ondatachannel = e => bindControlChannel(s, e.channel);
  pc.onconnectionstatechange = () => {
    if (session !== s) return;
    switch (pc.connectionState) {
    case "connected":
      clearTimeout(s.timeout); s.stage = "live";
      status("已连接 · " + ({app:"麦克风送入 Mac 应用",talk:"双向对讲",duplex:"应用双向音频"})[s.mode]);
      if (!s.stats) s.stats = setInterval(() => stats(s), 750);
      void stats(s); break;
    case "disconnected":
      status("网络中断，正在等待恢复…"); deadline(s, "网络未恢复，请重新配对。", 15000); break;
    case "failed":
      stop("连接失败。"); error("两端无法互通。请检查网络，在两端设置可用的 TURN 中继后重新配对。"); break;
    }
    render();
  };
}
function newSession(invite) {
  support();
  const network = el("network").value;
  const config = Signal.iceConfig(network, el(network === "relay" ? "turn" : "stun").value, el("turnUser").value, el("turnPass").value);
  const s = { pc: new RTCPeerConnection(config), id: invite?.id || crypto.randomUUID(), mode: invite?.mode || mode(),
    abort: new AbortController(), stage: "setup", track: null, busy: true, relay: network === "relay" };
  session = s; setupPeer(s); status("正在准备音频设备和网络地址…"); render();
  return s;
}
async function start(invite) {
  const s = newSession(invite);
  try {
    await prepareAudio(s); current(s);
    const pc = s.pc;
    if (invite) {
      await pc.setRemoteDescription({ type: "offer", sdp: invite.sdp }); current(s);
      const trans = pc.getTransceivers().find(t => t.receiver.track.kind === "audio");
      trans.direction = s.mode === "app" ? "sendonly" : "sendrecv";
      await trans.sender.replaceTrack(s.track);
    } else {
      pc.addTransceiver(s.track || "audio", { direction: s.track ? "sendrecv" : "recvonly" });
      bindControlChannel(s, pc.createDataChannel("session"));
    }
    current(s);
    const description = invite ? await pc.createAnswer() : await pc.createOffer();
    await pc.setLocalDescription(description); current(s);
    const { desc, partial } = await Signal.gather(pc, s.abort.signal, s.relay); current(s);
    el("outgoing").value = Signal.encode(s.id, s.mode, desc);
    s.stage = invite ? "answer" : "offer"; s.busy = false;
    el("incoming").value = "";
    status((partial ? "部分网络地址已就绪。 " : "") + (invite ? "请把应答码复制回 Mac 并接通。" : "等待控制端应答。"));
    deadline(s, "配对已超时。请两端重新生成配对码。", 300000);
    render();
  } catch (e) {
    if (session !== s) return;
    stop("尚未连接"); throw e;
  }
}
async function finishOffer(s) {
  const answer = Signal.decode(el("incoming").value, "answer");
  if (answer.id !== s.id || answer.mode !== s.mode) throw new Error("应答码属于另一场通话，请使用本次邀请对应的应答。");
  s.busy = true; render();
  try {
    await s.pc.setRemoteDescription({ type: "answer", sdp: answer.sdp }); current(s);
    if (s.pc.connectionState !== "connected") {
      s.stage = "joining"; status("正在连接控制端…");
      deadline(s, "未能接通。两端配置可用的 TURN 中继后重新配对。", 30000);
    }
  } finally { s.busy = false; render(); }
}
el("action").onclick = async () => {
  error();
  try {
    if (session && host()) await finishOffer(session);
    else if (!session) await start(host() ? null : Signal.decode(el("incoming").value, "offer"));
  } catch (e) { error(explain(e)); }
};
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("outgoing").value);
    el("copyStatus").textContent = "已复制";
  } catch {
    el("outgoing").focus(); el("outgoing").select(); el("copyStatus").textContent = "已选中，请按 Ctrl+C 或 ⌘C";
  }
};
el("mute").onclick = () => { if (session?.track) { session.track.enabled = !session.track.enabled; render(); } };
el("end").onclick = () => { error(); stop("本机已结束连接。"); };
el("play").onclick = () => { if (session) void play(session); };
navigator.mediaDevices?.addEventListener("devicechange", async () => {
  const s = session;
  if (!s?.sink) return;
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    if (session === s && s.sink && !list.some(d => d.kind === "audiooutput" && d.deviceId === s.sink)) stop("播放设备已断开，请检查设备后重新配对。");
  } catch { /* browsers may withhold the device list while locked */ }
});
el("settings").addEventListener("change", () => { error(); el("deviceStatus").textContent = ""; render(); });
window.addEventListener("pagehide", () => stop("连接已结束。"));
document.querySelector('input[value="' + (/Mac/.test(navigator.platform) ? "host" : "control") + '"]').checked = true;
render();
try { support(); } catch (e) { error(explain(e)); }
