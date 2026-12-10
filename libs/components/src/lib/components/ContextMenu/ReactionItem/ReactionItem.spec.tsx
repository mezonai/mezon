/** @jest-environment jsdom */
import { beforeEach, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import { fireEvent, render, screen } from '@testing-library/react';
import ReactionItem from './index';

const mockReaction = jest.fn();
const mockCdnFallback = jest.fn<() => string | undefined>();
let mockSrc = 'https://cdn.test/heart.webp';

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userProfile: { user: { id: 'me' } } }),
		useChatReaction: () => ({ reactionMessageDispatch: mockReaction }),
		useSettingFooter: () => ({ setIsShowSettingFooterStatus: jest.fn(), setIsShowSettingFooterInitTab: jest.fn() })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		selectCurrentChannelId: () => 'channel',
		selectCurrentChannelParentId: () => '0',
		selectCurrentChannelPrivate: () => false,
		selectEmojiSrcById: () => mockSrc,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		getSrcEmoji: (_id: string, src: string) => src,
		getCdnFallbackUrl: () => mockCdnFallback(),
		isPublicChannel: () => true,
		EUserSettings: { CHAT: 'chat' }
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));

const message = { id: 'message', channel_id: 'channel', clan_id: 'clan', sender_id: 'sender' } as IMessageWithUser;
const reaction = (emojiId = 'heart', emojiShortCode = ':heart:') => (
	<ReactionItem emojiId={emojiId} emojiShortCode={emojiShortCode} messageId="message" message={message} isOption={false} isTopic={false} />
);

beforeEach(() => {
	mockReaction.mockReset();
	mockCdnFallback.mockReset();
	mockSrc = 'https://cdn.test/heart.webp';
});

it.each([
	['heart', '❤️'],
	['custom', '🙂']
])('still sends the %s reaction after both image URLs fail', (id, glyph) => {
	const shortCode = `:${id}:`;
	const backup = 'https://backup.test/emoji.webp';
	mockCdnFallback.mockReturnValue(backup);
	render(reaction(id, shortCode));
	const image = () => screen.getByRole('img', { name: shortCode });
	fireEvent.error(image());
	expect(image().getAttribute('src')).toBe(backup);
	fireEvent.error(image());
	const fallback = image();
	expect(fallback.textContent).toBe(glyph);
	fireEvent.click(fallback);
	expect(mockReaction).toHaveBeenCalledWith(expect.objectContaining({ emoji_id: id, emoji: shortCode, messageId: 'message' }));
});

it('tries a changed image URL after the previous URL failed', () => {
	const { rerender } = render(reaction());
	fireEvent.error(screen.getByRole('img'));
	mockSrc = 'https://cdn.test/replacement.webp';
	rerender(reaction('replacement', ':smile:'));
	const image = screen.getByRole('img', { name: ':smile:' });
	expect(image.tagName).toBe('IMG');
	expect(image.getAttribute('src')).toBe(mockSrc);
});

it('uses a glyph immediately when the image URL is missing', () => {
	mockSrc = '';
	const { container } = render(reaction());
	expect(screen.getByRole('img').textContent).toBe('❤️');
	expect(container.querySelector('img')).toBeNull();
});
