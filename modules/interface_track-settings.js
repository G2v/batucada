export default class InterfaceTrackSettings {
	static #fields = Object.freeze(['bars', 'beats', 'steps', 'phrase']);

	#ui;
	#song;
	#form;
	#track;
	#trackPositionText;

	constructor({ parent, config, song }) {
		this.#ui   = parent;
		this.#song = song;

		const dialog = document.querySelector('#track-settings');
		this.#form              = dialog.querySelector('form');
		this.#trackPositionText = dialog.querySelector('h2 span');

		const { elements } = this.#form;
		const options = Array.from({ length: config.tracksLength - 1 }, (_, i) => new Option(i + 2));
		elements.position.firstElementChild.after(...options);

		elements.delete.addEventListener('change', () => this.#toggleFields());
		dialog.addEventListener('submit',          () => this.#setTrack());
		dialog.addEventListener('command',         (event) => this.#showTrackSettings(event));
	}

	#showTrackSettings({ command, source }) {
		if (command !== 'show-modal') return;
		const { elements } = this.#form;
		const track       = this.#ui.getTrack(source);
		const index       = this.#ui.getTrackIndex(track);
		const { order, activeTracks } = this.#song;
		const position    = order.indexOf(index);
		const isLastTrack = this.#song.isEmpty(index);
		const filledCount = activeTracks.length - (this.#song.isEmpty(activeTracks.at(-1)) ? 1 : 0);

		for (const option of elements.position.options) {
			option.hidden = isLastTrack ? option.index !== position : option.index >= filledCount;
		}
		for (const key of InterfaceTrackSettings.#fields) {
			elements[key].value = this.#song.tracks[index][key];
		}

		this.#track                         = track;
		this.#trackPositionText.textContent = position + 1;
		elements.position.selectedIndex     = position;
		elements.delete.checked             = false;
		this.#toggleFields();
	}

	#setTrack() {
		const { elements } = this.#form;
		const trackIndex = this.#ui.getTrackIndex(this.#track);

		if (elements.delete.checked) {
			this.#ui.trashTrack(trackIndex);
			return;
		}

		const { order, tracks } = this.#song;
		const newPosition = elements.position.selectedIndex;
		const changes = {};
		for (const key of InterfaceTrackSettings.#fields) {
			const value = Number(elements[key].value);
			if (tracks[trackIndex][key] !== value) changes[key] = value;
		}
		const hasChanges = Object.keys(changes).length > 0;
		const currentPosition = order.indexOf(trackIndex);
		const isMoved = newPosition !== currentPosition;
		const targetIndex = newPosition > currentPosition
			? order[newPosition + 1] ?? null
			: order[newPosition];
		if (!hasChanges && !isMoved) return;

		this.#ui.startTrackTransition(() => {
			if (isMoved) this.#song.moveTrack(trackIndex, targetIndex);
			if (hasChanges) this.#song.setTrack(trackIndex, changes);
		}, this.#ui.tracks[order[Math.min(newPosition, currentPosition)]], isMoved ? this.#track : null);
	}

	#toggleFields() {
		const disabled = this.#form.elements.delete.checked;
		for (const select of this.#form.querySelectorAll('select')) select.disabled = disabled;
	}
}
