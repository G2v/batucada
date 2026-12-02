const toast        = document.querySelector('#toast');
const toastMessage = toast.querySelector('p');
const cancelButton = toast.querySelector('[name="cancel"]');

let pendingCancel = null;
let returnFocus   = null;

cancelButton.addEventListener('click', cancelToast);
toast.addEventListener('animationend', () => toast.hidePopover());
toast.addEventListener('toggle',       clearCancel);
toast.addEventListener('beforetoggle', restoreFocus);

export function showToast(message, cancel = null) {
	pendingCancel = cancel;
	toast.toggleAttribute('data-cancel', !!cancel);
	toast.hidePopover();
	returnFocus = document.activeElement;
	toast.getAnimations();
	toast.showPopover(cancel?.invoker && { source: cancel.invoker });
	requestAnimationFrame(() => toastMessage.textContent = message);
}

async function cancelToast() {
	if (!pendingCancel) return;
	const { action, success, failure, invoker } = pendingCancel;
	toast.hidePopover();
	invoker?.focus();
	try {
		await action();
		showToast(success);
	} catch {
		showToast(failure);
	}
}

function clearCancel({ newState }) {
	if (newState === 'closed') pendingCancel = null;
}

function restoreFocus({ newState }) {
	if (newState === 'closed' && toast.matches(':focus-within')) returnFocus.focus();
}
