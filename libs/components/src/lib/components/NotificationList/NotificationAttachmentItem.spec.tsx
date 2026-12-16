import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiMessageAttachment } from 'mezon-js';
import type { ReactElement } from 'react';
import { NotificationAttachmentItem } from './NotificationAttachmentItem';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: { findAllByProps: (props: Record<string, unknown>) => TestInstance[] };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void | Promise<void>) => Promise<void> | void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock(
	'@mezon/core',
	() => ({
		useCdnUrlSigner: () => ({ signCdnUrl: (url?: string) => url })
	}),
	{ virtual: true }
);
jest.mock('@mezon/store', () => ({ attachmentActions: {}, useAppDispatch: () => jest.fn() }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		Button: (props: Record<string, unknown>) => <button {...props} />,
		MezonIcon: () => null,
		MzIcons20: { mzDownload: {} }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({ handleOpenLink: jest.requireActual<{ handleOpenLink: unknown }>('../../../../../utils/src/lib/contextmenu/function').handleOpenLink }),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../DraggablePopup', () => ({ usePopup: () => [jest.fn()] }));
jest.mock('../PDFViewer', () => ({ PDFFooter: () => null, PDFHeader: () => null, PDFViewerModal: () => null }));
jest.mock('../ThumbnailAttachmentRender', () => ({ RenderAttachmentThumbnail: () => null }));

type Global = { window?: unknown; fetch?: unknown };

const SCRIPT_SCHEME = 'javascript';

const renderItem = (attachment: ApiMessageAttachment) => {
	let renderer: TestRenderer | undefined;
	act(() => {
		renderer = create(<NotificationAttachmentItem attachment={attachment} index={0} />);
	});
	return renderer as TestRenderer;
};

const clickDownload = async (renderer: TestRenderer) => {
	const [button] = renderer.root.findAllByProps({ title: 'download' }).filter((node) => node.type === 'button');
	const onClick = button.props.onClick as (event: { stopPropagation: () => void }) => Promise<void>;
	await act(async () => {
		await onClick({ stopPropagation: () => undefined });
	});
};

describe('NotificationAttachmentItem download fallback', () => {
	const globals = globalThis as unknown as Global;
	const savedWindow = globals.window;
	const savedFetch = globals.fetch;
	let open: jest.Mock;
	let renderer: TestRenderer | undefined;

	beforeEach(() => {
		open = jest.fn();
		globals.window = { open };
		globals.fetch = jest.fn(() => Promise.reject(new TypeError('Failed to fetch')));
	});

	afterEach(() => {
		act(() => renderer?.unmount());
		renderer = undefined;
		globals.window = savedWindow;
		globals.fetch = savedFetch;
	});

	it.each([`${SCRIPT_SCHEME}:alert(document.domain)`, ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>'])(
		'never opens a script or data attachment url in a new tab: %s',
		async (url) => {
			renderer = renderItem({ url, filename: 'report.zip', filetype: 'application/zip' });
			await clickDownload(renderer);
			expect(open).not.toHaveBeenCalled();
		}
	);

	it('opens an https attachment in a new tab without opener when fetch fails', async () => {
		const url = 'https://cdn.mezon.ai/0/1/report.zip';
		renderer = renderItem({ url, filename: 'report.zip', filetype: 'application/zip' });
		await clickDownload(renderer);
		expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
	});

	it('opens an https attachment in a new tab without opener when the response is not ok', async () => {
		globals.fetch = jest.fn(() => Promise.resolve({ ok: false }));
		const url = 'https://cdn.mezon.ai/0/1/report.zip';
		renderer = renderItem({ url, filename: 'report.zip', filetype: 'application/zip' });
		await clickDownload(renderer);
		expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
	});
});
