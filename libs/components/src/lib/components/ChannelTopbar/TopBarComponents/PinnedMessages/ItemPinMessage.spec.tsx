import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { encodeAttachments } from 'mezon-js';
import { renderToStaticMarkup } from 'react-dom/server';
import ItemPinMessage from './ItemPinMessage';

const mockLiveMessage = jest.fn<() => unknown>();
const mockImgproxyUrl = jest.fn((url: string, _options: object) => url);

jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		selectMemberClanByUserId: () => undefined,
		selectMessageByMessageId: () => mockLiveMessage(),
		selectAttachmentUploadProgress: () => undefined,
		selectPresignUploadStatus: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/core',
	() => ({
		usePinnedSenderDisplay: () => ({ displayName: 'Sender' }),
		useCdnUrlSigner: () => ({ signCdnUrl: (url: string) => url, isAwaitingSignature: () => false })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../../utils/src/lib/constant'),
		...jest.requireActual<object>('../../../../../../../utils/src/lib/types'),
		...jest.requireActual<object>('../../../../../../../utils/src/lib/utils/file'),
		...jest.requireActual<object>('../../../../../../../utils/src/lib/utils/presignFinish'),
		...jest.requireActual<object>('../../../../../../../utils/src/lib/utils/videoSource'),
		buildClassName: (...parts: unknown[]) => parts.filter(Boolean).join(' '),
		calculateAlbumLayout: () => null,
		calculateMediaDimensions: () => ({ width: 320, height: 309 }),
		createImgproxyUrl: (url: string, options: object) => mockImgproxyUrl(url, options),
		generateAttachmentId: () => 'attachment',
		generateE2eId: (id: string) => id,
		getShareContactInfo: () => ({}),
		useAppLayout: () => ({ isMobile: false }),
		useIsIntersecting: () => true
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock('react-redux', () => ({ useSelector: () => undefined }));
jest.mock('react-i18next', () => {
	const labels = jest.requireActual<Record<string, string>>('../../../../../../../translations/src/languages/en/channelTopbar.json');
	return { useTranslation: () => ({ t: (key: string) => labels[key] ?? key }) };
});
jest.mock('../../../MemberProfile/BaseProfile', () => () => null);
jest.mock('../../../ProfileBadges', () => ({ ProNameBadge: () => null }));
jest.mock('../../../ShareContact/ShareContactCard', () => () => null);
jest.mock('../../../ContextMenu', () => ({ useMessageContextMenu: () => ({}) }));
jest.mock('../../../MessageWithUser/MessageLine', () => ({ MessageLine: () => null }));
jest.mock('../../../MessageWithUser/PollMessage', () => ({ PollMessage: () => null }));
jest.mock('../../../MessageWithUser/MessageAudio/MessageAudio', () => ({ MessageAudio: () => null }));
jest.mock('../../../MessageWithUser/MessageLinkFile', () => ({ attachmentData }: { attachmentData: { filename: string } }) => (
	<span>{attachmentData.filename}</span>
));
jest.mock('../../../MessageWithUser/AttachmentSendingIndicator', () => ({ AttachmentSendingIndicator: () => null }));
jest.mock('../../../MessageWithUser/usePresignRefresh', () => ({ usePresignRefresh: () => undefined }));
jest.mock('../../../MessageWithUser/useVideoSource', () => ({ useVideoSource: () => ({}), useIngestPlaylistReady: () => false }));

const files = (filetype: string, count: number) =>
	Array.from({ length: count }, (_, index) => ({
		filename: `file-${index}`,
		filetype,
		url: `https://example.org/file-${index}`,
		width: 800,
		height: 527,
		thumbnail: 'https://example.org/poster',
		duration: 0,
		size: 100
	}));

const renderPin = (attachment: Uint8Array) =>
	renderToStaticMarkup(
		<ItemPinMessage
			pinMessage={{ id: 'pin', message_id: 'message', channel_id: 'channel', attachment }}
			contentString={undefined}
			handleUnPinMessage={jest.fn()}
			onClose={jest.fn()}
		/>
	);

describe('Pinned message attachment preview', () => {
	beforeEach(() => {
		mockLiveMessage.mockReset();
		mockImgproxyUrl.mockClear();
	});

	it('uses only the first pinned image even if the full album is in the store', () => {
		const attachments = files('image', 3);
		mockLiveMessage.mockReturnValue({ id: 'pin', attachments });
		const html = renderPin(new TextEncoder().encode(JSON.stringify(attachments)));
		expect(html.match(/<img /g)).toHaveLength(1);
		expect(html).toContain('src="https://example.org/file-0"');
		expect(mockImgproxyUrl).toHaveBeenCalledWith(attachments[0].url, { width: 120, height: 120, resizeType: 'fill' });
		expect(html).toContain('+ 2 more files');
		expect(mockLiveMessage).not.toHaveBeenCalled();
	});

	it.each(['image', 'image/png', 'image/jpeg', 'image/heic'])('sizes a reloaded %s preview independently of the original height', (filetype) => {
		const html = renderPin(encodeAttachments({ attachments: files(filetype, 3) }));
		expect(html.match(/<img /g)).toHaveLength(1);
		expect(html).toContain('width:120px;height:120px');
		expect(html).not.toContain('height:309px');
		expect(html).toContain('+ 2 more files');
	});

	it('omits the count for one image', () => {
		const html = renderPin(encodeAttachments({ attachments: files('image', 1) }));
		expect(html).toContain('src="https://example.org/file-0"');
		expect(html).not.toContain('more file');
	});

	it('fits the full sticker inside the pinned thumbnail', () => {
		const attachments = files('sticker', 1);
		const html = renderPin(encodeAttachments({ attachments }));

		expect(mockImgproxyUrl).toHaveBeenCalledWith(attachments[0].url, { width: 120, height: 120, resizeType: 'fit' });
		expect(html).toMatch(/<img [^>]*max-width:120px;max-height:120px/);
		expect(html).toContain('object-contain');
		expect(html).not.toContain('object-cover');
	});

	it.each(['video', 'video/mp4'])('keeps a square %s poster', (filetype) => {
		const html = renderPin(encodeAttachments({ attachments: files(filetype, 1) }));
		expect(html).toContain('src="https://example.org/poster"');
		expect(html).toContain('width:120px;height:120px');
	});

	it('keeps the normal file card outside the square media layout', () => {
		const html = renderPin(encodeAttachments({ attachments: files('application/pdf', 2) }));
		expect(html).toContain('file-0');
		expect(html).not.toContain('file-1');
		expect(html).not.toContain('120px');
		expect(html).toContain('+ 1 more file');
	});
});
