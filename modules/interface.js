import { buildStyles, buildTracks, buildInstruments } from './interface_tracks.js';
import './interface_dialogs.js';

export class Interface {
	static #trashedClass  = 'trashed';
	static #trackSelector = '.track';
	static #modules = Object.freeze([
		'./interface_app.js',
		'./interface_swap.js',
		'./interface_aria.js',
		'./interface_controls.js',
		'./interface_animation.js',
		'./interface_saved-songs.js',
		'./interface_instruments.js',
		'./interface_track-settings.js',
	]);

	#song;
	#trackKeys;
	#resolution;
	#savedSongs;

	#appName     = document.title;
	#nodes       = {};
	#tracksReady = Promise.withResolvers();

	constructor(params) {
		const { config, song, savedSongs } = params;
		this.#song       = song;
		this.#savedSongs = savedSongs;
		this.#resolution = config.resolution;
		this.#trackKeys  = Object.keys(config.defaultTrack);

		song.addEventListener('change',       ({ detail }) => this.#render(detail));
		savedSongs.addEventListener('change', ({ detail }) => this.#savedSongsUpdated(detail));

		this.#build(params);
		this.#loadModules(params);
	}

	#build({ audio }) {
		const addTracks = (start, end) => {
			const { nodes, fragment } = buildTracks(this.trackTemplate, start, end);
			for (const [key, list] of Object.entries(nodes)) (this.#nodes[key] ??= []).push(...list);
			const { sheet }     = this.#song;
			const trackCount    = this.#nodes.tracks.length;
			const stepsPerTrack = this.#resolution.track;
			for (let id = start; id < trackCount; id++) {
				this.#renderTrack(id);
				this.#renderVolume(id);
			}
			for (let index = start * stepsPerTrack; index < trackCount * stepsPerTrack; index++) {
				if (sheet[index] !== 0) this.#renderStep(index);
			}
			buildInstruments(nodes).catch(reportError);
			return fragment;
		};

		buildStyles().catch(reportError);

		this.#tempo = this.#song.tempo;
		this.#title = this.#song.title;

		const activeCount = this.#song.activeTracks.length;
		let firstCount = 0;
		do {
			this.trackList.appendChild(addTracks(firstCount, firstCount + 1));
			firstCount++;
		} while (firstCount < activeCount && this.#nodes.tracks[firstCount - 1].getBoundingClientRect().bottom < innerHeight);

		const addOtherTracks = () => {
			this.trackList.appendChild(addTracks(firstCount));
			this.#tracksReady.resolve();
			audio.prepare();
		};
		requestAnimationFrame(() => globalThis.scheduler?.postTask
			? scheduler.postTask(addOtherTracks, { priority: 'background' })
			: setTimeout(addOtherTracks));
	}

	#loadModules(params) {
		for (const path of Interface.#modules) {
			Promise.all([import(path), this.#tracksReady.promise])
				.then(([module]) => new module.default({ ...params, parent: this }));
		}
	}

	#render({ tempo, title, tracks, steps, volumes, moved }) {
		if (tempo) this.#tempo = this.#song.tempo;
		if (title) {
			this.#title = this.#song.title;
			this.#renderSavedSong();
		}
		tracks.forEach(id => this.#renderTrack(id));
		steps.forEach(index => this.#renderStep(index));
		volumes.forEach(id => this.#renderVolume(id));
		if (moved !== undefined) this.#renderMove(moved);
	}

	#renderTrack(id) {
		const track = this.#nodes.tracks[id];
		if (!track) return;
		const values = this.#song.tracks[id];
		for (const key of this.#trackKeys) {
			if (track.dataset[key] !== String(values[key])) track.dataset[key] = values[key];
		}
		this.#nodes.instruments[id].value = values.instrument;
	}

	#renderStep(index) {
		const step = this.#nodes.steps[index];
		if (step) step.value = this.#song.sheet[index];
	}

	#renderVolume(id) {
		const volume = this.#nodes.volumes[id];
		const value  = this.#song.volumes[id];
		if (volume && (volume.value | 0) !== value) volume.value = value;
	}

	#renderMove(id) {
		const { order } = this.#song;
		const next = order[order.indexOf(id) + 1];
		this.trackList.insertBefore(this.#nodes.tracks[id], this.#nodes.tracks[next] ?? null);
	}

	set #title(value) {
		this.#songTitle.textContent = value;
		document.title = value ? `${value} - ${this.#appName}` : this.#appName;
	}

	set #tempo(value) {
		this.tempoSlider.value = value;
		this.#tempoValue.textContent = value;
	}

	get #songTitle()  { return this.#nodes.songTitle  ??= this.container.querySelector('#titled'); }
	get #tempoValue() { return this.#nodes.tempoValue ??= this.container.querySelector('#tempo span'); }
	get #draftTitle() { return this.#nodes.draftTitle ??= this.container.querySelector('#saved-song cite'); }

	#savedSongsUpdated({ savedSongs }) {
		if (savedSongs !== undefined) {
			const select = this.savedSongsSelect;
			select.options.length = 0;
			select.append(...savedSongs.map(({ name }) => new Option(name)));
			if (!savedSongs.length) select.add(Object.assign(new Option(select.dataset.empty), { disabled: true }));
		}
		this.#renderSavedSong();
	}

	#renderSavedSong() {
		const { title } = this.#song;
		const { index } = this.#savedSongs;
		this.savedSongsSelect.selectedIndex = index;
		this.#draftTitle.textContent = index === -1 && this.#savedSongs.has(title) ? title : '';
	}

	getTrack(child)      { return child.closest(Interface.#trackSelector); }
	getStepIndex(step)   { return this.#nodes.steps.indexOf(step); }
	getTrackIndex(track) { return this.#nodes.tracks.indexOf(track); }

	startTrackTransition(callback, id, targetId = id) {
		const track  = this.#nodes.tracks[id];
		const target = this.#nodes.tracks[targetId];
		const first  = target?.compareDocumentPosition(track) & Node.DOCUMENT_POSITION_FOLLOWING ? target : track;
		const styles = [];
		for (let node = first; node; node = node.nextElementSibling) styles.push(node.style);
		for (const style of styles) style.viewTransitionName = 'match-element';
		if (targetId !== id) track.style.viewTransitionClass = 'foreground';
		document.startViewTransition({ update: callback, types: ['tracks'] })
			.finished.finally(() => { for (const style of styles) style.viewTransitionName = style.viewTransitionClass = ''; });
	}

	trashTrack(id) {
		if (this.#song.activeTracks.at(-1) !== id) {
			this.startTrackTransition(() => this.#song.trashTrack(id), id);
			return;
		}
		const track  = this.#nodes.tracks[id];
		const target = track.nextElementSibling || track;
		this.#song.trashTrack(id);
		target.classList.add(Interface.#trashedClass);
		Promise.allSettled(target.getAnimations().map(animation => animation.finished))
			.then(() => target.classList.remove(Interface.#trashedClass));
	}

	get steps()            { return this.#nodes.steps; }
	get tracks()           { return this.#nodes.tracks; }
	get volumes()          { return this.#nodes.volumes; }
	get instruments()      { return this.#nodes.instruments; }
	get tempoSlider()      { return this.#nodes.tempoSlider      ??= this.container.querySelector('#tempo input'); }
	get savedSongsSelect() { return this.#nodes.savedSongsSelect ??= this.container.querySelector('#saved-song select'); }
	get container()        { return this.#nodes.container        ??= document.querySelector('main'); }
	get trackList()        { return this.#nodes.trackList        ??= this.container.querySelector('tbody'); }
	get trackTemplate()    { return this.#nodes.trackTemplate    ??= this.trackList.querySelector('template').content.querySelector(Interface.#trackSelector); }
}