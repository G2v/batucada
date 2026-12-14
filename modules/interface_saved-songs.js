import { downloadFile, getFileContent } from './interface_files.js';
import { showToast } from './interface_toast.js';
import { normalizeName } from './song-url.js';

export default class InterfaceSavedSongs {
	static #validityMessages = Object.freeze({
		empty:      'invalidEmpty',
		duplicated: 'invalidDuplicated',
	});

	#ui;
	#song;
	#savedSongs;
	#navigation;
	#savedSongsDialog;
	#savedSongsDate;
	#songEditDialog;
	#songEditForm;
	#songEditButton;
	#actionButtons;
	#appMenuButton;

	constructor({ parent, song, savedSongs, navigation }) {
		this.#ui          = parent;
		this.#song        = song;
		this.#savedSongs  = savedSongs;
		this.#navigation  = navigation;

		this.#songEditDialog   = document.querySelector('#song-edit');
		this.#songEditForm     = this.#songEditDialog.querySelector('form');
		this.#actionButtons    = this.#songEditForm.querySelectorAll('button');
		this.#songEditButton   = document.querySelector('[commandfor="song-edit"]');
		this.#savedSongsDialog = document.querySelector('#saved-songs');
		this.#savedSongsDate   = this.#savedSongsDialog.querySelector('time');
		this.#appMenuButton    = document.querySelector('[commandfor="app-menu"]');

		const savedSongsDeleteDialog = this.#savedSongsDialog.querySelector('#saved-songs-delete');

		this.#savedSongsDialog.addEventListener('command',    (event) => this.#savedSongsDialogCommands(event));
		this.#songEditDialog.addEventListener('submit',       (event) => this.#saveEdit(event));
		this.#songEditDialog.addEventListener('command',      (event) => this.#openEdit(event));
		this.#ui.savedSongsSelect.addEventListener('change',  (event) => this.#savedSongSelected(event));
		this.#ui.savedSongsSelect.addEventListener('focusin', (event) => this.#focusDraftOrigin(event));
		this.#ui.savedSongsSelect.addEventListener('keydown', (event) => this.#openEmptyList(event));
		savedSongsDeleteDialog.addEventListener('command',    (event) => this.#confirmDialogCommands(event));
	}

	#savedSongSelected(event) {
		this.#navigation.openSavedSong(event.target.selectedIndex);
	}

	#focusDraftOrigin({ target, relatedTarget }) {
		const select = this.#ui.savedSongsSelect;
		if (select.selectedIndex !== -1 || !(target instanceof HTMLOptionElement) || relatedTarget instanceof HTMLOptionElement) return;
		const { title } = this.#song;
		[...select.options].find(option => option.text === title)?.focus();
	}

	#openEmptyList(event) {
		const select = event.currentTarget;
		if (!['ArrowUp', 'ArrowDown'].includes(event.key) || select.querySelector('option:enabled')) return;
		event.preventDefault();
		if (!select.matches(':open')) select.showPicker();
	}

	#savedSongsDialogCommands(event) {
		const commands = {
			'show-modal': () => this.#updateSavedSongsDate(),
			'--import':   () => this.#savedSongsImport(event.source.dataset),
			'--export':   () => this.#savedSongsExport(),
		};
		commands[event.command]?.();
	}

	#confirmDialogCommands(event) {
		if (event.source.value !== 'delete') return;
		this.#savedSongs.deleteAll().catch(() => showToast(event.source.dataset.failure));
	}

	#openEdit({ command }) {
		if (command !== 'show-modal') return;
		const { elements } = this.#songEditForm;
		const title = this.#song.title;
		const known = this.#savedSongs.has(title);
		elements.name.value = title;
		elements.name.setCustomValidity('');
		elements.copy.hidden   = !known;
		elements.delete.hidden = !known;
	}

	#cancelEdit(messages, invoker = null) {
		return {
			action:  () => this.#savedSongs.undo(),
			success: messages.cancelSuccess,
			failure: messages.cancelFailure,
			invoker,
		};
	}

	async #saveEdit(event) {
		const { dataset: messages, name: action } = event.submitter;
		try {
			if (action === 'share') {
				this.#songEditDialog.close();
				const url = this.#navigation.shareUrl;
				if (navigator.share) {
					try { await navigator.share({ url: url.toString() }); } catch {}
				} else {
					await navigator.clipboard.writeText(url.toString());
					showToast(messages.failure);
				}
				return;
			}
			event.preventDefault();
			const name    = normalizeName(this.#songEditForm.elements.name.value);
			const invalid = this.#savedSongs.validate(action, name);
			if (invalid) return this.#reportNameValidity(invalid);
			this.#actionButtons.forEach(button => button.disabled = true);
			this.#songEditDialog.close();
			await this.#savedSongs.edit(action, name);
			const cancel = this.#cancelEdit(messages, this.#songEditButton);
			showToast(messages.success, cancel);
		}
		catch {
			if (this.#songEditDialog.open) this.#songEditDialog.close();
			showToast(messages.failure);
		}
		finally {
			this.#actionButtons.forEach(button => button.disabled = false);
		}
	}

	#reportNameValidity(status) {
		const input = this.#songEditForm.elements.name;
		const validityMessage = input.dataset[InterfaceSavedSongs.#validityMessages[status]];
		input.setCustomValidity(validityMessage);
		input.reportValidity();
		input.addEventListener('input',    () => input.setCustomValidity(''), { once: true });
		input.addEventListener('focusout', () => input.setCustomValidity(''), { once: true });
	}

	#updateSavedSongsDate() {
		const { lastModified } = this.#savedSongs;
		this.#savedSongsDate.dateTime    = lastModified?.toJSON() ?? '';
		this.#savedSongsDate.textContent = lastModified?.toLocaleString('fr-FR', { hour12: false }) ?? '';
	}

	async #savedSongsExport() {
		const content = JSON.stringify(this.#savedSongs.list, null, 2);
		const date    = this.#savedSongs.lastModified;

		let dateSuffix = '';
		if (date) {
			const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
			dateSuffix = `_${localDate.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')}`;
		}
		const filename = `songs${dateSuffix}.json`;
		if (await downloadFile(filename, content)) this.#savedSongsDialog.close();
	}

	async #savedSongsImport(messages) {
		try {
			const content = await getFileContent();
			this.#savedSongsDialog.close();
			const number = await this.#savedSongs.import(JSON.parse(content));
			const message = number === 0 ? messages.successZero
				: number === 1 ? messages.successOne
				: messages.successOther.replace('{{number}}', number);
			const cancel = number ? this.#cancelEdit(messages, this.#appMenuButton) : null;
			showToast(message, cancel);
		} catch (error) {
			if (error.name === 'AbortError') return;
			showToast(messages.failure);
		}
	}
}
