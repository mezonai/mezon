/** @jest-environment jsdom */
import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { NotificationAttachmentItem } from './NotificationAttachmentItem';

const mockOpen = jest.fn();
jest.mock('@mezon/core', () => ({ useCdnUrlSigner: () => ({ signCdnUrl: (url: string) => url }) }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
		MezonIcon: () => null,
		MzIcons20: { mzDownload: 'download' }
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../DraggablePopup', () => ({ usePopup: () => [mockOpen] }));
jest.mock('../PDFViewer', () => ({ PDFHeader: () => null, PDFFooter: () => null, PDFViewerModal: () => null }));
jest.mock('../ThumbnailAttachmentRender', () => ({ RenderAttachmentThumbnail: () => <span>file thumbnail</span> }));

beforeEach(() => {
	mockOpen.mockClear();
});

it('opens a PDF preview from the View button and file name without downloading', () => {
	render(
		<NotificationAttachmentItem
			attachment={{ filename: 'report.pdf', filetype: 'application/pdf', url: 'https://example.test/report.pdf' }}
			index={0}
		/>
	);
	fireEvent.click(screen.getByTitle('view'));
	fireEvent.click(screen.getByText('report.pdf'));
	expect(mockOpen).toHaveBeenCalledTimes(2);
});

it('does not offer preview while the PDF upload is pending', () => {
	render(
		<NotificationAttachmentItem
			attachment={{ filename: 'report.pdf', filetype: 'application/pdf', url: 'https://example.test/report.pdf' }}
			index={0}
			isPresignPending
		/>
	);
	expect(screen.queryByTitle('view')).toBeNull();
	fireEvent.click(screen.getByText('report.pdf'));
	expect(mockOpen).not.toHaveBeenCalled();
});
