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
			className="absolute max-sbm:fixed max-sbm:top-[calc(3.5rem_+_var(--mz-audio-bar-h,0px))] max-sbm:left-4 max-sbm:right-4 top-10 right-0 shadow z-50 origin-top-right text-theme-primary"
		>
			<div className="mz-glass-elevated flex flex-col rounded-xl w-[420px] max-sbm:w-auto max-h-[80vh] overflow-hidden shadow-shadowBorder bg-theme-setting-primary">
				<div className=" flex flex-row items-center justify-between p-[16px] h-12 border-b-theme-primary bg-theme-setting-nav">
					<div className="flex flex-row items-center pr-[16px] gap-4 bg-theme-primary-nav">
						<MezonIcon icon={MzIcons20.mzPin} className="text-[var(--mz-icon)]" />
						<span className="text-base font-medium cursor-default ">{t('modals.pinnedMessages.title')}</span>
					</div>
					<button type="button" onClick={handleClosePinnedModal} className="text-theme-primary text-theme-primary-hover group/mzi">
						<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					</button>
				</div>
				<div className={`flex flex-col flex-1 overflow-y-auto thread-scroll`}>
					<ListPinMessage mode={mode} onClose={onClose} handleUnPinConfirm={handleUnPinConfirm} />
				</div>
			</div>
		</div>
	);
};

export default PinnedMessages;
