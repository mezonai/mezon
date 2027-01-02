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
import { useTranslation } from 'react-i18next';
import { RenderAttachmentThumbnail } from '../../../ThumbnailAttachmentRender';

export const BLOB_URL_REVOKE_DELAY_MS = 60_000;

type FileItemProps = {
	readonly attachmentData: AttachmentEntity;
	readonly channelId?: string;
	readonly isDirect?: boolean;
	readonly fallbackUsername?: string;
	readonly onJumpToMessage?: (attachment: AttachmentEntity) => void;
};

const FileItem = ({ attachmentData, channelId, isDirect = false, fallbackUsername, onJumpToMessage }: FileItemProps) => {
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
			const parsedSize = Number(attachmentData?.filesize);
			const expectedSize = Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : undefined;
			const blob = await fetchDownloadBlob(signCdnUrl(attachmentData?.url) as string, undefined, {}, { expectedSize });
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

	const jumpToMessage = attachmentData.message_id && attachmentData.message_id !== '0' ? onJumpToMessage : undefined;

	if (isHidden) return null;

	return (
		<div
			onClick={handleDownload}
			className={`group/file relative cursor-pointer break-all w-full gap-3 flex p-3 rounded-lg max-w-full [@media(hover:none)]:flex-wrap ${hideTheInformationFile ? 'bg-theme-setting-nav border-theme-primary' : ''}`}
			role="group"
			aria-label={attachmentData.filename}
			data-e2e={generateE2eId('chat.channel_message.header.button.file.item')}
		>
			<div className="flex items-center">{thumbnailAttachment}</div>
			{attachmentData.filename === EFailAttachment.FAIL_ATTACHMENT ? (
				<div className="text-red-500">{t('fileItem.attachmentFailed')}</div>
			) : (
				hideTheInformationFile && (
					<div className="min-w-0 flex-1 [@media(hover:none)]:basis-1/2">
						<p
							className="text-blue-500 hover:underline w-fit one-line"
							data-e2e={generateE2eId('chat.channel_message.header.button.file.item.file_name')}
						>
							{attachmentData?.filename ?? 'File'}
						</p>
						<span className="hidden truncate group-hover/file:block">
							{t('fileItem.download')} <span className="font-medium uppercase">{fileType}</span>
						</span>
						<p
							className="w-fit one-line group-hover/file:hidden"
							data-e2e={generateE2eId('chat.channel_message.header.button.file.item.by_time')}
						>
							{t('fileItem.sharedBy', { username, time: attachmentSendTime })}
						</p>
					</div>
				)
			)}
			{attachmentData.filename !== EFailAttachment.FAIL_ATTACHMENT && (hideTheInformationFile || jumpToMessage) && (
				<div
					className="absolute right-3 ml-auto flex shrink-0 items-center gap-2 self-center opacity-0
						group-hover/file:static group-hover/file:opacity-100 focus-within:static focus-within:opacity-100
						[@media(hover:none)]:static [@media(hover:none)]:opacity-100"
				>
					{jumpToMessage && (
						<button
							type="button"
							aria-label={tCommon('jumpToMessage')}
							onClick={(event) => {
								event.stopPropagation();
								jumpToMessage(attachmentData);
							}}
							className="h-8 rounded-md px-2 text-xs bg-theme-input bg-secondary-button-hover text-theme-primary-hover"
						>
							{tCommon('jumpTo')}
						</button>
					)}
					{hideTheInformationFile && (
						<button
							type="button"
							aria-label={t('fileItem.download')}
							onClick={handleDownload}
							className="rounded-md w-8 h-8 flex flex-row justify-center items-center cursor-pointer bg-theme-input bg-secondary-button-hover text-theme-primary-hover group/mzi"
						>
							<MezonIcon icon={MzIcons16.mzDownload} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
						</button>
					)}
				</div>
			)}
		</div>
	);
};

export default FileItem;
