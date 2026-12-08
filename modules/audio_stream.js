export class AudioStream {
	#element = null;
	#onPause;
	#onPlay;

	constructor({ onPause, onPlay }) {
		this.#onPause = onPause;
		this.#onPlay  = onPlay;
	}

	play() {
		this.#element ??= this.#create();
		this.#element.play().catch(() => {});
	}

	stop() {
		if (!this.#element) return;
		this.#element.pause();
		this.#element.currentTime = 0;
	}

	release() {
		if (!this.#element) return;
		URL.revokeObjectURL(this.#element.src);
		this.#element.removeAttribute('src');
		this.#element.load();
		this.#element = null;
	}

	#create() {
		const element = Object.assign(new Audio(AudioStream.#createUrl()), { loop: true, volume: 0.001 });
		element.addEventListener('pause', this.#onPause);
		element.addEventListener('play',  this.#onPlay);
		return element;
	}

	static #createUrl() {
		const sampleRate = 8000;
		const length     = sampleRate * 10;
		const buffer     = new ArrayBuffer(44 + length * 2);
		const view       = new DataView(buffer);
		const samples    = new Int16Array(buffer, 44);
		const period     = sampleRate / 20;
		for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) {
			for (let i = 0; i < 4; i++) view.setUint8(offset + i, tag.charCodeAt(i));
		}
		view.setUint32(4,  36 + length * 2, true);
		view.setUint32(16, 16, true);
		view.setUint16(20, 1, true);
		view.setUint16(22, 1, true);
		view.setUint32(24, sampleRate, true);
		view.setUint32(28, sampleRate * 2, true);
		view.setUint16(32, 2, true);
		view.setUint16(34, 16, true);
		view.setUint32(40, length * 2, true);
		for (let i = 0; i < period; i++) samples[i] = Math.sin(2 * Math.PI * i / period) * 1000;
		for (let i = period; i < length; i += period) samples.copyWithin(i, 0, period);
		return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
	}
}
