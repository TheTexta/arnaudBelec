// Validation preload: block non-loopback Node I/O before loading application
// code. Run with a clean allowlisted environment; this never reads .env files.
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";

function local(host) {
  return !host || ["localhost", "127.0.0.1", "::1", "[::1]"].includes(String(host));
}
function deny(host) {
  if (!local(host)) throw new Error("Offline validation blocked a non-loopback request.");
}
for (const [target, name] of [[net, "connect"], [net, "createConnection"], [tls, "connect"]]) {
  const original = target[name];
  target[name] = function (...args) {
    const first = args[0];
    if (first && typeof first === "object") { deny(first.host); deny(first.hostname); deny(first.servername); }
    else if (typeof args[1] === "string") deny(args[1]);
    return original.apply(this, args);
  };
}
const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (first && typeof first === "object") { deny(first.host); deny(first.hostname); }
  else if (typeof args[1] === "string") deny(args[1]);
  return socketConnect.apply(this, args);
};
const lookup = dns.lookup;
dns.lookup = function (host, ...args) { deny(host); return lookup.call(this, host, ...args); };
const fetch = globalThis.fetch;
globalThis.fetch = (input, ...args) => {
  deny(new URL(typeof input === "string" || input instanceof URL ? input : input.url).hostname);
  return fetch(input, ...args);
};
syncBuiltinESMExports();
