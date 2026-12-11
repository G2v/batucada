export default class InterfaceDialogs {
	#modals      = [];

	constructor() {
		document.addEventListener('command',           (event) => InterfaceDialogs.#transitionNested(event), { capture: true });
		document.addEventListener('cancel',            (event) => InterfaceDialogs.#cancelModal(event), { capture: true });
		document.addEventListener('toggle',            (event) => this.#setModal(event), { capture: true });
		window.navigation.addEventListener('navigate', ({ navigationType }) => navigationType === 'traverse' && this.#closeAll());
	}

	#setModal({ target, newState }) {
		if (target.tagName !== 'DIALOG') return;
		if (newState === 'open') {
			this.#modals.push(target);
			target.returnValue = '';
		} else {
			this.#modals = this.#modals.filter(modal => modal !== target);
			if (target.returnValue !== 'back') this.#closeAll();
		}
	}

	#closeAll() {
		for (const modal of this.#modals.toReversed()) modal.close('back');
	}

	static #transitionNested(event) {
		const { target, command, source } = event;
		const back = command === 'close' && source?.value === 'back';
		if (!target.classList.contains('nested') || (command !== 'show-modal' && !back)) return;
		event.preventDefault();
		document.startViewTransition({
			update: () => back ? target.close('back') : target.showModal(),
			types:  back ? ['nested', 'back'] : ['nested'],
		});
	}

	static #cancelModal(event) {
		if (event.target.closedBy === 'any') return;
		event.preventDefault();
		event.target.close('back');
	}
}