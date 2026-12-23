const lookAhead   = 0.15;
const startDelay  = 0.05;

let timer           = null;
let tempo           = null;
let sheet           = new Uint8Array(0);
let config          = null;
let tracks          = [];
let origin          = null;
let beatCounter     = 0;
let phraseCounter   = 0;
let workerSyncDelta = 0;


self.onmessage = ({ data: { action, payload } }) => {
	switch (action) {
		case 'config': config = payload; break;
		case 'song':   ({ tracks, tempo, sheet } = payload); break;
		case 'start':  start(payload); break;
		case 'stop':   stop(); break;
		case 'sync':   workerSyncDelta = (payload * 1000) - performance.now(); break;
	}
};

function start(time) {
	if (timer !== null) return;
	const startTime = time + startDelay;
	origin = time;
	beatCounter = 0;
	phraseCounter = 1;
	workerSyncDelta = (time * 1000) - performance.now();
	scheduler(startTime);
}

function stop() {
	clearTimeout(timer);
	timer = null;
}

function scheduler(nextTickTime) {
	if (!updatePhrase()) {
		timer = null;
		return self.postMessage({ action: 'stop', origin });
	}

	const notes = [];
	const secondsPerBeat = 60 / tempo;

	for (const { id, instrument, bars, beats, steps, phrase } of tracks) {
		const totalBeats = bars * beats;
		if (phrase !== phraseCounter || (phrase !== 0 && beatCounter >= totalBeats)) continue;

		const barCount = Math.floor((beatCounter % totalBeats) / beats);
		const beatIndex = (barCount * config.resolution.maxBeats) + (beatCounter % beats);
		const beatOffset = (id * config.resolution.track) + (beatIndex * config.resolution.beat);
		const secondsPerStep = secondsPerBeat / steps;

		for (let stepOffset = 0; stepOffset < steps; stepOffset++) {
			const stepIndex = beatOffset + stepOffset;
			notes.push(nextTickTime + (stepOffset * secondsPerStep), sheet[stepIndex], instrument, id, stepIndex);
		}
	}

	const beat = new Float64Array(notes);
	self.postMessage({ action: 'beat', payload: beat, origin }, [beat.buffer]);
	beatCounter++;
	scheduleNext(nextTickTime + secondsPerBeat);
}

function phraseLength(phrase) {
	const length = Math.max(0, ...tracks.filter(track => track.phrase === phrase).map(track => track.bars * track.beats));
	return (phrase === 0 && length) ? Infinity : length;
}

function updatePhrase() {
	while (beatCounter >= phraseLength(phraseCounter)) {
		if (phraseCounter === 0) return false;
		const nextPhrase = Math.min(...tracks.filter(track => track.phrase > phraseCounter).map(track => track.phrase));
		if (nextPhrase !== Infinity) phraseCounter = nextPhrase;
		else if (phraseLength(0)) phraseCounter = 0;
		else return false;
		beatCounter = 0;
	}
	return true;
}

function scheduleNext(targetTime) {
	const delay = targetTime * 1000 - workerSyncDelta - performance.now() - (lookAhead * 1000);
	timer = setTimeout(() => scheduler(targetTime), Math.max(0, delay));
}