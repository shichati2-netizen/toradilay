const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");

const scriptOrigins = new Set(["https://script.google.com", "https://script.googleusercontent.com"]);
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const noBodyStatuses = new Set([204, 205, 304]);

function curlValue(value) {
  return '"' + value.replace(/["\\\n\r\t]/g, character => ({
    '"': '\\"', "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t",
  })[character]) + '"';
}

function requestWithWindows(curl, url, method, headers, data, signal) {
  const config = ['url = ' + curlValue(url.href), 'request = ' + curlValue(method)];
  for (const [name, value] of headers) config.push('header = ' + curlValue(name + ': ' + value));
  if (data !== null) config.push('data-raw = ' + curlValue(data));
  return new Promise((resolve, reject) => {
    const child = spawn(curl, [
      "-q", "--config", "-", "--silent", "--show-error", "--include",
      "--suppress-connect-headers", "--globoff", "--proto", "=https",
    ], { windowsHide: true, signal, stdio: ["pipe", "pipe", "ignore"] });
    const output = [];
    let length = 0;
    child.stdout.on("data", chunk => {
      length += chunk.length;
      if (length > 32 * 1024 * 1024) {
        reject(new Error("Google Apps Script response exceeds the desktop limit."));
        child.kill();
      } else output.push(chunk);
    });
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.on("close", code => {
      if (code !== 0) {
        const error = new Error("Windows curl request failed.");
        error.cause = { code: "WINDOWS_CURL_" + code };
        reject(error);
      } else resolve(Buffer.concat(output));
    });
    child.stdin.end(config.join("\n") + "\n", "utf8");
  });
}

function windowsResponse(output) {
  let start = 0;
  while (start < output.length) {
    const end = output.indexOf("\r\n\r\n", start);
    if (end < 0) break;
    const [statusLine, ...fields] = output.toString("latin1", start, end).split("\r\n");
    const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(statusLine)?.[1]);
    if (!status) break;
    start = end + 4;
    if (status < 200) continue;
    const headers = new Headers();
    for (const line of fields) {
      const position = line.indexOf(":");
      if (position > 0) headers.append(line.slice(0, position), line.slice(position + 1).trim());
    }
    return new Response(noBodyStatuses.has(status) ? null : output.subarray(start), { status, headers });
  }
  throw new Error("Windows returned an invalid Google Apps Script response.");
}

function createWindowsScriptFetch() {
  const systemRoot = process.env.SystemRoot;
  if (process.platform !== "win32" || !systemRoot || process.env.NODE_EXTRA_CA_CERTS) return undefined;
  const curl = path.join(systemRoot, "System32", "curl.exe");
  if (!existsSync(curl)) return undefined;

  return async (url, options) => {
    let target = new URL(url);
    let method = (options.method || "GET").toUpperCase();
    let data = options.body == null ? null : options.body instanceof URLSearchParams ? options.body.toString() : options.body;
    if (!scriptOrigins.has(target.origin) || !["GET", "POST"].includes(method) ||
        (data !== null && (typeof data !== "string" || Buffer.byteLength(data) > 4 * 1024 * 1024))) {
      return fetch(url, options);
    }
    const headers = new Headers(options.headers);
    const signal = options.signal ?? AbortSignal.timeout(45_000);
    for (let redirects = 0; redirects <= 10; redirects++) {
      if (target.username || target.password) throw new Error("Unexpected credentials in the Google Apps Script address.");
      const response = windowsResponse(await requestWithWindows(curl, target, method, headers, data, signal));
      const location = response.headers.get("location");
      if (!location || !redirectStatuses.has(response.status) || options.redirect === "manual") return response;
      if (options.redirect === "error") throw new Error("Unexpected Google Apps Script redirect.");
      const next = new URL(location, target);
      if (!scriptOrigins.has(next.origin) || next.username || next.password) {
        throw new Error("The Google Apps Script redirect did not point to a Google Script host.");
      }
      if (response.status === 303 || ([301, 302].includes(response.status) && method === "POST")) {
        method = "GET";
        data = null;
        headers.delete("content-type");
        headers.delete("content-length");
      }
      if (target.origin !== next.origin) {
        if (data !== null) throw new Error("A Google Apps Script redirect tried to forward the request body.");
        for (const name of ["authorization", "cookie", "proxy-authorization"]) headers.delete(name);
      }
      target = next;
    }
    throw new Error("Google Apps Script exceeded the redirect limit.");
  };
}

module.exports = { createWindowsScriptFetch, windowsResponse, curlValue };
