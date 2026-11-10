/*
 * Milestone 0 acceptance run: the pinned OpenDesign workspace framed inside a stand-in EnmoLab
 * page, through ENMO's design gateway, at 1440x900 and 390x844. Synthetic content only.
 * Prints one line per check (PASS / FAIL) and exits non-zero on any FAIL.
 * Needs the daemon (scripts/design/od-up.sh) and the harness (scripts/design/proof-up.sh).
 * Run from apps/web: node scripts/design-proof.mjs
 */
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const HOST = "http://localhost:7463";
const GATEWAY = "http://localhost:7462";
const OUT = "/tmp/od-proof";
const TOKEN = readFileSync(`${process.env.HOME}/od-pin/proof/token`, "utf8").trim();
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];

let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const odFrame = (page) => page.frames().find((frame) => frame.url().startsWith(GATEWAY));
const inFrame = (page, path, init) =>
  odFrame(page).evaluate(
    async ([url, options]) => {
      const response = await fetch(url, options ?? undefined);
      const text = await response.text();
      return {
        status: response.status,
        text: text.slice(0, 4000),
        type: response.headers.get("content-type"),
      };
    },
    [path, init ?? null],
  );

// ── Without a session: nothing, not even the page ───────────────────────────────────────────────
for (const path of [
  "/",
  "/_next/static/chunks/x.js",
  "/api/projects",
  "/api/projects/enmo-synth-a/files",
]) {
  const response = await fetch(`${GATEWAY}${path}`);
  check(`no session: ${path} is refused`, response.status === 401, `status ${response.status}`);
}
{
  const response = await fetch(`${GATEWAY}/__enmo/enter?token=wrong&projects=enmo-synth-a`, {
    redirect: "manual",
  });
  check("a wrong handover token is refused", response.status === 401, `status ${response.status}`);
}

const browser = await chromium.launch();
try {
  for (const size of SIZES) {
    const tag = size.name;
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    await page.goto(`${HOST}/?projects=enmo-synth-a`);
    await page.frameLocator("#od").getByText("Synthetic A").first().waitFor({ timeout: 30000 });
    const frame = page.frameLocator("#od");
    check(
      `${tag}: the workspace opens on the client's project inside the frame`,
      /\/projects\/enmo-synth-a/.test(odFrame(page).url()),
      odFrame(page).url(),
    );
    check(`${tag}: the ENMO page around it is still the page`, page.url().startsWith(HOST));
    await page.screenshot({ path: `${OUT}/${tag}-01-project.png` });

    // The handover token is not kept anywhere the workspace's scripts can read.
    const leak = await odFrame(page).evaluate((token) => {
      const inUrl = location.href.includes(token);
      const inCookie = document.cookie.includes(token);
      const inHtml = document.documentElement.outerHTML.includes(token);
      let inStorage = false;
      for (let i = 0; i < localStorage.length; i += 1) {
        if ((localStorage.getItem(localStorage.key(i)) ?? "").includes(token)) inStorage = true;
      }
      return { inUrl, inCookie, inHtml, inStorage };
    }, TOKEN);
    check(
      `${tag}: no session secret in the frame's address, cookies visible to script, page or storage`,
      !leak.inUrl && !leak.inCookie && !leak.inHtml && !leak.inStorage,
      JSON.stringify(leak),
    );

    // Project scope.
    const list = await inFrame(page, "/api/projects");
    const ids = (JSON.parse(list.text).projects ?? []).map((project) => project.id);
    check(
      `${tag}: the project list holds this client's project only`,
      list.status === 200 && ids.length === 1 && ids[0] === "enmo-synth-a",
      ids.join(","),
    );
    const other = await inFrame(page, "/api/projects/enmo-synth-b/files");
    check(
      `${tag}: another client's project is refused`,
      other.status === 403,
      `status ${other.status}`,
    );
    const otherRaw = await inFrame(page, "/api/projects/enmo-synth-b/raw/secret.html");
    check(
      `${tag}: another client's file is refused`,
      otherRaw.status === 403,
      `status ${otherRaw.status}`,
    );
    const otherRun = await inFrame(page, "/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ agentId: "claude", message: "x", projectId: "enmo-synth-b" }),
    });
    check(
      `${tag}: a run for another client's project is refused`,
      otherRun.status === 403,
      `status ${otherRun.status}`,
    );
    const allRuns = await inFrame(page, "/api/runs");
    check(
      `${tag}: listing every run is refused`,
      allRuns.status === 403,
      `status ${allRuns.status}`,
    );

    // Refused surfaces, on the caller's own project too.
    for (const [method, path] of [
      ["POST", "/api/projects/enmo-synth-a/terminals"],
      ["POST", "/api/projects/enmo-synth-a/deploy"],
      ["POST", "/api/projects/enmo-synth-a/media/generate"],
      ["DELETE", "/api/projects/enmo-synth-a"],
      ["POST", "/api/projects"],
      ["PUT", "/api/app-config"],
      ["POST", "/api/plugins/install"],
      ["POST", "/api/import/folder"],
      ["POST", "/api/daemon/shutdown"],
      ["GET", "/api/memory"],
      ["GET", "/artifacts/anything/index.html"],
    ]) {
      const answer = await inFrame(page, path, {
        method,
        headers: { "content-type": "application/json" },
        body: method === "GET" ? undefined : "{}",
      });
      check(
        `${tag}: ${method} ${path} is refused`,
        answer.status === 403,
        `status ${answer.status}`,
      );
    }

    // Files: write through the frame, and see it arrive in the open workspace without a reload
    // (the project's event stream runs through the gateway).
    const fileName = `proof-${tag}.html`;
    const wrote = await inFrame(page, "/api/projects/enmo-synth-a/files", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: fileName, content: `<h1>Proof ${tag}</h1>`, overwrite: true }),
    });
    check(
      `${tag}: a file is written into the project`,
      wrote.status === 200,
      `status ${wrote.status}`,
    );
    // The file list is the workspace's "Design Files" tab; the project's event stream (through the
    // gateway) is what tells the open page about the new file.
    if (size.name === "mobile") {
      // At this width the workspace shows one pane at a time: put the conversation away to reach
      // the files and the viewer.
      await frame.locator('[data-testid="chat-collapse-toggle"]').click({ timeout: 8000 });
      await page.waitForTimeout(800);
      const names = await odFrame(page).evaluate(() =>
        [...document.querySelectorAll("button")]
          .filter(
            (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().x < 390,
          )
          .map(
            (el) =>
              el.getAttribute("data-testid") ||
              el.getAttribute("aria-label") ||
              el.textContent.trim().slice(0, 24),
          )
          .slice(0, 30),
      );
      console.log(`      (phone, conversation collapsed: ${names.join(" | ")})`);
      await page.screenshot({ path: `${OUT}/${tag}-02a-files-pane.png` });
    }
    await frame
      .locator('[data-testid="design-files-tab"]')
      .click({ timeout: 8000 })
      .catch(() => undefined);
    const appeared = await frame
      .getByText(fileName)
      .first()
      .waitFor({ timeout: 25000 })
      .then(
        () => true,
        () => false,
      );
    check(`${tag}: the new file shows up in the open workspace without a reload`, appeared);
    const bytes = await inFrame(page, `/api/projects/enmo-synth-a/raw/${fileName}`);
    check(
      `${tag}: the file's bytes come back`,
      bytes.status === 200 && bytes.text.includes(`Proof ${tag}`),
    );
    await page.screenshot({ path: `${OUT}/${tag}-02-files.png` });

    // Open the file in the workspace's viewer: its preview is a frame inside the workspace's frame.
    const opened = await frame
      .getByText(fileName)
      .first()
      .click({ timeout: 8000 })
      .then(
        () => true,
        () => false,
      );
    let rendered = false;
    for (let attempt = 0; attempt < 20 && !rendered; attempt += 1) {
      await page.waitForTimeout(500);
      for (const child of page.frames()) {
        if (child === page.mainFrame() || child === odFrame(page)) continue;
        const text = await child
          .locator("body")
          .innerText({ timeout: 500 })
          .catch(() => "");
        if (text.includes(`Proof ${tag}`)) rendered = true;
      }
    }
    const broken = page.frames().filter((child) => child.url().startsWith("chrome-error:")).length;
    await page.screenshot({ path: `${OUT}/${tag}-03-viewer.png` });
    check(
      `${tag}: the file opens and its preview renders inside the workspace`,
      opened && rendered,
    );
    check(`${tag}: no frame inside the workspace failed to load`, broken === 0, `${broken} broken`);

    // Downloads: the project archive through the gateway, and a real browser download from inside the frame.
    const archive = await odFrame(page).evaluate(async () => {
      const response = await fetch("/api/projects/enmo-synth-a/archive");
      const buffer = await response.arrayBuffer();
      const head = new Uint8Array(buffer.slice(0, 2));
      return {
        status: response.status,
        size: buffer.byteLength,
        zip: head[0] === 0x50 && head[1] === 0x4b,
      };
    });
    check(
      `${tag}: the project archive downloads as a zip`,
      archive.status === 200 && archive.zip && archive.size > 100,
      JSON.stringify(archive),
    );
    const downloadPromise = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
    await odFrame(page).evaluate((name) => {
      const link = document.createElement("a");
      link.href = `/api/projects/enmo-synth-a/raw/${name}`;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, fileName);
    const download = await downloadPromise;
    check(
      `${tag}: a download started inside the frame reaches the browser`,
      download !== null,
      download ? download.suggestedFilename() : "no download event",
    );

    // A run, started from the workspace's own composer: the stream comes through and ends honestly.
    // A run's live stream, read inside the frame with the browser's own EventSource: the events
    // arrive one by one through the gateway and the run ends honestly (there is no agent here).
    const stream = await odFrame(page).evaluate(async () => {
      const started = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId: "claude",
          message: "stream check",
          projectId: "enmo-synth-a",
        }),
      });
      const { runId } = await started.json();
      return await new Promise((resolve) => {
        const names = [];
        const source = new EventSource(`/api/runs/${runId}/events`);
        const done = (how) => {
          source.close();
          resolve({ status: started.status, names, how });
        };
        for (const name of [
          "start",
          "agent",
          "stdout",
          "stderr",
          "diagnostic",
          "error",
          "pipeline_stage_started",
          "pipeline_stage_completed",
        ]) {
          source.addEventListener(name, () => names.push(name));
        }
        source.addEventListener("end", () => {
          names.push("end");
          done("ended");
        });
        setTimeout(() => done("timeout"), 20000);
      });
    });
    check(
      `${tag}: a run's event stream arrives through the gateway and ends with the agent-unavailable error`,
      stream.how === "ended" && stream.names.includes("error") && stream.names.at(-1) === "end",
      `${stream.status} ${stream.names.join(",")}`,
    );

    if (size.name === "desktop") {
      // And from the workspace's own composer.
      const before = await frame.getByText("Run failed").count();
      const composer = frame.locator('textarea, [contenteditable="true"]').last();
      const typed = await composer.click({ timeout: 8000 }).then(
        () => true,
        () => false,
      );
      if (typed) {
        await page.keyboard.type(`proof run ${tag}`);
        await frame
          .locator('[data-testid="chat-send"]')
          .click({ timeout: 8000 })
          .catch(() => page.keyboard.press("Enter"));
      }
      const failedHonestly = await frame
        .getByText("Run failed")
        .nth(before)
        .waitFor({ timeout: 25000 })
        .then(
          () => true,
          () => false,
        );
      check(
        `${tag}: a run started from the workspace's composer shows as failed (no agent here)`,
        typed && failedHonestly,
      );
    }
    await page.screenshot({ path: `${OUT}/${tag}-04-run.png` });

    // The workspace's other surfaces, by their own addresses, inside the frame.
    for (const [slug, path] of [
      ["home", "/"],
      ["design-systems", "/design-systems"],
      ["plugins", "/plugins"],
      ["settings", "/settings"],
    ]) {
      await odFrame(page).evaluate((target) => {
        history.pushState({}, "", target);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }, path);
      await page.waitForTimeout(3500);
      const text = (
        await odFrame(page)
          .locator("body")
          .innerText()
          .catch(() => "")
      ).replace(/\s+/g, " ");
      await page.screenshot({ path: `${OUT}/${tag}-05-${slug}.png` });
      check(
        `${tag}: ${path} renders inside the frame`,
        text.length > 40 && !/Sign in \/ Sign up/.test(text),
        text.slice(0, 90),
      );
    }

    // History: back inside the frame returns to the project; the ENMO page does not navigate.
    await odFrame(page).evaluate(() => {
      history.pushState({}, "", "/projects/enmo-synth-a");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForTimeout(1500);
    await odFrame(page).evaluate(() => history.back());
    await page.waitForTimeout(1500);
    check(
      `${tag}: going back moves inside the workspace, not the ENMO page`,
      page.url().startsWith(HOST) && odFrame(page) !== undefined,
      `${page.url()} | ${odFrame(page)?.url()}`,
    );

    // No horizontal scroll of the ENMO page at this size.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(`${tag}: the ENMO page does not scroll sideways`, overflow <= 0, `${overflow}px`);
    await context.close();
  }

  // An admin scope reaches workspace settings; a member does not (checked above).
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${HOST}/?projects=enmo-synth-a&admin=1`);
    await page.frameLocator("#od").getByText("Synthetic A").first().waitFor({ timeout: 30000 });
    const current = await inFrame(page, "/api/app-config");
    const saved = await inFrame(page, "/api/app-config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: current.text ? JSON.stringify(JSON.parse(current.text).config) : "{}",
    });
    check("admin: workspace settings can be saved", saved.status === 200, `status ${saved.status}`);
    const never = await inFrame(page, "/api/daemon/shutdown", { method: "POST" });
    check("admin: host-level routes stay refused", never.status === 403, `status ${never.status}`);
    await context.close();
  }

  // Framing: another origin may not frame the workspace.
  {
    const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    const page = await context.newPage();
    const violations = [];
    page.on("console", (message) => {
      if (/frame-ancestors|Refused to frame/i.test(message.text()))
        violations.push(message.text().slice(0, 160));
    });
    // The same host page under another origin name: 127.0.0.1 is not the allowed localhost origin.
    await page.goto("http://127.0.0.1:7463/?projects=enmo-synth-a");
    await page.waitForTimeout(5000);
    const framed = page.frames().find((frame) => frame.url().startsWith(GATEWAY));
    const text = framed
      ? await framed
          .locator("body")
          .innerText()
          .catch(() => "")
      : "";
    check(
      "a page on another site cannot open the workspace in a frame",
      !/Synthetic A/.test(text),
      violations[0] ?? `frame text: ${text.slice(0, 60)}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(failed === 0 ? "\nALL CHECKS PASSED" : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
