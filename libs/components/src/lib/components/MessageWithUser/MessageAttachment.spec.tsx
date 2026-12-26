import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ReactElement } from 'react';
import MessageAttachment from './MessageAttachment';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: { findAllByProps: (props: Record<string, unknown>) => TestInstance[] };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock(
	'@mezon/core',
	() => ({
		useCdnUrlSigner: () => ({
			signCdnUrl: (url?: string) => url,
			isAwaitingSignature: () => false
		})
	}),
	{ virtual: true }
);
const mockDispatch = jest.fn((action: unknown) => ({ action, unwrap: () => Promise.resolve() }));
const mockPresignUploadStatus = jest.fn(
	(_state: unknown, _channelId?: string, _messageId?: string): { status: string; expiresAt?: number } | undefined => undefined
);

jest.mock(
	'@mezon/store',
	() => ({
		attachmentActions: Object.fromEntries(
			[
				'setMode',
				'setCurrentAttachment',
				'setOpenModalAttachment',
				'setAttachment',
				'setListChannelId',
				'setMessageId',
				'fetchChannelAttachments'
			].map((type) => [type, (payload: unknown) => ({ type, payload })])
		),
		buildTopicAttachmentList: () => [],
		getStore: () => ({ getState: () => ({}) }),
		messagesActions: { retryPresignUpload: (arg: { channelId: string; messageId: string }) => ({ type: 'messages/retryPresignUpload', arg }) },
		selectCurrentChannel: () => undefined,
		selectCurrentClanId: () => 'clan',
		selectCurrentDM: () => undefined,
		selectCurrentTopicId: () => undefined,
		selectFirstMessageOfCurrentTopic: () => undefined,
		selectMessageByMessageId: () => undefined,
		selectMessageEntitiesByChannelId: () => ({}),
		selectMessageIdsByChannelId: () => [],
		selectPresignUploadStatus: (state: unknown, channelId?: string, messageId?: string) => mockPresignUploadStatus(state, channelId, messageId),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons40: { mzFile: {} } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/videoSource'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/file'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/presignFinish'),
		EMimeTypes: { mp4: 'mp4', mov: 'quicktime', png: 'png', jpeg: 'jpeg', sticker: 'sticker', heic: 'heic', audio: 'audio', tenor: 'tenor' },
		ETypeLinkMedia: { IMAGE_PREFIX: 'image', VIDEO_PREFIX: 'video', VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' },
		calculateAlbumLayout: () => null,
		generateAttachmentId: (att: { url?: string }) => att.url ?? 'id',
		isRealClanId: () => true,
		useAppLayout: () => ({ isMobile: false })
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse, NotificationType: {} }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('./Album', () => ({ __esModule: true, default: () => null }));
jest.mock('./MessageAudio/MessageAudio', () => ({ MessageAudio: () => null }));
jest.mock('./MessageLinkFile', () => ({
	__esModule: true,
	default: ({ attachmentData }: { attachmentData: { url?: string } }) => <div data-kind="document" data-url={attachmentData.url} />
}));
jest.mock('./MessageVideo', () => ({
	__esModule: true,
	default: ({ attachmentData }: { attachmentData: { url?: string } }) => <div data-kind="video" data-url={attachmentData.url} />
}));
jest.mock('./Photo', () => ({
	__esModule: true,
	default: ({ onClick }: { onClick?: (url?: string) => void }) => (
		<div data-kind="photo" onClick={() => onClick?.('https://cdn.mezon.ai/1/photo.png')} />
	)
}));
jest.mock('./usePresignRefresh', () => ({ usePresignRefresh: () => undefined }));

const makeMessage = (attachments: IMessageWithUser['attachments']): IMessageWithUser =>
	({
		id: 'm1',
		channel_id: 'c1',
		clan_id: 'clan',
		sender_id: 'u1',
		content: { t: '' },
		attachments
	}) as IMessageWithUser;

beforeEach(() => {
	process.env.NX_MEZON_CDN_URL = 'https://cdn-dev.nccsoft.vn';
	mockDispatch.mockClear();
	mockPresignUploadStatus.mockReset();
	mockPresignUploadStatus.mockReturnValue(undefined);
});

describe('MessageAttachment upload retry for the sender', () => {
	const pdf = { filename: 'report.pdf', filetype: 'application/pdf', url: 'https://cdn.mezon.ai/1/300_report.pdf' };
	const failedMessage = {
		...makeMessage([pdf]),
		create_time_seconds: 1000,
		content: { t: '', presign_finish: [], presign_failed: ['300_report'] }
	} as unknown as IMessageWithUser;
	const findButtons = (renderer: TestRenderer) => renderer.root.findAllByProps({ type: 'button' });
	const renderAttachment = (message: IMessageWithUser, props: Record<string, unknown> = {}) => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageAttachment message={message} mode={2} {...props} />);
		});
		return renderer;
	};

	it('offers a retry on the failed card and dispatches it for this message', () => {
		mockPresignUploadStatus.mockReturnValue({ status: 'failed' });
		const renderer = renderAttachment(failedMessage);

		expect(renderer.root.findAllByProps({ 'aria-label': 'failAttachment' })).toHaveLength(1);
		const [button] = findButtons(renderer);
		expect(button.props.children).toBe('retryUpload');
		expect(mockPresignUploadStatus).toHaveBeenCalledWith({}, 'c1', 'm1');

		act(() => {
			(button.props.onClick as () => void)();
		});
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'messages/retryPresignUpload', arg: { channelId: 'c1', messageId: 'm1' } });
		renderer.unmount();
	});

	it('shows the failure and a retry under attachments still waiting on their upload', () => {
		mockPresignUploadStatus.mockReturnValue({ status: 'failed' });
		const renderer = renderAttachment(makeMessage([pdf]));

		expect(renderer.root.findAllByProps({ 'data-kind': 'document' })).toHaveLength(1);
		expect(renderer.root.findAllByProps({ children: 'failAttachment' }).length).toBeGreaterThan(0);
		expect(findButtons(renderer)[0].props.children).toBe('retryUpload');
		renderer.unmount();
	});

	it('disables the button while the retry runs', () => {
		mockPresignUploadStatus.mockReturnValue({ status: 'retrying' });
		const renderer = renderAttachment(failedMessage);

		const [button] = findButtons(renderer);
		expect(button.props.disabled).toBe(true);
		expect(button.props.children).toBe('retryingUpload');
		renderer.unmount();
	});

	it('looks the retry up by the topic a topic message was sent to', () => {
		mockPresignUploadStatus.mockReturnValue({ status: 'failed' });
		const renderer = renderAttachment({ ...failedMessage, topic_id: 't1' } as IMessageWithUser);

		expect(mockPresignUploadStatus).toHaveBeenCalledWith({}, 't1', 'm1');
		act(() => {
			(findButtons(renderer)[0].props.onClick as () => void)();
		});
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'messages/retryPresignUpload', arg: { channelId: 't1', messageId: 'm1' } });
		renderer.unmount();
	});

	it('hides the retry once the upload URL expires', () => {
		jest.useFakeTimers();
		try {
			mockPresignUploadStatus.mockReturnValue({ status: 'failed', expiresAt: Date.now() + 1000 });
			const renderer = renderAttachment(failedMessage);
			expect(findButtons(renderer)).toHaveLength(1);

			act(() => {
				jest.advanceTimersByTime(1000);
			});
			expect(findButtons(renderer)).toHaveLength(0);
			renderer.unmount();
		} finally {
			jest.useRealTimers();
		}
	});

	it.each([
		['no failed upload on this client', undefined, {}],
		['a search result', { status: 'failed' }, { isInSearchMessage: true }],
		['a preview', { status: 'failed' }, { isPreview: true }]
	])('offers no retry for %s', (_label, status, props) => {
		mockPresignUploadStatus.mockReturnValue(status);
		const renderer = renderAttachment(failedMessage, props);

		expect(findButtons(renderer)).toHaveLength(0);
		renderer.unmount();
	});
});

describe('MessageAttachment video container classification', () => {
	it('renders m2ts, mts, mkv, and flv on CDN hosts as videos even with mpeg-tts or doc MIME', () => {
		const attachments = [
			{ filename: 'clip.m2ts', filetype: 'video/vnd.dlna.mpeg-tts', url: 'https://cdn.mezon.ai/1/100_clip.m2ts' },
			{ filename: 'clip.mts', filetype: 'application', url: 'https://cdn-dev.nccsoft.vn/1/101_clip.mts' },
			{ filename: 'movie.mkv', filetype: 'doc', url: 'https://cdn.mezon.ai/1/102_movie.mkv' },
			{ filename: 'movie.flv', filetype: 'application', url: 'https://cdn-dev.nccsoft.vn/1/103_movie.flv' }
		];
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageAttachment message={makeMessage(attachments)} mode={2} />);
		});

		expect(renderer.root.findAllByProps({ 'data-kind': 'video' }).map((node) => node.props['data-url'])).toEqual(
			attachments.map((att) => att.url)
		);
		expect(renderer.root.findAllByProps({ 'data-kind': 'document' })).toHaveLength(0);
		renderer.unmount();
	});

	it('keeps TypeScript source files as document cards even with Windows mpeg-tts MIME', () => {
		const attachments = [
			{ filename: 'example.ts', filetype: 'video/vnd.dlna.mpeg-tts', url: 'https://cdn.mezon.ai/1/200_example.ts' },
			{ filename: 'app.ts', filetype: 'doc', url: 'https://cdn-dev.nccsoft.vn/1/201_app.ts' },
			{ filename: 'remote.m2ts', filetype: 'video/mp2t', url: 'https://cdn.komu.vn/1/202_remote.m2ts' }
		];
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageAttachment message={makeMessage(attachments)} mode={2} />);
		});

		expect(renderer.root.findAllByProps({ 'data-kind': 'video' })).toHaveLength(0);
		expect(renderer.root.findAllByProps({ 'data-kind': 'document' }).map((node) => node.props['data-url'])).toEqual(
			attachments.map((att) => att.url)
		);
		renderer.unmount();
	});
});

describe('MessageAttachment opening the image viewer', () => {
	it('passes the channel of the message, so Jump works for a search hit from another channel', async () => {
		const message = {
			...makeMessage([{ filename: 'photo.png', filetype: 'image/png', url: 'https://cdn.mezon.ai/1/photo.png' }]),
			channel_id: 'c2'
		};
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageAttachment message={message as IMessageWithUser} mode={2} isInSearchMessage />);
		});
		const [photo] = renderer.root.findAllByProps({ 'data-kind': 'photo' });
		await (photo.props.onClick as () => unknown)();

		const opened = mockDispatch.mock.calls.map(([action]) => action as { type: string; payload: { channel_id?: string } });
		expect(opened.find((action) => action.type === 'setCurrentAttachment')?.payload.channel_id).toBe('c2');
		renderer.unmount();
	});
});
