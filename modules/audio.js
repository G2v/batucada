import { libraryReady, readLibrarySounds } from './instruments.js';
import { AudioStream } from './audio_stream.js';

export class Audio extends EventTarget {
	static #detuneRange  = 10;
	static #fadeOut      = 0.05;
	static #decodeBase64 = Uint8Array.fromBase64
		? (base64) => Uint8Array.fromBase64(base64)
		: (base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

	#song;
	#worker;
	#sounds;
	#panNodes;
	#gainNodes;
	#masterGain;
	#preferences;
	#audioContext;
	#volumeToGain;
	#trackResolution;

	#playing          = false;
	#startTime        = 0;
	#audioReady       = null;
	#hiddenSince      = null;
	#instruments      = {};
	#activeSources    = new Set();
	#origin           = null;
	#panByInstrument  = {};
	#audioStream      = new AudioStream();

	constructor({ config, song }) {
		super();
		this.#song            = song;
		this.#volumeToGain    = Math.SQRT2 / config.volume.max;
		this.#preferences     = { ...config.defaultPreferences };
		this.#trackResolution = config.resolution.track;

		if (navigator.audioSession) navigator.audioSession.type = 'playback';

		document.addEventListener('visibilitychange', () => this.#resetHiddenTime());
		document.addEventListener('freeze',           () => this.stop());
		this.#audioStream.addEventListener('pause',    () => this.stop());
		this.#audioStream.addEventListener('play',     () => this.play());

		this.#worker           = new Worker(new URL('./audio_worker.js', import.meta.url));
		this.#worker.onmessage = (event) => this.#handleWorkerMessage(event.data);
		this.#worker.postMessage({ action: 'config', payload: { resolution: config.resolution } });
		this.#postSong();
		song.addEventListener('change', ({ detail }) => this.#songChanged(detail));

		this.#loadInstrumentsLibrary().catch(() => {});
		this.#sounds = Audio.#fetchInstrumentSounds();
	}

	restart() {
		this.#startTime = performance.now();
		this.#resetHiddenTime();
		if (this.#playing) {
			this.#muteSchedulesNotes();
			this.#worker.postMessage({ action: 'stop' });
			this.#startWorker(this.#audioContext.currentTime + Audio.#fadeOut);
		}
		this.dispatchEvent(new Event('restart'));
	}

	unlock() {
		this.#startAudio();
	}

	prepare() {
		const task = () => this.#ensureAudio();
		if (globalThis.scheduler?.postTask) scheduler.postTask(task, { priority: 'background' }).catch(reportError);
		else setTimeout(task);
	}

	async preview(index, stroke) {
		await this.#startAudio();
		if (!this.#preferences.strokePreview || this.#playing || stroke === 0) return;
		const id = index / this.#trackResolution | 0;
		this.#playNote(this.#song.tracks[id].instrument, id, stroke);
	}

	get playing() {
		return this.#playing;
	}

	get elapsed() {
		return this.#playing ? performance.now() - this.#startTime : 0;
	}

	setPreferences(values) {
		const oldPreferences = this.#preferences;
		this.#preferences = { ...this.#preferences, ...values };
		if (this.#preferences.audio !== oldPreferences.audio) this.#updatePans();
		if (!this.#preferences.hiddenPlayDuration) this.#audioStream.release();
		else if (this.#playing) this.#audioStream.play();
	}

	#songChanged({ tempo, tracks, steps, volumes, reset }) {
		if (reset) this.#muteSchedulesNotes();
		volumes.forEach((id) => this.#updateGain(id));
		if (tempo || tracks.size || steps.size) this.#postSong();
		if (tracks.size) this.#updatePans();
	}

	#postSong() {
		const { tempo, tracks, sheet, activeTracks } = this.#song;
		const songTracks = activeTracks.map(id => ({ ...tracks[id], id }));
		this.#worker.postMessage({ action: 'song', payload: { tempo, tracks: songTracks, sheet } });
	}

	async #loadInstrumentsLibrary() {
		const { instruments } = await libraryReady;
		this.#panByInstrument = Object.fromEntries(instruments.map(({ id, pan = 0 }) => [id, pan]));
		this.#updatePans();
	}

	#gainOf(id) {
		return this.#song.volumes[id] * this.#volumeToGain;
	}

	#updateGain(id) {
		if (this.#gainNodes) this.#gainNodes[id].gain.value = this.#gainOf(id);
	}

	#updatePans() {
		this.#panNodes?.forEach((node, id) => {
			node.pan.value = this.#preferences.audio === 'mono' ? 0 : this.#panByInstrument[this.#song.tracks[id].instrument] ?? 0;
		});
	}

	#ensureAudio() {
		return this.#audioReady ??= this.#initAudio();
	}

	async #initAudio() {
		this.#audioContext = new AudioContext({ latencyHint: 'playback' });
		this.#audioContext.addEventListener('statechange', () => this.#handleAudioStateChange());

		this.#masterGain = new GainNode(this.#audioContext);
		this.#masterGain.connect(this.#audioContext.destination);

		const tracks = this.#song.tracks;
		this.#panNodes = tracks.map(() => new StereoPannerNode(this.#audioContext));
		this.#updatePans();
		this.#gainNodes = tracks.map((_, id) => {
			const gainNode = new GainNode(this.#audioContext, { gain: this.#gainOf(id) });
			gainNode.connect(this.#panNodes[id]).connect(this.#masterGain);
			return gainNode;
		});

		await this.#decodeInstrumentSounds(await this.#sounds);
	}

	async #decodeInstrumentSounds(sounds) {
		const entries = await Promise.all(
			sounds.map(async ([id, buffers]) => [
				id,
				await Promise.all(buffers.map(async (buffer) => Audio.#toMono(await this.#audioContext.decodeAudioData(buffer)))),
			])
		);
		this.#instruments = Object.fromEntries(entries);
	}

	#handleWorkerMessage({ action, payload, origin }) {
		if (origin !== this.#origin) return;
		if (action === 'ticks') this.#playTicks(payload);
		else if (action === 'stop') this.#stopAudio();
	}

	#startWorker(time) {
		this.#origin = time;
		this.#worker.postMessage({ action: 'start', payload: time });
	}

	async play() {
		await this.#startAudio();
		if (this.#playing) return;
		this.#startWorker(this.#audioContext.currentTime);
		this.#playing   = true;
		this.#startTime = performance.now();
		this.dispatchEvent(new Event('play'));
		this.#resetHiddenTime();
		if (this.#preferences.hiddenPlayDuration) this.#audioStream.play();
	}

	#startAudio() {
		this.#ensureAudio();
		return this.#audioContext.state !== 'running'
			? this.#audioContext.resume()
			: Promise.resolve();
	}

	stop() {
		if (!this.#playing) return;
		this.#worker.postMessage({ action: 'stop' });
		this.#muteSchedulesNotes();
		this.#stopAudio();
	}

	#stopAudio() {
		this.#playing = false;
		this.#hiddenSince = null;
		this.#audioStream.pause();
		this.dispatchEvent(new Event('stop'));
		this.#suspendIfSilent();
	}

	#suspendIfSilent() {
		if (!this.#playing && !this.#activeSources.size && document.hidden) this.#audioContext.suspend();
	}

	#playTicks(ticks) {
		if (!this.#playing) return;
		if (this.#hiddenSince !== null && this.#audioContext.currentTime - this.#hiddenSince >= this.#preferences.hiddenPlayDuration) return this.stop();
		this.#worker.postMessage({ action: 'sync', payload: this.#audioContext.currentTime });
		const animations = new Map();
		const timeDelta = this.#audibleTimeDelta();

		for (let i = 0; i < ticks.length; i += 5) {
			const time       = ticks[i];
			const stroke     = ticks[i + 1];
			const instrument = ticks[i + 2];
			const trackIndex = ticks[i + 3];
			const stepIndex  = ticks[i + 4];
			if (stroke > 0) {
				this.#playNote(instrument, trackIndex, stroke, time);
			}
			if (!animations.has(trackIndex)) {
				animations.set(trackIndex, []);
			}
			animations.get(trackIndex).push({
				time: (time * 1000) + timeDelta,
				stepIndex,
				stroke,
			});
		}
		this.dispatchEvent(new CustomEvent('animations', { detail: { animations } }));
	}

	#audibleTimeDelta() {
		const { contextTime, performanceTime } = this.#audioContext.getOutputTimestamp();
		if (performanceTime > 0) return performanceTime - contextTime * 1000;
		const { currentTime, baseLatency = 0, outputLatency = 0 } = this.#audioContext;
		return performance.now() - (currentTime - baseLatency - outputLatency) * 1000;
	}

	#resetHiddenTime() {
		this.#hiddenSince = this.#playing && document.hidden ? this.#audioContext.currentTime : null;
	}

	#handleAudioStateChange() {
		if (this.#audioContext.state !== 'running') this.stop();
	}

	#playNote(instrument, gainIndex, stroke, time = this.#audioContext.currentTime) {
		const buffers = this.#instruments[instrument] || this.#instruments[0];
		if (!buffers) return;
		const buffer = buffers[stroke - 1] || buffers[0];
		const detune = (Math.random() * 2 - 1) * Audio.#detuneRange;
		const sound  = new AudioBufferSourceNode(this.#audioContext, { buffer, detune });
		sound.connect(this.#gainNodes[gainIndex]);
		sound.start(time);
		this.#activeSources.add(sound);
		sound.addEventListener('ended', () => {
			this.#activeSources.delete(sound);
			this.#suspendIfSilent();
		}, { once: true });
	}

	#muteSchedulesNotes() {
		if (!this.#activeSources.size) return;
		const { gain } = this.#masterGain;
		const now = this.#audioContext.currentTime;
		const end = now + Audio.#fadeOut;
		gain.cancelScheduledValues(now);
		gain.setValueAtTime(gain.value, now);
		gain.linearRampToValueAtTime(0, end);
		gain.setValueAtTime(1, end);
		for (const source of this.#activeSources) source.stop(end);
	}

	static async #fetchInstrumentSounds() {
		const json = await readLibrarySounds();
		return Object.entries(json).map(([id, sounds]) => [id, sounds.map(Audio.#dataURIToBuffer)]);
	}

	static #dataURIToBuffer(dataURI) {
		return Audio.#decodeBase64(dataURI.slice(dataURI.indexOf(',') + 1)).buffer;
	}

	static #toMono(buffer) {
		const { numberOfChannels: count, length, sampleRate } = buffer;
		if (count === 1) return buffer;
		const mono = new AudioBuffer({ length, sampleRate });
		const data = mono.getChannelData(0);
		for (let c = 0; c < count; c++) {
			const channel = buffer.getChannelData(c);
			for (let i = 0; i < length; i++) data[i] += channel[i] / count;
		}
		return mono;
	}
}
