import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ReactElement } from 'react';
import { memo } from 'react';
import MessageReaction from './MessageReaction';

type TestRenderer = {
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

jest.mock(
	'@mezon/core',
	() => ({
		useIdleRender: () => true,
		useQuickReactionEmoji: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		selectBanMeInChannel: () => false,
		selectEmojiSrcById: () => '',
		selectIsQuickReactionEnabled: () => false,
		selectMessageByMessageId: () => ({ reactions: mockStoreReactions }),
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
});
