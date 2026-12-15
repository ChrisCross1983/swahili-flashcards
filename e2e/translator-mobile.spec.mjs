import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const testEmail = process.env.SECURITY_TEST_EMAIL || process.env.PLAYWRIGHT_TEST_EMAIL;
const testPassword =
  process.env.SECURITY_TEST_PASSWORD || process.env.PLAYWRIGHT_TEST_PASSWORD;
const hasAuth = Boolean(testEmail && testPassword);

async function login(page) {
  test.skip(!hasAuth, "Translator E2E requires configured Playwright credentials.");
  const response = await page.request.post("/api/dev/login", {
    data: { email: testEmail, password: testPassword },
  });
  expect(response.ok()).toBeTruthy();
}

async function installMediaMocks(page, { delayedPermission = false } = {}) {
  // Always intercept the background Realtime warm-up, even for capture-only tests.
  await page.route("**/api/translator/live/v2/session", (route) => route.abort());
  await page.addInitScript(({ delayedPermission }) => {
    window.captureTracks = [];
    let releaseFirstPermission;
    window.releaseFirstPermission = () => releaseFirstPermission();
    const webKit = !navigator.userAgent.includes("Chrome");

    class MockMediaRecorder extends EventTarget {
      static isTypeSupported(type) {
        return type.startsWith(webKit ? "audio/mp4" : "audio/webm");
      }

      constructor(_stream, options = {}) {
        super();
        this.mimeType = options.mimeType || (webKit ? "audio/mp4" : "audio/webm;codecs=opus");
        this.state = "inactive";
      }

      start() {
        this.state = "recording";
      }

      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          const dataEvent = new Event("dataavailable");
          Object.defineProperty(dataEvent, "data", {
            value: new Blob([new Uint8Array(4096)], { type: this.mimeType }),
          });
          this.dispatchEvent(dataEvent);
          this.dispatchEvent(new Event("stop"));
        });
      }
    }

    class MockAudio extends EventTarget {
      constructor(url) {
        super();
        this.src = url;
        this.currentTime = 0;
        this.preload = "";
        this.onended = null;
        this.onerror = null;
      }

      play() {
        return Promise.resolve();
      }

      pause() {}
    }

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const track = {
            enabled: true,
            readyState: "live",
            muted: false,
            stop() { this.readyState = "ended"; },
          };
          const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
          window.captureTracks.push(track);
          if (delayedPermission && window.captureTracks.length === 1) {
            await new Promise((resolve) => { releaseFirstPermission = resolve; });
          }
          return stream;
        },
      },
    });
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: MockMediaRecorder,
    });
    Object.defineProperty(window, "Audio", {
      configurable: true,
      value: MockAudio,
    });
  }, { delayedPermission });
}

async function mockTranslatorApis(page) {
  const speechRequests = [];
  await page.route("**/api/translator/translate", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        originalText: "Guten Morgen.",
        translatedText: "Habari za asubuhi.",
        sourceLanguage: "de",
        targetLanguage: "sw",
      }),
    });
  });
  await page.route("**/api/translator/speech", async (route) => {
    speechRequests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "audio/mpeg",
      body: "mock-mp3-audio",
    });
  });
  return speechRequests;
}

test("translator controls fit at mobile and desktop widths", async ({ page }) => {
  await login(page);
  await installMediaMocks(page);
  await mockTranslatorApis(page);

  for (const width of [320, 375, 390, 430, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/translator");

    await expect(page.getByLabel("Sprachmodus")).toHaveValue("auto");
    await expect(page.getByLabel("Sprechtempo: 1.0-fach")).toHaveValue("1");
    await expect(page.getByRole("button", { name: /^Aufnahme starten/ })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);

    const recordBox = await page
      .getByRole("button", { name: /^Aufnahme starten/ })
      .boundingBox();
    expect(recordBox?.height).toBeGreaterThanOrEqual(88);
  }
});

test("AUTO recording result exposes entry-bound play pause and stop", async ({
  page,
}) => {
  await login(page);
  await installMediaMocks(page);
  const speechRequests = await mockTranslatorApis(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/translator");

  const autoRead = page.getByRole("switch", {
    name: "Übersetzung automatisch vorlesen",
  });
  await expect(autoRead).toHaveAttribute("aria-checked", "false");
  const speed = page.getByRole("slider", { name: /Sprechtempo/ });
  await expect(speed).toHaveValue("1");
  await speed.fill("1.15");
  await expect(page.getByText("1.15×")).toBeVisible();
  await autoRead.click();
  await expect(autoRead).toHaveAttribute("aria-checked", "true");

  await page.getByRole("button", { name: /^Aufnahme starten/ }).click();
  await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
  await page.getByRole("button", { name: /^Übersetzen/ }).click();

  const entry = page.getByTestId("translation-entry");
  await expect(entry).toContainText("Deutsch erkannt → Kiswahili");
  await expect(entry).toContainText("Guten Morgen.");
  await expect(entry).toContainText("Habari za asubuhi.");
  await expect.poll(() => speechRequests).toHaveLength(1);
  expect(speechRequests[0]).toMatchObject({ speed: 1.15 });

  await expect(entry.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(entry.getByRole("button", { name: "Stop" })).toBeVisible();

  await entry.getByRole("button", { name: "Pause" }).click();
  await expect(entry.getByRole("button", { name: "Fortsetzen" })).toBeVisible();
  await entry.getByRole("button", { name: "Fortsetzen" }).click();
  await entry.getByRole("button", { name: "Stop" }).click();
  await expect(entry.getByRole("button", { name: "Abspielen" })).toBeVisible();
  await entry.getByRole("button", { name: "Abspielen" }).click();
  expect(speechRequests).toHaveLength(1);
  await entry.getByRole("button", { name: "Stop" }).click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("discard during microphone setup and capture permits immediate restart", async ({ page }) => {
  await login(page);
  await installMediaMocks(page, { delayedPermission: true });
  const speechRequests = await mockTranslatorApis(page);
  const translations = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/translator/translate") translations.push(request);
  });
  await page.goto("/translator");

  const start = page.getByRole("button", { name: /^Aufnahme starten/ });
  const discard = page.getByRole("button", { name: /^Verwerfen.*Futa rekodi$/ });
  await start.click();
  await expect(page.getByRole("button", { name: /^Übersetzen/ })).toBeDisabled();
  await discard.press("Enter");
  await expect(start).toBeFocused();
  await start.press("Enter");
  await expect(page.getByText("Aufnahme läuft …")).toBeVisible();

  await page.evaluate(() => window.releaseFirstPermission());
  await expect.poll(() => page.evaluate(() => window.captureTracks[0].readyState)).toBe("ended");
  await discard.evaluate((button) => {
    button.click();
    button.click();
  });
  await expect(start).toBeEnabled();
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Gespeicherte Aufnahmen" })).toHaveCount(0);
  expect(translations).toHaveLength(0);
  expect(speechRequests).toHaveLength(0);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Testreport exportieren" }).click();
  const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(report.recordingLifecycleEvents.map((event) => [event.event, event.phase]))
    .toEqual([["recording_discarded", "starting"], ["recording_discarded", "recording"]]);
  expect(report.turns).toEqual([]);
  expect(report.executiveSummary.overallHealth).toBe("healthy");
});

test("discard during translation ignores late success and retains other Pending Audio", async ({ page }) => {
  await login(page);
  await installMediaMocks(page);
  const speechRequests = await mockTranslatorApis(page);
  await page.addInitScript(() => {
    const fetchNext = window.fetch.bind(window);
    window.testTranslationCount = 0;
    window.fetch = (input, options) => {
      if (typeof input !== "string" || input !== "/api/translator/translate") {
        return fetchNext(input, options);
      }
      window.testTranslationCount += 1;
      window.testTranslationSignal = options.signal;
      return new Promise((resolve) => {
        window.completeTestTranslation = () => resolve(Response.json({
          originalText: "Discovered too late.",
          translatedText: "Zu spät.",
          sourceLanguage: "sw",
          targetLanguage: "de",
        }));
      });
    };
  });

  await page.goto("/translator");
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("translator-pending-audio-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("recordings", { keyPath: "turnId" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("recordings", "readwrite");
      const time = new Date().toISOString();
      transaction.objectStore("recordings").put({
        turnId: "older-test-recording",
        correlationId: "older-test-correlation",
        blob: new Blob(["existing fixture"], { type: "audio/mp4" }),
        mimeType: "audio/mp4",
        createdAt: time,
        updatedAt: time,
        durationMs: 1000,
        size: 16,
        mode: "auto",
        direction: { sourceLanguage: "auto", targetLanguage: "auto" },
        status: "failed",
        retryAttempt: 1,
        lastErrorCode: "processing_failed",
      });
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = () => reject(transaction.error);
    };
  }));
  await page.reload();
  await expect(page.getByRole("button", { name: "Erneut übersetzen" })).toHaveCount(1);

  await page.getByRole("switch", { name: "Übersetzung automatisch vorlesen" }).click();
  await page.getByRole("button", { name: /^Aufnahme starten/ }).click();
  await page.getByRole("button", { name: /^Übersetzen/ }).click();
  await expect.poll(() => page.evaluate(() => window.testTranslationCount)).toBe(1);
  await page.getByRole("button", { name: /^Verwerfen.*Futa rekodi$/ }).click();
  await page.evaluate(async () => {
    if (!window.testTranslationSignal.aborted) throw new Error("Translation signal is still active");
    window.completeTestTranslation();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.getByRole("button", { name: /^Aufnahme starten/ })).toBeEnabled();
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  expect(speechRequests).toHaveLength(0);

  await page.reload();
  await expect(page.getByRole("button", { name: "Erneut übersetzen" })).toHaveCount(1);
  const keys = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("translator-pending-audio-v1", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction("recordings").objectStore("recordings").getAllKeys();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
    };
  }));
  expect(keys).toEqual(["older-test-recording"]);
});
