const tracksLength = 24;

const optionsValues = node => Object.freeze(Array.from(node.options, option => option.value | 0));

const trackTemplate = document.querySelector('template').content.querySelector('.track');
const volumeSlider  = trackTemplate.querySelector('[name="volume"]');
const trackSettings = document.querySelector('#track-settings form').elements;
const trackValues   = Object.freeze(Object.fromEntries(
	['bars', 'beats', 'steps', 'phrase'].map(key => [key, optionsValues(trackSettings[key])])
));
const phraseLabels  = Object.freeze(Object.fromEntries(
	Array.from(trackSettings.phrase.options, option => [option.value | 0, option.textContent])
));

const maxBars       = Math.max(...trackValues.bars);
const maxBeats      = Math.max(...trackValues.beats);
const maxSteps      = Math.max(...trackValues.steps);

const tempoSlider = document.querySelector('#tempo input');
const tempo       = Object.freeze({
	default: tempoSlider.value | 0,
	min:     tempoSlider.min   | 0,
	max:     tempoSlider.max   | 0,
	step:    tempoSlider.step  | 0 || 1,
});

const volume = Object.freeze({
	default: volumeSlider.value | 0,
	max:     volumeSlider.max   | 0,
});

const defaultTrack = Object.freeze(Object.fromEntries(
	[...Object.keys(trackValues), 'instrument'].map(key => [key, trackTemplate.dataset[key] | 0])
));

const resolution = Object.freeze({
	beat:  maxSteps,
	bar:   maxSteps * maxBeats,
	track: maxSteps * maxBeats * maxBars,
	maxBars, maxBeats,
});

const defaultPreferences = Object.freeze(Object.fromEntries(
	Array.from(document.querySelector('#preferences form').elements, ({ name, options }) => {
		const { value } = Array.from(options).find(option => option.defaultSelected) ?? options[0];
		return [name, Number.isNaN(Number(value)) ? value : Number(value)];
	})
));

export const config = Object.freeze({
	resolution,
	tracksLength,
	tempo,
	volume,
	defaultTrack,
	defaultPreferences,
	trackValues,
	phraseLabels,
});