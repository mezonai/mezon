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

describe('FileItem download blob URL cleanup', () => {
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

	it('revokes the created blob URL after triggering download', async () => {
		act(() => {
			renderer = create(
				<FileItem
					attachmentData={{ id: '1', url: 'https://cdn.example.com/report.pdf', filename: 'report.pdf', filetype: 'application/pdf' }}
					channelId="ch-1"
				/>
			);
		});

		const [rootButton] = (renderer as TestRenderer).root.findAllByProps({ role: 'button' });
		const onClick = rootButton.props.onClick as (event: { stopPropagation: () => void }) => Promise<void>;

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
