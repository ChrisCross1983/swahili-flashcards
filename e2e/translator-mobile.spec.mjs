import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { wav } from "../src/lib/translator/server/realtimeAudio.mjs";
import { createHash } from "node:crypto";

const requireFixture = createRequire(import.meta.url);
const { DEFAULT_SPEECH_SPEED, SPEECH_SPEED_STEP, formatSpeechSpeed } = requireFixture("../src/lib/translator/speechSpeed.ts");
const autoAudioResponse = requireFixture("./fixtures/translator-auto-audio-response.json");

const dualSpeaker = process.env.PLAYWRIGHT_TRANSLATOR_DUAL_SPEAKER === "1";
const azurePreview = process.env.PLAYWRIGHT_TRANSLATOR_AZURE_PREVIEW === "1";
const directedRealtime = process.env.PLAYWRIGHT_TRANSLATOR_DIRECTED_REALTIME === "1";
const defaultTempo = azurePreview ? (dualSpeaker ? 0.9 : 1) : DEFAULT_SPEECH_SPEED;

const mockRecordingSize = 4096;
const mp3Fixture = process.env.PLAYWRIGHT_TRANSLATOR_MP3 === "1"
  ? await readFile(new URL("./fixtures/silence-24khz-48k.mp3", import.meta.url)) : null;

function storedZipMember(zip, expectedName) {
  let offset = 0;
  // The diagnostic writer uses stored entries with sizes in local headers.
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const start = offset + 30 + nameLength + extraLength;
    if (zip.toString("utf8", offset + 30, offset + 30 + nameLength) === expectedName) {
      return zip.subarray(start, start + size);
    }
    offset = start + size;
  }
  throw new Error("Expected diagnostic ZIP member missing");
}

const testEmail = process.env.SECURITY_TEST_EMAIL || process.env.PLAYWRIGHT_TEST_EMAIL;
const testPassword =
  process.env.SECURITY_TEST_PASSWORD || process.env.PLAYWRIGHT_TEST_PASSWORD;
const hasAuth = Boolean(testEmail && testPassword);

async function login(page, email = testEmail, password = testPassword) {
  test.skip(!hasAuth, "Translator E2E requires configured Playwright credentials.");
  const response = await page.request.post("/api/dev/login", {
    data: { email, password },
  });
  expect(response.ok()).toBeTruthy();
}

async function installMediaMocks(page, { delayedPermission = false } = {}) {
  // Simulate an unavailable background Realtime connection without provider traffic.
  await page.route("**/api/translator/live/v2/session", (route) => route.abort());
  await page.addInitScript(({ delayedPermission, mockRecordingSize }) => {
    window.captureTracks = [];
    window.testAudioPauseCount = 0;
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

      pause() { window.testAudioPauseCount += 1; }

      removeAttribute(name) { if (name === "src") this.src = ""; }
    }

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const track = {
            testId: crypto.randomUUID(),
            enabled: true,
            readyState: "live",
            muted: false,
            stop() {
              this.readyState = "ended";
              sessionStorage.setItem(`translator-qa:track-stopped:${this.testId}`, "true");
            },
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

async function mockTranslatorApis(page, { failTranslation = false, delaySecondTranslation = false, reverseSecond = false } = {}) {
  const speechRequests = [];
  const translationRequests = [];
  let autoScenario = null;
  const delayedResponse = delaySecondTranslation ? Promise.withResolvers() : null;
  if (delayedResponse) {
    await page.exposeBinding("waitForTestTranslationResponse", () => delayedResponse.promise);
  }
  // WebKit's intercepted request can omit the File bytes. Record the original
  // FormData at fetch so both engines verify the same upload contract.
  await page.addInitScript(({ delaySecondTranslation, response }) => {
    const fetchNext = window.fetch.bind(window);
    window.testTranslationUploads = [];
    if (delaySecondTranslation) window.testTranslationDocumentId = crypto.randomUUID();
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
        recordingDurationMs: formData?.get("recordingDurationMs"),
      });
      if (!delaySecondTranslation || window.testTranslationUploads.length !== 2) {
        return fetchNext(input, options);
      }
      const observation = {
        documentId: window.testTranslationDocumentId,
        events: [],
      };
      const record = (event) => {
        observation.events.push(event);
        sessionStorage.setItem("translator-qa:delayed-translation", JSON.stringify(observation));
      };
      if (!(options.signal instanceof AbortSignal) || options.signal.aborted) {
        throw new Error("Expected an active signal for the delayed upload");
      }
      record("request-held");
      options.signal.addEventListener("abort", () => record("abort"), { once: true });
      window.addEventListener("pagehide", () => record("pagehide"), { once: true });
      // Deliberately deliver a late success even after an explicit abort.
      return window.waitForTestTranslationResponse().then(() => {
        const lateResponse = Response.json(response);
        record("response-delivered");
        return lateResponse;
      });
    };
  }, { delaySecondTranslation, response: autoAudioResponse });
  await page.route("**/api/translator/translate", async (route) => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    if (request.headers()["content-type"] === "application/json") {
      const body = request.postDataJSON();
      translationRequests.push(request);
      await route.fulfill({ json: { ...autoAudioResponse, originalText: body.authoritativeTranscript,
        ...(body.authoritativeTranscript === "Guten Morgen, bitte bring mir drei Flaschen Wasser."
          ? { translatedText: "Habari za asubuhi, tafadhali niletee chupa tatu za maji." }
          : body.authoritativeTranscript === "Nipe ndizi nne na maembe mawili tafadhali."
            ? { translatedText: "Gib mir bitte vier Bananen und zwei Mangos." }
            : body.sourceLanguage === "sw" ? { translatedText: "Guten Morgen." } : {}),
        sourceLanguage: body.sourceLanguage, targetLanguage: body.targetLanguage,
        diagnostics: { ...autoAudioResponse.diagnostics, autoTranslateMs: undefined, translationMs: 100 } } });
      return;
    }
    expect(request.headers()["content-type"]).toMatch(/^multipart\/form-data;/i);
    translationRequests.push(request);

    const upload = await page.evaluate(() => window.testTranslationUploads.at(-1));
    const response = (upload?.sourceLanguage === "sw" || reverseSecond && translationRequests.length === 2) ? {
      ...autoAudioResponse, originalText: "Habari za asubuhi.", translatedText: "Guten Morgen.",
      sourceLanguage: "sw", targetLanguage: "de",
      diagnostics: { ...autoAudioResponse.diagnostics, detectedLanguage: "sw" },
    } : { ...autoAudioResponse, diagnostics: { ...autoAudioResponse.diagnostics } };
    if (dualSpeaker && upload?.sourceLanguage === "auto") {
      // Use strong bilingual sentence evidence for regular autoplay tests.
      const de = "Guten Morgen. Bitte bring mir Wasser.";
      const sw = "Habari za asubuhi. Tafadhali niletee maji.";
      response.originalText = response.sourceLanguage === "de" ? de : sw;
      response.translatedText = response.sourceLanguage === "de" ? sw : de;
      response.diagnostics.transcriptionModel = "gpt-transcribe";
      response.diagnostics.transcriptionGuardStatus = "clear";
      response.diagnostics.providerDetectedLanguages = [response.sourceLanguage];
      if (autoScenario === "time-conflict") {
        Object.assign(response, { originalText: "Wir treffen uns um Viertel vor sieben. Bitte bring mir Wasser.",
          translatedText: "Tunakutana saa kumi na mbili kasoro robo. Tafadhali niletee maji.",
          sourceLanguage: "de", targetLanguage: "sw" });
        response.diagnostics.providerDetectedLanguages = ["de"];
        response.diagnostics.timeIntegrityStatus = "unresolved_conflict";
      }
      if (autoScenario === "provider-conflict") {
        Object.assign(response, {originalText:"Nipe ndizi nne na maembe mawili tafadhali.",
          translatedText:"Gib mir bitte vier Bananen und zwei Mangos.",sourceLanguage:"sw",targetLanguage:"de"});
        response.diagnostics.providerDetectedLanguages = ["de"];
      }
      if (autoScenario === "terra-conflict") {
        Object.assign(response, {originalText:"Nipe ndizi nne na maembe mawili tafadhali.",
          translatedText:sw,sourceLanguage:"de",targetLanguage:"sw"});
        response.diagnostics.providerDetectedLanguages = ["sw"];
      }
      if (autoScenario === "short") {
        Object.assign(response, {originalText:"Guten Morgen.",translatedText:"Habari za asubuhi.",sourceLanguage:"de",targetLanguage:"sw"});
        response.diagnostics.providerDetectedLanguages = ["de"];
      }
      if (autoScenario === "terra-unknown") {
        await route.fulfill({status:422,json:{
          code:"unsupported_language",recognizedTranscript:"Nipe ndizi nne na maembe mawili tafadhali.",
          autoRecognitionDiagnostics:{...response.diagnostics,detectedLanguage:null},
          transcriptAnomaly:{transcriptionGuardStatus:"clear",transcriptionAudioEvidence:"measured",transcriptAnomalyDetected:false},
          transcriptionProvenance:{path:"audio_upload",uploadPayload:null,models:[{requestedModel:"gpt-transcribe",providerReportedModel:null}],recoveryReason:null,recoveryOutcome:null},
        }});
        return;
      }
      if (autoScenario === "suspect") {
        response.diagnostics.transcriptionGuardStatus = "suspect";
        response.diagnostics.transcriptAnomalyReason = "possible_incomplete_transcript";
      }
    }
    if (upload?.sourceLanguage === "de" || upload?.sourceLanguage === "sw") {
      response.diagnostics.translationMs = response.diagnostics.autoTranslateMs;
      delete response.diagnostics.autoTranslateMs;
      response.diagnostics.transcriptionModel = "gpt-transcribe";
      response.diagnostics.providerDetectedLanguages = [upload.sourceLanguage === "sw" ? "de" : "sw"];
      if (upload.sourceLanguage === "sw" && translationRequests.length === 6) {
        response.originalText = "Guten Morgen, bitte bring mir drei Flaschen Wasser.";
        response.translatedText = response.originalText;
        response.diagnostics.providerDetectedLanguages = ["sw"];
      }
      if (upload.sourceLanguage === "sw" && translationRequests.length === 9) {
        response.originalText = "Maria Müller 25.000";
        response.translatedText = response.originalText;
        response.diagnostics.providerDetectedLanguages = ["sw"];
      }
    }
    if (autoScenario === "time-corrected" && upload?.sourceLanguage === "de") {
      Object.assign(response, { originalText: "Wir treffen uns Viertel vor sieben.", translatedText: "Tunakutana saa moja kasoro robo.", sourceLanguage: "de", targetLanguage: "sw" });
      Object.assign(response.diagnostics, { providerDetectedLanguages: ["de"], detectedLanguage: "de", timeIntegrityStatus: "corrected" });
    }
    await route.fulfill(failTranslation
      ? { status: 422, json: { code: "no_speech" } }
      : { json: response });
  });
  await page.route("**/api/translator/transcribe", (route) => route.abort());
  await page.route(/\/api\/translator\/speech(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: {} });
      return;
    }
    const request = route.request().postDataJSON();
    speechRequests.push(request);
    await route.fulfill({
      status: 200,
      contentType: mp3Fixture ? "audio/mpeg" : "audio/wav",
      body: mp3Fixture ?? wav(Buffer.alloc(960)),
      headers: { "X-Translator-Speech-Timing": JSON.stringify({ ttsProvider: azurePreview ? "azure" : "openai",
        ttsVoice: azurePreview ? (request.language === "sw"
          ? (request.voice === "marin" ? "sw-TZ-RehemaNeural" : "sw-TZ-DaudiNeural")
          : (request.voice === "marin" ? "de-DE-ConradNeural" : "de-DE-KatjaNeural")) : "marin",
        ttsRequestedModel: "fixture-tts", ...(mp3Fixture ? { ttsFormat: "audio-24khz-48kbitrate-mono-mp3" } : {}) }) },
    });
  });
  return { speechRequests, translationRequests, releaseDelayedResponse: delayedResponse?.resolve, setAutoScenario: value => { autoScenario = value; } };
}

async function expectDelayedTranslationEvent(page, event) {
  const observation = await page.waitForFunction((name) => {
    const current = JSON.parse(sessionStorage.getItem("translator-qa:delayed-translation"));
    return current?.events.includes(name) ? current : false;
  }, event, { polling: 100 });
  return observation.jsonValue();
}

async function releaseAfterObservedAbort(page, release) {
  const aborted = await expectDelayedTranslationEvent(page, "abort");
  expect(aborted.events[0]).toBe("request-held");
  expect(aborted.events).not.toContain("response-delivered");
  release();

  // An old JavaScript document cannot receive the response after navigation.
  // Require either an actual delivery or positive evidence of context replacement.
  const result = await page.waitForFunction((documentId) => {
    const observation = JSON.parse(sessionStorage.getItem("translator-qa:delayed-translation"));
    if (observation?.documentId !== documentId) return false;
    const replaced = typeof window.testTranslationDocumentId === "string" &&
      window.testTranslationDocumentId !== documentId;
    if (observation.events.includes("response-delivered") || replaced) {
      return { events: observation.events, documentReplaced: replaced };
    }
    return false;
  }, aborted.documentId, { polling: 100 });
  return result.jsonValue();
}

async function recordAndTranslate(page) {
  await page.getByRole("button", { name: /^Aufnahme starten/ }).click();
  await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
  await page.getByRole("button", { name: /^Übersetzen/ }).click();
}

async function readPendingAudioRows(page, databaseName) {
  return page.evaluate(async (specifiedName) => {
    const name = specifiedName ?? (await indexedDB.databases())
      .find((db) => db.name?.startsWith("translator-pending-audio-v1-owner-"))?.name;
    if (!name) return [];
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(name, 1);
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
  }, databaseName);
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

test("translator controls fit at mobile and desktop widths", async ({ page }, testInfo) => {
  await login(page);
  if (mp3Fixture) {
    const duration = await page.evaluate(async (bytes) => {
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "audio/mpeg" }));
      const audio = new Audio();
      try {
        await new Promise((resolve, reject) => {
          audio.onloadedmetadata = resolve;
          audio.onerror = reject;
          audio.src = url;
        });
        return audio.duration;
      } finally {
        audio.removeAttribute("src");
        URL.revokeObjectURL(url);
      }
    }, Array.from(mp3Fixture));
    expect(duration).toBeGreaterThan(0.9);
    expect(duration).toBeLessThan(1.2);
  }
  await installMediaMocks(page);
  const { speechRequests, translationRequests } = await mockTranslatorApis(page);
  async function captureState(name) {
    for (const width of [320, 360, 375, 390, 430, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 320 || width === 1280) await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`) });
    }
    await page.setViewportSize({ width: 844, height: 390 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.setViewportSize({ width: 390, height: 844 });
  }

  for (const width of [320, 360, 375, 390, 430, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/translator");

    if (dualSpeaker) {
      await expect(page.getByRole("button", { name: "Deutsch sprechen" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Kiswahili sprechen" })).toBeVisible();
    } else await expect(page.getByLabel("Sprachmodus")).toHaveValue("auto");
    await expect(page.getByRole("slider", { name: /^Sprechtempo/ })).toHaveValue(String(defaultTempo));
    await expect(page.getByRole("combobox", { name: "Stimme" })).toHaveValue("alloy");
    await expect(page.getByRole("button", { name: /^Aufnahme starten/ })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);

    const recordBox = await page
      .getByRole("button", { name: dualSpeaker ? "Deutsch sprechen" : /^Aufnahme starten/ })
      .boundingBox();
    expect(recordBox?.height).toBeGreaterThanOrEqual(88);
    if (dualSpeaker) {
      const de = page.getByRole("button", { name: "Deutsch sprechen" });
      const sw = page.getByRole("button", { name: "Kiswahili sprechen" });
      expect(await de.evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgb(36, 85, 138)");
      expect(await sw.evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgb(35, 115, 77)");
      await page.screenshot({ path: testInfo.outputPath(`speaker-${width}.png`) });
    }
  }
  if (dualSpeaker) {
    await page.setViewportSize({ width: 844, height: 390 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("speaker-landscape.png") });
    await page.setViewportSize({ width: 320, height: 800 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator(".translator-speaker-language").evaluateAll((labels) =>
      labels.every((label) => label.getBoundingClientRect().width > 0 && label.scrollWidth <= label.clientWidth),
    )).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("speaker-large-text.png") });
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Deutsch sprechen" }).focus();
    await expect(page.getByRole("button", { name: "Deutsch sprechen" })).toBeFocused();
    await page.getByRole("switch", { name: "Übersetzung automatisch vorlesen" }).click();
    for (const [index, name] of ["Deutsch sprechen", "Kiswahili sprechen", "Deutsch sprechen", "Kiswahili sprechen", "Aufnahme starten – AUTO experimentell"].entries()) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
      if (index === 0) await captureState("speaker-recording");
      await expect(page.getByRole("button", { name: "Deutsch sprechen" })).toHaveCount(0);
      await page.getByRole("button", { name: /^Übersetzen/ }).click();
      if (index < 4) {
        await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
        expect(speechRequests).toHaveLength(index);
        if (index === 0) await captureState("speaker-conflict");
        await page.getByRole("button", { name: "Gewählte Richtung beibehalten" }).click();
      }
      await expect(page.getByTestId("translation-entry")).toHaveCount(index + 1);
      await expect(page.getByText("Sprachausgabe läuft", { exact: false })).toBeVisible();
      if (index === 0) {
        await captureState("speaker-playing");
        const stop = page.getByRole("button", { name: "Sprachausgabe stoppen" });
        await expect(stop).toHaveCSS("background-color", /^(rgb\(180, 35, 24\)|rgb\(145, 32, 24\))$/);
        // CSS layout may expose a subpixel-rounded height just below 48px.
        // Half a CSS pixel is within the intended 48px touch-target tolerance.
        expect((await stop.boundingBox())?.height).toBeGreaterThanOrEqual(47.5);
        const pauses = await page.evaluate(() => window.testAudioPauseCount);
        await stop.click();
        await expect(page.getByRole("button", { name: "Sprachausgabe stoppen" })).toHaveCount(0);
        expect(await page.evaluate(() => window.testAudioPauseCount)).toBeGreaterThan(pauses);
        expect(speechRequests).toHaveLength(1);
      }
    }
    const uploads = await page.evaluate(() => window.testTranslationUploads);
    expect(translationRequests).toHaveLength(5);
    expect(speechRequests.map(({language}) => language)).toEqual(expect.arrayContaining(["de", "sw"]));
    expect(uploads.map(({ sourceLanguage, targetLanguage }) => [sourceLanguage, targetLanguage])).toEqual([
      ["de", "sw"], ["sw", "de"], ["de", "sw"], ["sw", "de"], ["auto", "auto"],
    ]);
    await page.getByRole("button", { name: "Kiswahili sprechen" }).click();
    await page.getByRole("button", { name: /^Übersetzen/ }).click();
    await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
    expect(translationRequests).toHaveLength(6);
    expect(speechRequests).toHaveLength(5);
    await page.getByRole("button", { name: "Deutsch → Kiswahili übersetzen" }).click();
    await expect(page.getByTestId("translation-entry")).toHaveCount(6);
    expect(translationRequests).toHaveLength(7);
    expect(translationRequests.at(-1).postDataJSON()).toMatchObject({ sourceLanguage: "de", targetLanguage: "sw", authoritativeTranscript: "Guten Morgen, bitte bring mir drei Flaschen Wasser." });
    await expect.poll(() => speechRequests.at(-1)?.language).toBe("sw");
    expect(await page.evaluate(() => window.testTranslationUploads.filter(upload => upload.audioSize !== null))).toHaveLength(6);
    await page.getByRole("button", { name: "Deutsch sprechen" }).click();
    await page.getByRole("button", { name: /^Übersetzen/ }).click();
    await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
    await page.getByRole("button", { name: /^Verwerfen.*Futa rekodi$/ }).click();
    await expect(page.getByText("Sprachwahl prüfen")).toHaveCount(0);
    await expect(page.getByTestId("translation-entry")).toHaveCount(6);
    expect(translationRequests).toHaveLength(8);
    expect(speechRequests).toHaveLength(6);
    await page.getByRole("button", { name: "Kiswahili sprechen" }).click();
    await page.getByRole("button", { name: /^Übersetzen/ }).click();
    await expect(page.getByTestId("translation-entry")).toHaveCount(7);
    await expect(page.getByText("Sprachwahl prüfen")).toHaveCount(0);
    await expect.poll(() => speechRequests.length).toBe(7);
    expect(translationRequests).toHaveLength(9);
    expect(speechRequests.at(-1)).toMatchObject({ text: "Maria Müller 25.000", language: "de" });
    if (directedRealtime) {
      // All earlier turns use the existing rejected-session mock. Exercise real
      // page wiring on a fresh, successful mocked WebRTC transport now.
      await page.evaluate(() => {
        const nextFetch = window.fetch.bind(window);
        window.directedSessions = [];
        window.directedFailSetup = false;
        window.fetch = async (input, options) => {
          if (input === "/api/translator/live/v2/session") {
            const { sourceLanguage } = JSON.parse(options.body);
            const session = { sourceLanguage, gated: false, enabled: false, commits: 0, closed: false };
            window.directedSessions.push(session);
            if (window.directedFailSetup) return new Response(null, {status:503});
            return Response.json({ clientSecret: "synthetic-ephemeral", expiresAt: Math.floor(Date.now()/1000)+60,
              transcriptionModel: "gpt-live-transcribe", providerReportedTranscriptionModel: "gpt-live-transcribe", sourceLanguage });
          }
          if (input === "https://api.openai.com/v1/realtime/calls") return new Response("synthetic-sdp", {status:201});
          return nextFetch(input, options);
        };
        class MockPeer {
          connectionState = "connecting";
          iceConnectionState = "checking";
          signalingState = "stable";
          session = window.directedSessions.at(-1);
          sender = { track: null, replaceTrack: async track => {
            this.sender.track = track;
            if (track) this.session.enabled = true;
            else this.session.gated = true;
          }};
          addTrack(track) { this.sender.track = track; return this.sender; }
          createDataChannel() {
            const emit = event => this.channel.onmessage?.({data: JSON.stringify(event)});
            this.channel = { readyState: "connecting", send: raw => {
              const event = JSON.parse(raw);
              if (event.type !== "input_audio_buffer.commit") return;
              this.session.commits += 1;
              this.session.disabledAtCommit = this.sender.track === null;
              const item_id = `item-${window.directedSessions.length}`;
              queueMicrotask(() => {
                emit({type:"conversation.item.input_audio_transcription.completed",item_id,
                  transcript:this.session.sourceLanguage === "de" ? "Guten Morgen." : "Habari za asubuhi."});
                emit({type:"input_audio_buffer.committed",item_id});
              });
            }, close() { this.readyState = "closed"; }};
            return this.channel;
          }
          async createOffer() { this.session.gatedBeforeOffer = this.sender.track === null; return {type:"offer",sdp:"offer"}; }
          async setLocalDescription() {}
          async setRemoteDescription() { this.connectionState = "connected"; this.channel.readyState = "open"; this.channel.onopen?.(); }
          close() { this.session.closed = true; this.connectionState = "closed"; }
        }
        window.RTCPeerConnection = MockPeer;
      });
      const priorUploads = await page.evaluate(() => window.testTranslationUploads.filter(upload => upload.audioSize !== null).length);
      for (const [index, name] of ["Deutsch sprechen", "Kiswahili sprechen"].entries()) {
        await page.getByRole("button", {name}).click();
        await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
        await page.getByRole("button", {name:/^Übersetzen/}).click();
        await expect(page.getByTestId("translation-entry")).toHaveCount(8+index);
        await expect.poll(() => speechRequests.length).toBe(8+index);
        expect(translationRequests.at(-1).postDataJSON()).toMatchObject({sourceLanguage:index === 0 ? "de" : "sw",targetLanguage:index === 0 ? "sw" : "de"});
      }
      expect(await page.evaluate(() => window.directedSessions)).toEqual(["de","sw"].map(sourceLanguage => ({sourceLanguage,gated:true,enabled:true,commits:1,closed:true,gatedBeforeOffer:true,disabledAtCommit:true})));
      expect(await page.evaluate(() => window.testTranslationUploads.filter(upload => upload.audioSize !== null).length)).toBe(priorUploads);
      await page.evaluate(() => { window.directedFailSetup = true; });
      await page.getByRole("button", {name:"Deutsch sprechen"}).click();
      await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
      await page.getByRole("button", {name:/^Übersetzen/}).click();
      await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
      await page.getByRole("button", {name:"Gewählte Richtung beibehalten"}).click();
      await expect(page.getByTestId("translation-entry")).toHaveCount(10);
      await expect.poll(() => speechRequests.length).toBe(10);
      expect(await page.evaluate(() => window.testTranslationUploads.filter(upload => upload.audioSize !== null).length)).toBe(priorUploads+1);
      expect(translationRequests).toHaveLength(12);
      expect(await page.evaluate(() => window.directedSessions.length)).toBe(3);
    }
  }
});

test("AUTO recording result exposes entry-bound play pause and stop", async ({
  page,
}) => {
  if (dualSpeaker) test.setTimeout(90_000);
  await login(page);
  await installMediaMocks(page);
  const { speechRequests, translationRequests, setAutoScenario } = await mockTranslatorApis(page, { reverseSecond: azurePreview });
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
  await expect(speed).toHaveValue(String(defaultTempo));
  await speed.focus();
  await expect(speed).toBeFocused();
  // Use native range input events after the autoplay switch has confirmed hydration.
  const steps = Math.round((selectedSpeed - defaultTempo) / SPEECH_SPEED_STEP);
  for (let step = 0; step < steps; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(speed).toHaveValue(String(selectedSpeed));
  await expect(page.getByText(`${formatSpeechSpeed(selectedSpeed)}×`, { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Stimme" }).selectOption("marin");

  await page.getByText("Erweiterte Einstellungen").click();
  const evidence = page.getByRole("checkbox", { name: /Text, Mikrofonaufnahme und Sprachausgabe/ });
  await evidence.check();

  const beforeRecording = await page.evaluate(() => performance.now());
  await recordAndTranslate(page);
  const elapsedMs = await page.evaluate((startedAt) => performance.now() - startedAt, beforeRecording);

  const entry = page.getByTestId("translation-entry");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("Deutsch erkannt → Kiswahili");
  await expect(entry).toContainText("Guten Morgen.");
  await expect(entry).toContainText("Habari za asubuhi.");
  await expect.poll(() => speechRequests).toHaveLength(1);
  expect(speechRequests[0]).toMatchObject({ speed: selectedSpeed, voice: "marin", language: "sw" });
  if (mp3Fixture) expect(speechRequests[0].speechProfile).toMatch(/^azure-mp3:[a-f0-9]{64}$/);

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
  const technical = page.waitForEvent("download");
  await page.getByRole("button", { name: "Testreport exportieren" }).click();
  const technicalText = await readFile(await (await technical).path(), "utf8");
  expect(technicalText).not.toContain("Guten Morgen.");
  expect(technicalText).not.toContain("Habari za asubuhi.");
  expect(JSON.parse(technicalText)).toMatchObject({ exportScope: "technical" });

  const evidenceButton = page.getByRole("button", { name: "Diagnosepaket mit Text und Audio exportieren" });
  const confirmation = page.waitForEvent("dialog").then(async (dialog) => {
    expect(dialog.message()).toContain("Gesprächsinhalte");
    await dialog.dismiss();
  });
  await evidenceButton.click();
  await confirmation;

  const archive = page.waitForEvent("download");
  page.once("dialog", (dialog) => dialog.accept());
  await evidenceButton.click();
  const archivePath = await (await archive).path();
  const archiveBytes = await readFile(archivePath);
  expect(archiveBytes.toString("utf8")).toContain("Habari za asubuhi.");
  expect(archiveBytes.toString("utf8")).toContain('"audioCount": 1');
  const manifest = JSON.parse(storedZipMember(archiveBytes, "manifest.json").toString("utf8"));
  expect(manifest.tts.assets).toHaveLength(1);
  expect(manifest.tts.assets[0]).toMatchObject({ provider: azurePreview ? "azure" : "openai",
    voice: azurePreview ? "sw-TZ-RehemaNeural" : "marin", durationSource: mp3Fixture ? null : "pcm_bytes" });
  const exported = storedZipMember(archiveBytes, manifest.tts.assets[0].filename);
  expect(exported).toEqual(mp3Fixture ?? wav(Buffer.alloc(960)));
  expect(manifest.tts.assets[0].filename).toMatch(mp3Fixture ? /\.mp3$/ : /\.wav$/);
  expect(createHash("sha256").update(exported).digest("hex")).toBe(manifest.tts.assets[0].sha256);
  expect(manifest.tts.events.map((event) => event.kind)).toEqual(expect.arrayContaining(
    ["generated", "attached", "play_resolved", "paused", "resume_resolved", "stopped"],
  ));
  expect(manifest.tts.playback.some((event) => event.fromCache)).toBe(true);
  expect(manifest.tts.playback.every((event) => !event.browserCompleted)).toBe(true);
  expect(technicalText).not.toContain(manifest.tts.assets[0].sha256);
  expect(technicalText).not.toContain(manifest.tts.assets[0].id);

  await evidence.uncheck();
  await expect(evidenceButton).toBeDisabled();
  await expect(entry).toContainText("Habari za asubuhi.");
  const uploads = await page.evaluate(() => window.testTranslationUploads);
  expect(uploads).toEqual([{
    audioSize: mockRecordingSize,
    audioType: expect.stringMatching(/^audio\/(?:webm|mp4)(?:;|$)/),
    sourceLanguage: "auto",
    targetLanguage: "auto",
    chunkCount: "1",
    totalChunkBytes: String(mockRecordingSize),
    recordingDurationMs: expect.stringMatching(/^\d+(?:\.\d+)?$/),
  }]);
  const durationMs = Number(uploads[0].recordingDurationMs);
  expect(Number.isFinite(durationMs)).toBe(true);
  expect(durationMs).toBeGreaterThan(0);
  expect(durationMs).toBeLessThanOrEqual(Math.ceil(elapsedMs));
  expect(translationRequests).toHaveLength(1);
  expect(speechRequests).toHaveLength(1);
  await expect.poll(() => readPendingAudioRows(page)).toEqual([]);
  if (azurePreview) {
    await page.getByRole("combobox", { name: "Stimme" }).selectOption("alloy");
    await recordAndTranslate(page);
    await expect(entry).toHaveCount(2);
    await expect.poll(() => speechRequests).toHaveLength(2);
    expect(speechRequests[1]).toMatchObject({ language: "de", voice: "alloy", speed: selectedSpeed,
      speechProfile: expect.stringMatching(mp3Fixture ? /^azure-mp3:[a-f0-9]{64}$/ : /^[a-f0-9]{64}$/) });
    expect(speechRequests[0].speechProfile).not.toBe(speechRequests[1].speechProfile);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  if (dualSpeaker) {
    const previousEntries = await entry.count();
    const previousSpeech = speechRequests.length;
    const previousRequests = translationRequests.length;

    setAutoScenario("provider-conflict");
    await recordAndTranslate(page);
    await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
    expect(await entry.count()).toBe(previousEntries);
    expect(speechRequests).toHaveLength(previousSpeech);
    await page.getByRole("button", {name:"Kiswahili → Deutsch bestätigen"}).click();
    await expect(entry).toHaveCount(previousEntries + 1);
    await expect(entry.first()).toContainText("Kiswahili bestätigt → Deutsch");
    expect(translationRequests).toHaveLength(previousRequests + 1);
    expect(speechRequests).toHaveLength(previousSpeech);

    setAutoScenario("terra-conflict");
    await recordAndTranslate(page);
    await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
    expect(speechRequests).toHaveLength(previousSpeech);
    await page.getByRole("button", {name:"Kiswahili → Deutsch übersetzen"}).click();
    await expect(entry).toHaveCount(previousEntries + 2);
    await expect(entry.first()).toContainText("Gib mir bitte vier Bananen und zwei Mangos.");
    expect(translationRequests.at(-1).postDataJSON()).toMatchObject({
      sourceLanguage:"sw",targetLanguage:"de",authoritativeTranscript:"Nipe ndizi nne na maembe mawili tafadhali.",
    });
    expect(translationRequests).toHaveLength(previousRequests + 3);
    expect(speechRequests).toHaveLength(previousSpeech);

    setAutoScenario("short");
    await recordAndTranslate(page);
    await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
    await page.getByRole("button",{name:"Deutsch → Kiswahili bestätigen"}).click();
    await expect(entry).toHaveCount(previousEntries + 3);
    expect(translationRequests).toHaveLength(previousRequests + 4);
    expect(speechRequests).toHaveLength(previousSpeech);

    setAutoScenario("terra-unknown");
    await recordAndTranslate(page);
    await expect(page.getByText("Sprachwahl prüfen")).toBeVisible();
    await expect(page.getByText("Terra konnte keine Übersetzungsrichtung bestimmen.", {exact:false})).toBeVisible();
    expect(speechRequests).toHaveLength(previousSpeech);
    expect(translationRequests).toHaveLength(previousRequests + 5);
    await page.getByRole("button",{name:"Kiswahili → Deutsch bestätigen"}).click();
    await expect(entry).toHaveCount(previousEntries + 4);
    await expect(entry.first()).toContainText("Gib mir bitte vier Bananen und zwei Mangos.");
    expect(translationRequests.at(-1).postDataJSON()).toMatchObject({sourceLanguage:"sw",targetLanguage:"de",authoritativeTranscript:"Nipe ndizi nne na maembe mawili tafadhali."});
    expect(translationRequests).toHaveLength(previousRequests + 6);
    expect(speechRequests).toHaveLength(previousSpeech);

    setAutoScenario("time-conflict");
    await recordAndTranslate(page);
    await expect(page.getByText("Uhrzeit prüfen")).toBeVisible();
    await expect(page.getByText("Wir treffen uns um Viertel vor sieben. Bitte bring mir Wasser.")).toBeVisible();
    await expect(page.getByText("Tunakutana saa kumi na mbili kasoro robo. Tafadhali niletee maji.")).toBeVisible();
    expect(speechRequests).toHaveLength(previousSpeech);
    await page.getByRole("button", { name: "Trotz Warnung übernehmen" }).click();
    await expect(entry).toHaveCount(previousEntries + 5);
    expect(speechRequests).toHaveLength(previousSpeech);
    expect(translationRequests).toHaveLength(previousRequests + 7);
    await expect(entry.first().getByRole("button", { name: "Abspielen" })).toBeEnabled();
    await expect(entry.first()).toContainText("Uhrzeitwarnung manuell übergangen.");
    expect(speechRequests).toHaveLength(previousSpeech);

    setAutoScenario("suspect");
    await recordAndTranslate(page);
    await expect(page.getByText("Transkript prüfen")).toBeVisible();
    await expect(page.getByRole("button",{name:/Deutsch → Kiswahili bestätigen|Kiswahili → Deutsch bestätigen/})).toHaveCount(0);
    await page.getByRole("button",{name:"Abbrechen (Aufnahme behalten)"}).click();
    await expect(page.getByText("Transkript prüfen")).toHaveCount(0);
    await expect(entry).toHaveCount(previousEntries + 5);
    expect(translationRequests).toHaveLength(previousRequests + 8);
    expect(speechRequests).toHaveLength(previousSpeech);
    await expect.poll(async()=> (await readPendingAudioRows(page)).some(row=>row.status === "failed")).toBe(true);

    setAutoScenario("time-conflict");
    await recordAndTranslate(page);
    await expect(page.getByText("Uhrzeit prüfen")).toBeVisible();
    await page.getByRole("button", {name:"Abbrechen (Aufnahme behalten)"}).click();
    await expect(page.getByText("Uhrzeit prüfen")).toHaveCount(0);
    expect(speechRequests).toHaveLength(previousSpeech);
    expect(translationRequests).toHaveLength(previousRequests + 9);
    const download = page.waitForEvent("download");
    await page.getByRole("button", {name:"Testreport exportieren"}).click();
    const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(report.turns).toEqual(expect.arrayContaining([
      expect.objectContaining({status:"success",timeIntegrityStatus:"unresolved_conflict",
        timeIntegrityDecisionMs:expect.any(Number),ttsSkipReason:"time_integrity_review"}),
      expect.objectContaining({status:"failed",errorCode:"time_integrity_review_cancelled",
        timeIntegrityStatus:"unresolved_conflict",timeIntegrityDecisionMs:expect.any(Number),ttsSkipReason:"time_integrity_review"}),
    ]));
    expect(JSON.stringify(report)).not.toContain("Viertel vor sieben");
    expect(report.turns).toEqual(expect.arrayContaining([expect.objectContaining({errorCode:"language_review_cancelled",ttsModel:null})]));
    const cancelled = report.turns.find(turn => turn.errorCode === "time_integrity_review_cancelled");
    expect(cancelled).toMatchObject({ttsModel:null,timeIntegrityReviewDecision:"cancelled",recoveryAudioRetained:true});
    expect(cancelled).not.toHaveProperty("audioBlobAvailable");
    // Consent before a new recording allows the conflict evidence to be retained;
    // the previous no-consent attempt must remain absent from the archive.
    await evidence.check();
    await recordAndTranslate(page);
    await expect(page.getByText("Uhrzeit prüfen")).toBeVisible();
    await expect(page.getByText("Erwartet laut erkanntem Text: 06:45 oder 18:45 Uhr")).toBeVisible();
    await page.getByRole("button", {name:"Abbrechen (Aufnahme behalten)"}).click();
    await expect(page.getByText("Uhrzeit prüfen")).toHaveCount(0);
    expect(speechRequests).toHaveLength(previousSpeech);
    expect(translationRequests).toHaveLength(previousRequests + 10);
    const newArchive = page.waitForEvent("download");
    page.once("dialog", dialog => dialog.accept());
    await evidenceButton.click();
    const archive = await readFile(await (await newArchive).path());
    const zipReport = JSON.parse(storedZipMember(archive, "report.json").toString("utf8"));
    const zipManifest = JSON.parse(storedZipMember(archive, "manifest.json").toString("utf8"));
    expect(zipManifest.audioCount).toBe(1);
    expect(zipManifest.audioManifestConsistent, JSON.stringify(zipManifest.issues)).toBe(true);
    expect(zipReport.turns.find(turn => turn.turnId === cancelled.turnId)).toMatchObject({audioBlobAvailable:false,audioIncludedInDiagnosticBundle:false});
    expect(zipReport.turns).toEqual(expect.arrayContaining([expect.objectContaining({errorCode:"time_integrity_review_cancelled",audioIncludedInDiagnosticBundle:true,ttsModel:null})]));
    await evidence.uncheck();
    await expect(evidenceButton).toBeDisabled();

    setAutoScenario("time-corrected");
    await page.getByRole("button", {name:"Deutsch sprechen"}).click();
    await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
    await page.getByRole("button", {name:/^Übersetzen/}).click();
    await expect(entry.first()).toContainText("Tunakutana saa moja kasoro robo.");
    await expect.poll(() => speechRequests.length).toBe(previousSpeech + 1);
    expect(speechRequests.at(-1)).toMatchObject({text:"Tunakutana saa moja kasoro robo.",language:"sw"});
    await entry.first().getByRole("button", {name:"Stop"}).click();
    await entry.first().getByRole("button", {name:"Abspielen"}).click();
    await entry.first().getByRole("button", {name:"Stop"}).click();
    expect(speechRequests).toHaveLength(previousSpeech + 1);
    expect(translationRequests).toHaveLength(previousRequests + 11);
  }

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

test("discard during translation ignores late success and retains other Pending Audio", async ({ page }, testInfo) => {
  await login(page);
  await installMediaMocks(page);
  const { speechRequests, translationRequests, releaseDelayedResponse } = await mockTranslatorApis(page, {
    failTranslation: true,
    delaySecondTranslation: true,
  });

  await page.goto("/translator");
  // A failed product turn seeds the older recording through the real store.
  await recordAndTranslate(page);
  const retryButton = page.getByRole("button", { name: "Erneut übersetzen" });
  await expect(retryButton).toHaveCount(1);
  if (dualSpeaker) {
    for (const width of [320, 360, 375, 390, 430, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 320 || width === 1280) await page.screenshot({ path: testInfo.outputPath(`speaker-error-retry-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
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
  if (dualSpeaker) {
    await expect(page.getByText("Sprache wird erkannt und übersetzt …")).toBeVisible();
    for (const width of [320, 360, 375, 390, 430, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 320 || width === 1280) await page.screenshot({ path: testInfo.outputPath(`speaker-processing-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }

  const recordingsDuringTranslation = await readPendingAudioRows(page);
  expect(recordingsDuringTranslation).toHaveLength(2);
  expect(recordingsDuringTranslation).toContainEqual(olderRecording);
  const activeRecording = recordingsDuringTranslation.find((recording) => recording.turnId !== olderRecording.turnId);
  expect(activeRecording).toMatchObject({ status: "processing", size: mockRecordingSize });
  expect(activeRecording.bytes[0]).toBe(2);

  await page.getByRole("button", { name: /^Verwerfen.*Futa rekodi$/ }).click();
  const delivery = await releaseAfterObservedAbort(page, releaseDelayedResponse);
  expect(delivery).toEqual({
    events: ["request-held", "abort", "response-delivered"],
    documentReplaced: false,
  });
  await expect(page.getByRole("button", { name: /^Aufnahme starten/ })).toBeEnabled();
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  expect(speechRequests).toHaveLength(0);

  await expect.poll(() => readPendingAudioRows(page)).toEqual([olderRecording]);
  await page.reload();
  await expect(retryButton).toHaveCount(1);
  expect(await readPendingAudioRows(page)).toEqual([olderRecording]);

  const requestsBeforeExpiry = translationRequests.length;
  // Simulate a recovery record whose original timestamp has crossed the TTL.
  // Reload must remove its native IndexedDB row before exposing retry controls.
  await page.evaluate(async (turnId) => {
    const name = (await indexedDB.databases()).find((db) => db.name?.startsWith("translator-pending-audio-v1-owner-"))?.name;
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(name, 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("recordings", "readwrite");
        const store = transaction.objectStore("recordings");
        const request = store.get(turnId);
        request.onsuccess = () => store.put({ ...request.result, createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() });
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { db.close(); }
  }, olderRecording.turnId);
  await page.reload();
  await expect.poll(() => readPendingAudioRows(page)).toEqual([]);
  await expect(retryButton).toHaveCount(0);
  expect(translationRequests).toHaveLength(requestsBeforeExpiry);
  expect(await page.evaluate(() => window.testTranslationUploads.length)).toBe(0);
  expect(speechRequests).toHaveLength(0);
});

test("isolates pending audio and prior incident exports across account switches and tabs", async ({ page }, testInfo) => {
  const emailB = process.env.PLAYWRIGHT_SECOND_TEST_EMAIL;
  const passwordB = process.env.PLAYWRIGHT_SECOND_TEST_PASSWORD;
  test.skip(!emailB || !passwordB, "Requires two isolated synthetic translator accounts.");
  await login(page);
  await installMediaMocks(page);
  const { speechRequests, releaseDelayedResponse } = await mockTranslatorApis(page, {
    failTranslation: true, delaySecondTranslation: true,
  });
  await page.goto("/translator");
  await recordAndTranslate(page);
  const retry = page.getByRole("button", { name: "Erneut übersetzen" });
  await expect(retry).toHaveCount(1);

  const ownerPendingDatabase = await page.evaluate(async () =>
    (await indexedDB.databases()).find((db) =>
      db.name?.startsWith("translator-pending-audio-v1-owner-"))?.name);
  expect(ownerPendingDatabase).toBeDefined();
  const ownerIncidentDatabase = ownerPendingDatabase.replace("translator-pending-audio", "translator-incidents");
  const [original] = await readPendingAudioRows(page, ownerPendingDatabase);
  const readIncidentTurns = () => page.evaluate(async (name) => {
    if (!(await indexedDB.databases()).some((db) => db.name === name)) return [];
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(name, 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction("incidents").objectStore("incidents").getAll();
        read.onerror = () => { db.close(); reject(read.error); };
        read.onsuccess = () => {
          db.close();
          resolve(read.result.flatMap((incident) => incident.report.turns.map(({ turnId, status }) =>
            ({ turnId, status }))));
        };
      };
    });
  }, ownerIncidentDatabase);
  await expect.poll(readIncidentTurns).toContainEqual({ turnId: original.turnId, status: "failed" });

  // Reload proves both IndexedDB stores restore A's data by account.
  await page.reload();
  const previous = page.getByRole("button", { name: "Letzte Diagnose exportieren" });
  await expect(retry).toHaveCount(1);
  await expect(previous).toBeVisible();

  await retry.click();
  await expect.poll(() => page.evaluate(() => window.testTranslationUploads.length)).toBe(1);
  await expect(retry).toBeEnabled();
  const firstRetry = await page.evaluate(() => window.testTranslationUploads[0]);
  expect(firstRetry.recordingDurationMs).toBe(String(original.durationMs));

  const autoRead = page.getByRole("switch", { name: "Übersetzung automatisch vorlesen" });
  await expect(autoRead).toHaveAttribute("aria-checked", "false");
  await autoRead.click();
  await expect(autoRead).toHaveAttribute("aria-checked", "true");
  await recordAndTranslate(page);
  expect((await expectDelayedTranslationEvent(page, "request-held")).events).toEqual(["request-held"]);
  const pendingBeforeLogout = await readPendingAudioRows(page, ownerPendingDatabase);
  expect(pendingBeforeLogout).toHaveLength(2);
  const activeRecording = pendingBeforeLogout.find((recording) => recording.turnId !== original.turnId);
  expect(activeRecording).toMatchObject({ status: "processing" });

  const authTab = await page.context().newPage();
  const signOut = async () => {
    await authTab.goto("/");
    await authTab.getByRole("button", { name: "Logout", exact: true }).click();
    await expect(authTab).toHaveURL(/\/login/);
  };
  await signOut();
  const delivery = await releaseAfterObservedAbort(page, releaseDelayedResponse);
  const lifecyclePath = testInfo.outputPath("translation-lifecycle.json");
  await writeFile(lifecyclePath, JSON.stringify(delivery, null, 2));
  await testInfo.attach("translation-lifecycle", { path: lifecyclePath, contentType: "application/json" });
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await expect(previous).toHaveCount(0);

  await login(authTab, emailB, passwordB);
  await page.goto("/translator");
  await expect(page.getByRole("button", { name: /^Aufnahme starten/ })).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(previous).toHaveCount(0);
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  expect(speechRequests).toHaveLength(0);

  await page.getByRole("button", { name: /^Aufnahme starten/ }).click();
  await expect(page.getByText("Aufnahme läuft …")).toBeVisible();
  const trackId = await page.evaluate(() => window.captureTracks.at(-1).testId);
  await signOut();
  await page.waitForFunction((id) =>
    sessionStorage.getItem(`translator-qa:track-stopped:${id}`) === "true", trackId, { polling: 100 });
  await login(authTab);
  await page.goto("/translator");
  await expect(retry).toHaveCount(2);
  await expect(previous).toBeVisible();
  expect(await readPendingAudioRows(page, ownerPendingDatabase)).toEqual(pendingBeforeLogout);
  const incidentTurns = await readIncidentTurns();
  expect(incidentTurns).toContainEqual({ turnId: original.turnId, status: "failed" });
  expect(incidentTurns).not.toContainEqual(expect.objectContaining({ turnId: activeRecording.turnId }));
  await expect(page.getByTestId("translation-entry")).toHaveCount(0);
  expect(speechRequests).toHaveLength(0);
  await authTab.close();
});

if (process.env.PLAYWRIGHT_TRANSLATOR_AUDIO_COMPARISON === "1") test("audio comparison persists four mock requests and replays from cache", async ({ page }, testInfo) => {
  await page.goto("/internal/audio-comparison");
  await expect(page).toHaveURL(/\/login/);
  await login(page);
  const requests = [];
  await page.route("**/api/translator/**", async route => {
    const request = route.request();
    if (!request.url().endsWith("/speech") || request.method() !== "POST") return route.abort();
    const body = request.postDataJSON();
    requests.push(body);
    const format = mp3Fixture ? "audio-24khz-48kbitrate-mono-mp3" : "raw-24khz-16bit-mono-pcm";
    expect(body.speed).toBe(0.9);
    expect(body.speechProfile).toMatch(mp3Fixture ? /^azure-mp3:/ : /^[a-f0-9]{64}$/);
    // Local Preview defaults to Conrad in slot alloy; the page must choose Katja's alternate.
    expect(body.voice).toBe(body.language === "de" ? "marin" : "alloy");
    await route.fulfill({ contentType: mp3Fixture ? "audio/mpeg" : "audio/wav",
      body: mp3Fixture ?? wav(Buffer.alloc(48000)),
      headers: { "X-Translator-Speech-Timing": JSON.stringify({
        ttsProvider: "azure", ttsFormat: format, ttsVoice: body.language === "de" ? "de-DE-KatjaNeural" : "sw-TZ-DaudiNeural",
        ttsSpeed: 0.9, ttsServerResponseReadyMs: 50, ttsGenerationMs: 45,
      }) } });
  });
  await page.goto("/internal/audio-comparison");
  await expect(page.getByTestId("active-audio-format")).toContainText(mp3Fixture ? "MP3" : "WAV");
  expect(requests).toHaveLength(0);
  for (const id of ["1", "2", "3", "4"]) {
    const card = page.getByTestId("audio-case-" + id);
    await card.getByRole("button", { name: "Audio laden" }).click();
    await expect(card.getByRole("button", { name: "Abspielen", exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Audio laden" })).toBeDisabled();
  }
  expect(requests).toHaveLength(4);
  const first = page.getByTestId("audio-case-1");
  await first.getByRole("button", { name: "Abspielen", exact: true }).click();
  await expect(first.getByText("Wiedergaben beendet: 1")).toBeVisible();
  await first.getByRole("button", { name: "Erneut abspielen (Cache)" }).click();
  await expect(first.getByText("Wiedergaben beendet: 2")).toBeVisible();
  await first.getByLabel("Aussprache").selectOption("5");
  await first.getByLabel("Verständlichkeit").selectOption("4");
  await first.getByLabel("Kompressionsartefakte / Notizen").fill("Synthetischer Test");
  await page.reload();
  await expect(first.getByRole("button", { name: "Audio laden" })).toBeDisabled();
  await expect(first.getByLabel("Aussprache")).toHaveValue("5");
  await expect(first.getByLabel("Verständlichkeit")).toHaveValue("4");
  await expect(first.getByLabel("Kompressionsartefakte / Notizen")).toHaveValue("Synthetischer Test");
  await first.getByRole("button", { name: "Erneut abspielen (Cache)" }).click();
  await expect(first.getByText("Wiedergaben beendet: 3")).toBeVisible();
  expect(requests).toHaveLength(4);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Messreport als JSON exportieren" }).click();
  const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(report.results).toHaveLength(4);
  expect(report.results[0]).toMatchObject({ pronunciation: 5, intelligibility: 4, artifacts: "Synthetischer Test",
    bytes: expect.any(Number), mime: mp3Fixture ? "audio/mpeg" : "audio/wav",
    playbacks: [expect.objectContaining({ replay: false, endMs: expect.any(Number) }),
      expect.objectContaining({ replay: true, endMs: expect.any(Number) }), expect.objectContaining({ replay: true, endMs: expect.any(Number) })] });
  expect(report.results[0]).not.toHaveProperty("audio");
  await testInfo.attach("synthetic-report", { body: JSON.stringify(report), contentType: "application/json" });
});

if (process.env.PLAYWRIGHT_TRANSLATOR_AUDIO_RECOVERY === "1") test("Classic audio failure keeps translation and permits one manual retry", async ({ page }) => {
  await login(page);
  await installMediaMocks(page);
  const { translationRequests } = await mockTranslatorApis(page);
  let attempts = 0;
  await page.route(/\/api\/translator\/speech$/, async route => {
    if (route.request().method() !== "POST") return route.fallback();
    attempts++;
    if (attempts === 1) {
      await route.fulfill({ status: 502, json: { code: "speech_unavailable" }, headers: {
        "X-Translator-Speech-Timing": JSON.stringify({ ttsFormat: "audio-24khz-48kbitrate-mono-mp3", ttsProviderHttpStatus: 503, ttsServerResponseReadyMs: 120 }),
      } });
    } else await route.fallback();
  });
  await page.goto("/translator");
  const autoRead = page.getByRole("switch", { name: "Übersetzung automatisch vorlesen" });
  await autoRead.click();
  await recordAndTranslate(page);
  const entry = page.getByTestId("translation-entry");
  await expect(entry).toContainText("Habari za asubuhi.");
  await expect(page.getByText(/Sprachausgabe fehlgeschlagen. Die Übersetzung bleibt erhalten/)).toBeVisible();
  expect(attempts).toBe(1);
  expect(translationRequests).toHaveLength(1);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Testreport exportieren" }).click();
  const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(report.turns[0].ttsFailureDiagnostics).toMatchObject({ phase: "http", httpStatus: 502, providerHttpStatus: 503, apiErrorCode: "speech_unavailable", serverReadyMs: 120 });
  await entry.getByRole("button", { name: "Abspielen" }).click();
  await expect(entry.getByRole("button", { name: "Stop" })).toBeVisible();
  await entry.getByRole("button", { name: "Stop" }).click();
  await entry.getByRole("button", { name: "Abspielen" }).click();
  await entry.getByRole("button", { name: "Stop" }).click();
  expect(attempts).toBe(2);
  expect(translationRequests).toHaveLength(1);
});
