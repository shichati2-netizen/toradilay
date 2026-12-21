const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { checkPortableUpdate } = require("../electron/portable-update.cjs");

async function validate() {
  const properties = { KD_STATION_PUBLISH_KEY: "publisher-key-for-test-only-123456" };
  const token = "station-connection-key";
  const props = {
    getProperties: () => ({ ...properties }),
    getProperty: key => properties[key],
    setProperty: (key, value) => { properties[key] = value; },
    setProperties: values => Object.assign(properties, values),
    deleteProperty: key => delete properties[key],
  };
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => props },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  });
  const source = fs.readFileSync(require.resolve("../apps-script/ToraDelia_Combined_Mail_Transcription.gs"), "utf8");
  vm.runInContext(source, context);
  context.isAuthorizedTranscriptionToken_ = candidate => candidate === token;
  context.transcriptionJsonOutput_ = value => value;
  const send = (action, payload = {}) => context.kdStationManagement_({ action, token, ...payload });
  const key = properties.KD_STATION_PUBLISH_KEY;
  const targetVersion = "1.0.660-1";
  assert.equal(send("stations-publish", { targetVersion }).ok, false);
  assert.equal(send("stations-publish", { targetVersion, key: token }).ok, false);
  assert.equal(send("stations-publish", { key, targetVersion, settings: { kiosk: {
    rootFolderName: "Shared Drive", kioskTitle: "Station only", scannerFastMode: true, autoLogoutSeconds: 50,
  } } }).ok, true);
  const first = send("stations-heartbeat", {
    id: "063f223a-2247-4f13-a1bc-ffe1e8a24a60", name: "Station A", version: "1.0.657-1", state: "busy", revision: 0,
  });
  assert.equal(first.targetVersion, targetVersion);
  assert.deepEqual(Object.keys(first.settings.kiosk), ["rootFolderName"]);
  assert.equal(first.settings.kiosk.rootFolderName, "Shared Drive");
  assert.ok(first.revision > 0);
  const summary = send("stations-status");
  assert.equal(summary.stations[0].state, "busy");
  assert.equal(summary.stations[0].version, "1.0.657-1");
  assert.ok(summary.stations[0].lastSeen);
  assert.equal(send("stations-status", { token: "bad" }).ok, false);
  const id = summary.stations[0].id;
  const heartbeat = { id, name: "Station A", version: "1.0.657-1", state: "available", revision: first.revision };
  assert.equal(send("stations-rename", { id, name: "עמדת ספרייה" }).ok, false);
  assert.equal(send("stations-rename", { key, id, name: "עמדת ספרייה" }).ok, true);
  send("stations-heartbeat", heartbeat);
  assert.equal(send("stations-status").stations[0].name, "עמדת ספרייה");
  assert.equal(send("stations-rename", { key, id, name: "" }).ok, true);
  assert.equal(send("stations-status").stations[0].name, "Station A");
  assert.equal(send("stations-delete", { id }).ok, false);
  assert.equal(send("stations-delete", { key, id }).ok, true);
  assert.equal(send("stations-delete", { key, id }).ok, true);
  assert.equal(send("stations-heartbeat", heartbeat).targetVersion, "");
  assert.equal(send("stations-status").stations.length, 0);
  assert.equal(send("stations-rename", { key, id, name: "עמדה" }).ok, false);


  const name = `Kinyan-Daat-Windows-v${targetVersion}.zip`;
  const tag = `portable-windows-v${targetVersion}`;
  const release = {
    tag_name: tag,
    assets: [{ name, size: 100, digest: "sha256:" + "ab".repeat(32),
      browser_download_url: `https://github.com/shichati2-netizen/toradilay/releases/download/${tag}/${name}` }],
  };
  const network = { fetch: async url => {
    assert.ok(url.endsWith("/tags/" + tag));
    return Response.json(release);
  } };
  const update = await checkPortableUpdate("1.0.657-1", network, targetVersion);
  assert.equal(update.version, targetVersion);
  assert.equal(await checkPortableUpdate(targetVersion, network, targetVersion), null);
  assert.equal(await checkPortableUpdate("1.0.661-1", network, targetVersion), null);
  await assert.rejects(checkPortableUpdate("1.0.657-1", {
    fetch: async () => Response.json({ ...release, prerelease: true }),
  }, targetVersion));
  console.log("Station settings, publisher authorization, heartbeat, and approved portable release checks passed.");
}

validate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
