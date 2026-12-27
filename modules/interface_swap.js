export default class InterfaceSwap {
	static #swapClass     = 'swap';
	static #overClass     = 'over';
	static #trashClass    = 'trash';
	static #dropzoneClass = 'dropzone';

	#ui;
	#song;
	#trashZone;
	#endDropZone;

	constructor({ parent, song }) {
		this.#ui                = parent;
		this.#song              = song;
		this.#trashZone         = document.querySelector('#trash');
		this.#endDropZone       = document.querySelector('tfoot .dropzone');

		this.#ui.container.addEventListener('dragstart', (event) => this.#handleDragStart(event));
		this.#ui.container.addEventListener('dragenter', (event) => this.#handleDragEnter(event));
		this.#ui.container.addEventListener('dragover',  (event) => this.#handleDragOver(event));
		this.#ui.container.addEventListener('dragleave', (event) => this.#handleDragLeave(event));
		this.#ui.container.addEventListener('dragend',   () => this.#handleDragEnd());
		this.#ui.container.addEventListener('drop',      (event) => this.#handleDrop(event));
	}

	#handleDragStart({ target, dataTransfer }) {
		const track = this.#ui.getTrack(target);
		if (!track) return;
		const index = this.#ui.getTrackIndex(track);
		if (!this.#song.isEmpty(index)) this.#ui.container.classList.add(InterfaceSwap.#swapClass);
		this.#ui.container.classList.add(InterfaceSwap.#trashClass);
		dataTransfer.setData('text/plain', index);
		dataTransfer.effectAllowed = 'move';
	}

	#handleDragOver(event) {
		if (this.#isDropZone(event.target)) event.preventDefault();
	}

	#handleDragEnter({ target }) {
		if (this.#isDropZone(target)) target.classList.add(InterfaceSwap.#overClass);
	}

	#handleDragLeave({ target }) {
		target.classList.remove(InterfaceSwap.#overClass);
	}

	#handleDragEnd() {
		this.#ui.container.classList.remove(InterfaceSwap.#swapClass, InterfaceSwap.#trashClass);
	}

	#handleDrop({ target, dataTransfer }) {
		target.classList.remove(InterfaceSwap.#overClass);
		const targetTrack = this.#ui.getTrack(target);
		const sourceIndex = Number(dataTransfer.getData('text/plain'));

		if (target === this.#endDropZone) this.#moveTrack(sourceIndex, null);
		else if (targetTrack) this.#moveTrack(sourceIndex, this.#ui.getTrackIndex(targetTrack));
		else this.#ui.trashTrack(sourceIndex);
	}

	#moveTrack(sourceIndex, targetIndex) {
		const { order } = this.#song;
		if (sourceIndex === targetIndex || (order[order.indexOf(sourceIndex) + 1] ?? null) === targetIndex) return;
		const first = targetIndex !== null && order.indexOf(targetIndex) < order.indexOf(sourceIndex) ? targetIndex : sourceIndex;
		this.#ui.startTrackTransition(() => this.#song.moveTrack(sourceIndex, targetIndex), this.#ui.tracks[first], this.#ui.tracks[sourceIndex]);
	}

	#isDropZone(target) {
		return this.#ui.container.classList.contains(InterfaceSwap.#swapClass)
			&& target.classList.contains(InterfaceSwap.#dropzoneClass)
			|| target === this.#trashZone;
	}
}