import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import FileItem, { BLOB_URL_REVOKE_DELAY_MS } from './FileItem';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: { findAllByProps: (props: Record<string, unknown>) => TestInstance[] };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void | Promise<void>) => Promise<void> | void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockFetchDownloadBlob = jest.fn(async () => new Blob(['file-bytes'], { type: 'application/pdf' }));

jest.mock(
	'@mezon/core',
	() => ({
		useCdnUrlSigner: () => ({ signCdnUrl: (url?: string) => url })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		selectMemberClanByUserId: jest.fn(),
		selectMemberGroupByUserId: jest.fn(),
		selectMessageByMessageId: jest.fn(),
		useAppSelector: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzDownload: {} }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		EFailAttachment: { FAIL_ATTACHMENT: 'FAIL_ATTACHMENT' },
		convertTimeString: () => 'today',
		fetchDownloadBlob: () => mockFetchDownloadBlob(),
		generateE2eId: (id: string) => id,
		isAttachmentPresignPendingForMessage: () => false,
		shouldHidePresignAttachment: () => false
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const mockThumbnail = jest.fn<(props: { attachment: Record<string, unknown> }) => null>(() => null);
jest.mock('../../../ThumbnailAttachmentRender', () => ({
	RenderAttachmentThumbnail: (props: { attachment: Record<string, unknown> }) => mockThumbnail(props)
}));

type GlobalWithDocument = { document?: unknown };

describe('FileItem actions', () => {
	const globals = globalThis as unknown as GlobalWithDocument;
	const savedDocument = globals.document;
	let anchor: { href: string; download: string; click: jest.Mock };
	let createObjectUrlSpy: jest.SpiedFunction<typeof URL.createObjectURL>;
	let revokeObjectUrlSpy: jest.SpiedFunction<typeof URL.revokeObjectURL>;
	let renderer: TestRenderer | undefined;

	beforeEach(() => {
		jest.useFakeTimers();
		mockFetchDownloadBlob.mockClear();
		anchor = { href: '', download: '', click: jest.fn() };
		globals.document = { createElement: jest.fn(() => anchor) };
		createObjectUrlSpy = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-file');
		revokeObjectUrlSpy = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
	});

	afterEach(() => {
		act(() => renderer?.unmount());
		renderer = undefined;
		globals.document = savedDocument;
		createObjectUrlSpy.mockRestore();
		revokeObjectUrlSpy.mockRestore();
		jest.useRealTimers();
	});

	it('can jump to the source before hover without triggering a download', () => {
		const attachment = { id: '1', message_id: 'm1', filename: 'report.pdf', filetype: 'application/pdf' };
		const onJumpToMessage = jest.fn();
		act(() => {
			renderer = create(<FileItem attachmentData={attachment} channelId="ch-1" onJumpToMessage={onJumpToMessage} />);
		});
		const [jump] = (renderer as TestRenderer).root.findAllByProps({ 'aria-label': 'jumpToMessage' });
		const stopPropagation = jest.fn();
		act(() => {
			(jump.props.onClick as (event: unknown) => void)({ stopPropagation });
		});

		expect(stopPropagation).toHaveBeenCalledTimes(1);
		expect(onJumpToMessage).toHaveBeenCalledWith(attachment);
		expect(mockFetchDownloadBlob).not.toHaveBeenCalled();
	});

	it.each([undefined, '0'])('keeps only download when the message id is %s', (message_id) => {
		const attachment = { id: '1', message_id, filename: 'report.pdf', filetype: 'application/pdf' };
		act(() => {
			renderer = create(<FileItem attachmentData={attachment} channelId="ch-1" onJumpToMessage={jest.fn()} />);
		});
		const { root } = renderer as TestRenderer;
		expect(root.findAllByProps({ 'aria-label': 'jumpToMessage' })).toHaveLength(0);
		expect(root.findAllByProps({ 'aria-label': 'fileItem.download' })).toHaveLength(1);
	});

	it('revokes the created blob URL after triggering download', async () => {
		act(() => {
			renderer = create(
				<FileItem
					attachmentData={{ id: '1', url: 'https://cdn.example.com/report.pdf', filename: 'report.pdf', filetype: 'application/pdf' }}
					channelId="ch-1"
				/>
			);
		});

		const [row] = (renderer as TestRenderer).root.findAllByProps({ 'data-e2e': 'chat.channel_message.header.button.file.item' });
		const onClick = row.props.onClick as (event: { stopPropagation: () => void }) => Promise<void>;

		await act(async () => {
			await onClick({ stopPropagation: () => undefined });
		});

		expect(anchor.click).toHaveBeenCalledTimes(1);
		expect(anchor.href).toBe('blob:test-file');
		expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

		jest.advanceTimersByTime(BLOB_URL_REVOKE_DELAY_MS - 1);
		expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

		jest.advanceTimersByTime(1);

		expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
		expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:test-file');
	});

	it('tells the player which message and channel the file belongs to', () => {
		act(() => {
			renderer = create(<FileItem attachmentData={{ id: '1', url: 'song.mp3', filetype: 'audio/mpeg', message_id: 'm1' }} channelId="ch-1" />);
		});
		expect(mockThumbnail.mock.lastCall?.[0].attachment).toMatchObject({ message_id: 'm1', channel_id: 'ch-1' });
	});
});
