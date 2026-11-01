import type {
  CallEndEvent,
  CallEndReason,
  CallIceServer,
  CallIncomingEvent,
  CallSignal,
  CallStartResult,
  UserDTO,
} from '@timba/shared';
import { EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { toast, useStore } from '../store';
import { t } from '../strings';
import { useGroupCall } from './groupCall';
import { getSocket } from './socket';
import { type AudioOutput, listOutputs, nextOutput, phonePair } from './speaker';

/**
 * One-to-one audio/video calls over WebRTC: the media goes straight between the two browsers
 * (or through a TURN relay), the server only forwards SDP and ICE candidates via Socket.IO.
 * Renegotiation (turning the camera on during an audio call) follows the "perfect negotiation"
 * pattern: the callee is the polite side.
 */

export type CallStatus = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active';

interface CallState {
  status: CallStatus;
  callId: string | null;
  peer: UserDTO | null;
  /** a video call: the callee's camera starts on */
  video: boolean;
  micOn: boolean;
  camOn: boolean;
  peerMicOn: boolean;
  peerCamOn: boolean;
  /** more than one camera: offer the switch button */
  canFlip: boolean;
  /** the front camera is shown mirrored, like in a mirror */
  facing: 'user' | 'environment';
  /** sending the screen instead of the camera */
  screenOn: boolean;
  peerScreenOn: boolean;
  /** audio outputs the browser lets us choose and the chosen one (see speaker.ts) */
  outputs: AudioOutput[];
  sinkId: string;
  startedAt: number | null;
  local: MediaStream | null;
  remote: MediaStream | null;
}

const idle: CallState = {
  status: 'idle',
  callId: null,
  peer: null,
  video: false,
  micOn: true,
  camOn: false,
  peerMicOn: true,
  peerCamOn: false,
  canFlip: false,
  facing: 'user',
  screenOn: false,
  peerScreenOn: false,
  outputs: [],
  sinkId: '',
  startedAt: null,
  local: null,
  remote: null,
};

export const useCall = create<CallState>(() => idle);
const set = useCall.setState;
const get = useCall.getState;

export const callsSupported = () =>
  typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

// ---------- per-call internals ----------
let pc: RTCPeerConnection | null = null;
let iceServers: CallIceServer[] = [];
let polite = false;
let makingOffer = false;
let ignoreOffer = false;
let tracksAdded = false;
let videoSender: RTCRtpSender | null = null;
let pendingIce: RTCIceCandidateInit[] = [];
let failTimer: ReturnType<typeof setTimeout> | null = null;
let iceRestarts = 0;
let signalQueue: Promise<void> = Promise.resolve();

/** Direct ICE can take a while on mobile networks; retry twice before giving up. */
const FIRST_CONNECT_MS = 18_000;
const ICE_RETRY_MS = 12_000;
const MAX_ICE_RESTARTS = 2;

function emit(event: string, data: unknown) {
  getSocket()?.emit(event, data);
}

function signal(s: CallSignal) {
  const callId = get().callId;
  if (callId) emit('call:signal', { callId, signal: s });
}

function sendMediaState() {
  const { micOn, camOn, screenOn } = get();
  signal({ type: 'media', audio: micOn, video: camOn || screenOn, screen: screenOn });
}

export async function getMedia(video: boolean): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { facingMode: get().facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
  } catch {
    if (video) {
      // no camera (or refused): still talk with the microphone only
      try {
        const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
        toast(t.voice.noCamera, 'error');
        return audio;
      } catch {
        /* fall through */
      }
    }
    toast(t.call.noMic, 'error');
    return null;
  }
}

async function detectCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    set({ canFlip: devices.filter((d) => d.kind === 'videoinput').length > 1 });
  } catch {
    /* labels hidden: keep the button off */
  }
}

function createPeer() {
  const conn = new RTCPeerConnection({
    iceServers: iceServers as RTCIceServer[],
    // Start gathering a few candidates before the offer is made. This noticeably shortens
    // connection setup on phones, while TURN remains only a fallback when direct ICE fails.
    iceCandidatePoolSize: 4,
    bundlePolicy: 'max-bundle',
  });
  pc = conn;
  const remote = new MediaStream();
  set({ remote });

  conn.ontrack = (e) => {
    remote.addTrack(e.track);
    // a new object so React re-attaches the stream to the elements
    set({ remote: new MediaStream(remote.getTracks()) });
    e.track.onended = () => {
      remote.removeTrack(e.track);
      set({ remote: new MediaStream(remote.getTracks()) });
    };
  };
  conn.onicecandidate = (e) => {
    if (!e.candidate) return;
    const c = e.candidate.toJSON();
    signal({ type: 'ice', candidate: { candidate: c.candidate ?? '', sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex } });
  };
  conn.onnegotiationneeded = async () => {
    try {
      makingOffer = true;
      await conn.setLocalDescription();
      if (conn.localDescription) signal({ type: conn.localDescription.type as 'offer' | 'answer', sdp: conn.localDescription.sdp });
    } catch {
      /* the next negotiationneeded retries */
    } finally {
      makingOffer = false;
    }
  };
  const connectionChanged = () => {
    const state = conn.connectionState;
    const ice = conn.iceConnectionState;
    if (state === 'connected' || ice === 'connected' || ice === 'completed') {
      if (failTimer) clearTimeout(failTimer);
      failTimer = null;
      iceRestarts = 0;
      if (get().status !== 'active') set({ status: 'active', startedAt: Date.now() });
      sendMediaState();
    } else if (state === 'failed' || ice === 'failed') {
      scheduleIceRecovery(conn, 0);
    } else if (state === 'disconnected' || ice === 'disconnected') {
      // A Wi-Fi/mobile handover often looks disconnected for a moment. Let ICE recover by itself,
      // then gather fresh candidates instead of ending a perfectly recoverable call.
      scheduleIceRecovery(conn, 4_000);
    }
  };
  conn.onconnectionstatechange = connectionChanged;
  conn.oniceconnectionstatechange = connectionChanged;
  scheduleIceRecovery(conn, FIRST_CONNECT_MS);
  return conn;
}

function scheduleIceRecovery(conn: RTCPeerConnection, delay: number) {
  if (pc !== conn || get().status === 'idle') return;
  if (failTimer) clearTimeout(failTimer);
  failTimer = setTimeout(() => {
    failTimer = null;
    if (pc !== conn || get().status === 'idle' || conn.connectionState === 'connected') return;
    if (iceRestarts >= MAX_ICE_RESTARTS) return hangup('failed');
    iceRestarts += 1;
    try {
      // restartIce fires negotiationneeded. The existing perfect-negotiation handler sends the
      // new offer and also resolves the case where both phones change network at the same time.
      conn.restartIce();
      scheduleIceRecovery(conn, ICE_RETRY_MS);
    } catch {
      hangup('failed');
    }
  }, delay);
}

window.addEventListener('online', () => {
  if (pc && get().status !== 'idle') scheduleIceRecovery(pc, 0);
});

/**
 * Attach tracks to transceivers from the remote offer when possible. A video transceiver is
 * created even if the caller's camera is unavailable, so the callee can still send video and a
 * camera can be enabled later without relying on a fragile second negotiation on mobile Safari.
 */
function addLocalTracks() {
  const { local } = get();
  if (!pc || !local || tracksAdded) return;
  tracksAdded = true;
  for (const kind of ['audio', 'video'] as const) {
    const track = local.getTracks().find((t) => t.kind === kind) ?? null;
    const existing = pc.getTransceivers().find((tr) => tr.receiver.track.kind === kind && !tr.sender.track);
    if (existing) {
      existing.direction = 'sendrecv';
      void existing.sender.replaceTrack(track).catch(() => {});
      if (track) existing.sender.setStreams?.(local);
      if (kind === 'video') videoSender = existing.sender;
    } else if (track) {
      const sender = pc.addTrack(track, local);
      if (kind === 'video') videoSender = sender;
    } else if (kind === 'video') {
      // `sendrecv` with a null sender is valid SDP and reserves the video m-line for either side.
      videoSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
    }
  }
}

async function onSignal(conn: RTCPeerConnection, s: CallSignal) {
  if (pc !== conn) return;
  if (s.type === 'media') {
    set({ peerMicOn: s.audio, peerCamOn: s.video, peerScreenOn: !!s.screen });
    return;
  }
  if (s.type === 'ice') {
    if (!conn.remoteDescription) {
      pendingIce.push(s.candidate);
      return;
    }
    try {
      await conn.addIceCandidate(s.candidate);
    } catch {
      /* a candidate of an ignored offer */
    }
    return;
  }
  const collision = s.type === 'offer' && (makingOffer || conn.signalingState !== 'stable');
  ignoreOffer = !polite && collision;
  if (ignoreOffer) return;
  await conn.setRemoteDescription({ type: s.type, sdp: s.sdp });
  if (s.type === 'offer') {
    // The callee attaches its tracks to the transceivers the first offer created. This also
    // answers ICE-restart offers after either side changes between Wi-Fi and mobile data.
    addLocalTracks();
    await conn.setLocalDescription();
    if (conn.localDescription) signal({ type: 'answer', sdp: conn.localDescription.sdp });
  }
  for (const c of pendingIce.splice(0)) await conn.addIceCandidate(c).catch(() => {});
}

function queueSignal(s: CallSignal) {
  const conn = pc;
  if (!conn) return;
  // Socket.IO preserves event order, but setRemoteDescription is asynchronous. Serialize SDP and
  // ICE too, otherwise fast phones can try addIceCandidate while an offer is still being applied.
  signalQueue = signalQueue
    .catch(() => {})
    .then(() => (pc === conn ? onSignal(conn, s) : undefined));
}

// ---------- ring tones (generated, no audio files) ----------
let audioCtx: AudioContext | null = null;
let toneTimer: ReturnType<typeof setInterval> | null = null;

function beep(freqs: number[], ms: number) {
  try {
    audioCtx ??= new AudioContext();
    void audioCtx.resume();
    const gain = audioCtx.createGain();
    gain.gain.value = 0.08;
    gain.connect(audioCtx.destination);
    const end = audioCtx.currentTime + ms / 1000;
    for (const f of freqs) {
      const osc = audioCtx.createOscillator();
      osc.frequency.value = f;
      osc.connect(gain);
      osc.start();
      osc.stop(end);
    }
  } catch {
    /* no audio before a user gesture */
  }
}

function playTone(kind: 'ringback' | 'ring') {
  stopTone();
  const play = () => {
    if (kind === 'ringback') beep([425], 1000);
    else {
      beep([480, 620], 400);
      setTimeout(() => beep([480, 620], 400), 600);
      navigator.vibrate?.([400, 200, 400]);
    }
  };
  play();
  toneTimer = setInterval(play, kind === 'ringback' ? 4000 : 3000);
}

function stopTone() {
  if (toneTimer) clearInterval(toneTimer);
  toneTimer = null;
  navigator.vibrate?.(0);
}

// ---------- actions ----------
export const screenShareSupported = () => !!navigator.mediaDevices?.getDisplayMedia;

/** Ask the browser for a screen, window or tab; null when refused. */
export async function getScreen(): Promise<MediaStreamTrack | null> {
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false });
    return s.getVideoTracks()[0] ?? null;
  } catch {
    return null;
  }
}

/** The screen goes out in place of the camera; stopping it (here or in the browser bar) leaves the video off. */
export async function toggleScreen() {
  const { local, screenOn, camOn } = get();
  if (!local) return;
  if (screenOn) return stopVideo(local);
  const track = await getScreen();
  if (!track) return;
  if (get().status === 'idle') return track.stop();
  track.onended = () => {
    if (get().screenOn && get().local?.getVideoTracks().includes(track)) void stopVideo(get().local!);
  };
  await putVideoTrack(local, track);
  set({ screenOn: true, camOn: false });
  sendMediaState();
  if (camOn) toast(t.call.cameraReplaced);
}

async function stopVideo(local: MediaStream) {
  for (const tr of local.getVideoTracks()) {
    tr.stop();
    local.removeTrack(tr);
  }
  await videoSender?.replaceTrack(null);
  set({ camOn: false, screenOn: false, local: new MediaStream(local.getTracks()) });
  sendMediaState();
}

async function putVideoTrack(local: MediaStream, track: MediaStreamTrack) {
  for (const old of local.getVideoTracks()) {
    old.onended = null;
    old.stop();
    local.removeTrack(old);
  }
  local.addTrack(track);
  if (videoSender) await videoSender.replaceTrack(track);
  else if (pc && tracksAdded) videoSender = pc.addTrack(track, local); // renegotiates
  set({ local: new MediaStream(local.getTracks()) });
}

export async function startCall(peer: UserDTO, video: boolean) {
  if (get().status !== 'idle') return;
  if (useGroupCall.getState().status !== 'idle') return toast(t.errors.finishCallFirst, 'error');
  if (!callsSupported()) {
    toast(window.isSecureContext ? t.call.unsupported : t.voice.needHttps, 'error');
    return;
  }
  const socket = getSocket();
  if (!socket?.connected) return toast(t.call.noConnection, 'error');
  // the "outgoing" screen shows at once; the permission prompt appears over it
  set({ ...idle, status: 'outgoing', peer, video, camOn: video });
  const local = await getMedia(video);
  if (!local || get().status !== 'outgoing') {
    local?.getTracks().forEach((tr) => tr.stop());
    return reset();
  }
  set({ local, camOn: local.getVideoTracks().length > 0 });
  void detectCameras();
  void detectOutputs();
  socket.emit('call:start', { userId: peer.id, video }, (r: CallStartResult) => {
    if (!r.ok) {
      toast(r.error, 'error');
      return reset();
    }
    if (get().status !== 'outgoing') {
      // cancelled while the server was answering
      emit('call:hangup', { callId: r.callId });
      return;
    }
    iceServers = r.iceServers;
    polite = false;
    set({ callId: r.callId });
    playTone('ringback');
  });
}

export async function acceptCall() {
  const { status, video, callId } = get();
  if (status !== 'incoming' || !callId) return;
  stopTone();
  set({ status: 'connecting' });
  const local = await getMedia(video);
  if (get().callId !== callId) {
    local?.getTracks().forEach((tr) => tr.stop());
    return;
  }
  if (!local) return declineCall();
  set({ local, camOn: local.getVideoTracks().length > 0 });
  void detectCameras();
  void detectOutputs();
  polite = true;
  createPeer();
  emit('call:accept', { callId });
}

export function declineCall() {
  const { callId } = get();
  if (callId) emit('call:decline', { callId });
  reset();
}

export function hangup(reason: CallEndReason = 'ended') {
  const { callId } = get();
  if (callId) emit('call:hangup', { callId });
  if (reason === 'failed') toast(t.call.reasons.failed, 'error');
  reset();
}

/** Called once the microphone is allowed: only then does the browser name the outputs. */
async function detectOutputs() {
  const outputs = await listOutputs();
  if (get().status === 'idle') return;
  // a phone call starts on the earpiece when the browser can tell it apart, like a normal call
  const pair = phonePair(outputs);
  const sinkId = get().sinkId || (pair ? (get().video ? pair.speaker.id : pair.earpiece.id) : '');
  set({ outputs: outputs.length > 1 ? outputs : [], sinkId });
}

export function switchOutput() {
  const { outputs, sinkId } = get();
  const next = nextOutput(outputs, sinkId);
  if (!next) return;
  set({ sinkId: next.id });
  if (!phonePair(outputs)) toast(next.label);
}

export function toggleMic() {
  const { local, micOn } = get();
  local?.getAudioTracks().forEach((tr) => (tr.enabled = !micOn));
  set({ micOn: !micOn });
  sendMediaState();
}

/** The camera is really released when off (the light goes out), and started again when on. */
export async function toggleCamera() {
  const { local, camOn } = get();
  if (!local) return;
  if (camOn) return stopVideo(local);
  await setCameraTrack(local);
}

export async function flipCamera() {
  const { local, camOn } = get();
  if (!local || !camOn) return;
  await setCameraTrack(local, get().facing === 'user' ? 'environment' : 'user');
}

async function setCameraTrack(local: MediaStream, facing = get().facing) {
  let track: MediaStreamTrack | undefined;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    track = s.getVideoTracks()[0];
  } catch {
    toast(t.voice.noCamera, 'error');
    return;
  }
  if (!track) return;
  if (get().status === 'idle') return track.stop();
  await putVideoTrack(local, track);
  set({ camOn: true, screenOn: false, facing });
  sendMediaState();
  void detectCameras();
}

function reset() {
  stopTone();
  if (failTimer) clearTimeout(failTimer);
  failTimer = null;
  get().local?.getTracks().forEach((tr) => tr.stop());
  pc?.close();
  pc = null;
  makingOffer = false;
  ignoreOffer = false;
  tracksAdded = false;
  videoSender = null;
  pendingIce = [];
  iceRestarts = 0;
  signalQueue = Promise.resolve();
  set(idle);
}

// ---------- server events ----------
export function bindCallEvents(s: Socket) {
  s.on(EV.callIncoming, (ev: CallIncomingEvent) => {
    // the admin browsing as somebody must not take their calls
    if (useStore.getState().me?.impersonator) return;
    const cur = get();
    if (cur.callId === ev.callId) return;
    if (cur.status !== 'idle') {
      // already talking in this tab: the server shows the caller "busy" only for new calls,
      // so turn this one down right away
      s.emit('call:decline', { callId: ev.callId });
      return;
    }
    iceServers = ev.iceServers;
    set({ ...idle, status: 'incoming', callId: ev.callId, peer: ev.from, video: ev.video });
    playTone('ring');
  });

  s.on(EV.callAccepted, (d: { callId: string }) => {
    if (get().callId !== d.callId || get().status !== 'outgoing') return;
    stopTone();
    set({ status: 'connecting' });
    createPeer();
    addLocalTracks(); // fires negotiationneeded: the caller makes the first offer
  });

  s.on(EV.callSignal, (d: { callId: string; signal: CallSignal }) => {
    if (get().callId === d.callId) queueSignal(d.signal);
  });

  s.on(EV.callEnd, (d: CallEndEvent) => {
    const cur = get();
    if (cur.callId !== d.callId) return;
    const message =
      cur.status === 'outgoing' && d.reason !== 'ended' ? t.call.reasons[d.reason] : d.reason === 'failed' ? t.call.reasons.failed : null;
    if (message) toast(message, d.reason === 'failed' ? 'error' : 'info');
    reset();
  });

  // the server ends the call when this tab drops off
  s.on('disconnect', () => get().status !== 'idle' && reset());
}
