import { describe, expect, it, jest } from '@jest/globals';
import type { INotification } from '@mezon/utils';
import type { ReactElement } from 'react';
import AllNotificationItem from './AllNotificationItem';

type TestInstance = { props: Record<string, unknown> };
type TestRenderer = { root: { findByType: (type: unknown) => TestInstance }; unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockImage = jest.fn((_props: Record<string, unknown>) => null);
const mockJump = jest.fn((_props: Record<string, unknown>) => ({ handleClickJump: jest.fn() }));

jest.mock(
	'@mezon/core',
	() => ({
		getShowName: () => '',
		getTagById: () => undefined,
		useColorsRoleById: () => ({}),
		useGetPriorityNameFromUserClan: () => ({}),
		useNotification: () => ({ deleteNotify: jest.fn() }),
		useOnClickOutside: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		selectChannelById: () => undefined,
		selectClanById: () => () => undefined,
		selectMemberByIdAndClanId: () => undefined,
		selectMemberDMByUserId: () => undefined,
		selectMessageByMessageId: () => undefined,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		NotificationCategory: { FOR_YOU: 1, MESSAGES: 2, MENTIONS: 3 },
		NotificationCode: {},
		adjustMentionsForStrippedMarkers: () => [],
		convertTimeString: () => '',
		createImgproxyUrl: () => '',
		generateE2eId: () => '',
		getShareContactInfo: () => ({ isShareContact: false }),
		hasActivePresignPendingAttachments: () => false,
		isAttachmentPresignPendingForMessage: () => false,
		isPresignIngestAttachment: () => false,
		isRealClanId: () => true,
		parsePresignIngestKeys: () => [],
		patchLinkTokens: (content: unknown) => content,
		processText: () => ({ links: [], voiceRooms: [], markdowns: [] }),
		stripNotificationMarkers: (text: string) => text
	}),
	{ virtual: true }
);
jest.mock(
	'mezon-js',
	() => ({
		ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 },
		ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_THREAD: 7 },
		safeJSONParse: JSON.parse
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../hooks/useNotificationJump', () => ({ useNotificationJump: (props: Record<string, unknown>) => mockJump(props) }));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../ButtonSwitchCustom/CopyButtonComponent', () => ({ __esModule: true, default: () => null }));
jest.mock('../MessageWithUser/MessageLine', () => ({ MessageLine: () => null }));
jest.mock('../MessageWithUser/usePendingNames', () => ({ __esModule: true, default: () => ({}) }));
jest.mock('../MessageWithUser/usePresignRefresh', () => ({ usePresignRefresh: () => undefined }));
jest.mock('../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));
jest.mock('../ShareContact/ShareContactCard', () => ({ __esModule: true, default: () => null }));
jest.mock('./CoffeeNotice', () => ({ CoffeeNoticeJump: () => null, CoffeeNoticePlace: () => null }));
jest.mock('./NotificationAttachmentItem', () => ({ NotificationAttachmentItem: () => null }));
jest.mock('./NotificationImageAttachment', () => ({ NotificationImageAttachment: (props: Record<string, unknown>) => mockImage(props) }));
jest.mock('./NotificationVideoAttachment', () => ({ NotificationVideoAttachment: () => null }));
jest.mock('./notificationAttachment', () => ({ isNotificationImageAttachment: () => true, isNotificationVideoAttachment: () => false }));

const render = (topic: { topic_id?: string; contentTopicId?: string; tp?: string | null }) => {
	mockImage.mockClear();
	mockJump.mockClear();
	const notify = {
		id: 'n1',
		category: 3,
		channel_id: 'c2',
		clan_id: 'clan2',
		topic_id: topic.topic_id,
		content: {
			message_id: 'm1',
			channel_id: 'c2',
			clan_id: 'clan2',
			topic_id: topic.contentTopicId,
			tp: topic.tp,
			attachments: [{ url: 'https://cdn.mezon.ai/a.png', filetype: 'image/png', filename: 'a.png' }]
		}
	} as unknown as INotification;
	let renderer: TestRenderer | undefined;
	act(() => {
		renderer = create(<AllNotificationItem notify={notify} />);
	});
	const result = { image: mockImage.mock.calls[0][0].topicId, jump: mockJump.mock.calls[0][0] };
	act(() => renderer?.unmount());
	return result;
};

describe('AllNotificationItem topic of an image', () => {
	it.each([
		['a live topic notification', { topic_id: 't2' }],
		['a live reply without tp', { topic_id: 't2', tp: null }],
		['a loaded reply with the topic only in content', { topic_id: '0', contentTopicId: 't2', tp: null }],
		['a loaded mention with tp', { topic_id: '0', contentTopicId: '0', tp: 't2' }]
	])('gives the image and the Jump button the topic of %s', (_name, topic) => {
		const { image, jump } = render(topic);
		expect(image).toBe('t2');
		expect(jump).toMatchObject({ topicId: 't2', isTopic: true });
	});

	it('gives no topic to a channel message', () => {
		const { image, jump } = render({ topic_id: '0', contentTopicId: '0', tp: null });
		expect(image).toBeUndefined();
		expect(jump).toMatchObject({ isTopic: false });
	});
});
