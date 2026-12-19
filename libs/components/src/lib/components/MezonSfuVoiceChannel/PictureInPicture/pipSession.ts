export type PipOpenedBy = 'user' | 'auto';
export type PipDismissal = 'until-return' | 'until-share-ends';

export const PIP_RETURN_WINDOW_MS = 1000;

export class CallSight {
	private lost = false;

	regains(returnedToApp: boolean, callInView: boolean) {
		const regained = callInView && (returnedToApp || this.lost);
		this.lost = !callInView;
		return regained;
	}
}

export const dismissalOnWindowClosed = (sharing: boolean, returnedJustNow: boolean): PipDismissal =>
	sharing && !returnedJustNow ? 'until-share-ends' : 'until-return';

export const dismissalInApp = (dismissal: PipDismissal | null, sharing: boolean): PipDismissal | null =>
	dismissal === 'until-share-ends' && sharing ? dismissal : null;

// Browsers cannot keep a PiP window out of a full-display capture. An unknown surface is treated as the full display.
export const capturesFullDisplay = (track: MediaStreamTrack | undefined) => {
	if (!track) return false;
	const surface = track.getSettings().displaySurface;
	return surface !== 'window' && surface !== 'browser';
};
