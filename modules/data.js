import storage from '../config/storage.js';

export async function readData(filename, onResponse = null) {
	const url      = new URL(filename, location.href).href;
	const response = await caches.match(url, { cacheName: storage.dataCache }).catch(() => null)
		?? await readDeployed(url);
	await onResponse?.(response);
	return response;
}

async function readDeployed(url) {
	const networkResponse = await fetch(url);
	if (!networkResponse.ok) return networkResponse;

	const headers = new Headers(networkResponse.headers);
	headers.delete('last-modified');
	return new Response(networkResponse.body, { status: networkResponse.status, headers });
}

export async function writeData(filename, data, addLastModified = true) {
	const cache = await caches.open(storage.dataCache);
	const response = new Response(JSON.stringify(data), {
		status: 200,
		headers: {
			'Content-Type': 'application/json',
			...(addLastModified && { 'Last-Modified': new Date().toUTCString() }),
		},
	});
	await cache.put(filename, response);
	return response;
}

export async function writeAllData(files) {
	const cache   = await caches.open(storage.dataCache);
	const written = [];
	try {
		for (const [filename, data] of Object.entries(files)) {
			const previous = await cache.match(filename);
			await writeData(filename, data);
			written.push([filename, previous]);
		}
	}
	catch (error) {
		await Promise.all(written.map(([filename, previous]) => previous ? cache.put(filename, previous) : cache.delete(filename))).catch(() => {});
		throw error;
	}
}