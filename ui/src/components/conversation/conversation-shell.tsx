"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AvatarPresence } from "@/components/conversation/avatar-presence";
import { SessionHeader } from "@/components/conversation/session-header";
import { TextComposer } from "@/components/conversation/text-composer";
import { Transcript } from "@/components/conversation/transcript";
import { VoiceControls } from "@/components/conversation/voice-controls";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  parseAudioCheckPreferences,
  audioCheckStorageKey,
} from "@/lib/session/audio-check-storage";
import {
  appendParticipantMessage,
  beginAiStreamingReply,
  conversationStorageKey,
  createConversationSnapshot,
  finalizeAiStreamingReply,
  parseConversationSnapshot,
  resolveVoiceStateAfterControls,
  serializeConversationSnapshot,
  updateAiStreamingReply,
} from "@/lib/realtime/state";
import {
  completeParticipantSessionAction,
  sendParticipantMessageAction,
  startParticipantSessionAction,
} from "@/lib/api/study-backend-client";
import { PARTICIPANT_ROUTES } from "@/lib/api/study-backend";
import {
  requestMicrophoneAccess,
} from "@/lib/realtime/microphone";
import { negotiateRealtimeSession } from "@/lib/realtime/client";
import {
  applyAnswerSdp,
  attachMicrophone,
  createOfferSdp,
  createVoicePeerConnection,
  playRemoteAudio,
  setMicrophoneMuted,
  stopVoiceSession,
} from "@/lib/realtime/voice-session";
import { amplitudeToLevelPercent } from "@/lib/realtime/state";
import { useUiCopy } from "@/lib/content/content-provider";
import type {
  ConversationMode,
  ConversationSnapshot,
  MicPermissionStatus,
  StudySession,
  VoiceUiState,
} from "@/lib/types/session";

const STREAM_CHUNK_CHARS = 4;
const STREAM_TICK_MS = 28;
const LEVEL_POLL_MS = 120;
const TIMER_TICK_MS = 1000;

interface ConversationShellProps {
  session: StudySession;
}

/**
 * Interactive discussion surface wired to the Study API.
 */
export function ConversationShell({ session }: ConversationShellProps) {
  const copy = useUiCopy();
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<ConversationSnapshot | null>(null);
  const [sessionVersion, setSessionVersion] = useState(session.version ?? 1);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [nearEndNoticed, setNearEndNoticed] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const snapshotRef = useRef<ConversationSnapshot | null>(null);
  const voiceSessionStartingRef = useRef(false);
  const startVoiceSessionRef = useRef<
    ((activeSnapshot?: ConversationSnapshot) => Promise<void>) | null
  >(null);
  const replyTimerRef = useRef<number | null>(null);
  const streamTimerRef = useRef<number | null>(null);
  const levelTimerRef = useRef<number | null>(null);
  const completeSessionRef = useRef<
    ((reason: "user_ended" | "time_expired") => Promise<void>) | null
  >(null);
  const sessionStartedRef = useRef(false);

  const persistSnapshot = useCallback((next: ConversationSnapshot) => {
    sessionStorage.setItem(
      conversationStorageKey(session.sessionId),
      serializeConversationSnapshot(next),
    );
    snapshotRef.current = next;
    setSnapshot(next);
  }, [session.sessionId]);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    const storedConversation = sessionStorage.getItem(
      conversationStorageKey(session.sessionId),
    );
    if (storedConversation) {
      const parsed = parseConversationSnapshot(storedConversation);
      if (parsed) {
        // Hydrate from sessionStorage after mount (refresh recovery).
        // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional client hydration
        setSnapshot(parsed);
        if (parsed.startedAt) {
          const startedMs = Date.parse(parsed.startedAt);
          setElapsedSeconds(
            Number.isNaN(startedMs)
              ? 0
              : Math.floor((Date.now() - startedMs) / 1000),
          );
        }
        if (parsed.mode === "voice" && !parsed.endedAt) {
          window.setTimeout(() => {
            void startVoiceSessionRef.current?.(parsed);
          }, 0);
        }
        return;
      }
    }

    const audioRaw = sessionStorage.getItem(
      audioCheckStorageKey(session.sessionId),
    );
    const preferences = audioRaw
      ? parseAudioCheckPreferences(audioRaw)
      : null;
    const mode: ConversationMode =
      preferences?.mode ?? session.preferredMode ?? "text";

    if (sessionStartedRef.current) {
      return;
    }
    sessionStartedRef.current = true;

    void (async () => {
      try {
        const started = await startParticipantSessionAction(
          mode,
          session.version ?? 1,
          `start-${session.sessionId}`,
        );
        setSessionVersion(started.session.version);
        const openingText =
          (session.aiSpeaksFirst ?? true) && started.opening_turn
            ? started.opening_turn.display_text
            : "";
        const initial = createConversationSnapshot(
          session.sessionId,
          openingText,
          mode,
        );
        persistSnapshot(initial);
        if (mode === "voice") {
          window.setTimeout(() => {
            void startVoiceSessionRef.current?.(initial);
          }, 0);
        }
      } catch {
        setErrorMessage(copy.conversation.loading);
      }
    })();
  }, [
    copy.conversation.loading,
    persistSnapshot,
    session.aiSpeaksFirst,
    session.preferredMode,
    session.sessionId,
    session.version,
  ]);

  useEffect(() => {
    if (!snapshot?.startedAt || snapshot.endedAt) {
      return;
    }

    const startedAt = snapshot.startedAt;
    const timerId = window.setInterval(() => {
      const startedMs = Date.parse(startedAt);
      if (Number.isNaN(startedMs)) {
        return;
      }
      const nextElapsed = Math.floor((Date.now() - startedMs) / 1000);
      setElapsedSeconds(nextElapsed);

      const totalSeconds = session.rules.durationMinutes * 60;
      const remaining = totalSeconds - nextElapsed;
      if (remaining <= session.rules.warningBeforeEndSeconds && remaining > 0) {
        setNearEndNoticed(true);
      }
      if (remaining <= 0) {
        void completeSessionRef.current?.("time_expired");
      }
    }, TIMER_TICK_MS);

    return () => window.clearInterval(timerId);
  }, [
    snapshot?.startedAt,
    snapshot?.endedAt,
    session.rules.durationMinutes,
    session.rules.warningBeforeEndSeconds,
  ]);

  const releaseVoiceSession = useCallback(() => {
    stopVoiceSession({
      peer: peerRef.current,
      stream: streamRef.current,
      audioElement: remoteAudioRef.current,
    });
    peerRef.current = null;
    streamRef.current = null;
    if (levelTimerRef.current !== null) {
      window.clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      if (replyTimerRef.current !== null) {
        window.clearTimeout(replyTimerRef.current);
      }
      if (streamTimerRef.current !== null) {
        window.clearInterval(streamTimerRef.current);
      }
      releaseVoiceSession();
    };
  }, [releaseVoiceSession]);

  function clearReplyTimers() {
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
  }

  const startMicLevelMeter = useCallback((stream: MediaStream) => {
    if (levelTimerRef.current !== null) {
      window.clearInterval(levelTimerRef.current);
    }
    const context = new window.AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    levelTimerRef.current = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sumSquares = 0;
      for (const value of data) {
        const normalized = (value - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / data.length);
      setMicLevel(amplitudeToLevelPercent(Math.min(1, rms * 4)));
    }, LEVEL_POLL_MS);
  }, []);

  const ensureMicrophone = useCallback(
    async (
      activeSnapshot?: ConversationSnapshot,
      nextPermissionHint?: MicPermissionStatus,
    ): Promise<boolean> => {
      const current = activeSnapshot ?? snapshotRef.current;
      if (!current) {
        return false;
      }
      if (streamRef.current) {
        return true;
      }

      const result = await requestMicrophoneAccess(navigator.mediaDevices);
      const nextPermission = nextPermissionHint ?? result.status;
      persistSnapshot({
        ...current,
        micPermission: nextPermission,
        voiceState: resolveVoiceStateAfterControls(
          current.mode,
          isMuted,
          nextPermission,
        ),
      });

      if (result.status !== "granted" || !result.stream) {
        setErrorMessage(result.errorMessage);
        return false;
      }

      streamRef.current = result.stream;
      startMicLevelMeter(result.stream);
      setErrorMessage(null);
      return true;
    },
    [isMuted, persistSnapshot, startMicLevelMeter],
  );

  const startVoiceSession = useCallback(
    async (activeSnapshot?: ConversationSnapshot) => {
      const current = activeSnapshot ?? snapshotRef.current;
      if (!current || current.mode !== "voice" || current.endedAt) {
        return;
      }
      if (peerRef.current || voiceSessionStartingRef.current) {
        return;
      }

      voiceSessionStartingRef.current = true;
      try {
        const granted = await ensureMicrophone(current);
        if (!granted || !streamRef.current) {
          return;
        }

        const peer = createVoicePeerConnection();
        peerRef.current = peer;
        attachMicrophone(peer, streamRef.current);
        const offer = await createOfferSdp(peer);
        const sdpAnswer = await negotiateRealtimeSession(
          offer,
          sessionVersion,
          `realtime-${session.sessionId}`,
        );
        await applyAnswerSdp(peer, sdpAnswer);
        if (remoteAudioRef.current) {
          playRemoteAudio(peer, remoteAudioRef.current);
        }
        setErrorMessage(null);
      } catch {
        stopVoiceSession({
          peer: peerRef.current,
          stream: null,
          audioElement: remoteAudioRef.current,
        });
        peerRef.current = null;
        setErrorMessage(copy.conversation.microphoneIssueTitle);
      } finally {
        voiceSessionStartingRef.current = false;
      }
    },
    [
      copy.conversation.microphoneIssueTitle,
      ensureMicrophone,
      session.sessionId,
      sessionVersion,
    ],
  );

  useEffect(() => {
    startVoiceSessionRef.current = startVoiceSession;
  }, [startVoiceSession]);

  function streamAiReply(current: ConversationSnapshot, replyText: string) {
    const messageId = `msg-ai-${Date.now()}`;
    let withPartial = beginAiStreamingReply(current, messageId);
    persistSnapshot(withPartial);

    let cursor = 0;
    streamTimerRef.current = window.setInterval(() => {
      cursor = Math.min(replyText.length, cursor + STREAM_CHUNK_CHARS);
      const nextText = replyText.slice(0, cursor);
      withPartial = updateAiStreamingReply(withPartial, messageId, nextText);
      persistSnapshot(withPartial);

      if (cursor >= replyText.length) {
        clearReplyTimers();
        const nextVoiceState = resolveVoiceStateAfterControls(
          withPartial.mode,
          isMuted,
          withPartial.micPermission,
        );
        const finalized = finalizeAiStreamingReply(
          withPartial,
          messageId,
          replyText,
          nextVoiceState,
        );
        persistSnapshot(finalized);
      }
    }, STREAM_TICK_MS);
  }

  function handleParticipantTurn(text: string) {
    if (!snapshot || snapshot.endedAt) {
      return;
    }
    if (
      snapshot.voiceState === "thinking" ||
      snapshot.voiceState === "speaking"
    ) {
      return;
    }

    clearReplyTimers();
    const messageId = crypto.randomUUID();
    const withParticipant = appendParticipantMessage(snapshot, text, messageId);
    persistSnapshot({
      ...withParticipant,
      voiceState: "thinking",
    });

    void (async () => {
      try {
        const response = await sendParticipantMessageAction(
          text,
          messageId,
          sessionVersion,
          `msg-${messageId}`,
        );
        setSessionVersion(response.version);
        const replyText = response.ai_turn?.display_text ?? "";
        if (replyText) {
          streamAiReply(withParticipant, replyText);
        } else {
          persistSnapshot({
            ...withParticipant,
            voiceState: resolveVoiceStateAfterControls(
              withParticipant.mode,
              isMuted,
              withParticipant.micPermission,
            ),
          });
        }
      } catch {
        setErrorMessage(copy.conversation.microphoneIssueTitle);
        persistSnapshot({
          ...withParticipant,
          voiceState: resolveVoiceStateAfterControls(
            withParticipant.mode,
            isMuted,
            withParticipant.micPermission,
          ),
        });
      }
    })();
  }

  function handlePrimaryMicPress() {
    if (!snapshot) {
      return;
    }
    if (snapshot.mode !== "voice") {
      return;
    }
    if (isMuted) {
      setIsMuted(false);
      persistSnapshot({
        ...snapshot,
        voiceState: "listening",
      });
      return;
    }
    void ensureMicrophone();
  }

  function handleToggleMute() {
    if (!snapshot) {
      return;
    }
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (streamRef.current) {
      setMicrophoneMuted(streamRef.current, nextMuted);
    }
    persistSnapshot({
      ...snapshot,
      voiceState: resolveVoiceStateAfterControls(
        snapshot.mode,
        nextMuted,
        snapshot.micPermission,
      ),
    });
  }

  function handleStopAiAudio() {
    if (!snapshot || snapshot.voiceState !== "speaking") {
      return;
    }
    clearReplyTimers();
    const messages = snapshot.messages.map((message) =>
      message.isPartial ? { ...message, isPartial: false } : message,
    );
    persistSnapshot({
      ...snapshot,
      voiceState: resolveVoiceStateAfterControls(
        snapshot.mode,
        isMuted,
        snapshot.micPermission,
      ),
      messages,
    });
  }

  async function handleSwitchMode(mode: ConversationMode) {
    if (!snapshot) {
      return;
    }
    if (mode === "voice") {
      const granted = await ensureMicrophone(snapshot);
      if (!granted) {
        return;
      }
    } else {
      releaseVoiceSession();
    }

    const nextPermission = snapshot.micPermission;
    const nextSnapshot = {
      ...snapshot,
      mode,
      voiceState: resolveVoiceStateAfterControls(mode, isMuted, nextPermission),
    };
    persistSnapshot(nextSnapshot);

    if (mode === "voice") {
      void startVoiceSession(nextSnapshot);
    }
  }

  function handleReportConnectionProblem() {
    if (!snapshot) {
      return;
    }
    persistSnapshot({
      ...snapshot,
      voiceState: "reconnecting" satisfies VoiceUiState,
    });
    window.setTimeout(() => {
      setSnapshot((current) => {
        if (!current) {
          return current;
        }
        const restored: ConversationSnapshot = {
          ...current,
          voiceState: resolveVoiceStateAfterControls(
            current.mode,
            isMuted,
            current.micPermission,
          ),
        };
        sessionStorage.setItem(
          conversationStorageKey(session.sessionId),
          serializeConversationSnapshot(restored),
        );
        return restored;
      });
    }, 1600);
  }

  const completeSession = useCallback(
    async (reason: "user_ended" | "time_expired") => {
      if (!snapshot) {
        return;
      }
      clearReplyTimers();
      releaseVoiceSession();

      const saving: ConversationSnapshot = {
        ...snapshot,
        endedAt: new Date().toISOString(),
        saveStatus: "saving",
        voiceState: "idle",
      };
      persistSnapshot(saving);

      const apiReason =
        reason === "time_expired" ? "time_expired" : "participant_ended";
      const idempotencyKey = `complete-${session.sessionId}`;

      try {
        const result = await completeParticipantSessionAction(
          apiReason,
          sessionVersion,
          idempotencyKey,
        );
        setSessionVersion(result.session.version);
        persistSnapshot({
          ...saving,
          saveStatus: "saved",
        });
        router.push(`${PARTICIPANT_ROUTES.complete}?reason=${reason}`);
      } catch {
        persistSnapshot({
          ...saving,
          saveStatus: "retrying",
        });
        router.push(`${PARTICIPANT_ROUTES.complete}?reason=${reason}`);
      }
    },
    [persistSnapshot, releaseVoiceSession, router, session.sessionId, sessionVersion, snapshot],
  );

  useEffect(() => {
    completeSessionRef.current = completeSession;
  }, [completeSession]);

  if (!snapshot) {
    return (
      <div className="px-5 py-8 text-sm text-muted-foreground">
        {copy.conversation.loading}
      </div>
    );
  }

  const captionsVisible = snapshot.captionsEnabled || snapshot.mode === "text";

  return (
    <div className="flex h-[min(760px,calc(100dvh-3rem))] flex-col">
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        data-testid="remote-avatar-audio"
        className="sr-only"
      />
      <SessionHeader
        issueTitle={session.issue.title}
        elapsedSeconds={elapsedSeconds}
        durationMinutes={session.rules.durationMinutes}
        warningBeforeEndSeconds={session.rules.warningBeforeEndSeconds}
        voiceState={snapshot.voiceState}
        onEndConversation={() => setEndDialogOpen(true)}
      />

      <div className="border-b border-black/5 px-4 py-3">
        <AvatarPresence
          persona={session.aiPersona}
          voiceState={snapshot.voiceState}
          size={snapshot.messages.length > 2 ? "compact" : "large"}
          showState
        />
      </div>

      {nearEndNoticed ? (
        <Alert className="mx-4 mt-3">
          <AlertTitle>{copy.conversation.almostCompleteTitle}</AlertTitle>
          <AlertDescription>
            {copy.conversation.almostCompleteBody}
          </AlertDescription>
        </Alert>
      ) : null}

      {errorMessage ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertTitle>{copy.conversation.microphoneIssueTitle}</AlertTitle>
          <AlertDescription>
            {errorMessage}{" "}
            <button
              type="button"
              className="underline"
              onClick={() => void handleSwitchMode("text")}
            >
              {copy.conversation.continueWithText}
            </button>
          </AlertDescription>
        </Alert>
      ) : null}

      {captionsVisible ? (
        <Transcript
          messages={snapshot.messages}
          aiDisplayName={session.aiPersona.displayName}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center px-4 text-sm text-muted-foreground">
          {copy.conversation.captionsHidden}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {snapshot.mode === "text" ? (
          <div className="px-4 pt-2">
            <TextComposer
              disabled={
                snapshot.voiceState === "thinking" ||
                snapshot.voiceState === "speaking" ||
                Boolean(snapshot.endedAt)
              }
              onSend={handleParticipantTurn}
            />
          </div>
        ) : null}
        <VoiceControls
          mode={snapshot.mode}
          voiceState={snapshot.voiceState}
          isMuted={isMuted}
          captionsEnabled={snapshot.captionsEnabled}
          micLevel={micLevel}
          canUseVoice={snapshot.micPermission !== "unavailable"}
          onToggleMute={handleToggleMute}
          onStopAiAudio={handleStopAiAudio}
          onSwitchMode={(mode) => void handleSwitchMode(mode)}
          onToggleCaptions={() =>
            persistSnapshot({
              ...snapshot,
              captionsEnabled: !snapshot.captionsEnabled,
            })
          }
          onReportConnectionProblem={handleReportConnectionProblem}
          onPrimaryMicPress={handlePrimaryMicPress}
        />
      </div>

      <Dialog open={endDialogOpen} onOpenChange={setEndDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copy.conversation.endDialogTitle}</DialogTitle>
            <DialogDescription>
              {copy.conversation.endDialogDescription}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEndDialogOpen(false)}
            >
              {copy.conversation.keepTalking}
            </Button>
            <Button
              type="button"
              onClick={() => void completeSession("user_ended")}
              data-testid="confirm-end"
            >
              {copy.conversation.endConversationConfirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
