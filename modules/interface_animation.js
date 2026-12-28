import { config } from './build-config.js';

export default class InterfaceAnimation {
	static #playedClass  = 'played';
	static #currentClass = 'current';
	static #queueLimit   = config.resolution.beat * 3;

	#ui;
	#song;
	#running        = false;
	#animationQueue = new Map();

	constructor({ parent, song, audio }) {
		this.#ui         = parent;
		this.#song       = song;

		audio.addEventListener('animations', ({ detail }) => this.#start(detail));
		audio.addEventListener('restart',    () => this.#clear());
		audio.addEventListener('stop',       () => this.#stop());
	}

	#start({ animations }) {
		const endTime = animations.size
			? Math.min(...Array.from(animations.values(), items => items[0].time))
			: performance.now();
		for (const [trackIndex, steps] of this.#animationQueue) {
			if (animations.has(trackIndex) || steps.at(-1).end) continue;
			steps.push({ step: null, time: endTime, end: true });
		}
		for (const [trackIndex, items] of animations) {
			let steps = this.#animationQueue.get(trackIndex);
			// La piste rejoue avant la fin prévue : on retire le repère de fin
			if (steps?.at(-1).end) steps.pop();
			// step fictif pour gérer la première animation
			if (!steps) {
				steps = [{ step: null, stepIndex: -1, time: 0 }];
				this.#animationQueue.set(trackIndex, steps);
			}
			for (const { stepIndex, time, stroke } of items) {
				steps.push({ step: this.#ui.steps[stepIndex], stepIndex, time, stroke });
			}
			// Évite l'accumulation d'animations non affichées (onglet inactif, latence)
			if (steps.length > InterfaceAnimation.#queueLimit) this.#advance(trackIndex, steps, steps.length - InterfaceAnimation.#queueLimit);
		}
		this.#startLoop();
	}

	#stop() {
		this.#running = false;
		delete this.#ui.container.dataset.playing;
		this.#clear();
	}

	#clear() {
		for (const step of this.#ui.container.querySelectorAll('.current, .played')) {
			step.classList.remove(InterfaceAnimation.#currentClass, InterfaceAnimation.#playedClass);
		}
		this.#animationQueue.clear();
	}

	#startLoop() {
		if (!this.#running) {
			this.#running = true;
			requestAnimationFrame(this.#loop);
		}
	}

	#loop = () => {
		if (!this.#running) return;
		const now = performance.now();

		for (const [trackIndex, steps] of this.#animationQueue) {
			const nextIndex = steps.findLastIndex(({ time }) => time <= now);
			if (nextIndex > 0) this.#advance(trackIndex, steps, nextIndex);
		}
		requestAnimationFrame(this.#loop);
	};

	#advance(trackIndex, steps, nextIndex) {
		for (let i = 0; i < nextIndex; i++) {
			const { step, stepIndex, stroke } = steps[i];
			step?.classList.remove(InterfaceAnimation.#currentClass);
			if (stroke > 0) step?.classList.add(InterfaceAnimation.#playedClass);
			// La case suivante revient en arrière : nouveau tour, les cases jouées sont effacées
			if (steps[i + 1].stepIndex <= stepIndex) this.#clearPlayed(trackIndex);
		}

		if (steps[nextIndex].end) {
			this.#animationQueue.delete(trackIndex);
			return;
		}

		steps[nextIndex].step?.classList.add(InterfaceAnimation.#currentClass);
		this.#ui.container.dataset.playing = this.#song.tracks[trackIndex].phrase;
		steps.splice(0, nextIndex);
	}

	#clearPlayed(trackIndex) {
		for (const step of this.#ui.tracks[trackIndex].querySelectorAll('.played')) {
			step.classList.remove(InterfaceAnimation.#playedClass);
		}
	}
}