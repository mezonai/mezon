import { referencesActions, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { PreSendMediaAttachment } from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { RenderAttachmentThumbnail } from '../ThumbnailAttachmentRender';

interface AttachmentPreviewThumbnailProps {
	attachment: ApiMessageAttachment;
	onRemove?: (channelId: string, index: number) => void;
	indexOfItem: number;
	channelId: string;
}

const formatCompactSize = (bytes: number) => {
	if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const AttachmentPreviewThumbnail: React.FC<AttachmentPreviewThumbnailProps> = ({ attachment, onRemove, indexOfItem, channelId }) => {
	const { t } = useTranslation('message');
	const dispatch = useAppDispatch();
	const pre = attachment as PreSendMediaAttachment;
	const canToggleOriginal = Boolean(pre._originalFile && pre._compressedFile);
	const handleRemove = () => {
		if (onRemove) {
			onRemove(channelId, indexOfItem);
		}
	};
	const handleToggleOriginal = (e: React.MouseEvent<HTMLButtonElement>) => {
		e.stopPropagation();
		dispatch(referencesActions.toggleAttachmentOriginal({ channelId, index: indexOfItem }));
	};

	const thumbnailAttachment = RenderAttachmentThumbnail({ attachment });

	return (
		<div className="relative w-[80px] flex-shrink-0 mb-3">
			<div className="mz-glass-elevated absolute top-[-1px] -right-1 z-10 bg-theme-contexify h-8 w-8 rounded-lg shadow-shadowInbox flex items-center justify-center">
				<button
					onClick={handleRemove}
					title={t('deleteMessageModal.removeAttachmentTitle')}
					className="w-full h-full flex items-center justify-center text-theme-primary hover:bg-item-hover text-theme-primary-hover rounded-lg"
				>
					<MezonIcon icon={MzIcons20.mzTrash} className="text-colorDanger hover:text-colorDangerHover" />
				</button>
			</div>

			{canToggleOriginal && pre._originalFile && pre._compressedFile && (
				<button
					type="button"
					onClick={handleToggleOriginal}
					title={
						pre._sendOriginal
							? t('attachmentPreview.originalTooltip', {
									originalSize: formatCompactSize(pre._originalFile.size),
									compressedSize: formatCompactSize(pre._compressedFile.size)
								})
							: t('attachmentPreview.optimizedTooltip', {
									compressedSize: formatCompactSize(pre._compressedFile.size),
									originalSize: formatCompactSize(pre._originalFile.size)
								})
					}
					className={`absolute bottom-1 left-1 z-10 rounded px-1 py-0.5 text-[10px] font-semibold leading-none ${
						pre._sendOriginal ? 'bg-indigo-600 text-white' : 'bg-black/70 text-white'
					}`}
				>
					{pre._sendOriginal ? t('attachmentPreview.originalBadge') : t('attachmentPreview.optimizedBadge')}
				</button>
			)}

			<div title={attachment.filename} className="flex flex-col rounded bg-item-theme w-[80px] h-[80px] border-theme-primary">
				<div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden rounded-md">
					<div className="min-w-0 min-h-0 w-full h-full flex items-center justify-center overflow-hidden">{thumbnailAttachment}</div>
				</div>
			</div>
		</div>
	);
};

export default AttachmentPreviewThumbnail;
