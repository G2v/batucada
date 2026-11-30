export const urlParams = Object.freeze({
	set:    'set',
	volume: 'vol',
	tempo:  'bpm',
	title:  'title',
});

const formatDigits          = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const trackFormatSeparator  = '-';
const trackHeaderLength     = 4;
const trackFormatAllocation = Object.freeze({ base: 9, steps: 9, beats: 9, bars: 9, phrase: 9, reserve: 4 });

export const defaultSetValue = formatDigits[0];
export const maxStrokes      = trackFormatAllocation.base;
export const maxInstrumentId = formatDigits.length - 1;

export function encodeSong(config, { values, song, searchParams }) {
	const urlMap = {
		tempo:   urlParams.tempo,
		title:   urlParams.title,
		sheet:   urlParams.set,
		tracks:  urlParams.set,
		volumes: urlParams.volume,
	};

	const encoders = {
		[urlParams.set]:    () => encodeSet(config, song),
		[urlParams.volume]: () => encodeVolumes(config, song),
		[urlParams.tempo]:  () => song.tempo === config.tempo.default ? '' : `${song.tempo}`,
		[urlParams.title]:  () => song.title,
	};

	const params = new URLSearchParams(searchParams);
	let changed  = false;
	for (const name of new Set(Object.keys(values).map(item => urlMap[item]).filter(Boolean))) {
		const encoded = encoders[name]() || null;
		if (encoded === (params.get(name) || null)) continue;
		if (encoded) params.set(name, encoded);
		else params.delete(name);
		changed = true;
	}
	return changed ? params : null;
}

export function decodeSong(config, searchParams, order = Array.from({ length: config.tracksLength }, (_, id) => id)) {
	const { tracksLength, resolution } = config;
	const param = (key, fallback) => searchParams.get(key) ?? fallback;
	const song  = {
		tempo:   decodeTempo(config, param(urlParams.tempo, config.tempo.default)),
		title:   decodeTitle(searchParams),
		tracks:  [],
		volumes: [],
		sheet:   new Uint8Array(tracksLength * resolution.track),
	};
	decodeSet(config, order, param(urlParams.set, defaultSetValue), song);
	decodeVolumes(config, order, param(urlParams.volume, ''), song);
	return song;
}

export function normalizeName(name) {
	return String(name).replace(/[\s\u200B-\u200D]+/g, ' ').trim();
}

export function decodeTitle(searchParams) {
	return normalizeName(searchParams.get(urlParams.title) ?? '');
}

export function isValidSet(value) {
	return typeof value === 'string' && value.length > 0
		&& [...value].every(char => char === trackFormatSeparator || formatDigits.includes(char));
}

export function isValidTempo(config, tempo) {
	return decodeTempo(config, tempo) === tempo;
}

function encodeSet(config, { tracks, sheet, order }) {
	const emptyValue   = defaultSetValue.repeat(trackHeaderLength);
	const encodedParts = [];

	for (const id of order) {
		const start   = id * config.resolution.track;
		const encoded = encodeTrack(config, tracks[id], sheet.subarray(start, start + config.resolution.track));
		if (encoded === emptyValue) break;
		encodedParts.push(encoded);
	}

	return encodedParts.join(trackFormatSeparator);
}

function decodeSet(config, order, encodedValues, song) {
	const {
		defaultTrack, barsValues, beatsValues, stepsValues, phraseValues,
		tracksLength, resolution: { bar, beat, track: trackSize },
	} = config;

	const allocationKeys = Object.keys(trackFormatAllocation);
	const values         = encodedValues.split(trackFormatSeparator);

	for (let i = 0; i < tracksLength; i++) {
		const id     = order[i];
		const data   = (values[i] || '').padEnd(trackHeaderLength, defaultSetValue);
		const packed = unpack(fromDigits(data.slice(1, trackHeaderLength), formatDigits), trackFormatAllocation, allocationKeys);
		const base   = BigInt(packed.base + 2);
		const track  = {
			bars:       fromCode(packed.bars,   barsValues,   defaultTrack.bars),
			beats:      fromCode(packed.beats,  beatsValues,  defaultTrack.beats),
			steps:      fromCode(packed.steps,  stepsValues,  defaultTrack.steps),
			phrase:     fromCode(packed.phrase, phraseValues, defaultTrack.phrase),
			instrument: fromDigits(data.slice(0, 1), formatDigits),
		};
		song.tracks[id] = track;

		const start     = id * trackSize;
		let sheetNumber = toBigInt(data.slice(trackHeaderLength), formatDigits);
		for (let barIndex = 0; barIndex < track.bars && sheetNumber > 0n; barIndex++) {
			for (let beatIndex = 0; beatIndex < track.beats && sheetNumber > 0n; beatIndex++) {
				for (let stepIndex = 0; stepIndex < track.steps && sheetNumber > 0n; stepIndex++) {
					song.sheet[start + barIndex * bar + beatIndex * beat + stepIndex] = Number(sheetNumber % base);
					sheetNumber /= base;
				}
			}
		}
	}
}

function encodeTrack(config, track, trackSheet) {
	const { steps: defaultSteps, beats: defaultBeats, bars: defaultBars, phrase: defaultPhrase } = config.defaultTrack;
	const strokes = readStrokes(config, track, trackSheet);
	const base    = Math.max(1, ...strokes) + 1;

	const params = {
		base:    base - 2,
		steps:   toCode(track.steps,  defaultSteps),
		beats:   toCode(track.beats,  defaultBeats),
		bars:    toCode(track.bars,   defaultBars),
		phrase:  toCode(track.phrase, defaultPhrase),
		reserve: 0,
	};
	const packed = BigInt(pack(params, trackFormatAllocation));

	return formatDigits[track.instrument]
		+ toDigits(packed, formatDigits).padStart(trackHeaderLength - 1, formatDigits[0])
		+ encodeSheet(strokes, base, formatDigits);
}

function readStrokes({ resolution: { bar, beat } }, track, trackSheet) {
	const strokes = [];
	for (let barIndex = 0; barIndex < track.bars; barIndex++) {
		const barOffset = barIndex * bar;
		for (let beatIndex = 0; beatIndex < track.beats; beatIndex++) {
			const beatOffset = barOffset + (beatIndex * beat);
			for (let stepIndex = 0; stepIndex < track.steps; stepIndex++) {
				strokes.push(trackSheet[beatOffset + stepIndex]);
			}
		}
	}
	return strokes;
}

function encodeSheet(strokes, base, digits) {
	const bigBase = BigInt(base);
	let number = 0n;
	for (let index = strokes.length - 1; index >= 0; index--) {
		number = number * bigBase + BigInt(strokes[index]);
	}
	return toDigits(number, digits);
}

function encodeVolumes({ volume }, { volumes, order }) {
	const defaultVolume = formatDigits[volume.default];
	return order.map(id => formatDigits[volumes[id]]).join('').replace(new RegExp(`${defaultVolume}+$`), '');
}

function decodeVolumes(config, order, encodedValues, song) {
	const { tracksLength, volume } = config;
	const defaultVolume = formatDigits[volume.default];
	for (let index = 0; index < tracksLength; index++) {
		const encodeVolume = (index < encodedValues.length) ? encodedValues[index] : defaultVolume;
		const decoded      = formatDigits.indexOf(encodeVolume);
		song.volumes[order[index]] = (decoded >= 0 && decoded <= volume.max) ? decoded : volume.default;
	}
}

function decodeTempo({ tempo: { default: defaultTempo, min, max, step } }, value) {
	const tempo = Number(value);
	if (!Number.isFinite(tempo)) return defaultTempo;
	const snapped = min + Math.round((tempo - min) / step) * step;
	return Math.min(max, Math.max(min, snapped));
}

function toCode(value, defaultValue) {
	return value === defaultValue ? 0 : value;
}

function fromCode(code, values, defaultValue) {
	return code && values.includes(code) ? code : defaultValue;
}

function pack(values, allocation) {
	const keys = Object.keys(allocation);
	let packed = 0;
	for (let i = keys.length - 1; i >= 0; i--) {
		packed = packed * allocation[keys[i]] + values[keys[i]];
	}
	return packed;
}

function unpack(value, allocation, keys) {
	const result = {};
	for (const key of keys) {
		const base = allocation[key];
		result[key] = value % base;
		value = (value / base) | 0;
	}
	return result;
}

function toDigits(number, digits) {
	const base = BigInt(digits.length);
	let result = '';
	while (number > 0n) {
		result = digits[Number(number % base)] + result;
		number /= base;
	}
	return result;
}

function fromDigits(string, digits) {
	let number = 0;
	for (const char of string) number = number * digits.length + digits.indexOf(char);
	return Math.max(number, 0);
}

function toBigInt(string, digits) {
	const base = BigInt(digits.length);
	let number = 0n;
	for (const char of string) number = number * base + BigInt(digits.indexOf(char));
	return number > 0n ? number : 0n;
}