// Two small sounds, made on the spot: a knock on wood, and a chime.
let context: AudioContext | null = null;
const at = () => (context ??= new AudioContext());

function tone(start: number, from: number, to: number, length: number, loud: number, type: OscillatorType): void {
  const [audio, wave, volume] = [at(), at().createOscillator(), at().createGain()];
  const begin = audio.currentTime + start;
  wave.type = type;
  wave.frequency.setValueAtTime(from, begin), wave.frequency.exponentialRampToValueAtTime(to, begin + length);
  volume.gain.setValueAtTime(loud, begin), volume.gain.exponentialRampToValueAtTime(0.0001, begin + length);
  wave.connect(volume).connect(audio.destination);
  wave.start(begin), wave.stop(begin + length);
}
export const knock = () => [0, 0.16, 0.42].forEach((start) => (tone(start, 210, 90, 0.09, 0.5, "triangle"), tone(start, 900, 300, 0.02, 0.12, "square")));
export const ping = () => (tone(0, 880, 880, 0.35, 0.12, "sine"), tone(0.1, 1320, 1320, 0.4, 0.1, "sine"));
