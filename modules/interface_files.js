export async function downloadFile(filename, content) {
	try {
		const handle = await window.showSaveFilePicker({
			startIn: 'downloads',
			suggestedName: filename,
			types: [{ accept: { 'application/json': ['.json'] } }],
		});
		const writable = await handle.createWritable();
		await writable.write(content);
		await writable.close();
		return true;
	}
	catch (error) {
		if (error.name === 'AbortError') return false;
		const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
		Object.assign(document.createElement('a'), { download: filename, href: url }).click();
		setTimeout(() => URL.revokeObjectURL(url), 0);
		return true;
	}
}

export function getFileContent() {
	const { promise, resolve, reject } = Promise.withResolvers();
	const input = document.createElement('input');
	input.type = 'file';
	input.accept = '.json';
	input.addEventListener('cancel', () => reject(new DOMException('', 'AbortError')), { once: true });
	input.addEventListener('change', () => input.files[0].text().then(resolve, () => reject(new Error('read failed'))), { once: true });
	input.click();
	return promise;
}
