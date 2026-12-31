import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type ReactType from 'react';
import type { ReactNode } from 'react';
import { MentionReactBase } from './ReactionMentionInput';

type Renderer = { unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (fn: () => void | Promise<void>) => Promise<void>;
	create: (el: React.ReactElement) => Renderer;
}>('react-test-renderer');

const mockOnSend = jest.fn();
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
		useEmojiSuggestionContext: () => ({ emojis: mockEmojis }),
		useReference: () => ({
			removeAttachmentByIndex: jest.fn(),
			checkAttachment: false,
			attachmentFilteredByChannelId: null,
			checkAttachmentTopic: false,
			attachmentFilteredByTopicId: null
		})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		channelMembersActions: {},
		emojiSuggestionActions: { setSuggestionEmojiObjPicked: jest.fn() },
		getStore: () => ({ getState: () => ({}) }),
		gifsStickerEmojiActions: { setSubPanelActive: (v: unknown) => ({ type: 'sub', v }) },
		planLimitActions: {},
		quickMenuActions: {},
		referencesActions: {
			clearAttachmentDraftAfterSend: jest.fn(),
			setDataReferences: jest.fn(),
			setAtMention: jest.fn(),
			setOgpData: jest.fn()
		},
		selectAddEmojiState: () => false,
		selectAllAccount: () => ({ user: { id: 'u-1' } }),
		selectAllRolesClan: () => [],
		selectAnonymousMode: () => false,
		selectAttachmentByChannelId: () => ({ files: [] }),
		selectChannelMetaById: () => undefined,
		selectClanOverPageSize: () => false,
		selectCloseMenu: () => false,
		selectCurrentTopicId: () => '',
		selectDataMentions: () => [],
		selectDataReferences: () => ({}),
		selectEmojiObjSuggestion: () => undefined,
		selectIdMessageRefEdit: () => '',
		selectIsProUser: () => false,
		selectMemberIdsByChannelId: () => [],
		selectOpenEditMessageState: () => false,
		selectOpenThreadMessageState: () => false,
		selectQuickMenuByChannelId: () => [],
		selectReactionRightState: () => false,
		selectStatusMenu: () => false,
		selectTopicAnonymousMode: () => false,
		threadsActions: { setValueThread: jest.fn() },
		toastActions: { addToast: jest.fn() },
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (s: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MzIcons16: {},
		SpinningIcon: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/processEntitiesDirectly'),
		...jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/splitMessage'),
		ApiMessageEntityTypes: { CustomEmoji: 'MessageEntityCustomEmoji' },
		CHANNEL_INPUT_ID: 'ch-input',
		CREATING_TOPIC: 'creating-topic',
		GENERAL_INPUT_ID: 'gen-input',
		ID_MENTION_HERE: 'here',
		IS_SAFARI: false,
		MAX_FILE_ATTACHMENTS: 10,
		MESSAGE_FILE_LIMIT_MULTIPLIER: 4,
		QUICK_MENU_TYPE: { QUICK_MENU: 1 },
		RECENT_EMOJI_CATEGORY: 'RECENT',
		SubPanelName: { NONE: 'NONE' },
		THREAD_ARCHIVE_DURATION_SECONDS: 86400,
		TITLE_MENTION_HERE: 'here',
		ThreadStatus: { activePublic: 1 },
		blankReferenceObj: {},
		checkIsThread: () => false,
		countMessageChars: (t: string) => t.length,
		extractCanvasIdsFromText: () => [],
		filterEmptyArrays: (payload: Record<string, unknown>) => payload,
		getMessageCharLimit: () => 4000,
		isRealClanId: () => false,
		parseHtmlAsFormattedText: (text: string) => ({ text, entities: [] }),
		searchMentionsHashtag: () => []
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4 },
	ChannelType: { CHANNEL_TYPE_THREAD: 4 }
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

jest.mock('react-toastify', () => ({
	toast: { error: jest.fn(), warning: jest.fn(), success: jest.fn() }
}));

jest.mock('./CommandSuggestion', () => ({ CommandSuggestion: () => null }));
jest.mock('./LongMessageModal', () => () => null);
jest.mock('./SuggestItem', () => () => null);
jest.mock('./components', () => ({ ChatBoxToolbarWrapper: () => null }));
jest.mock('./utils/canvas', () => ({ getCanvasTitles: () => ({}) }));
jest.mock('./hooks', () => ({
	appendRemoteMembers: (items: unknown[]) => items,
	mentionScopeChannelId: () => 'ch-1',
	useClickUpToEditMessage: jest.fn(),
	useEmojiPicker: () => ({ handleSelectEmoji: jest.fn() }),
	useFocusEditor: jest.fn(),
	useFocusManager: jest.fn(),
	useKeyboardHandler: () => ({ onKeyDown: jest.fn(), handleKeyDown: jest.fn() }),
	useRemoteMentionSearch: () => ({ searchMembers: jest.fn(), isSearching: false, lateAnswers: [] })
}));
jest.mock('./Mention', () => ({
	__esModule: true,
	default: (props: { trigger: string; data?: (query: string) => { id: string; display: string; src?: string }[] }) => {
		if (props.trigger === ':') capturedEmojiData = props.data;
		return null;
	}
}));
jest.mock('./MentionsInput', () => {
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

describe('ReactionMentionInput case-insensitive emoji search', () => {
	beforeEach(() => {
		capturedEmojiData = undefined;
		capturedOnSend = undefined;
		mockOnSend.mockClear();
		mockDispatch.mockClear();
	});

	it('matches mixed-case and lowercase shortnames without altering display or sent name', async () => {
		let r!: Renderer;
		await act(async () => {
			r = create(
				<MentionReactBase
					mentionWidth="100%"
					currentChannelId="ch-1"
					currentClanId="c-1"
					mode={2}
					nameValueThread=""
					isPrivate={0}
					onSend={mockOnSend as never}
					listMentions={[]}
					hasPermissionEdit={true}
					voiceLongPress={{} as never}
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

		expect(mockOnSend).toHaveBeenCalledTimes(1);
		expect(mockOnSend.mock.calls[0][0]).toEqual(
			expect.objectContaining({
				t: ':IMG_1234:',
				ej: [{ s: 0, e: 10, emojiid: 'e-cap' }]
			})
		);
		r.unmount();
	});
});
