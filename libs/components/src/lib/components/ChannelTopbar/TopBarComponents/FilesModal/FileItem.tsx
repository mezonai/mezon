import { useCdnUrlSigner } from '@mezon/core';
import type { AttachmentEntity } from '@mezon/store';
import { selectMemberClanByUserId, selectMemberGroupByUserId, selectMessageByMessageId, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import {
	EFailAttachment,
	convertTimeString,
	fetchDownloadBlob,
	generateE2eId,
	isAttachmentPresignPendingForMessage,
	shouldHidePresignAttachment
} from '@mezon/utils';
import type { ChannelStreamMode } from 'mezon-js';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RenderAttachmentThumbnail } from '../../../ThumbnailAttachmentRender';

export const BLOB_URL_REVOKE_DELAY_MS = 60_000;

type FileItemProps = {
	readonly attachmentData: AttachmentEntity;
	readonly mode?: ChannelStreamMode;
	readonly channelId?: string;
	readonly isDirect?: boolean;
	readonly fallbackUsername?: string;
	readonly onJumpToMessage?: (attachment: AttachmentEntity) => void;
};

const FileItem = ({ attachmentData, mode, channelId, isDirect = false, fallbackUsername, onJumpToMessage }: FileItemProps) => {
	const { t } = useTranslation('channelTopbar');
	const { t: tCommon } = useTranslation('common');
	const sourceMessage = useAppSelector((state) =>
		attachmentData.message_id && channelId ? selectMessageByMessageId(state, channelId, attachmentData.message_id) : undefined
	);
	const isPresignPending = isAttachmentPresignPendingForMessage(attachmentData.url, sourceMessage);
	const isHidden = shouldHidePresignAttachment(attachmentData.url, sourceMessage);
	const { signCdnUrl } = useCdnUrlSigner([attachmentData.url], channelId);
	const userSendAttachment = useAppSelector((state) =>
		isDirect
			? selectMemberGroupByUserId(state, channelId ?? '', attachmentData?.uploader ?? '')
			: selectMemberClanByUserId(state, attachmentData?.uploader ?? '')
	);
	const username = userSendAttachment?.user?.username || sourceMessage?.username || fallbackUsername;
	const attachmentSendTime = attachmentData?.create_time_seconds ? convertTimeString(attachmentData?.create_time_seconds * 1000) : '';
	const fileType = getFileExtension(attachmentData?.filetype ?? '');

	function getFileExtension(filetype: string) {
		if (filetype === 'application/vnd.android.package-archive') {
			return 'FILE';
		}

		return filetype ?? 'FILE';
	}

	const handleDownload = async (event: React.MouseEvent) => {
		event.stopPropagation();
		try {
			const blob = await fetchDownloadBlob(signCdnUrl(attachmentData?.url) as string);
			if (!blob) {
				return;
			}
			const dataUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = dataUrl;
			a.download = attachmentData.filename as string;
			a.click();
			setTimeout(() => URL.revokeObjectURL(dataUrl), BLOB_URL_REVOKE_DELAY_MS);
		} catch (error) {
			console.error('Error during download:', error);
		}
	};
	const thumbnailAttachment = RenderAttachmentThumbnail({
		attachment: { ...attachmentData, channel_id: channelId, url: signCdnUrl(attachmentData.url) },
		size: 'w-8 h-10',
		isFileList: true,
		isPresignPending
	});

	const hideTheInformationFile =
		attachmentData.filetype !== 'image/gif' &&
		attachmentData.filetype !== 'image/png' &&
		attachmentData.filetype !== 'image/jpeg' &&
		attachmentData.filetype !== 'video/mp4';

	const [hoverShowOptButtonStatus, setHoverShowOptButtonStatus] = useState(false);
	const hoverOptButton = () => {
		setHoverShowOptButtonStatus(true);
	};

	if (isHidden) return null;

	return (
		<div
			onMouseEnter={hoverOptButton}
			onMouseLeave={() => setHoverShowOptButtonStatus(false)}
			onClick={(event) => {
				event.stopPropagation();
				handleDownload(event);
			}}
			className={`cursor-pointer break-all w-full gap-3 flex py-3 pl-3 pr-3 rounded-lg max-w-full ${hideTheInformationFile ? 'bg-theme-setting-nav border-theme-primary' : ''}  relative`}
			role="button"
			data-e2e={generateE2eId('chat.channel_message.header.button.file.item')}
		>
			<div className="flex items-center">{thumbnailAttachment}</div>
			{attachmentData.filename === EFailAttachment.FAIL_ATTACHMENT ? (
				<div className="text-red-500">{t('fileItem.attachmentFailed')}</div>
			) : (
				hideTheInformationFile && (
					<div className="cursor-pointer">
						<p
							className="text-blue-500 hover:underline w-fit one-line"
							data-e2e={generateE2eId('chat.channel_message.header.button.file.item.file_name')}
						>
							{attachmentData?.filename ?? 'File'}
						</p>
						{hoverShowOptButtonStatus ? (
							<span>
								{t('fileItem.download')} <span className="font-medium uppercase">{fileType}</span>
							</span>
						) : (
							<p className=" w-fit one-line" data-e2e={generateE2eId('chat.channel_message.header.button.file.item.by_time')}>
								{t('fileItem.sharedBy', { username, time: attachmentSendTime })}
							</p>
						)}
					</div>
				)
			)}
			{hoverShowOptButtonStatus &&
				attachmentData.filename !== EFailAttachment.FAIL_ATTACHMENT &&
				(hideTheInformationFile || (attachmentData.message_id && onJumpToMessage)) && (
					<div className="absolute right-4 top-1/2 flex -translate-y-1/2 flex-row items-center gap-2">
						{attachmentData.message_id && onJumpToMessage && (
							<button
								type="button"
								onClick={(event) => {
									event.stopPropagation();
									onJumpToMessage(attachmentData);
								}}
								className="h-8 rounded-md px-2 text-xs bg-theme-input bg-secondary-button-hover text-theme-primary-hover"
							>
								{tCommon('jumpTo')}
							</button>
						)}
						{hideTheInformationFile && (
							<button
								type="button"
								onClick={(event) => {
									event.stopPropagation();
									handleDownload(event);
								}}
								className="rounded-md w-8 h-8 flex flex-row justify-center items-center cursor-pointer bg-theme-input bg-secondary-button-hover text-theme-primary-hover group/mzi"
							>
								<MezonIcon
									icon={MzIcons16.mzDownload}
									className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
								/>
							</button>
						)}
					</div>
				)}
		</div>
	);
};

export default FileItem;
