# Step 1: Connect voice mode to realtime audio

## Goal

When the participant selected voice on audio check, the conversation screen must open a WebRTC session through the existing Study API realtime action, send microphone audio, play the remote avatar audio, and keep mute and stop working. Text mode must not call realtime. Tests fail first for the new helper, then pass.

## Files to inspect

- `/workspace/ui/src/components/conversation/conversation-shell.tsx`
- `/workspace/ui/src/app/session/conversation/conversation-entry.tsx`
- `/workspace/ui/src/lib/realtime/client.ts`
- `/workspace/ui/src/lib/realtime/microphone.ts`
- `/workspace/ui/src/lib/realtime/state.ts`
- `/workspace/ui/src/lib/api/study-backend-client.ts`
- `/workspace/ui/src/components/conversation/voice-controls.tsx`
- `/workspace/ui/src/components/session/audio-check.tsx`
- `/workspace/backend/app/api/realtime.py`
- `/workspace/backend/app/services/realtime.py`
- `/workspace/backend/tests/test_realtime.py`

## Files allowed to change

- `/workspace/ui/src/lib/realtime/voice-session.ts` (new)
- `/workspace/ui/src/lib/realtime/voice-session.test.ts` (new)
- `/workspace/ui/src/lib/realtime/client.ts` (only if the return type of `negotiateRealtimeSession` must stay aligned)
- `/workspace/ui/src/components/conversation/conversation-shell.tsx`
- `/workspace/ui/src/components/conversation/avatar-presence.tsx` (add a hidden audio element only if needed for playback)
- `/workspace/ui/src/lib/realtime/microphone.ts` (only if a stop or track helper is missing)

## Files forbidden to change

- `/workspace/backend/**` in this step
- `/workspace/ui/content/**`
- `/workspace/ui/src/lib/api/study-backend.ts` except if a type already exported is reused without edit
- `/workspace/docs/runbooks/**` in this step
- Any Playwright or proof scripts (those belong to step 2)

## Implementation details (must be this exact shape)

1. Create `/workspace/ui/src/lib/realtime/voice-session.ts` with:

   - `createVoicePeerConnection()` that returns an `RTCPeerConnection`.
   - `attachMicrophone(peer, stream)` that adds each audio track from the stream.
   - `createOfferSdp(peer)` that calls `createOffer` then `setLocalDescription` and returns the offer SDP string.
   - `applyAnswerSdp(peer, sdpAnswer)` that calls `setRemoteDescription` with type `answer`.
   - `playRemoteAudio(peer, audioElement)` that sets `srcObject` from the first remote audio track (or `ontrack`).
   - `setMicrophoneMuted(stream, muted)` that sets `track.enabled = !muted` on audio tracks.
   - `stopVoiceSession({ peer, stream, audioElement })` that stops tracks, closes the peer, and clears `srcObject`.

2. Add `/workspace/ui/src/lib/realtime/voice-session.test.ts` using vitest. Mock `RTCPeerConnection`. Cover:

   - offer SDP is returned after local description is set
   - answer SDP is applied as type `answer`
   - mute disables tracks, unmute enables them
   - stop closes the peer and stops tracks

3. In `ConversationShell`, when `snapshot.mode === "voice"` after start:

   - request microphone if not already held
   - create peer, attach mic, create offer
   - call `negotiateRealtimeSession(offer, sessionVersion, idempotencyKey)`
   - apply answer, attach remote audio to a hidden `<audio autoPlay>` element
   - do not call `sendParticipantMessageAction` for spoken turns while the peer is connected
   - keep `TextComposer` only when mode is `text`
   - on mute, call `setMicrophoneMuted`
   - on end or unmount, call `stopVoiceSession`

4. If `negotiateRealtimeSession` fails, show the existing microphone error copy and offer continue with text (existing handler).

5. Do not put OpenAI keys in the browser. Do not log SDP or cookies.

## Tests that must pass

From `/workspace/ui`:

```bash
npx vitest run src/lib/realtime/voice-session.test.ts
```

Expected: all tests pass.

```bash
npx vitest run src/lib/realtime
```

Expected: existing realtime state tests still pass.

```bash
npx eslint src/lib/realtime/voice-session.ts src/lib/realtime/voice-session.test.ts src/components/conversation/conversation-shell.tsx
```

Expected: exit 0.

## Tests that must fail before the helper exists

`npx vitest run src/lib/realtime/voice-session.test.ts` must fail with missing module if you write the test file first. Then implement until green.

## Pass / fail for this step

Pass:

- Voice mode no longer uses the text composer as the only send path.
- Unit tests for the helper pass.
- Text mode still uses `sendParticipantMessageAction`.

Fail:

- Conversation shell still posts typed messages as the voice path.
- Peer connection helper is untested.
- Backend files were edited.

## What the orchestrator should spawn next

Step 2, only after this step is committed.
