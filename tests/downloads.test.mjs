import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const code = await readFile(new URL("../docs/downloads.js", import.meta.url), "utf8");
const html = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
const base = "https://github.com/SouzaEu/Auto-apply-downloads/releases/download/";
const assets = { windows: "CV-Auto-Windows-Setup.exe", macos: "CV-Auto-macos-arm64.dmg" };

function release(tag, platform, prerelease = false) {
  const asset = assets[platform];
  return {
    tag_name: tag, prerelease, draft: false,
    assets: [asset, asset + ".sha256"].map(name => ({
      name, state: "uploaded", browser_download_url: base + tag + "/" + name,
    })),
  };
}

async function page(navigator, releases = [], error = false) {
  const auto = [{ href: "#download", textContent: "Experimentar grátis" }];
  const links = Object.fromEntries(Object.keys(assets).map(platform => {
    const tag = new RegExp(`data-download-platform="${platform}"[^>]*href="([^"]+)"`).exec(html);
    assert.ok(tag, `HTML fallback for ${platform}`);
    return [platform, [{ href: tag[1] }]];
  }));
  const statuses = { windows: [{}] };
  const versions = { windows: [{}], macos: [{}] };
  const cards = { windows: [{ classList: { toggle() {} } }], macos: [{ classList: { toggle() {} } }] };
  const document = {
    querySelectorAll(selector) {
      if (selector === "[data-download-auto]") return auto;
      for (const [attribute, group] of Object.entries({
        "data-download-platform": links, "data-platform-status": statuses, "data-platform-version": versions,
        "data-platform-card": cards,
      })) {
        const match = new RegExp('^\\[' + attribute + '="([^"]+)"\\]$').exec(selector);
        if (match) return group[match[1]] || [];
      }
      return [];
    },
  };
  vm.runInNewContext(code, {
    navigator, document,
    fetch: async () => {
      if (error) throw new Error("offline");
      return { ok: true, json: async () => releases };
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  return { auto: auto[0], windows: links.windows[0], macos: links.macos[0], status: statuses.windows[0], versions, cards };
}

test("chooses the appropriate desktop download while keeping both installers visible", async () => {
  const windows = await page({ userAgentData: { platform: "Windows" } });
  assert.equal(windows.auto.textContent, "Baixar para Windows");
  assert.equal(windows.cards.windows[0].hidden, false);
  assert.equal(windows.cards.macos[0].hidden, false);
  const mac = await page({ platform: "MacIntel", maxTouchPoints: 0 });
  assert.equal(mac.auto.textContent, "Baixar para Mac");
  assert.equal(mac.cards.windows[0].hidden, false);
  assert.equal(mac.cards.macos[0].hidden, false);
  for (const navigator of [
    { platform: "MacIntel", maxTouchPoints: 5 },
    { userAgent: "Android", userAgentData: { platform: "Linux", mobile: true } },
    { userAgent: "iPhone" },
    { platform: "Linux x86_64" },
  ]) {
    assert.equal((await page(navigator)).auto.href, "#download");
  }
});

test("selects each platform independently, including the published Windows beta", async () => {
  const result = await page({ platform: "Win32" }, [
    release("v2026.11.8.188", "macos"),
    release("v2026.11.11.200", "macos"),
    release("v2026.12.7.260-windows-beta", "windows", true),
    release("v2026.11.14.210", "windows"),
  ]);
  assert.equal(result.auto.href, base + "v2026.12.7.260-windows-beta/" + assets.windows);
  assert.equal(result.macos.href, base + "v2026.12.6.259/" + assets.macos);
  assert.equal(result.status.hidden, false);
  assert.equal(result.versions.windows[0].textContent, "Build 260");
  assert.equal(result.versions.macos[0].textContent, "Build 259");
});

test("ignores drafts, incomplete releases, foreign URLs and older versions", async () => {
  const draft = { ...release("v2026.12.7.260", "windows"), draft: true };
  const incomplete = release("v2026.12.8.261", "windows");
  incomplete.assets.pop();
  const foreign = release("v2026.12.9.262", "windows");
  foreign.assets[0].browser_download_url = "https://example.invalid/app.exe";
  const result = await page({ platform: "Win32" }, [
    draft, incomplete, foreign, release("v2026.11.8.180", "windows"),
  ]);
  assert.match(result.auto.href, /259-windows-beta/);
});

test("stable publication replaces the beta and failed lookups preserve usable links", async () => {
  const stable = await page({ platform: "Win32" }, [release("v2026.12.7.260", "windows")]);
  assert.equal(stable.status.hidden, true);
  assert.equal(stable.auto.href, base + "v2026.12.7.260/" + assets.windows);
  const offline = await page({ platform: "MacIntel" }, [], true);
  assert.equal(offline.auto.href, base + "v2026.12.6.259/" + assets.macos);
  assert.equal(offline.versions.macos[0].textContent, "Build 259");
});

test("installer dialog keeps both direct fallbacks and avoids opening links without an explicit action", () => {
  assert.match(html, /<dialog id="installer-dialog"/);
  for (const platform of Object.keys(assets)) {
    assert.match(html, new RegExp('data-install-guide="' + platform + '" hidden'));
    const href = new RegExp(`data-download-platform="${platform}"[^>]*href="([^"]+)"`).exec(html)?.[1];
    assert.ok(href?.startsWith(base));
    assert.ok(href?.endsWith(assets[platform]));
  }
  assert.match(html, /<a id="installer-continue" data-i18n=/);
  assert.match(html, /Se o antivírus disser que o arquivo é perigoso, não abra\./);
  const modal = html.match(/<dialog id="installer-dialog"[\s\S]*?<\/dialog>/)[0];
  assert.match(modal, /data-i18n="installer.continue">Baixar</);
  assert.doesNotMatch(modal, /GitHub|SmartScreen|SHA-256|checksum/i);
});
