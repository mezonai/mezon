import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ReactionCallHandler } from './ReactionCallHandler';
import { soundReactionsService } from './soundReactionsService';

type RenderResult = {
	root: {
		findAllByType: (type: string) => Array<{ props: Record<string, unknown> }>;
	};
	unmount: () => void;
};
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
		selectEntitesUserClans: () => ({ u1: { user: { id: 'u1' } } }),
		selectMemberClanByUserId: () => ({ clan_nick: 'Alice' }),
		selectVoiceInfo: () => ({ channelId: 'c1' })
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ useMezon: () => ({ clientRef: { current: socketStub } }) }), { virtual: true });
jest.mock('@mezon/ui', () => ({}), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		getSrcEmoji: (id: string) => `https://cdn.mezon.ai/emojis/${id}.webp`,
		isMezonMediaUrl: jest.requireActual<{ isMezonMediaUrl: (u?: string) => boolean }>('../../../../../../../utils/src/lib/utils/urlSanitization')
			.isMezonMediaUrl
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../../../LiveComments', () => ({
	isStreamCommentToken: jest.requireActual<{ isStreamCommentToken: (t?: string) => boolean }>('../../../LiveComments/liveCommentSender')
		.isStreamCommentToken,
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

describe('ReactionCallHandler channelId override', () => {
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;

	beforeEach(() => {
		mockGetStoreAsync.mockClear();
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
		jest.useRealTimers();
	});

	it('reacts to the passed channelId prop and ignores the voice channel', async () => {
		jest.useFakeTimers();
		let rafCallback: FrameRequestCallback | undefined;
		global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
			rafCallback = cb;
			return 1;
		}) as unknown as typeof requestAnimationFrame;

		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler channelId="stream-1" />);
		});

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['emoji-voice'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});
		expect(mockGetStoreAsync).not.toHaveBeenCalled();
		expect(rendered.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['emoji-stream'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});
		expect(mockGetStoreAsync).toHaveBeenCalledTimes(1);
		const images = rendered.root.findAllByType('img');
		expect(images).toHaveLength(1);
		expect(images[0].props.src).toBe('https://cdn.mezon.ai/emojis/emoji-stream.webp');

		act(() => {
			jest.clearAllTimers();
			rendered.unmount();
		});
	});
});

describe('ReactionCallHandler emojiOnly mode', () => {
	const origAudio = global.Audio;
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;
	let audioSpy: jest.Mock;
	let audioInstance: { volume: number; play: jest.Mock; pause: jest.Mock; currentTime: number; onended: null };

	beforeEach(() => {
		mockGetStoreAsync.mockClear();
		soundReactionsService.clearAllSound();
		audioInstance = { volume: 1, play: jest.fn(async () => undefined), pause: jest.fn(), currentTime: 0, onended: null };
		audioSpy = jest.fn(() => audioInstance);
		global.Audio = audioSpy as unknown as typeof Audio;
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		soundReactionsService.clearAllSound();
		global.Audio = origAudio;
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
		jest.useRealTimers();
	});

	it('does not pause voice audio or clear soundReactionsService when an emojiOnly handler unmounts', () => {
		global.requestAnimationFrame = jest.fn(() => 1);
		let voiceRendered!: RenderResult;
		let streamRendered!: RenderResult;
		act(() => {
			voiceRendered = create(<ReactionCallHandler />);
			streamRendered = create(<ReactionCallHandler channelId="stream-1" emojiOnly />);
		});

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:https://cdn.mezon.ai/sounds/1.mp3'] });
		});

		expect(audioSpy).toHaveBeenCalledTimes(1);
		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(true);

		act(() => {
			streamRendered.unmount();
		});

		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(true);
		expect(audioInstance.pause).not.toHaveBeenCalled();

		act(() => {
			voiceRendered.unmount();
		});

		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(false);
		expect(audioInstance.pause).toHaveBeenCalledTimes(1);
	});

	it('ignores non-emoji tokens and renders no audio element in emojiOnly mode while still displaying emojis', async () => {
		jest.useFakeTimers();
		let rafCallback: FrameRequestCallback | undefined;
		global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
			rafCallback = cb;
			return 1;
		}) as unknown as typeof requestAnimationFrame;

		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler channelId="stream-1" emojiOnly />);
		});

		expect(rendered.root.findAllByType('audio')).toHaveLength(0);

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['sound:https://cdn.mezon.ai/sounds/1.mp3'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['raising-up:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['raising-down:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['rec-on:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['rec-off:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['comment:hello'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});

		expect(audioSpy).not.toHaveBeenCalled();
		expect(soundReactionsService.getCurrentValue().size).toBe(0);
		expect(mockGetStoreAsync).not.toHaveBeenCalled();
		expect(rendered.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['emoji-stream'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});

		const images = rendered.root.findAllByType('img');
		expect(images).toHaveLength(1);
		expect(images[0].props.src).toBe('https://cdn.mezon.ai/emojis/emoji-stream.webp');

		act(() => {
			jest.clearAllTimers();
			rendered.unmount();
		});
	});
});
