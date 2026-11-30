export default class InterfaceTrackSettings {
	#ui;
	#song;
	#track;
	#barsSelect;
	#beatsSelect;
	#stepsSelect;
	#phraseSelect;
	#positionSelect;
	#deleteCheckbox;
	#trackPositionText;

	constructor({ parent, config, song }) {
		this.#ui   = parent;
		this.#song = song;

		const dialog = document.querySelector('#track-settings');
		this.#trackPositionText = dialog.querySelector('h2 span');

		const { elements } = dialog.querySelector('form');
		this.#barsSelect     = elements.bars;
		this.#beatsSelect    = elements.beats;
		this.#stepsSelect    = elements.steps;
		this.#phraseSelect   = elements.phrase;
		this.#positionSelect = elements.position;
		this.#deleteCheckbox = elements.delete;

		const options = Array.from({ length: config.tracksLength - 1 }, (_, i) => new Option(i + 2));
		this.#positionSelect.firstElementChild.after(...options);

		this.#deleteCheckbox.addEventListener('change', () => this.#toggleFields());
		dialog.addEventListener('submit',               () => this.#setTrack());
		dialog.addEventListener('command',              (event) => this.#showTrackSettings(event));
	}

		#showTrackSettings({ command, source }) {
		if (command !== 'show-modal') return;
		const track       = this.#ui.getTrack(source);
		const index       = this.#ui.getTrackIndex(track);
		const { order, activeTracks } = this.#song;
		const { bars, beats, steps, phrase } = this.#song.tracks[index];
		const position    = order.indexOf(index);
		const isLastTrack = this.#song.isEmpty(index);
		const filledCount = activeTracks.length - (this.#song.isEmpty(activeTracks.at(-1)) ? 1 : 0);

		for (const option of this.#positionSelect.options) {
			option.hidden = isLastTrack ? option.index !== position : option.index >= filledCount;
		}

		this.#track                         = track;
		this.#trackPositionText.textContent = position + 1;
		this.#barsSelect.value              = bars;
		this.#beatsSelect.value             = beats;
		this.#stepsSelect.value             = steps;
		this.#phraseSelect.value            = phrase;
		this.#positionSelect.selectedIndex  = position;
		this.#deleteCheckbox.checked        = false;
		this.#toggleFields();
	}

		#setTrack() {
		const trackIndex = this.#ui.getTrackIndex(this.#track);

		if (this.#deleteCheckbox.checked) {
			this.#ui.trashTrack(trackIndex);
			return;
		}

		const { order, tracks } = this.#song;
		const newPosition = this.#positionSelect.selectedIndex;
		const fields = {
			bars:   this.#barsSelect.value,
			beats:  this.#beatsSelect.value,
			steps:  this.#stepsSelect.value,
			phrase: this.#phraseSelect.value,
		};
		const changes = {};
		for (const [key, newValue] of Object.entries(fields)) {
			if (tracks[trackIndex][key] !== Number(newValue)) changes[key] = Number(newValue);
		}
		const hasChanges  = Object.keys(changes).length > 0;
		const currentPosition = order.indexOf(trackIndex);
		const isMoved = newPosition !== currentPosition;
		const targetIndex = newPosition > currentPosition
			? order[newPosition + 1] ?? null
			: order[newPosition];
		if (!hasChanges && !isMoved) return;

		this.#ui.startTrackTransition(() => {
			if (isMoved) this.#song.moveTrack(trackIndex, targetIndex);
			if (hasChanges) this.#song.setTrack(trackIndex, changes);
		}, isMoved ? this.#track : null);
	}

		#toggleFields() {
		const disabled = this.#deleteCheckbox.checked;
		for (const select of [this.#barsSelect, this.#beatsSelect, this.#stepsSelect, this.#phraseSelect, this.#positionSelect]) {
			select.disabled = disabled;
		}
	}
}
