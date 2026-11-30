import { encodeSong, decodeSong, decodeTitle, defaultSetValue, urlParams } from './song-url.js';

export class Navigation {
	#audio;
	#song;
	#config;
	#savedSongs;
	#searchParams;

	constructor({ config, song, savedSongs, audio }) {
		this.#audio           = audio;
		this.#song            = song;
		this.#config          = config;
		this.#savedSongs      = savedSongs;
		this.#searchParams    = new URLSearchParams(location.search);

		history.scrollRestoration = 'manual';
		Navigation.#saveLastSequence();
		savedSongs.setCurrent(this.#current);

		navigation.addEventListener('currententrychange', () => Navigation.#saveLastSequence());
		navigation.addEventListener('navigate',           event => this.#handleNavigation(event));
		song.addEventListener('change',                   ({ detail }) => this.#songChanged(detail));
	}

	openSavedSong(index) {
		const savedSong = this.#savedSongs.at(index);
		if (!savedSong) return;
		const { name, value, tempo } = savedSong;
		this.#searchParams.set(urlParams.set, value || defaultSetValue);
		this.#searchParams.set(urlParams.title, name || '');
		if (tempo) this.#searchParams.set(urlParams.tempo, tempo);
		else this.#searchParams.delete(urlParams.tempo);
		this.#searchParams.delete(urlParams.volume);
		this.#navigate('decodeAll');
	}

	get shareUrl() {
		const url = new URL(location.pathname, location.origin);
		for (const param of Object.values(urlParams)) {
			if (this.#searchParams.has(param)) url.searchParams.set(param, this.#searchParams.get(param));
		}
		return url;
	}

	static #saveLastSequence() {
		if (location.search) localStorage.lastSequence = location.search;
		else delete localStorage.lastSequence;
	}

	#songChanged(changes) {
		if (changes.reset) {
			this.#reset();
			return;
		}
		if (changes.transient || (changes.loaded && !changes.corrected)) return;
		const values = {};
		if (changes.steps.size) values.sheet   = true;
		if (!changes.loaded) {
			if (changes.tempo) values.tempo   = true;
			if (changes.title) values.title   = true;
			if (changes.tracks.size || changes.order)  values.tracks  = true;
			if (changes.volumes.size || changes.order) values.volumes = true;
		}
		if (Object.keys(values).length) this.#encodeURL(values);
	}

	#handleNavigation(event) {
		const { destination, navigationType, canIntercept, hashChange, downloadRequest } = event;
		const url = new URL(destination.url);
		const isTraverse = navigationType === 'traverse';

		if (navigationType === 'reload' ||
			url.protocol === 'blob:' ||
			!canIntercept ||
			hashChange ||
			downloadRequest) return;

		const action = isTraverse ? 'decodeAll' : event.info?.action;
		const sequenceChanged = action === 'decodeAll' && !Navigation.#isSameSequence(destination);

		event.intercept({
			scroll: 'manual',
			focusReset: 'manual',
			handler: () => {
				if (!event.info?.keepState) {
					this.#searchParams = url.searchParams;
					if (action === 'reset' || action === 'decodeAll') {
						if (action === 'decodeAll') this.#song.load(decodeSong(this.#config, this.#searchParams, this.#song.order));
						if (sequenceChanged) this.#audio.restart();
						if (sequenceChanged || action === 'reset') requestAnimationFrame(() => window.scrollTo(0, 0));
					}
				}
				this.#savedSongs.setCurrent(this.#current);
			}
		});
	}

	#encodeURL(values) {
		const replace = Object.keys(values).every(key => key === 'tempo' || key === 'volumes');
		const searchParams = encodeSong(this.#config, { searchParams: this.#searchParams, song: this.#song, values });
		if (!searchParams) return;
		this.#searchParams = searchParams;
		this.#navigate('encoded', replace);
	}

	#reset() {
		for (const param of Object.values(urlParams)) this.#searchParams.delete(param);
		this.#navigate('reset');
	}

	#navigate(action, replace = false) {
		const nextUrl   = this.#url;
		const current   = navigation.currentEntry;
		const previous  = Navigation.#previousEntry;
		const isDraft   = this.#isDraft(current);

		if ((replace || !isDraft) && current?.url === nextUrl) return;

		if (replace) {
			navigation.navigate(nextUrl, { history: 'replace', info: { action } });
			return;
		}

		if (isDraft && !this.#isDraft(previous)) {
			if (action === 'encoded' && this.#isSameSavedSong(previous)) {
				navigation.back({ info: { keepState: true } }).finished
					.then(() => this.#navigate(action, true), () => {});
				return;
			}
			if (previous?.url === nextUrl || (action === 'decodeAll' && this.#isSameSavedSong(previous))) {
				navigation.back();
				return;
			}
		}

		navigation.navigate(nextUrl, { history: isDraft ? 'replace' : 'push', info: { action } });
	}

	#isSameSavedSong(entry) {
		const params = URL.parse(entry?.url)?.searchParams;
		return !!params && [urlParams.set, urlParams.title].every(key => params.get(key) === this.#searchParams.get(key));
	}

	static #isSameSequence(destination) {
		const title = URL.parse(destination.url)?.searchParams.get(urlParams.title);
		return !!title && title === URL.parse(navigation.currentEntry?.url)?.searchParams.get(urlParams.title);
	}

	static #savedSongOf(searchParams) {
		return {
			value: searchParams.get(urlParams.set) || defaultSetValue,
			name:  decodeTitle(searchParams),
		};
	}

	get #current() {
		return Navigation.#savedSongOf(this.#searchParams);
	}

	#isDraft(entry) {
		const searchParams = URL.parse(entry?.url)?.searchParams;
		if (!searchParams) return false;
		const savedSong = Navigation.#savedSongOf(searchParams);
		return savedSong.value !== defaultSetValue && this.#savedSongs.indexOf(savedSong) === -1;
	}

	static get #previousEntry() {
		return navigation.entries()[navigation.currentEntry?.index - 1];
	}

	get #url() {
		const url = new URL(location.pathname, location.origin);
		url.search = this.#searchParams.toString();
		return url.href;
	}
}