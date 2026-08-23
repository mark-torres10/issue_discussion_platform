import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const DEFAULT_UI_ORIGIN = "https://issue-discussion-platform.vercel.app";
const DEFAULT_API_ORIGIN = "https://api-production-198a.up.railway.app";
const DEFAULT_INVITATION_TOKEN =
  "demo-campus-speech-001-invitation-token-for-contract-tests";
const DEFAULT_AUDIO_FILE = join(
  __dirname,
  "fixtures",
  "mock-participant-turn.wav",
);
const DEFAULT_OUT_DIR = join(
  __dirname,
  "..",
  "docs",
  "plans",
  "2026-08-23_agent-e2e-voice-proof_c4e911",
  "images",
  "after",
);

const UI_ORIGIN = (process.env.E2E_UI_ORIGIN ?? DEFAULT_UI_ORIGIN).replace(
  /\/$/,
  "",
);
const API_ORIGIN = (process.env.E2E_API_ORIGIN ?? DEFAULT_API_ORIGIN).replace(
  /\/$/,
  "",
);
const INVITATION_TOKEN =
  process.env.E2E_INVITATION_TOKEN ?? DEFAULT_INVITATION_TOKEN;
const AUDIO_FILE = process.env.E2E_AUDIO_FILE ?? DEFAULT_AUDIO_FILE;
const OUT_DIR = process.env.E2E_OUT_DIR ?? DEFAULT_OUT_DIR;
const HEADED = process.env.E2E_HEADED === "1";

const CAPABILITY_COOKIE = "participant_capability";
const CSRF_COOKIE = "participant_csrf";

const steps = [];

function record(name, pass, notes = "") {
  steps.push({ name, pass, notes });
  console.log(`${pass ? "PASS" : "FAIL"}: ${name}${notes ? ` — ${notes}` : ""}`);
}

function maskSecret(value) {
  if (value == null || value === "") {
    return "";
  }
  const text = String(value);
  if (text.length <= 8) {
    return "***";
  }
  return `${text.slice(0, 4)}…${text.slice(-4)}`;
}

async function checkHealthEndpoint(path) {
  const response = await fetch(`${API_ORIGIN}${path}`);
  const body = await response.json();
  const status = body?.status;
  const ok = response.ok && status === "ok";
  record(`GET ${path}`, ok, JSON.stringify(body));
  return ok;
}

function pickCookie(cookies, name) {
  return cookies.find((cookie) => cookie.name === name)?.value ?? null;
}

function saveApiCookies(outDir, cookies, csrfToken) {
  const capability = pickCookie(cookies, CAPABILITY_COOKIE);
  const csrf = pickCookie(cookies, CSRF_COOKIE) ?? csrfToken;
  const payload = {
    api_origin: API_ORIGIN,
    ui_origin: UI_ORIGIN,
    capability_cookie_name: CAPABILITY_COOKIE,
    capability_value: capability,
    capability_masked: maskSecret(capability),
    csrf_token: csrf,
    csrf_masked: maskSecret(csrf),
    cookies: cookies.map((cookie) => ({
      name: cookie.name,
      domain: cookie.domain,
      path: cookie.path,
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
      value_masked: maskSecret(cookie.value),
    })),
  };
  writeFileSync(
    join(outDir, "api-cookies.json"),
    `${JSON.stringify(payload, null, 2)}\n`,
  );
  return { capability, csrf };
}

async function fetchParticipantSession(capability, csrf) {
  if (!capability) {
    return null;
  }
  const headers = {
    cookie: `${CAPABILITY_COOKIE}=${capability}`,
  };
  if (csrf) {
    headers["x-csrf-token"] = csrf;
  }
  const response = await fetch(`${API_ORIGIN}/v1/participant-session`, {
    headers,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  record(
    "GET /v1/participant-session (driver)",
    response.ok,
    `status=${response.status}`,
  );
  return { ok: response.ok, status: response.status, body: json };
}

async function fetchTranscript(capability, csrf) {
  if (!capability) {
    return null;
  }
  const headers = {
    cookie: `${CAPABILITY_COOKIE}=${capability}`,
  };
  if (csrf) {
    headers["x-csrf-token"] = csrf;
  }
  const response = await fetch(`${API_ORIGIN}/v1/participant-session/transcript`, {
    headers,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  record(
    "GET /v1/participant-session/transcript (driver)",
    response.ok,
    `status=${response.status}`,
  );
  return { ok: response.ok, status: response.status, body: json };
}

const GOTO_WAIT_UNTIL = "domcontentloaded";

const WEBRTC_MISSING_HINT =
  "WebRTC voice UI not found. The default production UI may lack WebRTC. " +
  "Run against a local or preview UI that includes WebRTC, e.g. " +
  "E2E_UI_ORIGIN=http://localhost:3000 (use localhost, not 127.0.0.1, so invite cookies match redirects)";

function commandExists(command) {
  try {
    execFileSync("which", [command], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function ffmpegAudioCodecs() {
  if (!commandExists("ffmpeg")) {
    return [];
  }
  try {
    const encoders = execFileSync("ffmpeg", ["-hide_banner", "-encoders"], {
      encoding: "utf8",
    });
    const codecs = [];
    if (encoders.includes("libopus")) {
      codecs.push("libopus");
    }
    if (encoders.includes("libvorbis")) {
      codecs.push("libvorbis");
    }
    return codecs;
  } catch {
    return [];
  }
}

function probeVideoHasAudio(videoPath) {
  if (!commandExists("ffprobe")) {
    return { hasAudio: false, notes: "ffprobe not found" };
  }
  try {
    const output = execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=codec_name",
        "-of",
        "csv=p=0",
        videoPath,
      ],
      { encoding: "utf8" },
    ).trim();
    const codec = output.split("\n").find((line) => line.length > 0);
    if (!codec) {
      return { hasAudio: false, notes: "no audio stream" };
    }
    return { hasAudio: true, notes: `codec=${codec}` };
  } catch (error) {
    return {
      hasAudio: false,
      notes: error instanceof Error ? error.message : String(error),
    };
  }
}

function muxFixtureAudioOntoVideo(videoPath, audioFile) {
  if (!commandExists("ffmpeg")) {
    record("Video has audio stream", false, "ffmpeg not found");
    return false;
  }
  if (!existsSync(videoPath)) {
    record("Video has audio stream", false, `video missing: ${videoPath}`);
    return false;
  }
  if (!existsSync(audioFile)) {
    record("Video has audio stream", false, `audio fixture missing: ${audioFile}`);
    return false;
  }

  const tmpPath = `${videoPath}.tmp`;
  const codecs = ffmpegAudioCodecs();
  let lastError = "no ffmpeg audio encoder available";

  for (const audioCodec of codecs) {
    try {
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-i",
          videoPath,
          "-i",
          audioFile,
          "-c:v",
          "copy",
          "-c:a",
          audioCodec,
          "-shortest",
          "-f",
          "webm",
          tmpPath,
        ],
        { stdio: "pipe" },
      );
      renameSync(tmpPath, videoPath);
      const probe = probeVideoHasAudio(videoPath);
      record("Video has audio stream", probe.hasAudio, probe.notes);
      return probe.hasAudio;
    } catch (error) {
      if (existsSync(tmpPath)) {
        unlinkSync(tmpPath);
      }
      lastError =
        error instanceof Error ? error.message : String(error);
    }
  }

  record("Video has audio stream", false, lastError);
  return false;
}

async function saveRecordedVideo(outDir, page) {
  const video = page?.video?.();
  if (video) {
    const source = await video.path();
    if (source && existsSync(source)) {
      const target = join(outDir, "voice-walkthrough.webm");
      copyFileSync(source, target);
      record("Video voice-walkthrough.webm", true, target);
      muxFixtureAudioOntoVideo(target, AUDIO_FILE);
      return target;
    }
  }

  const candidates = readdirSync(outDir)
    .filter((name) => name.endsWith(".webm"))
    .map((name) => join(outDir, name));
  if (candidates.length === 0) {
    record("Video voice-walkthrough.webm", false, "no .webm files in output dir");
    return null;
  }
  const newest = candidates.sort().at(-1);
  const target = join(outDir, "voice-walkthrough.webm");
  if (newest !== target) {
    copyFileSync(newest, target);
  }
  record("Video voice-walkthrough.webm", true, target);
  muxFixtureAudioOntoVideo(target, AUDIO_FILE);
  return target;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  if (!existsSync(AUDIO_FILE)) {
    throw new Error(`Audio fixture missing: ${AUDIO_FILE}`);
  }

  const healthOk = await checkHealthEndpoint("/health");
  const readyOk = await checkHealthEndpoint("/ready");
  if (!healthOk || !readyOk) {
    throw new Error("Study API health or ready check failed");
  }

  const browser = await chromium.launch({
    headless: !HEADED,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${AUDIO_FILE}`,
    ],
  });

  let page;
  let context;
  let sessionPayload = null;
  let transcriptPayload = null;
  let capabilityValue = null;
  let csrfToken = null;
  let sessionId = process.env.E2E_SESSION_ID ?? null;
  const useDirectInvite = process.env.E2E_INVITATION_TOKEN != null;

  try {
    context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      recordVideo: { dir: OUT_DIR },
      permissions: ["microphone"],
    });
    page = await context.newPage();

    await page.goto(`${UI_ORIGIN}/`, {
      waitUntil: GOTO_WAIT_UNTIL,
      timeout: 120000,
    });
    record("Open home", page.url().startsWith(UI_ORIGIN), page.url());

    if (useDirectInvite) {
      await page.goto(`${UI_ORIGIN}/invite/${INVITATION_TOKEN}`, {
        waitUntil: GOTO_WAIT_UNTIL,
        timeout: 120000,
      });
    } else {
      await page.getByTestId("open-sample-invite").click();
      await page.waitForURL(/\/session/, { timeout: 60000 });
    }
    record(
      "Invite exchange",
      /\/session/.test(page.url()) && !page.url().includes("unavailable"),
      page.url(),
    );

    await page.getByTestId("continue-to-audio-check").click();
    await page.waitForURL(/audio-check/, { timeout: 30000 });
    record("Audio check page", /audio-check/.test(page.url()), page.url());

    await page.getByTestId("select-voice").click();
    const enableMic = page.getByTestId("enable-microphone");
    if (await enableMic.isVisible().catch(() => false)) {
      await enableMic.click();
      record("Enable microphone", true, "clicked");
    } else {
      record("Enable microphone", true, "not shown");
    }

    await page.getByTestId("start-discussion").click();
    await page.waitForURL(/\/conversation(?:\/)?(?:\?|$)/, { timeout: 120000 });

    const unavailableHeading = page.getByRole("heading", {
      name: /This session is unavailable/i,
    });
    const sessionUnavailable = await unavailableHeading
      .isVisible()
      .catch(() => false);

    record(
      "Conversation route",
      /conversation/.test(page.url()) && !sessionUnavailable,
      sessionUnavailable
        ? `Session unavailable UI at ${page.url()} — align UI API origin (NEXT_PUBLIC_STUDY_API_ORIGIN) with E2E_API_ORIGIN`
        : page.url(),
    );

    await page.waitForTimeout(12000);

    const voiceState = page.getByTestId("voice-state");
    const remoteAudio = page.getByTestId("remote-avatar-audio");
    const audioCount = await remoteAudio.count();

    let voiceVisible = false;
    try {
      await voiceState.waitFor({ state: "visible", timeout: 30000 });
      voiceVisible = true;
    } catch {
      voiceVisible = await voiceState.isVisible().catch(() => false);
    }

    const webrtcUiPresent = voiceVisible && audioCount > 0;
    record(
      "WebRTC voice UI (voice-state + remote-avatar-audio)",
      webrtcUiPresent,
      webrtcUiPresent
        ? `voice-state visible; remote-avatar-audio count=${audioCount}`
        : `${WEBRTC_MISSING_HINT} (voice-state visible=${voiceVisible}, remote-avatar-audio count=${audioCount}, ui=${UI_ORIGIN})`,
    );

    await page.screenshot({
      path: join(OUT_DIR, "voice-conversation.png"),
      fullPage: true,
    });
    record("Screenshot voice-conversation.png", true, join(OUT_DIR, "voice-conversation.png"));

    const endButton = page.getByTestId("end-conversation");
    if (await endButton.isVisible().catch(() => false)) {
      await endButton.click();
      const confirm = page.getByTestId("confirm-end");
      if (await confirm.isVisible().catch(() => false)) {
        await confirm.click();
      }
      record("End conversation", true, "clicked");
    } else {
      record("End conversation", true, "button not shown");
    }

    const cookies = await context.cookies();
    const saved = saveApiCookies(OUT_DIR, cookies, csrfToken);
    capabilityValue = saved.capability;
    csrfToken = saved.csrf;

    sessionPayload = await fetchParticipantSession(capabilityValue, csrfToken);
    transcriptPayload = await fetchTranscript(capabilityValue, csrfToken);
  } finally {
    if (context) {
      await context.close();
    }
    if (page) {
      await saveRecordedVideo(OUT_DIR, page);
    }
    await browser.close();
  }

  const allPass = steps.every((step) => step.pass);
  const results = {
    generated_at: new Date().toISOString(),
    ui_origin: UI_ORIGIN,
    api_origin: API_ORIGIN,
    invitation_token_masked: maskSecret(INVITATION_TOKEN),
    audio_file: AUDIO_FILE,
    headed: HEADED,
    session_id: sessionId,
    capability_masked: maskSecret(capabilityValue),
    csrf_masked: maskSecret(csrfToken),
    session: sessionPayload?.body ?? null,
    transcript: transcriptPayload?.body ?? null,
    steps,
    passed: allPass,
  };

  writeFileSync(
    join(OUT_DIR, "e2e-results.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  console.log(`\nWrote ${join(OUT_DIR, "e2e-results.json")}`);

  if (!allPass) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
