export default class InterfaceControls {
	static #restartDelay = 3000;

	#ui;
	#audio;
	#song;
	#savedSongs;
	#navigation;
	#names;
	#untitled;
	#skipButton;
	#themeButton;
	#resetButton;
	#startButton;
	#controlsSection;

	#wakeLock = null;

	constructor({ parent, config, song, audio, savedSongs, navigation }) {
		this.#ui         = parent;
		this.#audio      = audio;
		this.#song       = song;
		this.#savedSongs = savedSongs;
		this.#navigation = navigation;
		this.#names      = config.names;

		this.#untitled        = document.querySelector('#untitled');
		this.#skipButton      = document.querySelector('#skip');
		this.#themeButton     = document.querySelector('#theme');
		this.#controlsSection = document.querySelector('#controls');
		this.#resetButton     = this.#controlsSection.querySelector('#reset');
		this.#startButton     = this.#controlsSection.querySelector('#start');

		document.addEventListener('click',            (event) => this.#handleClick(event));
		document.addEventListener('click',            () => this.#audio.startAudio(), { once: true });
		document.addEventListener('visibilitychange', () => this.#wakeLockRequest());
		audio.addEventListener('play',                () => this.#playbackChanged(true));
		audio.addEventListener('stop',                () => this.#playbackChanged(false));
		song.addEventListener('change',               ({ detail }) => detail.title && this.#renderMediaTitle());
		this.#ui.container.addEventListener('input',  (event) => this.#handleInput(event));
		this.#ui.container.addEventListener('change', (event) => this.#handleChange(event));
		this.#initMediaSession();
	}

	#initMediaSession() {
		navigator.mediaSession.metadata = new MediaMetadata({
			title: this.#mediaTitle,
			artist: document.querySelector('#app-title').textContent,
			artwork: [
				{
					src: './icons/icon_white-bg_512x512.png',
					sizes: '512x512',
					type: 'image/png',
				},
			],
		});
		navigator.mediaSession.setPositionState({ duration: 0 });
		navigator.mediaSession.setActionHandler('play',          () => this.#audio.play());
		navigator.mediaSession.setActionHandler('pause',         () => this.#audio.stop());
		navigator.mediaSession.setActionHandler('previoustrack', () => this.#previousTrack());
		navigator.mediaSession.setActionHandler('nexttrack',     () => this.#openAdjacentSong(1));
	}

	#previousTrack() {
		if (this.#audio.elapsed > InterfaceControls.#restartDelay) this.#audio.restart();
		else this.#openAdjacentSong(-1);
	}

	#openAdjacentSong(direction) {
		this.#navigation.openSavedSong(this.#savedSongs.adjacentIndex(this.#song.title, direction));
		this.#audio.play();
	}

	#handleClick(event) {
		const { target } = event;
		if (target.name === this.#names.step) {
			this.#changeNote(target);
		}
		else if (target === this.#resetButton) {
			this.#song.reset();
		}
		else if (target === this.#startButton) {
			if (this.#audio.playing) this.#audio.stop();
			else this.#audio.play();
		}
		else if (target === this.#themeButton) {
			InterfaceControls.#changeTheme();
		}
		else if (target === this.#skipButton) {
			this.#skipContent(event);
		}
	}

	#handleChange({ target }) {
		this.#setSlider(target, false);
	}

	#handleInput({ target }) {
		if (target.name === this.#names.instrument) {
			this.#inputInstrument(target);
		}
		else {
			this.#setSlider(target, true);
		}
	}

	#setSlider(target, transient) {
		const value = Number(target.value);
		if (target === this.#ui.tempoSlider) {
			this.#song.setTempo(value, { transient });
		}
		else if (target.name === this.#names.volume) {
			this.#song.setVolume(this.#ui.getTrackIndex(this.#ui.getTrack(target)), value, { transient });
		}
	}

	#changeNote(target) {
		const index  = this.#ui.getStepIndex(target);
		const stroke = this.#song.toggleStroke(index);
		this.#audio.preview(index, stroke);
	}

	#inputInstrument(target) {
		const index      = this.#ui.getTrackIndex(this.#ui.getTrack(target));
		const instrument = Number(target.value);
		const change     = () => this.#song.setTrack(index, { instrument });
		if (this.#song.isEmpty(index)) this.#ui.startTrackTransition(change, this.#ui.tracks[index]);
		else change();
	}

	#playbackChanged(playing) {
		this.#startButton.ariaChecked = playing;
		navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
		if (playing) this.#wakeLockRequest();
		else this.#wakeLockRelease();
	}

	async #wakeLockRequest() {
		if (!this.#audio.playing || document.hidden) return;
		try {
			const wakeLock = await navigator.wakeLock.request();
			this.#wakeLockRelease();
			if (this.#audio.playing && !document.hidden) this.#wakeLock = wakeLock;
			else wakeLock.release().catch(() => {});
		} catch {}
	}

	#wakeLockRelease() {
		this.#wakeLock?.release().catch(() => {});
		this.#wakeLock = null;
	}

	#renderMediaTitle() {
		navigator.mediaSession.metadata.title = this.#mediaTitle;
	}

	get #mediaTitle() {
		return this.#song.title || this.#untitled.textContent;
	}

	static #changeTheme() {
		const isDark = !document.documentElement.classList.contains('dark');
		localStorage.theme = isDark ? 'dark' : 'light';
		document.startViewTransition(window.applyTheme);
	}

	#skipContent(event) {
		event.preventDefault();
		this.#controlsSection.tabIndex = -1;
		this.#controlsSection.addEventListener('blur', ({ target }) => target.removeAttribute('tabindex'), { once: true });
		this.#controlsSection.focus({ preventScroll: true });
	}
}
