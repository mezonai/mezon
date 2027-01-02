import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type ReactType from 'react';
import type { ReactNode } from 'react';
import MessageInput from './MessageInput';

type Renderer = { unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (fn: () => void | Promise<void>) => Promise<void>;
	create: (el: React.ReactElement) => Renderer;
}>('react-test-renderer');

const mockHandleSend = jest.fn();
const mockHandleCancelEdit = jest.fn();
const mockDispatch = jest.fn();
const mockEmojis = [
	{ id: 'e-cap', shortname: ':IMG_1234:', category: 'Clan', src: 's1' },
	{ id: 'e-low', shortname: ':smile_cat:', category: 'Clan', src: 's2' },
	{ id: 'e-rec', shortname: ':IMG_RECENT:', category: 'RECENT', src: 's3' }
];
let capturedEmojiData: ((query: string) => { id: string; display: string; src?: string }[]) | undefined;
let capturedOnSend: ((formattedText: { text: string; entities: unknown[] }) => void) | undefined;

jest.mock(
	'@mezon/core',
	() => ({
		useChannelMembers: jest.fn(),
		useEditMessage: () => ({
			openEditMessageState: false,
			idMessageRefEdit: '',
			handleCancelEdit: mockHandleCancelEdit,
			handleSend: mockHandleSend
		}),
		useEmojiSuggestionContext: () => ({ emojis: mockEmojis })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		pinMessageActions: { updatePinMessage: (payload: unknown) => ({ type: 'pin/update', payload }) },
		selectAllChannels: () => [],
		selectAllRolesClan: () => [],
		selectChannelById: () => undefined,
		selectClanRosterCapped: () => false,
		selectCurrentChannelId: () => 'ch-1',
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (s: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/processEntitiesDirectly'),
		RECENT_EMOJI_CATEGORY: 'RECENT',
		TITLE_MENTION_HERE: 'here',
		addMention: (payload: Record<string, unknown>) => payload,
		convertMessageToHtml: () => 'initial',
		filterEmptyArrays: (payload: Record<string, unknown>) => payload,
		isRealClanId: () => false,
		parseHtmlAsFormattedText: () => ({ text: 'initial', entities: [] }),
		searchMentionsHashtag: () => []
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4 }
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (k: string) => k })
}));

jest.mock('react-modal-hook', () => ({
	useModal: () => [jest.fn(), jest.fn()]
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: (s: unknown) => unknown) => selector({})
}));

jest.mock('../../components/DeleteMessageModal/ModalDeleteMess', () => () => null);
jest.mock('../../components/UserMentionList', () => ({ UserMentionList: () => [] }));
jest.mock('../../components/MessageBox/ReactionMentionInput/SuggestItem', () => () => null);
jest.mock('../../components/MessageBox/ReactionMentionInput/hooks/useRemoteMentionSearch', () => ({
	appendRemoteMembers: (items: unknown[]) => items,
	mentionScopeChannelId: () => 'ch-1',
	useRemoteMentionSearch: () => ({ searchMembers: jest.fn(), isSearching: false, lateAnswers: [] })
}));
jest.mock('../../components/MessageBox/ReactionMentionInput/Mention', () => ({
	__esModule: true,
	default: (props: { trigger: string; data?: (query: string) => { id: string; display: string; src?: string }[] }) => {
		if (props.trigger === ':') capturedEmojiData = props.data;
		return null;
	}
}));
jest.mock('../../components/MessageBox/ReactionMentionInput/MentionsInput', () => {
	const React = jest.requireActual<typeof ReactType>('react');
	return {
		__esModule: true,
		default: React.forwardRef(
			(props: { onSend?: (ft: { text: string; entities: unknown[] }) => void; children?: ReactNode }, _ref: React.Ref<unknown>) => {
				capturedOnSend = props.onSend;
				return React.createElement('div', null, props.children);
			}
		)
	};
});

describe('MessageInput case-insensitive emoji search', () => {
	beforeEach(() => {
		capturedEmojiData = undefined;
		capturedOnSend = undefined;
		mockHandleSend.mockClear();
		mockHandleCancelEdit.mockClear();
		mockDispatch.mockClear();
	});

	it('matches mixed-case and lowercase shortnames without altering display or sent name', async () => {
		let r!: Renderer;
		await act(async () => {
			r = create(
				<MessageInput
					messageId="m-1"
					channelId="ch-1"
					mode={2}
					channelLabel="general"
					isTopic={false}
					message={{ id: 'm-1', clan_id: 'c-1', channel_id: 'ch-1', content: { t: 'old' } } as never}
				/>
			);
		});

		expect(capturedEmojiData).toBeDefined();
		for (const q of ['IMG', 'img', 'Img']) {
			expect(capturedEmojiData?.(q)).toEqual([{ id: 'e-cap', display: ':IMG_1234:', src: 's1' }]);
		}
		for (const q of ['smile', 'SMILE', 'Smile']) {
			expect(capturedEmojiData?.(q)).toEqual([{ id: 'e-low', display: ':smile_cat:', src: 's2' }]);
		}

		await act(async () => {
			capturedOnSend?.({
				text: ':IMG_1234:',
				entities: [{ type: 'MessageEntityCustomEmoji', offset: 0, length: 10, documentId: 'e-cap' }]
			});
		});

		expect(mockHandleSend).toHaveBeenCalledWith(
			expect.objectContaining({
				t: ':IMG_1234:',
				ej: [{ s: 0, e: 10, emojiid: 'e-cap' }]
			}),
			'm-1',
			[],
			'',
			false
		);
		r.unmount();
	});
});
