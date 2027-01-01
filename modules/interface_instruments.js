import { downloadFile, getFileContent } from './interface_files.js';
import { showToast } from './interface_toast.js';
import { emptyInstrument, maxStrokes, maxInstrumentId } from './song-url.js';
import { libraryReady, readLibrarySounds, hasUserLibrary, writeUserLibrary, deleteUserLibrary, iconText } from './instruments.js';

export default class InterfaceInstruments {
	static #format = 1;

	#instrumentsDialog;
	#instrumentsLibraryName;
	#instrumentsRestoreButton;
	#importConfirmDialog;
	#pendingImport = null;

	constructor() {
		this.#instrumentsDialog        = document.querySelector('#instruments');
		this.#instrumentsLibraryName   = this.#instrumentsDialog.querySelector('p span');
		this.#instrumentsRestoreButton = this.#instrumentsDialog.querySelector('[commandfor="instruments-restore"]');
		this.#importConfirmDialog      = this.#instrumentsDialog.querySelector('#instruments-import');

		const restoreConfirmDialog = this.#instrumentsDialog.querySelector('#instruments-restore');

		this.#importConfirmDialog.addEventListener('command', (event) => this.#confirmDialogCommands(event));
		this.#importConfirmDialog.addEventListener('close',   () => this.#pendingImport = null);
		restoreConfirmDialog.addEventListener('command',      (event) => this.#confirmDialogCommands(event));
		this.#instrumentsDialog.addEventListener('command',   (event) => this.#instrumentsDialogCommands(event));
	}

	#instrumentsDialogCommands(event) {
		const commands = {
			'show-modal': () => this.#updateLibraryName(),
			'--export':   () => this.#instrumentsExport(),
			'--import':   () => this.#libraryCheck(event.source.dataset),
		};
		commands[event.command]?.();
	}

	async #updateLibraryName() {
		const library = await libraryReady;
		this.#instrumentsLibraryName.textContent = `${library.name} ${library.version}`;
		this.#instrumentsRestoreButton.hidden = !await hasUserLibrary();
	}

	#confirmDialogCommands({ source }) {
		const writes = {
			import:  () => writeUserLibrary(this.#pendingImport),
			restore: deleteUserLibrary,
		};
		if (writes[source.value]) this.#replaceLibrary(writes[source.value], source.dataset);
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

	async #libraryCheck(messages) {
		try {
			const content = await getFileContent();
			const data = JSON.parse(content);
			if (!data || typeof data !== 'object') throw new Error('Invalid file');
			if (!data.name)                        throw new Error("Missing 'name' property");
			if (!data.version)                     throw new Error("Missing 'version' property");
			if (data.format !== InterfaceInstruments.#format) {
				throw new Error(`Unsupported format: expected ${InterfaceInstruments.#format}`);
			}
			if (!Array.isArray(data.instruments) || data.instruments.length === 0) {
				throw new Error('Invalid or missing instruments');
			}
			const audioContext = new OfflineAudioContext(1, 1, 44100);
			const ids = new Set();
			const validationPromises = data.instruments.flatMap((item, index) => {
				const where = `Instrument ${index + 1}${Number.isInteger(item.id) ? ` (id ${item.id})` : ''}`;
				if (!Number.isInteger(item.id))                                throw new Error(`${where}: invalid id`);
				if (item.id === emptyInstrument)                               throw new Error(`${where}: id ${emptyInstrument} is reserved`);
				if (item.id > maxInstrumentId)                                 throw new Error(`${where}: id greater than ${maxInstrumentId}`);
				if (ids.has(item.id))                                          throw new Error(`${where}: duplicated id`);
				if (!item.name)                                                throw new Error(`${where}: missing name`);
				if ('pan' in item && !InterfaceInstruments.#isPan(item.pan))   throw new Error(`${where}: pan must be a number between -1 and 1`);
				if (!Array.isArray(item.strokes) || item.strokes.length === 0) throw new Error(`${where}: invalid strokes`);
				if (item.strokes.length > maxStrokes)                          throw new Error(`${where}: more than ${maxStrokes} strokes`);
				ids.add(item.id);
				return item.strokes.flatMap((stroke, i) => {
					const fail = message => new Error(`${where} → stroke ${i + 1}: ${message}`);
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
			const sounds = {};
			for (const instrument of data.instruments) {
				sounds[instrument.id] = instrument.strokes.map(({ sound }) => sound);
				instrument.strokes    = instrument.strokes.map(({ sound, ...stroke }) => stroke);
			}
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
			showToast(messages.failure);
		}
	}

	async #replaceLibrary(write, { failure }) {
		try {
			await write();
		}
		catch {
			showToast(failure);
			return;
		}
		document.body.inert = true;
		location.reload();
	}

	static #validateAudio(dataUrl, audioContext) {
		return fetch(dataUrl)
			.then(response => response.arrayBuffer())
			.then(buffer => audioContext.decodeAudioData(buffer))
			.catch(() => { throw new Error('Invalid audio'); });
	}

	static #isPan(value) {
		return typeof value === 'number' && Math.abs(value) <= 1;
	}

	static async #validateIcon(dataUrl) {
		if (!/^data:image\/svg\+xml[;,]/.test(dataUrl)) throw new Error('Not an SVG data url');
		try { iconText(dataUrl); } catch { throw new Error('Invalid encoding'); }
		const img = new Image();
		img.src = dataUrl;
		await img.decode().catch(() => { throw new Error('Invalid image'); });
	}
}