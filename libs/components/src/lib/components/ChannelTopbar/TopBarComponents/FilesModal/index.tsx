import { useEscapeKeyClose, useOnClickOutside } from '@mezon/core';
import {
	attachmentActions,
	getStore,
	selectAllListDocumentByChannel,
	selectAttachmentPaginationByChannel,
	selectCurrentDM,
	selectCurrentUserId,
	selectCurrentUsername,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { AttachmentTypeUpload, isRealClanId } from '@mezon/utils';
import type { RefObject, UIEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGalleryTarget } from '../../GalleryModal';
import EmptyFile from './EmptyFile';
import FileItem from './FileItem';
import SearchFile from './SearchFile';

const FILES_PAGE_LIMIT = 100;
const LOAD_MORE_THRESHOLD = 200;

type FileModalProps = {
	onClose: () => void;
	rootRef?: RefObject<HTMLElement>;
};

const FileModal = ({ onClose, rootRef }: FileModalProps) => {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useAppDispatch();
	const { channelId, clanId } = useGalleryTarget();
	const isDirect = !isRealClanId(clanId);
	const [keywordSearch, setKeywordSearch] = useState('');

	const allAttachments = useAppSelector((state) => selectAllListDocumentByChannel(state, channelId));
	const pagination = useAppSelector((state) => selectAttachmentPaginationByChannel(state, channelId, AttachmentTypeUpload.doc));
	const currentUserId = useAppSelector(selectCurrentUserId);
	const currentUsername = useAppSelector(selectCurrentUsername);
	const currentDm = useAppSelector(selectCurrentDM);
	const modalRef = useRef<HTMLDivElement>(null);

	const dmUserIds = currentDm?.user_ids;
	const dmUsernames = currentDm?.usernames;
	const fallbackUsernames = useMemo(() => {
		const usernames: Record<string, string> = {};
		if (isDirect) {
			dmUserIds?.forEach((userId, index) => {
				if (dmUsernames?.[index]) {
					usernames[userId] = dmUsernames[index];
				}
			});
		}
		if (currentUserId && currentUsername) {
			usernames[currentUserId] = currentUsername;
		}
		return usernames;
	}, [isDirect, dmUserIds, dmUsernames, currentUserId, currentUsername]);

	useEffect(() => {
		if (!channelId || !clanId) return;
		dispatch(attachmentActions.fetchChannelAttachments({ clanId, channelId, limit: FILES_PAGE_LIMIT, fileType: AttachmentTypeUpload.doc }));
	}, [channelId, clanId, dispatch]);

	const loadOlderFiles = () => {
		if (!channelId || !clanId) return;
		const { isLoading, hasMoreBefore } = selectAttachmentPaginationByChannel(getStore().getState(), channelId, AttachmentTypeUpload.doc);
		const oldestCreateTime = Number(allAttachments[allAttachments.length - 1]?.create_time_seconds);
		if (isLoading || !hasMoreBefore || !oldestCreateTime) return;

		dispatch(
			attachmentActions.fetchChannelAttachments({
				clanId,
				channelId,
				fileType: AttachmentTypeUpload.doc,
				limit: FILES_PAGE_LIMIT,
				before: oldestCreateTime + 1,
				direction: 'before',
				noCache: true
			})
		);
	};

	const handleListScroll = (event: UIEvent<HTMLDivElement>) => {
		const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
		if (scrollHeight - scrollTop - clientHeight <= LOAD_MORE_THRESHOLD) {
			loadOlderFiles();
		}
	};

	const filteredAttachments = allAttachments.filter(
		(attachment) => attachment.filename && attachment.filename.toLowerCase().includes(keywordSearch.toLowerCase())
	);

	useEscapeKeyClose(modalRef, onClose);
	useOnClickOutside(modalRef, onClose, rootRef);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="absolute top-10 right-0 max-md:fixed max-md:top-14 max-md:left-3 max-md:right-3 z-[9999] origin-top-right text-theme-primary"
		>
			<div className="mz-glass-elevated flex flex-col w-full md:w-[500px] lg:w-[540px] max-md:w-auto min-h-[420px] max-h-[80vh] rounded-xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_16px_40px_rgba(0,0,0,0.36))] overflow-hidden">
				<div className="bg-theme-setting-nav flex flex-row items-center justify-between gap-3 px-4 h-[52px] shrink-0 border-b border-color-primary">
					<div className="flex flex-row items-center gap-2.5 shrink-0">
						<MezonIcon icon={MzIcons20.mzFile} className="shrink-0 text-[var(--mz-icon-selected,var(--mz-icon))]" />
						<span className="text-[15px] font-semibold text-theme-primary-active whitespace-nowrap cursor-default">
							{t('modals.files.title')}
						</span>
					</div>
					<SearchFile setKeywordSearch={setKeywordSearch} />
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
						className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-lg text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)] transition-colors cursor-pointer"
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
				</div>
				<div className="flex flex-col gap-2 py-3 px-4 flex-1 overflow-y-auto thread-scroll" onScroll={handleListScroll}>
					{filteredAttachments.map((attachment) => (
						<FileItem
							key={attachment.id}
							attachmentData={attachment}
							channelId={channelId}
							isDirect={isDirect}
							fallbackUsername={fallbackUsernames[attachment.uploader ?? '']}
						/>
					))}

					{pagination.isLoading && <div className="py-2 text-center text-sm text-theme-muted">{t('loading')}</div>}
					{!filteredAttachments.length && !pagination.isLoading && <EmptyFile />}
				</div>
			</div>
		</div>
	);
};

export default FileModal;
