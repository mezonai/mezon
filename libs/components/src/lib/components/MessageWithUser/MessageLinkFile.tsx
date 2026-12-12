import type { RootState } from '@mezon/store';
import { getStore, selectBanMeInChannel, selectCurrentUserId } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { IMessageWithUser } from '@mezon/utils';
import { EFailAttachment, EMimeTypes } from '@mezon/utils';
import type { ApiMessageAttachment, ChannelStreamMode } from 'mezon-js';
import type { ReactNode } from 'react';
import { Suspense, lazy, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { ModalDeleteMess, RenderAttachmentThumbnail } from '../../components';
import { usePopup } from '../DraggablePopup';
import { PDFFooter, PDFHeader } from '../PDFViewer';
import { AttachmentSendingIndicator } from './AttachmentSendingIndicator';
const PDFViewerModal = lazy(() => import('../PDFViewer').then((module) => ({ default: module.PDFViewerModal })));

export type MessageImage = {
	readonly attachmentData: ApiMessageAttachment;
	readonly mode?: ChannelStreamMode;
	message?: IMessageWithUser;
	/** The row exists but the object is not on the CDN yet. */
	isPresignPending?: boolean;
	/** The file's CDN signature has not arrived yet, so an image thumbnail waits instead of loading unsigned. */
	isCdnSignaturePending?: boolean;
	quickReaction?: ReactNode;
};
function formatFileSize(bytes: number) {
	if (bytes >= 1000000) {
		return `${(bytes / 1000000).toFixed(1)} MB`;
	} else if (bytes >= 1000) {
		return `${(bytes / 1000).toFixed(1)} kB`;
	} else {
		return `${bytes} bytes`;
	}
}

export { AttachmentLoader } from './AttachmentLoader';

const PDFLoadingFallback = () => {
	return (
		<div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black bg-opacity-50">
			<div
				className={`relative w-[90vw] h-[90vh] max-w-4xl bg-gray-50 dark:bg-[#2f3136] rounded-lg shadow-xl flex items-center justify-center`}
			>
				<div className="flex flex-col items-center space-y-4">
					<div className={`animate-spin rounded-full h-12 w-12 border-b-2 border-gray-200 dark:border-[#202225]}`} />
					<p
						className={`text-sm transition-colors duration-200 text-gray-600 dark:text-[#b9bbbe] hover:bg-gray-200 dark:hover:bg-[#40444b]`}
					>
						Loading PDF Viewer...
					</p>
				</div>
			</div>
		</div>
	);
};

function MessageLinkFile({ attachmentData, mode, message, isPresignPending = false, isCdnSignaturePending = false, quickReaction }: MessageImage) {
	const { t } = useTranslation('media');
	// The sender sees isSending, a reader only ever sees the presign gate; both
	// mean the same thing to whoever is looking at the row.
	const isUploading = Boolean(message?.isSending) || isPresignPending;
	const [isDownloading, setIsDownloading] = useState(false);
	const downloadingRef = useRef(false);
	const handleDownload = async () => {
		// window.open(attachmentData.);
		const store = getStore();
		const appState = store.getState() as RootState;
		const isBanned = selectBanMeInChannel(appState, message?.channel_id);

		if (isBanned) {
			return;
		}

		const url = attachmentData.url as string | undefined;
		if (!url) return;

		const filename = (attachmentData.filename as string | undefined) ?? 'attachment';

		if (downloadingRef.current) return;
		downloadingRef.current = true;
		setIsDownloading(true);

		try {
			const response = await fetch(url);
			if (!response.ok) {
				return;
			}

			const blob = await response.blob();
			const dataUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = dataUrl;
			a.download = filename;
			a.click();

			URL.revokeObjectURL(dataUrl);
		} catch (error) {
			console.error('Error during download:', error);
		} finally {
			downloadingRef.current = false;
			setIsDownloading(false);
		}
	};
	const thumbnailAttachment = RenderAttachmentThumbnail({
		attachment: attachmentData,
		size: 'w-8 h-10',
		isPresignPending: isCdnSignaturePending
	});

	const hideTheInformationFile =
		attachmentData.filetype !== EMimeTypes.gif &&
		attachmentData.filetype !== EMimeTypes.png &&
		attachmentData.filetype !== EMimeTypes.jpeg &&
		attachmentData.filetype !== EMimeTypes.mp4;

	const isPDF = attachmentData.filetype === 'application/pdf' || attachmentData.filename?.toLowerCase().endsWith('.pdf');

	const [hoverShowOptButtonStatus, setHoverShowOptButtonStatus] = useState(false);
	const hoverOptButton = () => {
		setHoverShowOptButtonStatus(true);
	};

	const currentUserId = useSelector(selectCurrentUserId);
	const isOwner = message?.sender_id === currentUserId;

	const createPDFHeader = (closePopup: () => void, maximizeToggle: () => void) => {
		return isPDF ? <PDFHeader filename={attachmentData.filename || 'Document'} onClose={closePopup} onMaximize={maximizeToggle} /> : undefined;
	};

	const createPDFFooter = (_closePopup: () => void, _maximizeToggle: () => void) => {
		return isPDF ? <PDFFooter filename={attachmentData.filename || 'Document'} /> : undefined;
	};

	const [openPDFViewer] = usePopup(
		({ closePopup }: { closePopup: () => void }) => {
			if (isPDF && attachmentData.url) {
				return (
					<Suspense fallback={<PDFLoadingFallback />}>
						<PDFViewerModal isOpen={true} onClose={closePopup} pdfUrl={attachmentData.url as string} filename={attachmentData.filename} />
					</Suspense>
				);
			}
			return null;
		},
		{
			customHeaderFactory: ({ closePopup, maximizeToggle }) => createPDFHeader(closePopup, maximizeToggle),
			customFooterFactory: ({ closePopup, maximizeToggle }) => createPDFFooter(closePopup, maximizeToggle),
			initialPosition: 'center',
			initialWidth: 800,
			initialHeight: 600,
			minWidth: 600,
			minHeight: 400,
			popupId: `pdf-viewer-${attachmentData.filename}-${attachmentData.url}`
		}
	);

	const [showModal, closeModal] = useModal(() => {
		if (message && mode) {
			return (
				<ModalDeleteMess
					mess={message || undefined}
					closeModal={closeModal}
					mode={mode}
					isRemoveAttachmentNoContent={message?.content?.t !== '' || message?.attachments?.length !== 1}
					isRemoveAttachmentAction={true}
					attachmentData={attachmentData}
				/>
			);
		}
	}, [message?.id, mode, message?.content]);

	const handleOpenRemoveAttachementModal = () => {
		showModal();
	};

	return (
		<div
			onMouseEnter={hoverOptButton}
			onMouseLeave={() => setHoverShowOptButtonStatus(false)}
			className={`break-all w-full relative cursor-default gap-3 flex items-center mt-[10px] py-3 pl-3 pr-3 rounded-lg max-w-full ${hideTheInformationFile ? 'bg-item-theme border-theme-primary ' : ''}  relative`}
			role="button"
		>
			<div className="relative flex items-center shrink-0">
				{thumbnailAttachment}
				{isUploading && <AttachmentSendingIndicator className="rounded" />}
			</div>
			{attachmentData.filename === EFailAttachment.FAIL_ATTACHMENT ? (
				<div className="text-[var(--mz-danger)]">Attachment failed to load.</div>
			) : (
				hideTheInformationFile && (
					<>
						<div
							className="cursor-pointer flex-1"
							onClick={isUploading ? undefined : handleDownload}
							onKeyDown={isUploading ? undefined : handleDownload}
						>
							<p className="text-[var(--mz-link,var(--color-theme-link))] hover:underline">{attachmentData.filename}</p>
							<p className="text-theme-primary">
								{isUploading ? t('attachment.uploading') : `size: ${formatFileSize(attachmentData.size || 0)}`}
							</p>
						</div>
						{hoverShowOptButtonStatus && !isUploading && (
							<div className="flex space-x-2 absolute right-4">
								<button
									onClick={handleDownload}
									disabled={isDownloading}
									className={`rounded-md w-8 h-8 flex justify-center bg-theme-contexify bg-secondary-button-hover border-theme-primary text-theme-primary-hover text-theme-primary items-center cursor-pointer ${
										isDownloading ? 'opacity-60 cursor-not-allowed' : ''
									} group/mzi`}
									title="Download"
								>
									{isDownloading ? (
										<div
											className="w-4 h-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent text-theme-secondary"
											aria-hidden
										/>
									) : (
										<MezonIcon
											icon={MzIcons20.mzDownload}
											className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
										/>
									)}
								</button>
								{isOwner && (
									<button
										onClick={handleOpenRemoveAttachementModal}
										className="rounded-md w-8 h-8 flex justify-center items-center cursor-pointer bg-theme-contexify bg-secondary-button-hover border-theme-primary text-theme-primary-hover text-theme-primary group/mzi"
										title="Remove"
									>
										<MezonIcon
											icon={MzIcons16.mzTrash}
											className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
										/>
									</button>
								)}
								{isPDF && (
									<button
										onClick={openPDFViewer}
										className="px-3 py-1 text-sm rounded transition-all duration-200  btn-primary btn-primary-hover"
										title="View PDF"
									>
										View
									</button>
								)}
							</div>
						)}
					</>
				)
			)}
			{quickReaction}
		</div>
	);
}

export default MessageLinkFile;
