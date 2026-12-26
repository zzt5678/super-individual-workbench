"use strict";

const Signal = (() => {
  const modes = new Set(["app", "talk", "duplex"]);
  const version = "VB1.";
  function encode(id, mode, description) {
    const json = JSON.stringify({ id, mode, type: description.type, sdp: description.sdp });
    const bytes = new TextEncoder().encode(json);
    return version + btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""));
  }
  function decode(text, type) {
    const value = text.trim();
    if (value.length > 100000 || !value.startsWith(version)) {
      throw new Error("请粘贴由本工具生成的完整配对码，以 VB1. 开头。");
    }
    let data;
    try {
      const bytes = Uint8Array.from(atob(value.slice(version.length)), c => c.charCodeAt(0));
      data = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error("配对码不完整，请重新复制。");
    }
    if (!data || data.type !== type) throw new Error(type === "offer" ? "这里需要被控 Mac 的邀请码。" : "这里需要控制端的应答码。");
    if (!/^[a-f0-9-]{36}$/i.test(data.id) || !modes.has(data.mode) || typeof data.sdp !== "string" ||
        !/^m=audio /m.test(data.sdp) || !/^m=application /m.test(data.sdp) || /^m=(?!audio |application )/m.test(data.sdp)) {
      throw new Error("无法识别配对信息，请两端使用同一版本重新配对。");
    }
    return data;
  }
  function iceConfig(kind, address, username, credential) {
    if (kind === "local") return { iceServers: [] };
    const urls = address.trim();
    if (kind === "auto" && /^stuns?:[^\s/]+$/i.test(urls)) return { iceServers: [{ urls }] };
    if (kind === "relay" && /^turns?:[^\s/]+$/i.test(urls) && username.trim() && credential) {
      return { iceTransportPolicy: "relay", iceServers: [{ urls, username: username.trim(), credential }] };
    }
    throw new Error("请检查网络设置中的服务器地址和凭据。");
  }
  // Manual signaling carries the candidates in a single description on each side.
  async function gather(pc, signal, relayOnly) {
    let partial = false;
    if (signal.aborted) throw new Error("连接已结束。");
    if (pc.iceGatheringState !== "complete") {
      partial = await new Promise((resolve, reject) => {
        const changed = () => { if (pc.iceGatheringState === "complete") done(false); };
        const abort = () => { clean(); reject(new Error("连接已结束。")); };
        const timer = setTimeout(() => done(true), 10000);
        function clean() {
          clearTimeout(timer);
          pc.removeEventListener("icegatheringstatechange", changed);
          signal.removeEventListener("abort", abort);
        }
        function done(timedOut) { clean(); resolve(timedOut); }
        pc.addEventListener("icegatheringstatechange", changed);
        signal.addEventListener("abort", abort, { once: true });
        changed();
      });
    }
    const desc = pc.localDescription;
    if (!desc || !/^a=candidate:/m.test(desc.sdp)) throw new Error("未获得可用网络地址，请检查网络设置后重试。");
    if (relayOnly && !/^a=candidate:.* typ relay\b/m.test(desc.sdp)) throw new Error("未获得 TURN 中继地址，请检查服务器、凭据及端口。");
    return { desc, partial };
  }
  return { encode, decode, iceConfig, gather };
})();
