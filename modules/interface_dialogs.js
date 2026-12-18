export default class InterfaceDialogs {
	constructor() {
		document.addEventListener('cancel',            (event) => InterfaceDialogs.#cancelModal(event), { capture: true });
		document.addEventListener('toggle',            (event) => InterfaceDialogs.#setModal(event), { capture: true });
		window.navigation.addEventListener('navigate', ({ navigationType }) => navigationType === 'traverse' && InterfaceDialogs.#closeAll());
	}

	static #setModal({ target, newState }) {
		if (target.tagName !== 'DIALOG') return;
		if (newState === 'open') target.returnValue = '';
		else if (target.returnValue !== 'back') InterfaceDialogs.#closeAll();
	}

	static #closeAll() {
		for (const modal of [...document.querySelectorAll('dialog[open]')].reverse()) modal.close('back');
	}

	static #cancelModal(event) {
		if (event.target.closedBy === 'any') return;
		event.preventDefault();
		event.target.close('back');
	}
}