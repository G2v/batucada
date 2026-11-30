const names = Object.freeze({
	step:       'step',
	volume:     'volume',
	instrument: 'instrument',
});

const tracksLength = 24;

const optionsValues = node => Object.freeze(Array.from(node.options, option => option.value | 0));

const trackTemplate = document.querySelector('template').content.querySelector('.track');
const volumeSlider  = trackTemplate.querySelector(`[name="${names.volume}"]`);
const trackSettings = document.querySelector('#track-settings form').elements;
const barsValues    = optionsValues(trackSettings.bars);
const beatsValues   = optionsValues(trackSettings.beats);
const stepsValues   = optionsValues(trackSettings.steps);
const phraseValues  = optionsValues(trackSettings.phrase);
const phraseLabels  = Object.freeze(Object.fromEntries(
	Array.from(trackSettings.phrase.options, option => [option.value | 0, option.textContent])
));

const maxBars       = Math.max(...barsValues);
const maxBeats      = Math.max(...beatsValues);
const maxSteps      = Math.max(...stepsValues);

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

const { bars, beats, steps, phrase, instrument } = trackTemplate.dataset;
const defaultTrack = Object.freeze({
	bars:       bars       | 0,
	beats:      beats      | 0,
	steps:      steps      | 0,
	phrase:     phrase     | 0,
	instrument: instrument | 0,
});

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
	names,
	resolution,
	tracksLength,
	tempo,
	volume,
	defaultTrack,
	defaultPreferences,
	barsValues,
	beatsValues,
	stepsValues,
	phraseValues,
	phraseLabels,
});