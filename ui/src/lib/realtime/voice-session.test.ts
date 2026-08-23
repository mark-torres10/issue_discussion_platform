import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAnswerSdp,
  attachMicrophone,
  createOfferSdp,
  createVoicePeerConnection,
  playRemoteAudio,
  setMicrophoneMuted,
  stopVoiceSession,
} from "@/lib/realtime/voice-session";

type MockPeer = RTCPeerConnection & {
  addTrack: ReturnType<typeof vi.fn>;
  createOffer: ReturnType<typeof vi.fn>;
  setLocalDescription: ReturnType<typeof vi.fn>;
  setRemoteDescription: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  ontrack: ((event: RTCTrackEvent) => void) | null;
};

function createMockPeer(): MockPeer {
  return {
    addTrack: vi.fn(),
    createOffer: vi.fn().mockResolvedValue({ type: "offer", sdp: "mock-offer-sdp" }),
    setLocalDescription: vi.fn().mockResolvedValue(undefined),
    setRemoteDescription: vi.fn().mockResolvedValue(undefined),
    close: vi.fn(),
    ontrack: null,
  } as unknown as MockPeer;
}

function createMockAudioTrack(enabled = true) {
  return {
    kind: "audio",
    enabled,
    stop: vi.fn(),
  } as unknown as MediaStreamTrack;
}

function createMockStream(tracks: MediaStreamTrack[] = [createMockAudioTrack()]) {
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((track) => track.kind === "audio"),
  } as unknown as MediaStream;
}

describe("createVoicePeerConnection", () => {
  const OriginalPeer = globalThis.RTCPeerConnection;

  beforeEach(() => {
    const mockConstructor = vi.fn().mockImplementation(() => createMockPeer());
    globalThis.RTCPeerConnection = Object.assign(mockConstructor, {
      generateCertificate: vi.fn().mockResolvedValue({} as RTCCertificate),
    }) as unknown as typeof RTCPeerConnection;
  });

  afterEach(() => {
    globalThis.RTCPeerConnection = OriginalPeer;
  });

  it("returns a new RTCPeerConnection", () => {
    const peer = createVoicePeerConnection();
    expect(globalThis.RTCPeerConnection).toHaveBeenCalledOnce();
    expect(peer).toBeDefined();
  });
});

describe("attachMicrophone", () => {
  it("adds each audio track from the stream", () => {
    const peer = createMockPeer();
    const trackA = createMockAudioTrack();
    const trackB = createMockAudioTrack();
    const stream = createMockStream([trackA, trackB]);

    attachMicrophone(peer, stream);

    expect(peer.addTrack).toHaveBeenCalledTimes(2);
    expect(peer.addTrack).toHaveBeenCalledWith(trackA, stream);
    expect(peer.addTrack).toHaveBeenCalledWith(trackB, stream);
  });
});

describe("createOfferSdp", () => {
  it("returns offer SDP after local description is set", async () => {
    const peer = createMockPeer();
    peer.setLocalDescription.mockImplementation(async (description) => {
      Object.defineProperty(peer, "localDescription", {
        value: description,
        configurable: true,
      });
    });

    const sdp = await createOfferSdp(peer);

    expect(peer.createOffer).toHaveBeenCalledOnce();
    expect(peer.setLocalDescription).toHaveBeenCalledWith({
      type: "offer",
      sdp: "mock-offer-sdp",
    });
    expect(sdp).toBe("mock-offer-sdp");
  });
});

describe("applyAnswerSdp", () => {
  it("applies the answer SDP as type answer", async () => {
    const peer = createMockPeer();

    await applyAnswerSdp(peer, "mock-answer-sdp");

    expect(peer.setRemoteDescription).toHaveBeenCalledWith({
      type: "answer",
      sdp: "mock-answer-sdp",
    });
  });
});

describe("setMicrophoneMuted", () => {
  it("disables audio tracks when muted and re-enables when unmuted", () => {
    const track = createMockAudioTrack(true);
    const stream = createMockStream([track]);

    setMicrophoneMuted(stream, true);
    expect(track.enabled).toBe(false);

    setMicrophoneMuted(stream, false);
    expect(track.enabled).toBe(true);
  });
});

describe("playRemoteAudio", () => {
  it("sets srcObject when a remote track arrives", () => {
    const peer = createMockPeer();
    const remoteStream = { id: "remote" } as MediaStream;
    const audioElement = { srcObject: null } as HTMLAudioElement;

    playRemoteAudio(peer, audioElement);

    expect(peer.ontrack).toBeTypeOf("function");
    peer.ontrack?.({
      streams: [remoteStream],
    } as unknown as RTCTrackEvent);

    expect(audioElement.srcObject).toBe(remoteStream);
  });
});

describe("stopVoiceSession", () => {
  it("stops tracks, closes the peer, and clears audio srcObject", () => {
    const peer = createMockPeer();
    const track = createMockAudioTrack();
    const stream = createMockStream([track]);
    const audioElement = {
      srcObject: stream,
    } as HTMLAudioElement;

    stopVoiceSession({ peer, stream, audioElement });

    expect(track.stop).toHaveBeenCalledOnce();
    expect(peer.close).toHaveBeenCalledOnce();
    expect(audioElement.srcObject).toBeNull();
  });
});
