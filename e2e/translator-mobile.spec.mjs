import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const requireFixture = createRequire(import.meta.url);
const { DEFAULT_SPEECH_SPEED, SPEECH_SPEED_STEP, formatSpeechSpeed } = requireFixture("../src/lib/translator/speechSpeed.ts");
const autoAudioResponse = requireFixture("./fixtures/translator-auto-audio-response.json");

const mockRecordingSize = 4096;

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
  // Simulate an unavailable background Realtime connection without provider traffic.
  await page.route("**/api/translator/live/v2/session", (route) => route.abort());
  await page.addInitScript(({ delayedPermission, mockRecordingSize }) => {
    window.captureTracks = [];
    let recordingNumber = 0;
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
          const bytes = new Uint8Array(mockRecordingSize);
          bytes[0] = ++recordingNumber;
          Object.defineProperty(dataEvent, "data", {
            value: new Blob([bytes], { type: this.mimeType }),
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

      load() {}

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
  }, { delayedPermission, mockRecordingSize });
}

async function mockTranslatorApis(page, { failTranslation = false, delaySecondTranslation = false } = {}) {
  const speechRequests = [];
  const translationRequests = [];
  // WebKit's intercepted request can omit the File bytes. Record the original
  // FormData at fetch so both engines verify the same upload contract.
  await page.addInitScript(({ delaySecondTranslation, response }) => {
    const fetchNext = window.fetch.bind(window);
    window.testTranslationUploads = [];
    window.fetch = (input, options) => {
      if (input !== "/api/translator/translate") return fetchNext(input, options);
      const formData = options?.body instanceof FormData ? options.body : null;
      const audio = formData?.get("audio");
      window.testTranslationUploads.push({
        audioSize: audio instanceof File ? audio.size : null,
        audioType: audio instanceof File ? audio.type : null,
        sourceLanguage: formData?.get("sourceLanguage"),
        targetLanguage: formData?.get("targetLanguage"),
        chunkCount: formData?.get("chunkCount"),
        totalChunkBytes: formData?.get("totalChunkBytes"),
      });
      if (!delaySecondTranslation || window.testTranslationUploads.length !== 2) {
        return fetchNext(input, options);
      }
      window.testTranslationSignal = options.signal;
      return new Promise((resolve) => {
        window.completeTestTranslation = () => resolve(Response.json(response));
      });
    };
  }, { delaySecondTranslation, response: autoAudioResponse });
  await page.route("**/api/translator/translate", async (route) => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    expect(request.headers()["content-type"]).toMatch(/^multipart\/form-data;/i);
    translationRequests.push(request);

    await route.fulfill(failTranslation
      ? { status: 422, json: { code: "no_speech" } }
      : { json: autoAudioResponse });
  });
  await page.route("**/api/translator/transcribe", (route) => route.abort());
  await page.route(/\/api\/translator\/speech(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: {} });
      return;
    }
    speechRequests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "audio/wav",
      body: "mock-speech-audio",
    });
  });
  return { speechRequests, translationRequests };
}

async function recordAndTranslate(page) {
  await page.getByRole("button", { name: /^Aufnahme starten/ }).click();
  await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
  await page.getByRole("button", { name: /^Übersetzen/ }).click();
}

async function readPendingAudioRows(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("translator-pending-audio-v1", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    try {
      const records = await new Promise((resolve, reject) => {
        const request = db.transaction("recordings").objectStore("recordings").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return await Promise.all(records.map(async ({ blob, audioBytes, audioType, ...metadata }) => {
        const payload = blob ?? new Blob([audioBytes], { type: audioType });
        return { ...metadata, blobType: payload.type, bytes: Array.from(new Uint8Array(await payload.arrayBuffer())) };
      }));
    } finally {
      db.close();
    }
  });
}

async function probeIndexedDBAudio(page) {
  const url = "http://127.0.0.1:49199/indexeddb-audio-probe";
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: "<title>IndexedDB probe</title>" }));
  await page.goto(url);
  return page.evaluate(async () => {
    const open = () => new Promise((resolve, reject) => {
      const request = indexedDB.open("indexeddb-audio-probe", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("audio");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const inStore = (db, mode, action) => new Promise((resolve, reject) => {
      const transaction = db.transaction("audio", mode);
      transaction.onabort = () => reject(transaction.error);
      const request = action(transaction.objectStore("audio"));
      transaction.oncomplete = () => resolve(request.result);
    });
    const input = new Blob([new Uint8Array([0, 17, 128, 255])], { type: "audio/mp4" });
    const bytes = await input.arrayBuffer();
    let blobWrite = "stored";
    let db = await open();
    try {
      try {
        await inStore(db, "readwrite", (store) => store.put({ blob: input }, "blob"));
      } catch (error) {
        if (error?.name !== "UnknownError" ||
            error?.message !== "Error preparing Blob/File data to be stored in object store") throw error;
        blobWrite = "blob_preparation_rejected";
      }
      await inStore(db, "readwrite", (store) => store.put({ bytes, type: input.type }, "bytes"));
    } finally {
      db.close();
    }

    db = await open();
    try {
      const stored = await inStore(db, "readonly", (store) => store.get("bytes"));
      const restored = new Blob([stored.bytes], { type: stored.type });
      const legacy = await inStore(db, "readonly", (store) => store.get("blob"));
      return {
        blobWrite,
        legacyBytes: legacy ? Array.from(new Uint8Array(await legacy.blob.arrayBuffer())) : null,
        restoredType: restored.type,
        restoredBytes: Array.from(new Uint8Array(await restored.arrayBuffer())),
      };
    } finally {
      db.close();
    }
  });
}

test("native IndexedDB roundtrips audio bytes outside the translator", async ({ page, browserName, playwright }, testInfo) => {
  const expectedBytes = [0, 17, 128, 255];
  const check = (probe) => {
    expect(probe.restoredBytes).toEqual(expectedBytes);
    expect(probe.restoredType).toBe("audio/mp4");
    if (probe.blobWrite === "stored") expect(probe.legacyBytes).toEqual(expectedBytes);
    else expect(browserName).toBe("webkit");
  };

  const ephemeral = await probeIndexedDBAudio(page);
  check(ephemeral);
  await testInfo.attach("ephemeral IndexedDB audio", { body: JSON.stringify(ephemeral), contentType: "application/json" });
  if (browserName === "webkit") {
    const context = await playwright.webkit.launchPersistentContext("");
    try {
      const persistent = await probeIndexedDBAudio(context.pages()[0] ?? await context.newPage());
      check(persistent);
      await testInfo.attach("persistent IndexedDB audio", { body: JSON.stringify(persistent), contentType: "application/json" });
    } finally {
      await context.close();
    }
  }
});

test("translator controls fit at mobile and desktop widths", async ({ page }) => {
  await login(page);
  await installMediaMocks(page);
  await mockTranslatorApis(page);

  for (const width of [320, 375, 390, 430, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/translator");

    await expect(page.getByLabel("Sprachmodus")).toHaveValue("auto");
    await expect(page.getByRole("slider", { name: /^Sprechtempo/ })).toHaveValue(String(DEFAULT_SPEECH_SPEED));
    await expect(page.getByRole("combobox", { name: "Stimme" })).toHaveValue("alloy");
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
  const { speechRequests, translationRequests } = await mockTranslatorApis(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/translator");

  const autoRead = page.getByRole("switch", {
    name: "Übersetzung automatisch vorlesen",
  });
  await expect(autoRead).toHaveAttribute("aria-checked", "false");
  await autoRead.click();
  await expect(autoRead).toHaveAttribute("aria-checked", "true");

  const speed = page.getByRole("slider", { name: /^Sprechtempo/ });
  const selectedSpeed = 1.15;
  await expect(speed).toHaveValue(String(DEFAULT_SPEECH_SPEED));
  await speed.focus();
  await expect(speed).toBeFocused();
  // Use native range input events after the autoplay switch has confirmed hydration.
  const steps = Math.round((selectedSpeed - DEFAULT_SPEECH_SPEED) / SPEECH_SPEED_STEP);
  for (let step = 0; step < steps; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(speed).toHaveValue(String(selectedSpeed));
  await expect(page.getByText(`${formatSpeechSpeed(selectedSpeed)}×`, { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Stimme" }).selectOption("marin");

  await recordAndTranslate(page);

  const entry = page.getByTestId("translation-entry");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("Deutsch erkannt → Kiswahili");
  await expect(entry).toContainText("Guten Morgen.");
  await expect(entry).toContainText("Habari za asubuhi.");
  await expect.poll(() => speechRequests).toHaveLength(1);
  expect(speechRequests[0]).toMatchObject({ speed: selectedSpeed, voice: "marin", language: "sw" });

  await expect(entry.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(entry.getByRole("button", { name: "Stop" })).toBeVisible();

  await entry.getByRole("button", { name: "Pause" }).click();
  await expect(entry.getByRole("button", { name: "Fortsetzen" })).toBeVisible();
  await entry.getByRole("button", { name: "Fortsetzen" }).click();
  await entry.getByRole("button", { name: "Stop" }).click();
  await expect(entry.getByRole("button", { name: "Abspielen" })).toBeVisible();
  await entry.getByRole("button", { name: "Abspielen" }).click();
  await entry.getByRole("button", { name: "Stop" }).click();
  await expect(entry).toHaveCount(1);
  expect(await page.evaluate(() => window.testTranslationUploads)).toEqual([{
    audioSize: mockRecordingSize,
    audioType: expect.stringMatching(/^audio\/(?:webm|mp4)(?:;|$)/),
    sourceLanguage: "auto",
    targetLanguage: "auto",
    chunkCount: "1",
    totalChunkBytes: String(mockRecordingSize),
  }]);
  expect(translationRequests).toHaveLength(1);
  expect(speechRequests).toHaveLength(1);
  await expect.poll(() => readPendingAudioRows(page)).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("discard during microphone setup and capture permits immediate restart", async ({ page }) => {
  await login(page);
  await installMediaMocks(page, { delayedPermission: true });
  const { speechRequests, translationRequests } = await mockTranslatorApis(page);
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
  expect(translationRequests).toHaveLength(0);
  expect(speechRequests).toHaveLength(0);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Testreport exportieren" }).click();
  const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(report.recordingLifecycleEvents.map((event) => [event.event, event.phase]))
    .toEqual([["recording_discarded", "starting"], ["recording_discarded", "recording"]]);
  expect(report.turns).toEqual([]);
  expect(report.executiveSummary).toMatchObject({
    overallHealth: "healthy",
    recordingStartOutcomeCounts: { discarded: 1, recording_started: 1 },
    recordingStartAttempts: 2,
    recordingStartFailures: 0,
    preTurnIncidentCount: 0,
  });
});

test("discard during translation ignores late success and retains other Pending Audio", async ({ page }) => {
  await login(page);
  await installMediaMocks(page);
  const { speechRequests, translationRequests } = await mockTranslatorApis(page, {
    failTranslation: true,
    delaySecondTranslation: true,
  });

  await page.goto("/translator");
  // A failed product turn seeds the older recording through the real store.
  await recordAndTranslate(page);
  const retryButton = page.getByRole("button", { name: "Erneut übersetzen" });
  await expect(retryButton).toHaveCount(1);
  const [olderRecording] = await readPendingAudioRows(page);
  expect(translationRequests).toHaveLength(1);
  expect(olderRecording).toMatchObject({
    status: "failed",
    retryAttempt: 1,
    size: mockRecordingSize,
    direction: { sourceLanguage: "auto", targetLanguage: "auto" },
  });
  expect(olderRecording.blobType).toBe(olderRecording.mimeType);
  expect(olderRecording.bytes).toHaveLength(mockRecordingSize);
  expect(olderRecording.bytes[0]).toBe(1);

  await page.getByRole("switch", { name: "Übersetzung automatisch vorlesen" }).click();
  await recordAndTranslate(page);
  await expect.poll(() => page.evaluate(() => window.testTranslationUploads.length)).toBe(2);

  const recordingsDuringTranslation = await readPendingAudioRows(page);
  expect(recordingsDuringTranslation).toHaveLength(2);
  expect(recordingsDuringTranslation).toContainEqual(olderRecording);
  const activeRecording = recordingsDuringTranslation.find((recording) => recording.turnId !== olderRecording.turnId);
  expect(activeRecording).toMatchObject({ status: "processing", size: mockRecordingSize });
  expect(activeRecording.bytes[0]).toBe(2);

  await page.getByRole("button", { name: /^Verwerfen.*Futa rekodi$/ }).click();
  await page.evaluate(async () => {
    if (!window.testTranslationSignal.aborted) throw new Error("Translation signal is still active");
    window.completeTestTranslation();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.getByRole("button", { name: /^Aufnahme starten/ })).toBeEnabled();
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  expect(speechRequests).toHaveLength(0);

  await expect.poll(() => readPendingAudioRows(page)).toEqual([olderRecording]);
  await page.reload();
  await expect(retryButton).toHaveCount(1);
  expect(await readPendingAudioRows(page)).toEqual([olderRecording]);
});
