import { config }       from './build-config.js';
import { libraryReady } from './instruments.js';

export function buildStyles() {
	const stylesheet = new CSSStyleSheet();
	document.adoptedStyleSheets.push(stylesheet);

	return libraryReady.then(({ instruments }) => {
		const [first, ...rest] = instruments;
		const step   = `[name="${config.names.step}"]`;
		const quoted = value => `"${CSS.escape(value)}"`;
		const white  = icon => {
			const svg = new DOMParser().parseFromString(decodeURIComponent(icon.slice(icon.indexOf(',') + 1)), 'image/svg+xml').documentElement;
			svg.innerHTML = `<filter id="w"><feFlood flood-color="white"/><feComposite in2="SourceAlpha" operator="in"/></filter><g filter="url(#w)">${svg.innerHTML}</g>`;
			return `data:image/svg+xml,${encodeURIComponent(svg.outerHTML)}`;
		};
		const icons  = [
			{ selector: `.track ${step}:not([value="0"])`, icon: first.strokes[0].icon },
			...rest.flatMap(({ id, strokes }) => strokes.map(({ icon }, j) => ({ selector: `.track[data-instrument=${quoted(id)}] ${step}[value="${j + 1}"]`, icon }))),
		].filter(({ icon }) => /^data:image\/svg\+xml,/.test(icon));
		const groups = Map.groupBy(icons, ({ icon }) => icon);
		stylesheet.replaceSync([...groups].map(([icon, list]) => `${list.map(({ selector }) => selector).join(', ')} { --icon: url(${quoted(white(icon))}) }`).join(' '));
	});
}

let masterTrack = null;

function buildMasterTrack(template) {
	const { resolution, names } = config;
	const track = template.cloneNode(true);
	const extend = [
		{ node: track.querySelector('.beat'), count: resolution.maxBeats },
		{ node: track.querySelector('.bar'),  count: resolution.maxBars  },
	];

	for (const element of [track, ...track.querySelectorAll('[data-template]')]) {
		for (const key in element.dataset) {
			if (key.startsWith('template')) delete element.dataset[key];
		}
	}

	for (const { node, count } of extend) {
		const parent = node.parentNode;
		const label = node.ariaLabel.replace(/\s*\d+$/, '');
		for (let index = 1; index < count; index++) {
			const clone = node.cloneNode(true);
			clone.ariaLabel = `${label} ${index + 1}`;
			parent.appendChild(clone);
		}
	}

	const steps = track.querySelectorAll(`[name="${names.step}"]`);
	steps.forEach((step, index) => { step.tabIndex = index ? -1 : 0; });

	return track;
}

export function buildTracks(template, start, end = config.tracksLength) {
	const { names } = config;

	masterTrack ??= buildMasterTrack(template);

	const nodes = { tracks: [], instruments: [], volumes: [], steps: [] };
	const fragment = new DocumentFragment();

	for (let count = end - start; count > 0; count--) {
		const track = masterTrack.cloneNode(true);
		nodes.tracks.push(track);
		nodes.instruments.push(track.querySelector(`[name="${names.instrument}"]`));
		nodes.volumes.push(track.querySelector(`[name="${names.volume}"]`));
		nodes.steps.push(...track.querySelectorAll(`[name="${names.step}"]`));
		fragment.appendChild(track);
	}

	return { nodes, fragment };
}

export function buildInstruments(nodes) {
	return libraryReady.then(({ instruments }) => {
		const values = instruments.slice(1);
		nodes.instruments.forEach((select, index) => {
			select.append(...values.map(({ name, id }) => new Option(name, id)));
			select.value = nodes.tracks[index].dataset.instrument;
		});
	});
}