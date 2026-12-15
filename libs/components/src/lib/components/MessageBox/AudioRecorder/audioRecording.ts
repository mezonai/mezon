const RECORDING_MIME_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'];

export type AudioRecording = {
	result: Promise<Blob | null>;
	stop: () => void;
	cancel: () => void;
};

export function createAudioRecording(stream: MediaStream): AudioRecording {
	const mimeType = RECORDING_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
	const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
	const chunks: Blob[] = [];
	let recordedMimeType = recorder.mimeType || mimeType || '';
	let settled = false;
	let resolveResult!: (blob: Blob | null) => void;
	const result = new Promise<Blob | null>((resolve) => {
		resolveResult = resolve;
	});

	const finish = (blob: Blob | null) => {
		if (settled) return;
		settled = true;
		recorder.ondataavailable = null;
		recorder.onstop = null;
		recorder.onstart = null;
		recorder.onerror = null;
		stream.getTracks().forEach((track) => track.stop());
		resolveResult(blob);
	};

	recorder.onstart = () => {
		recordedMimeType = recorder.mimeType || recordedMimeType;
	};
	recorder.ondataavailable = ({ data }) => {
		if (data.size) chunks.push(data);
	};
	recorder.onstop = () => {
		// Some browsers clear recorder.mimeType on stop; the chunks retain the actual format.
		const type = chunks.find((chunk) => chunk.type)?.type || recordedMimeType;
		finish(chunks.length ? new Blob(chunks, { type }) : null);
	};
	recorder.onerror = () => finish(null);

	const cancel = () => {
		finish(null);
		if (recorder.state !== 'inactive') recorder.stop();
	};

	try {
		recorder.start();
	} catch (error) {
		cancel();
		throw error;
	}

	return {
		result,
		stop: () => {
			if (!settled && recorder.state !== 'inactive') {
				recordedMimeType = recorder.mimeType || recordedMimeType;
				recorder.stop();
			}
		},
		cancel
	};
}
