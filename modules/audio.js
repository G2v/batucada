import { libraryReady, readLibraryBuffers } from './instruments.js';
import { AudioStream } from './audio_stream.js';

export class Audio extends EventTarget {
	static #detuneRange  = 10;
	static #fadeOut      = 0.05;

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

	#origin          = null;
	#playing         = false;
	#startTime       = 0;
	#audioReady      = null;
	#hiddenSince     = null;
	#playRequest     = null;
	#instruments     = {};
	#audioStream     = new AudioStream();
	#activeSources   = new Map();
	#panByInstrument = {};

	constructor({ config, song }) {
		super();
		this.#song            = song;
		this.#volumeToGain    = Math.SQRT2 / config.volume.max;
		this.#preferences     = { ...config.defaultPreferences };
		this.#trackResolution = config.resolution.track;

		if (navigator.audioSession) navigator.audioSession.type = 'playback';

		document.addEventListener('visibilitychange', () => this.#resetHiddenTime());
		document.addEventListener('freeze',           () => this.stop());
		this.#audioStream.addEventListener('pause',   () => this.stop());
		this.#audioStream.addEventListener('play',    () => this.play());

		this.#worker           = new Worker(new URL('./audio_worker.js', import.meta.url));
		this.#worker.onmessage = (event) => this.#handleWorkerMessage(event.data);
		this.#worker.postMessage({ action: 'config', payload: { resolution: config.resolution } });
		this.#postSong();
		song.addEventListener('change', ({ detail }) => this.#songChanged(detail));

		this.#loadInstrumentsLibrary().catch(() => {});
		this.#sounds = readLibraryBuffers();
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

	prepare() {
		const task = () => this.#ensureAudio();
		if (globalThis.scheduler?.postTask) scheduler.postTask(task, { priority: 'background' }).catch(reportError);
		else setTimeout(task);
	}

	async preview(index, stroke) {
		await this.startAudio();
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

	#songChanged({ tempo, tracks, steps, volumes, reset, trashed }) {
		if (reset) this.#muteSchedulesNotes();
		if (trashed !== undefined) this.#muteTrack(trashed);
		volumes.forEach((id) => { if (id !== trashed) this.#updateGain(id); });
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
		if (action === 'beat') this.#playBeat(payload);
		else if (action === 'stop') this.#stopAudio();
	}

	#startWorker(time) {
		this.#origin = time;
		this.#worker.postMessage({ action: 'start', payload: time });
	}

	async play() {
		const request = this.#playRequest = {};
		await this.startAudio();
		if (this.#playing || this.#playRequest !== request) return;
		this.#startWorker(this.#audioContext.currentTime);
		this.#playing   = true;
		this.#startTime = performance.now();
		this.dispatchEvent(new Event('play'));
		this.#resetHiddenTime();
		if (this.#preferences.hiddenPlayDuration) this.#audioStream.play();
	}

	async startAudio() {
		this.#ensureAudio();
		if (this.#audioContext.state !== 'running') await this.#audioContext.resume();
	}

	stop() {
		this.#playRequest = null;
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

	#playBeat(beat) {
		if (!this.#playing) return;
		if (this.#hiddenSince !== null && this.#audioContext.currentTime - this.#hiddenSince >= this.#preferences.hiddenPlayDuration) return this.stop();
		this.#worker.postMessage({ action: 'sync', payload: this.#audioContext.currentTime });
		const animations = new Map();
		const timeDelta = this.#audibleTimeDelta();

		for (let i = 0; i < beat.length; i += 5) {
			const time       = beat[i];
			const stroke     = beat[i + 1];
			const instrument = beat[i + 2];
			const trackIndex = beat[i + 3];
			const stepIndex  = beat[i + 4];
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
		this.#activeSources.set(sound, gainIndex);
		sound.addEventListener('ended', () => {
			this.#activeSources.delete(sound);
			this.#suspendIfSilent();
		}, { once: true });
	}

	#muteSchedulesNotes() {
		if (!this.#activeSources.size) return;
		const end = this.#fadeToSilence(this.#masterGain.gain, 1);
		for (const source of this.#activeSources.keys()) source.stop(end);
	}

	#muteTrack(id) {
		const sources = [...this.#activeSources].filter(([, track]) => track === id);
		if (!sources.length) return this.#updateGain(id);
		const end = this.#fadeToSilence(this.#gainNodes[id].gain, this.#gainOf(id));
		for (const [source] of sources) source.stop(end);
	}

	#fadeToSilence(gain, restore) {
		const now = this.#audioContext.currentTime;
		const end = now + Audio.#fadeOut;
		gain.cancelScheduledValues(now);
		gain.setValueAtTime(gain.value, now);
		gain.linearRampToValueAtTime(0, end);
		gain.setValueAtTime(restore, end);
		return end;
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
