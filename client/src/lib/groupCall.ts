import type { CallIceServer, CallSignal, GroupCallInfo, GroupCallJoinResult, GroupCallParticipant, UserDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { toast, useStore } from '../store';
import { t } from '../strings';
import { callsSupported, getMedia, getScreen, useCall } from './call';
import { getSocket } from './socket';
import { type AudioOutput, listOutputs, nextOutput, phonePair } from './speaker';

/**
 * Group calls: one RTCPeerConnection per other participant (a mesh). Whoever joins later sends
 * the offers; every connection carries one audio and one video transceiver from the start, so
 * turning the camera or the screen on and off is a replaceTrack, never a renegotiation.
 */

export interface GroupPeer {
  peerId: string;
  user: UserDTO;
  mic: boolean;
  cam: boolean;
  screen: boolean;
  stream: MediaStream | null;
  connected: boolean;
}

interface GroupCallState {
  status: 'idle' | 'joining' | 'active';
  key: string | null;
  chatId: number | null;
  title: string;
  startedAt: number | null;
  selfPeerId: string | null;
  peers: Record<string, GroupPeer>;
  local: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  facing: 'user' | 'environment';
  canFlip: boolean;
  outputs: AudioOutput[];
  sinkId: string;
  /** shrunk to a bar over the chats */
  minimized: boolean;
  /** calls going on in the user's groups, for the banners */
  active: Record<number, GroupCallInfo>;
}

const idle: Omit<GroupCallState, 'active'> = {
  status: 'idle',
  key: null,
  chatId: null,
  title: '',
  startedAt: null,
  selfPeerId: null,
  peers: {},
  local: null,
  micOn: true,
  camOn: false,
  screenOn: false,
  facing: 'user',
  canFlip: false,
  outputs: [],
  sinkId: '',
  minimized: false,
};

export const useGroupCall = create<GroupCallState>(() => ({ ...idle, active: {} }));
const set = useGroupCall.setState;
const get = useGroupCall.getState;

interface Conn {
  pc: RTCPeerConnection;
  audio: RTCRtpTransceiver | null;
  video: RTCRtpTransceiver | null;
  pendingIce: RTCIceCandidateInit[];
  stream: MediaStream;
}

const conns = new Map<string, Conn>();
let iceServers: CallIceServer[] = [];

function patchPeer(peerId: string, patch: Partial<GroupPeer>) {
  const p = get().peers[peerId];
  if (p) set({ peers: { ...get().peers, [peerId]: { ...p, ...patch } } });
}

function signal(to: string, s: CallSignal) {
  getSocket()?.emit('gcall:signal', { to, signal: s });
}

function sendMediaState() {
  const { micOn, camOn, screenOn } = get();
  getSocket()?.emit('gcall:media', { mic: micOn, cam: camOn || screenOn, screen: screenOn });
}

function newConn(peerId: string): Conn {
  const pc = new RTCPeerConnection({
    iceServers: iceServers as RTCIceServer[],
    iceCandidatePoolSize: 4,
    bundlePolicy: 'max-bundle',
  });
  const conn: Conn = { pc, audio: null, video: null, pendingIce: [], stream: new MediaStream() };
  conns.set(peerId, conn);
  pc.ontrack = (e) => {
    conn.stream.addTrack(e.track);
    patchPeer(peerId, { stream: new MediaStream(conn.stream.getTracks()) });
  };
  pc.onicecandidate = (e) => {
    if (!e.candidate) return;
    const c = e.candidate.toJSON();
    signal(peerId, { type: 'ice', candidate: { candidate: c.candidate ?? '', sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex } });
  };
  pc.onconnectionstatechange = () => {
    const state = pc.connectionState;
    if (state === 'connected') patchPeer(peerId, { connected: true });
    else if (state === 'failed' || state === 'disconnected') patchPeer(peerId, { connected: false });
  };
  return conn;
}

/** Point both transceivers of a connection at the current microphone and camera/screen. */
function attachLocal(conn: Conn) {
  const local = get().local;
  const audio = local?.getAudioTracks()[0] ?? null;
  const video = local?.getVideoTracks()[0] ?? null;
  for (const [tr, track] of [
    [conn.audio, audio],
    [conn.video, video],
  ] as const) {
    if (!tr) continue;
    tr.direction = 'sendrecv';
    void tr.sender.replaceTrack(track).catch(() => {});
    if (local) tr.sender.setStreams?.(local);
  }
}

/** The newcomer calls everybody already in the room. */
async function offerTo(peerId: string) {
  const conn = newConn(peerId);
  const local = get().local;
  conn.audio = conn.pc.addTransceiver(local?.getAudioTracks()[0] ?? 'audio', { direction: 'sendrecv', streams: local ? [local] : [] });
  conn.video = conn.pc.addTransceiver(local?.getVideoTracks()[0] ?? 'video', { direction: 'sendrecv', streams: local ? [local] : [] });
  const offer = await conn.pc.createOffer();
  await conn.pc.setLocalDescription(offer);
  signal(peerId, { type: 'offer', sdp: offer.sdp ?? '' });
}

async function onSignal(from: string, s: CallSignal) {
  if (s.type === 'media') return;
  let conn = conns.get(from);
  if (s.type === 'offer') {
    conn?.pc.close();
    conn = newConn(from);
    await conn.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
    const [audio, video] = conn.pc.getTransceivers();
    conn.audio = audio ?? null;
    conn.video = video ?? null;
    attachLocal(conn);
    const answer = await conn.pc.createAnswer();
    await conn.pc.setLocalDescription(answer);
    signal(from, { type: 'answer', sdp: answer.sdp ?? '' });
  } else if (s.type === 'answer') {
    if (!conn || conn.pc.signalingState !== 'have-local-offer') return;
    await conn.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
  } else if (s.type === 'ice') {
    if (!conn || !conn.pc.remoteDescription) {
      if (conn) conn.pendingIce.push(s.candidate);
      return;
    }
    await conn.pc.addIceCandidate(s.candidate).catch(() => {});
    return;
  }
  if (conn?.pc.remoteDescription) for (const c of conn.pendingIce.splice(0)) await conn.pc.addIceCandidate(c).catch(() => {});
}

function dropPeer(peerId: string) {
  conns.get(peerId)?.pc.close();
  conns.delete(peerId);
  const peers = { ...get().peers };
  delete peers[peerId];
  set({ peers });
}

function toPeer(p: GroupCallParticipant): GroupPeer {
  return { ...p, stream: null, connected: false };
}

// ---------- actions ----------

/** Join the call of a group chat (starting it if nobody is talking) or a call by link. */
export async function joinGroupCall(target: { chatId: number } | { token: string }, opts: { video?: boolean } = {}) {
  if (get().status !== 'idle') {
    set({ minimized: false });
    return;
  }
  if (useCall.getState().status !== 'idle') return toast(t.errors.finishCallFirst, 'error');
  if (!callsSupported()) return toast(window.isSecureContext ? t.call.unsupported : t.voice.needHttps, 'error');
  const socket = getSocket();
  if (!socket?.connected) return toast(t.call.noConnection, 'error');
  set({ ...idle, status: 'joining' });
  const local = await getMedia(false);
  if (!local || get().status !== 'joining') {
    local?.getTracks().forEach((tr) => tr.stop());
    return reset();
  }
  set({ local });
  socket.emit('gcall:join', target, async (r: GroupCallJoinResult) => {
    if (!r.ok) {
      toast(r.error, 'error');
      return reset();
    }
    if (get().status !== 'joining') {
      socket.emit('gcall:leave');
      return;
    }
    iceServers = r.iceServers;
    set({
      status: 'active',
      key: r.key,
      chatId: r.chatId,
      title: r.title,
      startedAt: r.startedAt,
      selfPeerId: r.selfPeerId,
      peers: Object.fromEntries(r.participants.map((p) => [p.peerId, toPeer(p)])),
    });
    void detectDevices();
    // "Видео" in the group's header: the camera starts on
    if (opts.video) void toggleGroupCamera();
    for (const p of r.participants) void offerTo(p.peerId).catch(() => {});
  });
}

export function leaveGroupCall() {
  if (get().status !== 'idle') getSocket()?.emit('gcall:leave');
  reset();
}

async function detectDevices() {
  const outputs = await listOutputs();
  let canFlip = false;
  try {
    canFlip = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length > 1;
  } catch {
    /* keep off */
  }
  if (get().status === 'idle') return;
  const pair = phonePair(outputs);
  set({ outputs: outputs.length > 1 ? outputs : [], canFlip, sinkId: get().sinkId || (pair ? pair.speaker.id : '') });
}

export function toggleGroupMic() {
  const { local, micOn } = get();
  local?.getAudioTracks().forEach((tr) => (tr.enabled = !micOn));
  set({ micOn: !micOn });
  sendMediaState();
}

async function setVideoTrack(track: MediaStreamTrack | null) {
  const local = get().local;
  if (!local) return track?.stop();
  for (const old of local.getVideoTracks()) {
    old.onended = null;
    old.stop();
    local.removeTrack(old);
  }
  if (track) local.addTrack(track);
  for (const conn of conns.values()) await conn.video?.sender.replaceTrack(track).catch(() => {});
  set({ local: new MediaStream(local.getTracks()) });
}

async function cameraTrack(facing: 'user' | 'environment') {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } } });
    return s.getVideoTracks()[0] ?? null;
  } catch {
    toast(t.voice.noCamera, 'error');
    return null;
  }
}

export async function toggleGroupCamera() {
  if (get().camOn) {
    await setVideoTrack(null);
    set({ camOn: false });
    return sendMediaState();
  }
  const track = await cameraTrack(get().facing);
  if (!track) return;
  if (get().status !== 'active') return track.stop();
  await setVideoTrack(track);
  set({ camOn: true, screenOn: false });
  sendMediaState();
  void detectDevices();
}

export async function flipGroupCamera() {
  if (!get().camOn) return;
  const facing = get().facing === 'user' ? 'environment' : 'user';
  const track = await cameraTrack(facing);
  if (!track) return;
  await setVideoTrack(track);
  set({ facing });
}

export async function toggleGroupScreen() {
  if (get().screenOn) {
    await setVideoTrack(null);
    set({ screenOn: false });
    return sendMediaState();
  }
  const track = await getScreen();
  if (!track) return;
  if (get().status !== 'active') return track.stop();
  track.onended = () => {
    if (get().screenOn) void toggleGroupScreen();
  };
  const hadCamera = get().camOn;
  await setVideoTrack(track);
  set({ screenOn: true, camOn: false });
  sendMediaState();
  if (hadCamera) toast(t.call.cameraReplaced);
}

export function switchGroupOutput() {
  const { outputs, sinkId } = get();
  const next = nextOutput(outputs, sinkId);
  if (!next) return;
  set({ sinkId: next.id });
  if (!phonePair(outputs)) toast(next.label);
}

export const setGroupCallMinimized = (minimized: boolean) => set({ minimized });

function reset() {
  for (const c of conns.values()) c.pc.close();
  conns.clear();
  get().local?.getTracks().forEach((tr) => tr.stop());
  set({ ...idle });
}

// ---------- server events ----------
export function bindGroupCallEvents(s: Socket) {
  s.on(EV.groupCallState, (d: { chatId: number; call: GroupCallInfo | null }) => {
    const active = { ...get().active };
    if (d.call) active[d.chatId] = d.call;
    else delete active[d.chatId];
    set({ active });
  });

  s.on(EV.groupCallJoined, (d: { key: string; participant: GroupCallParticipant }) => {
    if (d.key !== get().key) return;
    set({ peers: { ...get().peers, [d.participant.peerId]: toPeer(d.participant) } });
    // they send the offer; nothing to do until it arrives
  });

  s.on(EV.groupCallLeft, (d: { key: string; peerId: string }) => {
    if (d.key === get().key) dropPeer(d.peerId);
  });

  s.on(EV.groupCallMedia, (d: { key: string; peerId: string; mic: boolean; cam: boolean; screen: boolean }) => {
    if (d.key === get().key) patchPeer(d.peerId, { mic: d.mic, cam: d.cam, screen: d.screen });
  });

  s.on(EV.groupCallSignal, (d: { key: string; from: string; signal: CallSignal }) => {
    if (d.key === get().key && get().peers[d.from]) void onSignal(d.from, d.signal).catch(() => {});
  });

  // the server drops this tab from the call (and forgets the banners) when it disconnects
  s.on('disconnect', () => {
    if (get().status !== 'idle') {
      toast(t.call.reasons.failed, 'error');
      reset();
    }
    set({ active: {} });
  });

  // the admin browsing as somebody never shows up in calls
  s.on('connect', () => {
    if (useStore.getState().me?.impersonator) set({ active: {} });
  });
}
