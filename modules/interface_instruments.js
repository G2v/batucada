import { downloadFile, getFileContent } from './interface_files.js';
import { maxStrokes, maxInstrumentId } from './song-url.js';
import { libraryReady, readLibrarySounds, hasUserLibrary, writeUserLibrary, deleteUserLibrary } from './instruments.js';

export default class InterfaceInstruments {
	static #format = 1;

	#ui;
	#instrumentsDialog;
	#instrumentsLibraryName;
	#instrumentsRestoreButton;
	#importConfirmDialog;
	#pendingImport = null;

	constructor({ parent }) {
		this.#ui = parent;

		this.#instrumentsDialog        = document.querySelector('#instruments');
		this.#instrumentsLibraryName   = this.#instrumentsDialog.querySelector('p span');
		this.#instrumentsRestoreButton = this.#instrumentsDialog.querySelector('[commandfor="instruments-restore"]');
		this.#importConfirmDialog      = this.#instrumentsDialog.querySelector('#instruments-import');

		const restoreConfirmDialog = this.#instrumentsDialog.querySelector('#instruments-restore');

		this.#importConfirmDialog.addEventListener('command', (event) => this.#confirmImportCommand(event));
		restoreConfirmDialog.addEventListener('command',      (event) => this.#confirmRestoreCommand(event));
		this.#instrumentsDialog.addEventListener('command',   (event) => this.#instrumentsDialogCommands(event));
	}

	#instrumentsDialogCommands(event) {
		const commands = {
			'show-modal': () => this.#updateLibraryName(),
			'--export':   () => this.#instrumentsExport(),
			'--import':   () => this.#libraryCheck(event.source.dataset),
		};
		commands[event.source?.value || event.command]?.();
	}

	async #updateLibraryName() {
		const library = await libraryReady;
		this.#instrumentsLibraryName.textContent = `${library.name} ${library.version}`;
		this.#instrumentsRestoreButton.hidden = !await hasUserLibrary();
	}

	#confirmImportCommand(event) {
		if (event.source.value === 'import') {
			this.#instrumentsImport(event.source.dataset);
		}
	}

	#confirmRestoreCommand(event) {
		if (event.source.value === 'restore') {
			this.#instrumentsRestore(event.source.dataset);
		}
	}

	async #instrumentsExport() {
		const library = structuredClone(await libraryReady);
		const sounds = await readLibrarySounds();
		library.instruments.shift();
		library.instruments.forEach(instrument => {
			const instrumentSounds = sounds[instrument.id];
			instrument.strokes = instrument.strokes.map((stroke, i) => ({ ...stroke, sound: instrumentSounds[i] }));
		});
		const content = JSON.stringify(library, null, 2);
		const filename = `instruments-${library.name}-${library.version}.json`;
		if (await downloadFile(filename, content)) this.#instrumentsDialog.close();
	}

	#instrumentsRestore(messages) {
		return this.#replaceLibrary(deleteUserLibrary, messages);
	}

	async #libraryCheck(messages) {
		try {
			const content = await getFileContent();
			const data = JSON.parse(content);
			if (!data || typeof data !== 'object') throw new Error("Invalid file");
			if (!data.name)                        throw new Error("Missing 'name' property");
			if (!data.version)                     throw new Error("Missing 'version' property");
			if (data.format !== InterfaceInstruments.#format) {
				throw new Error(`Unsupported format: expected ${InterfaceInstruments.#format}`);
			}
			if (!Array.isArray(data.instruments) || data.instruments.length === 0) {
				throw new Error("Invalid or missing instruments");
			}
			const audioContext = new OfflineAudioContext(1, 1, 44100);
			const ids = new Set();
			const validationPromises = data.instruments.flatMap((item, index) => {
				if (!Number.isInteger(item.id))                                throw new Error(`Instrument ${index}: invalid id`);
				if (item.id === 0)                                             throw new Error(`Instrument ${index}: id 0 is reserved`);
				if (item.id > maxInstrumentId)                                 throw new Error(`Instrument ${index}: id greater than ${maxInstrumentId}`);
				if (ids.has(item.id))                                          throw new Error(`Instrument ${index}: duplicated id`);
				if (!item.name)                                                throw new Error(`Instrument ${index}: missing name`);
				if ('pan' in item && !InterfaceInstruments.#isPan(item.pan))   throw new Error(`Instrument ${index}: pan must be a number between -1 and 1`);
				if (!Array.isArray(item.strokes) || item.strokes.length === 0) throw new Error(`Instrument ${index}: invalid strokes`);
				if (item.strokes.length > maxStrokes)                          throw new Error(`Instrument ${index}: more than ${maxStrokes} strokes`);
				ids.add(item.id);
				return item.strokes.flatMap((stroke, i) => {
					const fail = (message) => new Error(`Instrument ${index} → stroke ${i}: ${message}`);
					if (!stroke || typeof stroke !== 'object') throw fail('invalid stroke');
					if (!stroke.name)                          throw fail('missing name');
					if (!stroke.icon)                          throw fail('missing icon');
					if (!stroke.sound)                         throw fail('missing sound');
					return [
						InterfaceInstruments.#validateIcon(stroke.icon).catch(error => { throw fail(error.message); }),
						InterfaceInstruments.#validateAudio(stroke.sound, audioContext).catch(error => { throw fail(error.message); }),
					];
				});
			});
			await Promise.all(validationPromises);
			const sounds = Object.fromEntries(
				data.instruments.map(({ id, strokes }) => [id, strokes.map(({ sound }) => sound)])
			);
			data.instruments.forEach(instrument => {
				instrument.strokes = instrument.strokes.map(({ sound, ...stroke }) => stroke);
			});
			const currentLibrary = await libraryReady;
			const defaultInstrument = structuredClone(currentLibrary.instruments[0]);
			const currentSounds = await readLibrarySounds();
			data.instruments.unshift(defaultInstrument);
			sounds[defaultInstrument.id] = currentSounds[defaultInstrument.id];
			this.#pendingImport = { metadata: data, sounds };
			this.#importConfirmDialog.showModal();
		}
		catch (error) {
			if (error.name === 'AbortError') return;
			console.error(error);
			this.#instrumentsDialog.close();
			this.#ui.dialogs.showToast(messages.failure);
		}
	}

	#instrumentsImport(messages) {
		return this.#replaceLibrary(() => writeUserLibrary(this.#pendingImport), messages);
	}

	async #replaceLibrary(write, { failure }) {
		try {
			await write();
		}
		catch {
			this.#ui.dialogs.showToast(failure);
			return;
		}
		document.body.inert = true;
		location.reload();
	}

	static async #validateAudio(dataUrl, audioContext) {
		try {
			const response = await fetch(dataUrl);
			const buffer = await response.arrayBuffer();
			return await audioContext.decodeAudioData(buffer);
		} catch {
			throw new Error('Invalid audio');
		}
	}

	static #isPan(value) {
		return typeof value === 'number' && Math.abs(value) <= 1;
	}

	static async #validateIcon(dataUrl) {
		if (!CSS.supports('mask-image', `url('${dataUrl}')`)) throw new Error('Invalid CSS url');
		return new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = () => reject(new Error('Invalid image'));
			img.src = dataUrl;
		});
	}
}