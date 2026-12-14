import { useAppNavigation, useEscapeKeyClose } from '@mezon/core';
import type { ChannelsEntity } from '@mezon/store';
import {
	channelsActions,
	selectChannelById,
	selectChannelFirst,
	selectChannelSecond,
	selectCurrentChannelId,
	selectCurrentClanId,
	threadsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { checkIsThread } from '@mezon/utils';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';

interface DeleteModalProps {
	onClose: () => void;
	onCloseModal?: () => void;
	channelLabel: string;
	channelId: string;
}

export const DeleteModal: React.FC<DeleteModalProps> = ({ onClose, onCloseModal, channelLabel, channelId }) => {
	const { t } = useTranslation('channelSetting');
	const dispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const channelFirst = useSelector(selectChannelFirst);
	const channelSecond = useSelector(selectChannelSecond);
	let channelNavId = channelFirst.id;

	const selectedChannel = useAppSelector((state) => selectChannelById(state, channelId ?? '')) || {};

	const isThread = checkIsThread(selectedChannel as ChannelsEntity);

	const { toChannelPage } = useAppNavigation();
	const navigate = useNavigate();

	const handleDeleteChannel = async (channelId: string) => {
		await dispatch(channelsActions.deleteChannel({ channelId, clanId: currentClanId as string }));

		if (isThread) {
			const parentChannelId = (selectedChannel?.parent_id as string) || '';
			const threadId = selectedChannel?.id as string;
			if (parentChannelId && threadId) {
				await dispatch(threadsActions.remove(threadId));
				await dispatch(threadsActions.removeThreadFromCache({ channelId: parentChannelId, threadId }));
			}
		}
		if (channelId === currentChannelId) {
			if (currentChannelId === channelNavId) {
				channelNavId = channelSecond.id;
			}
			const channelPath = toChannelPage(channelNavId ?? '', currentClanId ?? '');
			navigate(channelPath);
		}
		onClose();
		if (onCloseModal) {
			onCloseModal();
		}
	};

	useEffect(() => {
		const handleEnterKey = (event: KeyboardEvent) => {
			if (event.key === 'Enter') {
				handleDeleteChannel(channelId);
			}
		};

		document.addEventListener('keydown', handleEnterKey);
		return () => {
			document.removeEventListener('keydown', handleEnterKey);
		};
	}, [handleDeleteChannel]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, onClose);

	return (
		<div ref={modalRef} tabIndex={-1} className="fixed inset-0 flex items-center justify-center z-[60] px-4 text-theme-primary" onClick={onClose}>
			<div className="fixed inset-0 bg-modal-overlay backdrop-blur-[2px]" />
			<div
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="mz-glass-modal relative z-10 w-full max-w-[440px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] overflow-hidden"
			>
				<div className="px-6 pt-6 pb-5">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={MzIcons20.mzTrash} />
						</div>
						<div className="min-w-0 flex-1">
							<h2 className="text-lg font-semibold leading-snug text-theme-primary-active break-words">
								{isThread ? t('confirm.deleteThread.title') : t('confirm.deleteChannel.title')}
							</h2>
							<p className="mt-1.5 text-sm leading-relaxed text-theme-muted break-words">
								{isThread
									? t('confirm.deleteThread.content', { channelName: channelLabel })
									: t('confirm.deleteChannel.content', { channelName: channelLabel })}
							</p>
						</div>
					</div>
				</div>
				<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
					>
						{t('confirm.cancel')}
					</button>
					<button
						type="button"
						onClick={() => handleDeleteChannel(channelId)}
						className="mz-btn-danger-glass h-9 px-4 inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer"
					>
						{isThread ? t('confirm.deleteThread.confirmText') : t('confirm.deleteChannel.confirmText')}
					</button>
				</div>
			</div>
		</div>
	);
};
