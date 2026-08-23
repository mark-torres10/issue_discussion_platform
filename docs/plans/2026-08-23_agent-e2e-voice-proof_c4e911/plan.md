# Run a mock participant through the live voice path and keep proof

## Remember
- Exact file paths always
- Exact commands with expected output
- DRY, YAGNI, TDD, frequent commits
- Delegated tasks must be impossible to misread.

## Overview

Issue 11 asks for one real conversation, not a toy harness. An agent drives a mock participant through the shipped participant app, talks to the voice avatar with audio, and leaves proof on Railway, Supabase, and LangSmith for that same conversation.

Pull request 10 already added the Study API, invite cookies, text messages, a Realtime SDP route, and LangSmith hooks that stay off unless an operator turns export on. The browser still sends voice-mode turns as text. There is no agent driver, no video with audio, and no bundled proof for a deployed voice run.

## Happy flow

A reviewer watches a recording of a mock participant who opens the live invite, keeps voice selected at audio check, speaks to the avatar, hears a spoken reply, and ends the session. The same session then shows a healthy Railway transcript, matching Supabase rows, and a LangSmith trace with export turned on for that run.

```mermaid
sequenceDiagram
  participant Agent as Mock participant agent
  participant UI as Live participant UI
  participant API as Railway Study API
  participant Voice as Voice provider
  participant DB as Supabase
  participant LS as LangSmith

  Agent->>UI: Open invite and keep voice
  UI->>API: Exchange invite and start session
  API->>DB: Write session row
  UI->>API: Negotiate realtime audio
  API->>Voice: Offer and answer
  Agent->>UI: Speak into the microphone
  Voice-->>UI: Spoken reply
  API->>DB: Canonical turns
  API->>LS: Trace after commit when export is on
  Agent->>API: Read health, session, transcript
```

## Approach

Close the voice gap in the participant UI first, then add a driver that uses the real screens with a fake microphone file. Collect proof from the deployed stack in one folder. Do not invent a second mock conversation. Do not leave LangSmith export on in production docs by default. Turn export on only for the proof run, then record the traces.

## Steps

### Step 1: Connect voice mode to realtime audio

Add a small browser helper that creates a peer connection, sends the offer through the existing Study API action, applies the answer, plays remote audio, and respects mute. Call that helper from the conversation screen when the participant chose voice. Keep the text composer for text mode only. Cover the helper with unit tests.

### Step 2: Add the mock participant driver and proof scripts

Add a Playwright driver that opens the live UI, stays on voice, injects a spoken audio file, records video with audio, and writes Railway, Supabase, and LangSmith proof files. Add a runbook that names the live origins, the export flag, and the commands. Do not point the driver at in-memory sample mode.

### Step 3: Run the live proof and attach artifacts

Run the driver against the deployed UI and Railway API with export on. Confirm `/health` and `/ready`, a session and transcript on Railway, matching Supabase rows, and a LangSmith trace URL for that conversation. Store video, screenshots, and query output in this plan folder. Restore export to off in production docs unless a written policy says otherwise.

## What "done" looks like

1. Voice mode on the conversation screen uses the Study API realtime path and plays spoken replies.
2. Text mode still uses the existing message route.
3. An agent driver walks a mock participant through the live app with the microphone path, not text-only clicks.
4. This plan folder holds a video with audio of that run.
5. Railway health, session, and transcript proof exist for the same session id.
6. Supabase shows the session, canonical turns, and related rows for that session.
7. LangSmith shows traces for that conversation, and the run had export enabled.
8. UI unit tests, backend tests for any backend edits, lint, and the UI production build pass.
9. A runbook tells an operator how to repeat the proof.
