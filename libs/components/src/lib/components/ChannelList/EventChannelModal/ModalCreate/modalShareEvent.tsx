import { useOnClickOutside } from '@mezon/core';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import ButtonCopy from '../../../ButtonSwitchCustom/CopyButtonComponent';

type ModalShareEventProps = {
	channelLabel?: string;
	isPrivateVoice?: boolean;
	setOpenModalShareEvent: React.Dispatch<React.SetStateAction<boolean>>;
	link?: string;
};

const ModalShareEvent = (props: ModalShareEventProps) => {
	const { channelLabel, isPrivateVoice, setOpenModalShareEvent, link } = props;
	const { t } = useTranslation('eventCreator');

	const closeModal = () => {
		setOpenModalShareEvent(false);
	};

	const panelRef = useRef(null);
	const modalRef = useRef<HTMLDivElement>(null);
	useOnClickOutside(panelRef, closeModal);

	const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			closeModal();
		}
	};

	useEffect(() => {
		if (modalRef.current) {
			modalRef.current.focus();
		}
	}, []);

	const modal = (
		<div
			ref={modalRef}
			tabIndex={-1}
			data-mz-portal-modal="true"
			onKeyDown={handleKeyDown}
			onMouseDown={(e) => e.stopPropagation()}
			className="outline-none w-[100vw] h-[100vh] overflow-hidden fixed top-0 left-0 z-[150] bg-black bg-opacity-80 bg-modal-overlay flex flex-row justify-center items-center"
		>
			<div
				ref={panelRef}
				className="mz-glass-modal w-fit h-fit bg-theme-setting-primary rounded-xl flex-col justify-start  items-start gap-3 inline-flex overflow-hidden"
			>
				<div className="text-theme-primary w-[440px] p-4">
					<div className="flex justify-between pb-4 font-bold text-base">
						<h3 className="text-theme-primary-active">{t('eventDetail.inviteFriends')}</h3>
						<button
							title="Close"
							onClick={closeModal}
							className="text-theme-primary-hover transition"
							data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.close_modal_copy_link')}
						>
							✕
						</button>
					</div>
					<div className="pb-4 flex items-center gap-x-2 text-theme-primary-active">
						<MezonIcon icon={isPrivateVoice ? MzIcons20.mzSpeakerLock : MzIcons20.mzSpeaker} className="text-[var(--mz-icon)]" />
						<p>{channelLabel}</p>
					</div>
					<p className="pb-4">{t('eventDetail.shareLink')}</p>
					<div className="flex items-center bg-theme-input border-theme-primary py-2 px-1 pr-2 rounded-lg">
						<input
							type="text"
							value={link}
							readOnly
							className="bg-transparent text-theme-primary-active flex-1 px-2 outline-none truncate"
						/>
						<ButtonCopy copyText={link} className="py-[6px] px-2 rounded-md" />
					</div>
				</div>
			</div>
		</div>
	);

	return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
export default ModalShareEvent;
