import storage from '../config/storage.js';
import { readData, writeData } from './data.js';
import { defaultSetValue, isValidSavedSong, isValidTempo, normalizeName } from './song-url.js';

export class SavedSongs extends EventTarget {
	static #newNameActions = Object.freeze(['save', 'copy']);

	#song;
	#config;
	#current;
	#lastModified;
	#index              = -1;
	#savedSongs         = [];
	#lastAction         = null;
	#persistRequested   = false;

	constructor({ config, song }) {
		super();
		this.#song              = song;
		this.#config            = config;
		this.#current           = { value: defaultSetValue, name: '' };

		this.#load([]);

		document.addEventListener('visibilitychange', () => this.#sync());
	}

	get list() {
		return this.#savedSongs.map(savedSong => ({ ...savedSong }));
	}

	at(index) {
		return this.#savedSongs.at(index);
	}

	get lastModified() {
		return this.#lastModified;
	}

	get index() {
		return this.#index;
	}

	indexOf({ value, name }) {
		return name ? this.#savedSongs.findIndex(savedSong => savedSong.value === value && savedSong.name === name) : -1;
	}

	has(name) {
		return this.#savedSongs.some(savedSong => savedSong.name === name);
	}

	adjacentIndex(name, direction) {
		const target = { name };
		return direction > 0
			? Math.max(0, this.#savedSongs.findIndex(savedSong => SavedSongs.#byName(savedSong, target) > 0))
			: this.#savedSongs.findLastIndex(savedSong => SavedSongs.#byName(savedSong, target) < 0);
	}

	validate(action, name) {
		if (!SavedSongs.#newNameActions.includes(action)) return null;
		if (!name) return 'empty';
		const ownName = action === 'save' ? this.#current.name : null;
		return name !== ownName && this.has(name) ? 'duplicated' : null;
	}

	async edit(action, name) {
		await this.#load();
		const currentData = this.#savedSongs;
		const data        = currentData.map(savedSong => ({ ...savedSong }));
		const isNewName   = SavedSongs.#newNameActions.includes(action);
		const { value, name: title } = this.#current;
		const index       = data.findIndex(savedSong => savedSong.name === title);
		const savedSong   = this.#savedSong(name, value, this.#song.tempo);

		switch (action) {
			case 'save':
				if (index !== -1) data[index] = savedSong;
				else data.push(savedSong);
				break;

			case 'copy':
				data.push(savedSong);
				break;

			case 'delete':
				if (index !== -1) data.splice(index, 1);
				break;
		}

		if (isNewName) data.sort(SavedSongs.#byName);

		await this.#saveData(data);
		this.#lastAction = { data: currentData, title };
		this.#update({ savedSongs: data, title: action === 'delete' ? '' : name });
	}

	async undo() {
		if (!this.#lastAction) throw new Error();
		const { data, title } = this.#lastAction;
		this.#lastAction = null;
		await this.#saveData(data);
		this.#update({ savedSongs: data, title });
	}

	async deleteAll() {
		await writeData(storage.songsFile, [], false);
		this.#lastModified = null;
		this.#update({ savedSongs: [], title: '' });
	}

	async import(data) {
		if (!Array.isArray(data)) throw new Error();
		await this.#load();
		const currentData = this.#savedSongs;
		const newData     = currentData.map(savedSong => ({ ...savedSong }));
		const values      = new Map(currentData.map(({ name, value }) => [name, value]));
		const known       = new Set(currentData.map(({ name, value }) => `${name}\n${value}`));
		let validCount    = 0;
		let importedCount = 0;

		for (const item of data) {
			if (!isValidSavedSong(item)) continue;
			const originalName = normalizeName(item.name);
			const value        = item.value;
			const tempo        = isValidTempo(item.tempo) ? item.tempo : undefined;
			validCount++;
			if (known.has(`${originalName}\n${value}`)) continue;

			const baseName = originalName.match(/^(.*) \(\d+\)$/)?.[1] ?? originalName;
			let name = originalName;
			for (let suffix = 1; values.has(name) && values.get(name) !== value; suffix++) {
				name = `${baseName} (${suffix})`;
			}
			if (values.has(name)) continue;

			values.set(name, value);
			known.add(`${name}\n${value}`);
			newData.push(this.#savedSong(name, value, tempo));
			importedCount++;
		}

		if (validCount === 0) throw new Error();

		newData.sort(SavedSongs.#byName);
		await this.#saveData(newData);
		this.#lastAction = { data: currentData };
		this.#update({ savedSongs: newData });
		return importedCount;
	}

	#load(fallback = null) {
		return readData(storage.songsFile, true, response => this.#read(response))
			.catch(() => { if (fallback !== null) this.#update({ savedSongs: fallback }); });
	}

	async #read(response) {
		const lastModified = response.headers.get('last-modified');
		this.#lastModified = lastModified ? new Date(lastModified) : null;
		const data = await response.json();
		this.#update({ savedSongs: Array.isArray(data) ? data.filter(isValidSavedSong) : [] });
	}

	#sync() {
		if (document.hidden) return;
		this.#load();
	}

	async #saveData(data) {
		if (!this.#persistRequested) {
			this.#persistRequested = true;
			navigator.storage?.persist?.().catch(() => {});
		}
		const response     = await writeData(storage.songsFile, data);
		const lastModified = response.headers.get('last-modified');
		this.#lastModified = lastModified ? new Date(lastModified) : new Date();
	}

	setCurrent({ value, name }) {
		if (value === this.#current.value && name === this.#current.name) return;
		this.#current = { value, name };
		this.#update();
	}

	#update({ savedSongs = null, title = null } = {}) {
		const changes = {};
		if (savedSongs !== null) {
			this.#savedSongs = savedSongs;
			changes.savedSongs = savedSongs;
		}
		if (title !== null && title !== this.#current.name) {
			this.#current = { ...this.#current, name: title };
			this.#song.setTitle(title);
		}
		const index = this.indexOf(this.#current);
		if (savedSongs !== null || index !== this.#index) {
			this.#index = index;
			changes.index = index;
		}
		if (Object.keys(changes).length) this.dispatchEvent(new CustomEvent('change', { detail: changes }));
	}

	#savedSong(name, value, tempo) {
		return tempo === undefined || tempo === this.#config.tempo.default ? { name, value } : { name, value, tempo };
	}

	static #byName(a, b) {
		return a.name.localeCompare(b.name);
	}
}