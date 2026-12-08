export class AudioStream extends Audio {
	constructor() {
		super();
		this.loop   = true;
		this.volume = 0.001;
	}

	play() {
		this.src ||= AudioStream.#createUrl();
		return super.play().catch(() => {});
	}

	stop() {
		this.pause();
		this.currentTime = 0;
	}

	release() {
		if (!this.src) return;
		URL.revokeObjectURL(this.src);
		this.removeAttribute('src');
		this.load();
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
