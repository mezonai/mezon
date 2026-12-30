import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ReactElement } from 'react';
import { memo } from 'react';
import MessageReaction from './MessageReaction';

type TestRenderer = {
	root: { findAll: (match: (node: { props: Record<string, unknown> }) => boolean) => unknown[] };
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let itemEmojiRenderCount = 0;
let latestRenderedEmojis: Array<{ emojiId?: string; senders?: Array<{ sender_id?: string; count?: number }> }> = [];
let mockStoreReactions: Array<{ emoji_id: string; emoji: string; sender_id: string; count: number }> = [];
let mockIsQuickReactionEnabled = false;

jest.mock(
	'@mezon/core',
	() => ({
		useIdleRender: () => true,
		useQuickReactionEmoji: () => ({ id: 'e-quick', shortname: ':heart:' })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		quickReactionActions: { fetchQuickReactionSetting: jest.fn() },
		selectBanMeInChannel: () => false,
		selectEmojiSrcById: () => '',
		selectIsQuickReactionEnabled: () => mockIsQuickReactionEnabled,
		selectMessageByMessageId: () => ({ reactions: mockStoreReactions }),
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		getSrcEmoji: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('../../ContextMenu/ReactionItem', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('./ItemEmojiSkeleton', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('./ReactionBottom', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('./ItemEmoji', () => {
	const MockItemEmoji = memo(({ emoji }: { emoji: { emojiId?: string; senders?: Array<{ sender_id?: string; count?: number }> } }) => {
		itemEmojiRenderCount += 1;
		latestRenderedEmojis.push(emoji);
		return <span data-emoji-id={emoji.emojiId} />;
	});
	return {
		__esModule: true,
		default: MockItemEmoji,
		REACTION_POP_KEYFRAMES: []
	};
});

describe('MessageReaction memoization', () => {
	const baseMessage = {
		id: 'msg-1',
		channel_id: 'chan-1',
		content: { t: 'hello' }
	} as IMessageWithUser;

	beforeEach(() => {
		mockIsQuickReactionEnabled = false;
		itemEmojiRenderCount = 0;
		latestRenderedEmojis = [];
		mockStoreReactions = [
			{ emoji_id: 'e-1', emoji: ':smile:', sender_id: 'u-1', count: 1 },
			{ emoji_id: 'e-2', emoji: ':heart:', sender_id: 'u-2', count: 2 }
		];
	});

	it('does not re-render ItemEmoji children when MessageReaction re-renders with unchanged message and reactions', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageReaction message={baseMessage} isTopic={false} />);
		});

		expect(itemEmojiRenderCount).toBe(2);

		act(() => {
			renderer.update(<MessageReaction message={baseMessage} isTopic={false} />);
		});

		expect(itemEmojiRenderCount).toBe(2);

		mockStoreReactions = [
			{ emoji_id: 'e-1', emoji: ':smile:', sender_id: 'u-1', count: 3 },
			{ emoji_id: 'e-2', emoji: ':heart:', sender_id: 'u-2', count: 2 }
		];

		act(() => {
			renderer.update(<MessageReaction message={baseMessage} isTopic={false} />);
		});

		expect(itemEmojiRenderCount).toBe(4);
		expect(latestRenderedEmojis.slice(-2)[0].senders?.[0].count).toBe(3);

		act(() => {
			renderer.unmount();
		});
	});

	it.each([
		{ name: 'shows on the target message without reactions', enabled: true, target: true, reacted: [], shown: true },
		{ name: 'shows next to other reactions', enabled: true, target: true, reacted: ['e-1'], shown: true },
		{ name: 'hides once the message has the same reaction', enabled: true, target: true, reacted: ['e-1', 'e-quick'], shown: false },
		{ name: 'hides on other messages', enabled: true, target: false, reacted: ['e-1'], shown: false },
		{ name: 'hides when the setting is off', enabled: false, target: true, reacted: [], shown: false }
	])('quick reaction $name', ({ enabled, target, reacted, shown }) => {
		mockIsQuickReactionEnabled = enabled;
		mockStoreReactions = reacted.map((id) => ({ emoji_id: id, emoji: id, sender_id: 'u-1', count: 1 }));
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageReaction message={baseMessage} isTopic={false} isQuickReactionTarget={target} />);
		});
		expect(renderer.root.findAll((node) => node.props.emojiId === 'e-quick' && node.props.openSettingOnLongPress === true)).toHaveLength(
			shown ? 1 : 0
		);
		expect(itemEmojiRenderCount).toBe(reacted.length);
		act(() => {
			renderer.unmount();
		});
	});
});
