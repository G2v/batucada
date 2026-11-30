import storage from '../config/storage.js';
import { readData, writeAllData } from './data.js';

const url     = new URL(storage.instrumentsMetadataFile, location.href).href;
const network = fetch(url);
const custom  = caches?.match(url, { cacheName: storage.dataCache }).catch(() => null);

export const libraryReady = (async () => {
	const cached = await custom;
	if (cached) {
		network.then(response => response.body?.cancel()).catch(() => {});
		return cached.json();
	}
	const response = await network;
	if (!response.ok) throw new Error(`${url} ${response.status}`);
	return response.json();
})();

libraryReady.catch(() => {});

export async function readLibrarySounds() {
	const response = await readData(storage.instrumentsSoundsFile);
	return response.json();
}

export async function hasUserLibrary() {
	return Boolean(await custom);
}

export function writeUserLibrary({ metadata, sounds }) {
	return writeAllData({
		[storage.instrumentsSoundsFile]:   sounds,
		[storage.instrumentsMetadataFile]: metadata,
	});
}

export async function deleteUserLibrary() {
	const cache = await caches.open(storage.dataCache);
	await cache.delete(storage.instrumentsSoundsFile);
	await cache.delete(storage.instrumentsMetadataFile);
}
