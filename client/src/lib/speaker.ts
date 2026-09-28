/**
 * Where the call sound goes. A web page cannot switch the earpiece and the loudspeaker by itself;
 * it can only pick one of the audio outputs the browser lists (setSinkId). Android Chrome and
 * desktop browsers list the speaker, the earpiece, headphones and Bluetooth; Safari on iPhone
 * lists nothing and always plays calls on the loudspeaker (iOS picks the route itself).
 */

export interface AudioOutput {
  id: string;
  label: string;
}

const EARPIECE = /earpiece|receiver|handset|телефон|трубк|разговорн/i;
const SPEAKER = /speaker|динамик|громк/i;

export const sinkSupported = () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

export async function listOutputs(): Promise<AudioOutput[]> {
  if (!sinkSupported() || !navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'communications')
      .map((d, i) => ({ id: d.deviceId, label: d.label || `${i + 1}` }));
  } catch {
    return [];
  }
}

/** The earpiece and the loudspeaker when the browser names both, like a phone's call screen. */
export function phonePair(outputs: AudioOutput[]) {
  const earpiece = outputs.find((o) => EARPIECE.test(o.label));
  const speaker = outputs.find((o) => SPEAKER.test(o.label) && o !== earpiece);
  return earpiece && speaker ? { earpiece, speaker } : null;
}

/** The next output after the current one (headphones → speaker → Bluetooth → …). */
export function nextOutput(outputs: AudioOutput[], current: string): AudioOutput | undefined {
  if (!outputs.length) return undefined;
  const pair = phonePair(outputs);
  if (pair) return current === pair.speaker.id ? pair.earpiece : pair.speaker;
  const i = outputs.findIndex((o) => o.id === current);
  return outputs[(i + 1) % outputs.length];
}

/** Play the element on the chosen output ('' = the system default). */
export function applySink(el: HTMLMediaElement | null, sinkId: string) {
  if (!el || !sinkSupported()) return;
  const media = el as HTMLMediaElement & { sinkId?: string; setSinkId?: (id: string) => Promise<void> };
  if (media.sinkId === sinkId) return;
  media.setSinkId?.(sinkId).catch(() => {});
}
