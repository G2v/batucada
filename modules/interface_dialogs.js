document.addEventListener('cancel',     cancelModal, { capture: true });
document.addEventListener('toggle',     setModal,    { capture: true });
navigation.addEventListener('navigate', ({ navigationType, info }) => (navigationType === 'traverse' || info?.action === 'decodeAll') && closeAll());

function setModal({ target, newState }) {
	if (target.tagName !== 'DIALOG') return;
	if (newState === 'open') target.returnValue = '';
	else if (target.returnValue !== 'back') closeAll();
}

function closeAll() {
	for (const modal of [...document.querySelectorAll('dialog[open]')].reverse()) modal.close('back');
}

function cancelModal(event) {
	if (event.target.closedBy === 'any') return;
	event.preventDefault();
	event.target.close('back');
}
