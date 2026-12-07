/**
 * Writes assets/sounds/new_booking.wav: the garage app's new-booking ring.
 * Made here from plain sine tones, so it is ours (no downloaded or copied
 * sound). Run from apps/vendors-app: `bun scripts/make-booking-ring.ts`.
 *
 * - An urgent two-tone trill (C6 and E6, switched 16 times a second, with a
 *   little of the third harmonic so a phone's small speaker carries it), in
 *   a "ring-ring, pause" pattern of 1.5 seconds, 16 times: 24 seconds.
 *   iOS refuses a notification sound of 30 seconds or more.
 * - 16-bit PCM, mono, 22,050 Hz (about 1 MB). Peaks at -1 dBFS, so it is
 *   loud without clipping. Each burst fades in and out over 8 ms, and the
 *   file starts and ends in silence, so it loops in the app without a click.
 * - Android needs a lowercase name of letters, digits and _ (res/raw).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const RATE = 22_050;
const CYCLE_S = 1.5;
const CYCLES = 16;
const BURSTS: Array<[start: number, end: number]> = [
  [0, 0.4],
  [0.5, 0.9],
];
const TONES = [1046.5, 1318.5];
const TRILL_HZ = 16;
const FADE_S = 0.008;
const PEAK = 0.891; // -1 dBFS

const total = Math.round(RATE * CYCLE_S * CYCLES);
const samples = new Float64Array(total);
let phase = 0;
for (let i = 0; i < total; i++) {
  const t = i / RATE;
  const inCycle = t % CYCLE_S;
  const burst = BURSTS.find(([start, end]) => inCycle >= start && inCycle < end);
  // The phase runs on through silence and tone changes, so a switch never clicks.
  const tone = TONES[Math.floor(t * TRILL_HZ * 2) % 2];
  phase += (2 * Math.PI * tone) / RATE;
  if (!burst) continue;
  const [start, end] = burst;
  const envelope = Math.min(1, (inCycle - start) / FADE_S, (end - inCycle) / FADE_S);
  samples[i] = envelope * (Math.sin(phase) + 0.3 * Math.sin(3 * phase));
}

let max = 0;
for (const value of samples) max = Math.max(max, Math.abs(value));
const gain = PEAK / max;

const data = Buffer.alloc(total * 2);
for (let i = 0; i < total; i++) data.writeInt16LE(Math.round(samples[i] * gain * 32767), i * 2);

const header = Buffer.alloc(44);
header.write('RIFF', 0, 'ascii');
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8, 'ascii');
header.write('fmt ', 12, 'ascii');
header.writeUInt32LE(16, 16); // PCM chunk size
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28); // bytes a second
header.writeUInt16LE(2, 32); // bytes a frame
header.writeUInt16LE(16, 34); // bits a sample
header.write('data', 36, 'ascii');
header.writeUInt32LE(data.length, 40);

const out = join(import.meta.dir, '..', 'assets', 'sounds', 'new_booking.wav');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([header, data]));
console.log(`${out}: ${(total / RATE).toFixed(1)} s, ${Math.round((44 + data.length) / 1024)} KB`);
