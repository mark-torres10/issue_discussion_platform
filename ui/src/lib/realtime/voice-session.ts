export interface VoiceSessionResources {
  peer: RTCPeerConnection | null;
  stream: MediaStream | null;
  audioElement: HTMLAudioElement | null;
}

/**
 * Create a browser peer connection for realtime voice.
 *
 * Returns
 * -------
 * RTCPeerConnection
 *     Fresh peer connection for offer/answer negotiation.
 */
export function createVoicePeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection();
}

/**
 * Attach microphone tracks from a media stream to the peer connection.
 *
 * Parameters
 * ----------
 * peer
 *     Active WebRTC peer connection.
 * stream
 *     Microphone media stream.
 */
export function attachMicrophone(
  peer: RTCPeerConnection,
  stream: MediaStream,
): void {
  for (const track of stream.getAudioTracks()) {
    peer.addTrack(track, stream);
  }
}

/**
 * Create an SDP offer and apply it as the local description.
 *
 * Parameters
 * ----------
 * peer
 *     Active WebRTC peer connection.
 *
 * Returns
 * -------
 * Promise<string>
 *     Local SDP offer string.
 */
export async function createOfferSdp(peer: RTCPeerConnection): Promise<string> {
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  if (!offer.sdp) {
    throw new Error("Peer connection did not produce an SDP offer.");
  }
  return offer.sdp;
}

/**
 * Apply a remote SDP answer from the Study API.
 *
 * Parameters
 * ----------
 * peer
 *     Active WebRTC peer connection.
 * sdpAnswer
 *     Remote SDP answer string.
 */
export async function applyAnswerSdp(
  peer: RTCPeerConnection,
  sdpAnswer: string,
): Promise<void> {
  await peer.setRemoteDescription({
    type: "answer",
    sdp: sdpAnswer,
  });
}

/**
 * Route remote avatar audio into a hidden HTML audio element.
 *
 * Parameters
 * ----------
 * peer
 *     Active WebRTC peer connection.
 * audioElement
 *     Playback element for remote audio.
 */
export function playRemoteAudio(
  peer: RTCPeerConnection,
  audioElement: HTMLAudioElement,
): void {
  peer.ontrack = (event) => {
    const [remoteStream] = event.streams;
    if (remoteStream) {
      audioElement.srcObject = remoteStream;
    }
  };
}

/**
 * Mute or unmute microphone tracks without stopping capture.
 *
 * Parameters
 * ----------
 * stream
 *     Microphone media stream.
 * muted
 *     When true, disable outgoing audio tracks.
 */
export function setMicrophoneMuted(stream: MediaStream, muted: boolean): void {
  for (const track of stream.getAudioTracks()) {
    track.enabled = !muted;
  }
}

/**
 * Tear down an active voice session and release media resources.
 *
 * Parameters
 * ----------
 * resources
 *     Peer connection, microphone stream, and audio element to clean up.
 */
export function stopVoiceSession({
  peer,
  stream,
  audioElement,
}: VoiceSessionResources): void {
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  if (peer) {
    peer.close();
  }
  if (audioElement) {
    audioElement.srcObject = null;
  }
}
