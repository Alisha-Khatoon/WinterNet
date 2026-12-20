// Speak instead of typing; the words come back while the person is still talking.
// With VITE_TRANSCRIBE=true the microphone goes live to Amazon Transcribe.
// Otherwise, or if Transcribe refuses, the browser's own speech-to-text listens.
// WinterNet records and keeps no sound.
import { Amplify } from 'aws-amplify';
import { fetchAuthSession } from 'aws-amplify/auth';
import type { Lang } from '../../shared/voice';

/** Stop by itself after this much silence: sooner once something was said. */
const QUIET_MS = 2_500;
const NOTHING_MS = 8_000;
const LONGEST_MS = 60_000;
const RATE = 16_000;

// Hands the raw sound over from the audio thread.
const TAP = "registerProcessor('tap', class extends AudioWorkletProcessor { process([[c]]) { if (c) this.port.postMessage(c.slice()); return true; } })";

/** 16 kHz is plenty for speech. Firefox only takes the microphone's own rate. */
function listenTo(mic: MediaStream): [AudioContext, MediaStreamAudioSourceNode] {
  const small = new AudioContext({ sampleRate: RATE });
  try {
    return [small, small.createMediaStreamSource(mic)];
  } catch {
    void small.close();
    const own = new AudioContext();
    return [own, own.createMediaStreamSource(mic)];
  }
}

const CODES: Record<Lang, string> = { hi: 'hi-IN', en: 'en-IN' };

interface Listen {
  lang: Lang;
  /** Abort it to stop listening; what was said until then still counts. */
  stop: AbortSignal;
  /** Now they can talk. */
  onReady: () => void;
  /** The words so far. */
  onText: (text: string) => void;
}

async function viaTranscribe({ lang, stop, onReady, onText }: Listen): Promise<string> {
  const loading = import('@aws-sdk/client-transcribe-streaming');
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const [audio, source] = listenTo(mic);
  let started = Date.now();
  let lastWord = 0;
  let done = false;
  let wake = () => {};
  let heard: Float32Array[] = [];
  const finish = () => {
    done = true;
    wake();
  };
  stop.addEventListener('abort', finish);
  const watch = setInterval(() => {
    const now = Date.now();
    if (lastWord ? now - lastWord > QUIET_MS : now - started > NOTHING_MS) finish();
    if (now - started > LONGEST_MS) finish();
  }, 200);

  /** Sound as it comes in, in pieces of about a tenth of a second. */
  async function* sound() {
    const piece = audio.sampleRate / 10;
    while (true) {
      while (!done && heard.reduce((n, h) => n + h.length, 0) < piece) await new Promise<void>((r) => (wake = r));
      const parts = heard;
      heard = [];
      const pcm = new Int16Array(parts.reduce((n, h) => n + h.length, 0));
      let at = 0;
      for (const h of parts) for (const x of h) pcm[at++] = Math.max(-1, Math.min(1, x)) * 0x7fff;
      if (pcm.length) yield { AudioEvent: { AudioChunk: new Uint8Array(pcm.buffer) } };
      if (done) return;
    }
  }

  try {
    const code = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    await audio.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
    const tap = new AudioWorkletNode(audio, 'tap', { numberOfOutputs: 0 });
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      heard.push(e.data);
      wake();
    };
    source.connect(tap);
    await audio.resume();

    const [{ StartStreamTranscriptionCommand, TranscribeStreamingClient }, session] = await Promise.all([loading, fetchAuthSession()]);
    const region = Amplify.getConfig().Auth?.Cognito.userPoolId?.split('_')[0];
    const transcribe = new TranscribeStreamingClient({ region, credentials: session.credentials });
    const r = await transcribe.send(
      new StartStreamTranscriptionCommand({
        LanguageCode: CODES[lang] as 'hi-IN' | 'en-IN',
        MediaEncoding: 'pcm',
        MediaSampleRateHertz: audio.sampleRate,
        AudioStream: sound(),
      }),
    );
    onReady();
    started = Date.now();
    let sure = '';
    let text = '';
    for await (const event of r.TranscriptResultStream ?? []) {
      for (const result of event.TranscriptEvent?.Transcript?.Results ?? []) {
        const words = result.Alternatives?.[0]?.Transcript ?? '';
        if (!result.IsPartial) sure = `${sure} ${words}`.trim();
        text = result.IsPartial ? `${sure} ${words}`.trim() : sure;
        lastWord = Date.now();
        onText(text);
      }
    }
    return text;
  } finally {
    finish();
    clearInterval(watch);
    stop.removeEventListener('abort', finish);
    for (const track of mic.getTracks()) track.stop(); // the browser's red dot goes out
    void audio.close();
  }
}

/** The part of the browser's speech-to-text used here; TypeScript does not know it yet. */
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: () => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  start(): void;
  stop(): void;
}
type Speaks = { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
const browserEar = () => (window as Speaks).SpeechRecognition ?? (window as Speaks).webkitSpeechRecognition;
const PROBLEMS: Record<string, string> = { 'not-allowed': 'NotAllowedError', 'audio-capture': 'NotFoundError' };

function viaBrowser(Ear: new () => Recognizer, { lang, stop, onReady, onText }: Listen): Promise<string> {
  return new Promise((resolve, reject) => {
    const ear = new Ear();
    ear.lang = CODES[lang];
    ear.interimResults = true;
    ear.continuous = !/Android/i.test(navigator.userAgent); // there it repeats words; it stops by itself instead
    let text = '';
    let problem: DOMException | null = null;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const finish = () => ear.stop();
    const stopAfter = (ms: number) => {
      clearTimeout(quiet);
      quiet = setTimeout(finish, ms);
    };
    ear.onstart = () => {
      onReady();
      stopAfter(NOTHING_MS);
    };
    ear.onresult = (e) => {
      text = Array.from(e.results, (x) => x[0].transcript.trim()).join(' ');
      onText(text);
      stopAfter(QUIET_MS);
    };
    ear.onerror = ({ error }) => {
      if (error !== 'no-speech' && error !== 'aborted') problem = new DOMException(error, PROBLEMS[error] ?? 'NetworkError');
    };
    ear.onend = () => {
      clearTimeout(quiet);
      stop.removeEventListener('abort', finish);
      if (problem && !text) reject(problem);
      else resolve(text);
    };
    stop.addEventListener('abort', finish);
    ear.start();
  });
}

/**
 * Transcribe has to be switched on for the AWS account first. Until then the
 * browser listens, so nobody waits for a refusal (and an iPhone only lets the
 * browser listen straight after a tap).
 */
const TRANSCRIBE = import.meta.env.VITE_TRANSCRIBE === 'true';

/**
 * Listens until the person stops talking, and gives back what was said.
 * Rejects when there is no microphone, it is blocked, or nothing can listen.
 */
export async function dictate(listen: Listen): Promise<string> {
  const Ear = browserEar();
  if (Ear && !TRANSCRIBE) return viaBrowser(Ear, listen);
  let heard = false;
  try {
    return await viaTranscribe({ ...listen, onReady: () => { heard = true; listen.onReady(); } });
  } catch (e) {
    const microphone = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'NotFoundError');
    if (microphone || heard || !Ear || listen.stop.aborted) throw e;
    console.info('Amazon Transcribe is not available, using the browser', e);
    return viaBrowser(Ear, listen);
  }
}

export const canDictate = () => !!navigator.mediaDevices && (!!browserEar() || typeof AudioWorkletNode !== 'undefined');

/** What to tell someone when it did not work. */
export function dictationProblem(e: unknown): string {
  const name = e instanceof Error ? e.name : '';
  if (name === 'NotAllowedError') return 'The microphone is blocked. Allow it from the icon beside the web address, or type instead.';
  if (name === 'NotFoundError') return 'No microphone found. Type it instead.';
  return 'Could not listen just now. Type it instead.';
}
