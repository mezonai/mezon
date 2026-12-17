import { useCdnUrlSigner } from '@mezon/core';
import { Button, MezonIcon, MzIcons20 } from '@mezon/ui';
import { handleOpenLink, sanitizeUrlSecure } from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import { Suspense, lazy, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { usePopup } from '../DraggablePopup';
import { PDFFooter, PDFHeader } from '../PDFViewer';
import { RenderAttachmentThumbnail } from '../ThumbnailAttachmentRender';
import { isNotificationImageAttachment } from './notificationAttachment';

const PDFViewerModal = lazy(() => import('../PDFViewer/PDFViewerModal').then((module) => ({ default: module.PDFViewerModal })));

function formatFileSize(bytes?: number) {
	if (!bytes || typeof bytes !== 'number' || isNaN(bytes) || bytes <= 0) return '';
	if (bytes >= 1000000) {
		return `${(bytes / 1000000).toFixed(1)} MB`;
	} else if (bytes >= 1000) {
		return `${(bytes / 1000).toFixed(1)} kB`;
	} else {
		return `${bytes} bytes`;
	}
}

export type NotificationAttachmentItemProps = {
	readonly attachment: ApiMessageAttachment;
	readonly index: number;
	readonly compact?: boolean;
	readonly channelId?: string;
	readonly isPresignPending?: boolean;
};

export const NotificationAttachmentItem = ({
	attachment: rawAttachment,
	index,
	compact = false,
	channelId,
	isPresignPending
}: NotificationAttachmentItemProps) => {
	const { signCdnUrl } = useCdnUrlSigner([rawAttachment?.url, rawAttachment?.thumbnail], channelId);
	const attachment = useMemo<ApiMessageAttachment>(
		() => ({ ...rawAttachment, url: signCdnUrl(rawAttachment?.url), thumbnail: signCdnUrl(rawAttachment?.thumbnail) }),
		[rawAttachment, signCdnUrl]
	);
	const { t } = useTranslation(['channelTopbar', 'common']);
	const attachmentType = attachment?.filetype?.split(';', 1)[0].trim().toLowerCase();
	const attachmentFilename = attachment?.filename || '';
	const attachmentUrl = attachment?.url || '';
	const isImage = isNotificationImageAttachment(attachmentType, attachmentFilename, attachmentUrl);
	const isPDF = attachmentType === 'application/pdf' || attachmentFilename.toLowerCase().endsWith('.pdf');
	const [openPDFViewer] = usePopup(
		({ closePopup }: { closePopup: () => void }) =>
			isPDF && attachment.url ? (
				<Suspense fallback={<div>{t('loadingPdfViewer', { defaultValue: 'Loading PDF Viewer...' })}</div>}>
					<PDFViewerModal isOpen={true} onClose={closePopup} pdfUrl={attachment.url} filename={attachment.filename} />
				</Suspense>
			) : null,
		{
			customHeaderFactory: ({ closePopup, maximizeToggle }) => (
				<PDFHeader filename={attachment.filename || 'Document'} onClose={closePopup} onMaximize={maximizeToggle} />
			),
			customFooterFactory: () => <PDFFooter filename={attachment.filename || 'Document'} />,
			initialPosition: 'center',
			initialWidth: 800,
			initialHeight: 600,
			minWidth: 600,
			minHeight: 400,
			popupId: `pdf-viewer-${attachment.filename || 'doc'}-${attachment.url || index}`
		}
	);

	const handleDownload = async (event: React.MouseEvent) => {
		event.stopPropagation();
		const rawUrl = attachment?.url;
		const url = sanitizeUrlSecure(rawUrl, { allowedProtocols: ['http:', 'https:', 'blob:'] });
		if (!url) return;

		try {
			const response = await fetch(url);
			if (!response.ok) {
				handleOpenLink(url);
				return;
			}
			const blob = await response.blob();
			const dataUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = dataUrl;
			a.download = attachment?.filename || 'attachment';
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(dataUrl);
		} catch {
			handleOpenLink(url);
		}
	};

	const handleView = (event: React.MouseEvent) => {
		event.stopPropagation();
		if (isPDF && attachment.url && !isPresignPending) openPDFViewer();
		else if (!isPDF) void handleDownload(event);
	};

	const displayName = useMemo(() => {
		if (attachment?.filename) return attachment.filename;
		if (attachment?.url) {
			try {
				const pathname = new URL(attachment.url, 'http://localhost').pathname;
				const name = decodeURIComponent(pathname.split('/').pop() || '');
				if (name && name !== '/') return name;
			} catch {
				const name = attachment.url.split('/').pop()?.split('?')[0];
				if (name) return name;
			}
		}
		return `${t('file', { ns: 'common', defaultValue: 'File' })} ${index + 1}`;
	}, [attachment?.filename, attachment?.url, index, t]);

	const sizeText = formatFileSize(attachment?.size);
	const thumbnailSize = compact ? 'w-8 h-8' : 'w-10 h-10';
	const thumbnail = isImage ? (
		isPresignPending ? (
			<div className={`${thumbnailSize} rounded bg-bgLightSecondary dark:bg-bgSecondary`} />
		) : (
			<img src={attachment.url} alt="" className={`${thumbnailSize} object-contain`} />
		)
	) : (
		RenderAttachmentThumbnail({
			attachment: {
				...attachment,
				filename: attachment?.filename || displayName
			},
			size: thumbnailSize,
			isFileList: true,
			isPresignPending
		})
	);

	return (
		<div
			className={`flex items-center justify-between w-[280px] max-w-full ${
				compact ? 'gap-2 p-2' : 'gap-3 p-3'
			} rounded-lg bg-item-theme hover:bg-item-theme-hover transition-colors group border-theme-primary`}
		>
			<div className={`flex items-center ${compact ? 'gap-2' : 'gap-3'} min-w-0 flex-1`}>
				<div className="shrink-0 flex items-center justify-center cursor-pointer" onClick={handleView}>
					{thumbnail}
				</div>
				<div className="min-w-0 flex-1">
					<p
						className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-theme-primary truncate hover:text-blue-400 cursor-pointer`}
						title={displayName}
						onClick={handleView}
					>
						{displayName}
					</p>
					{sizeText && <span className={`${compact ? 'text-[10px]' : 'text-xs'} text-zinc-400 truncate block`}>{sizeText}</span>}
				</div>
			</div>

			<div className={`flex items-center ${compact ? 'gap-1.5' : 'gap-2'} shrink-0`}>
				{isPDF && !isPresignPending && attachment.url && (
					<Button
						onClick={handleView}
						className="rounded px-2 py-1 text-xs btn-primary btn-primary-hover text-white"
						title={t('view', { ns: 'common', defaultValue: 'View' })}
					>
						{t('view', { ns: 'common', defaultValue: 'View' })}
					</Button>
				)}
				<Button
					onClick={handleDownload}
					className={`rounded-md ${
						compact ? 'w-7 h-7' : 'w-8 h-8'
					} flex justify-center items-center cursor-pointer bg-theme-contexify bg-secondary-button-hover border-theme-primary text-theme-primary-hover text-theme-primary transition-colors group/mzi`}
					title={t('download', { ns: 'common', defaultValue: 'Download' })}
				>
					<MezonIcon icon={MzIcons20.mzDownload} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
				</Button>
			</div>
		</div>
	);
};

export default NotificationAttachmentItem;
