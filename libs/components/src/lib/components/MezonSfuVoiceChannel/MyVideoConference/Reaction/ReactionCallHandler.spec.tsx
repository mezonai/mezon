import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ReactionCallHandler } from './ReactionCallHandler';

type RenderResult = { root: { findAllByType: (type: string) => unknown[] }; unmount: () => void };
const { act, create } = jest.requireActual<{ act: (fn: () => void) => void; create: (el: ReactElement) => RenderResult }>('react-test-renderer');
const socketStub: { onvoicereactionmessage: (msg: { channel_id: string; sender_id: string; emojis: string[] }) => void } = {
	onvoicereactionmessage: () => undefined
};
const mockGetStoreAsync = jest.fn(async () => ({ getState: () => ({}) }));

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ getState: () => ({}) }),
		getStoreAsync: () => mockGetStoreAsync(),
		selectEntitesUserClans: () => ({}),
		selectVoiceInfo: () => ({ channelId: 'c1' })
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ useMezon: () => ({ clientRef: { current: socketStub } }) }), { virtual: true });
jest.mock('@mezon/ui', () => ({}), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		isMezonMediaUrl: jest.requireActual<{ isMezonMediaUrl: (u?: string) => boolean }>('../../../../../../../utils/src/lib/utils/urlSanitization')
			.isMezonMediaUrl
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../../../LiveComments', () => ({
	isStreamCommentToken: () => false,
	subscribeVoiceReaction: jest.requireActual<{ subscribeVoiceReaction: unknown }>('../../../LiveComments/voiceReactionFanout')
		.subscribeVoiceReaction
}));

describe('ReactionCallHandler sound URL validation', () => {
	const origAudio = global.Audio;
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;
	let audioSpy: jest.Mock;

	beforeEach(() => {
		mockGetStoreAsync.mockClear();
		audioSpy = jest.fn(() => ({ volume: 1, play: jest.fn(async () => undefined), pause: jest.fn(), currentTime: 0, onended: null }));
		global.Audio = audioSpy as unknown as typeof Audio;
		global.requestAnimationFrame = jest.fn(() => 1);
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		global.Audio = origAudio;
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
	});

	it('plays allowed Mezon CDN sound URLs and blocks external or non-https URLs', () => {
		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler />);
		});
		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:https://cdn.mezon.ai/sounds/1.mp3'] });
		});
		expect(audioSpy).toHaveBeenCalledTimes(1);
		expect(audioSpy).toHaveBeenCalledWith('https://cdn.mezon.ai/sounds/1.mp3');
		audioSpy.mockClear();
		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:https://evil.example/x.mp3'] });
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:http://cdn.mezon.ai/x.mp3'] });
		});
		expect(audioSpy).not.toHaveBeenCalled();
		expect(mockGetStoreAsync).not.toHaveBeenCalled();
		act(() => {
			rendered.unmount();
		});
	});
});
