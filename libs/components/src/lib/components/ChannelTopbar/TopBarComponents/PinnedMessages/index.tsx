import { ColorRoleProvider, useAppParams, useEscapeKeyClose, useOnClickOutside } from '@mezon/core';
import type { PinMessageEntity } from '@mezon/store';
import { pinMessageActions, selectCurrentChannelClanId, selectCurrentChannelId, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { ApiMessageAttachment } from 'mezon-js';
import type { RefObject } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { ModalDeletePinMess } from './DeletePinMessPopup';
import ListPinMessage from './ListPinMessage';

type PinnedMessagesProps = {
	onClose: () => void;
	rootRef?: RefObject<HTMLElement>;
	mode?: number;
};

export type UnpinMessageObject = {
	pinMessage: PinMessageEntity;
	contentString: string;
	attachments: ApiMessageAttachment[];
};

const PinnedMessages = ({ onClose, rootRef, mode }: PinnedMessagesProps) => {
	const { t } = useTranslation('channelTopbar');
	const modalRef = useRef<HTMLDivElement>(null);
	const dispatch = useAppDispatch();

	const { directId } = useAppParams();
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentChannelClanId = useSelector(selectCurrentChannelClanId);
	const [unpinMess, setUnpinMess] = useState<UnpinMessageObject | null>(null);

	const handleUnPinMessage = (messageId: string) => {
		const channelId = directId || currentChannelId || '';
		dispatch(
			pinMessageActions.deleteChannelPinMessage({
				channel_id: channelId || '',
				message_id: messageId,
				clan_id: currentChannelClanId || '0',
				pin_id: unpinMess?.pinMessage.id
			})
		);
	};

	const handleClosePinnedModal = () => {
		if (unpinMess) return;
		onClose();
	};

	const handleCloseDeleteModal = () => {
		setUnpinMess(null);
		closeDeletePinMessage();
	};

	const modalDeleteRef = useRef(null);
	const [openDeletePinMessage, closeDeletePinMessage] = useModal(() => {
		if (!unpinMess?.pinMessage) return null;

		return (
			<ColorRoleProvider>
				<ModalDeletePinMess
					pinMessage={unpinMess?.pinMessage as PinMessageEntity}
					contentString={unpinMess?.contentString}
					handlePinMessage={() => handleUnPinMessage(unpinMess?.pinMessage.message_id || '0')}
					closeModal={handleCloseDeleteModal}
					attachments={unpinMess?.attachments as ApiMessageAttachment[]}
					modalref={modalDeleteRef}
					mode={mode}
				/>
			</ColorRoleProvider>
		);
	}, [unpinMess, mode]);

	const handleUnPinConfirm = (unpinValue: UnpinMessageObject) => {
		setUnpinMess({
			pinMessage: unpinValue.pinMessage,
			attachments: unpinValue.attachments,
			contentString: unpinValue.contentString
		});
		openDeletePinMessage();
	};

	useEscapeKeyClose(modalRef, handleClosePinnedModal);
	useOnClickOutside(modalRef, handleClosePinnedModal, rootRef);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="absolute top-10 right-0 max-md:fixed max-md:top-14 max-md:left-3 max-md:right-3 z-[9999] origin-top-right text-theme-primary"
		>
			<div className="mz-glass-elevated flex flex-col w-full md:w-[500px] lg:w-[540px] max-md:w-auto min-h-[420px] max-h-[80vh] rounded-xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_16px_40px_rgba(0,0,0,0.36))] overflow-hidden">
				<div className="flex flex-row items-center justify-between gap-3 px-4 h-[52px] shrink-0 bg-theme-setting-nav border-b border-color-primary">
					<div className="flex flex-row items-center gap-2.5 shrink-0">
						<MezonIcon icon={MzIcons20.mzPin} className="shrink-0 text-[var(--mz-icon-selected,var(--mz-icon))]" />
						<span className="text-[15px] font-semibold text-theme-primary-active whitespace-nowrap cursor-default">
							{t('modals.pinnedMessages.title')}
						</span>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
						className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)] transition-colors cursor-pointer"
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
				</div>
				<div className="flex flex-col flex-1 overflow-y-auto thread-scroll px-4 py-3">
					<ListPinMessage mode={mode} onClose={onClose} handleUnPinConfirm={handleUnPinConfirm} />
				</div>
			</div>
		</div>
	);
};

export default PinnedMessages;
