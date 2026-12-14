import { useEventManagement, useOnClickOutside } from '@mezon/core';
import type { EventManagementEntity } from '@mezon/store';
import { generateE2eId } from '@mezon/utils';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

type ModalDelEventProps = {
	event: EventManagementEntity | undefined;
	setOpenModalDelEvent: React.Dispatch<React.SetStateAction<boolean>>;
};

const ModalDelEvent = (props: ModalDelEventProps) => {
	const { event, setOpenModalDelEvent } = props;
	const { deleteEventManagement } = useEventManagement();
	const { t } = useTranslation('eventCreator');

	const handleDeleteEvent = async () => {
		await deleteEventManagement(event?.clan_id || '0', event?.id || '', event?.creator_id || '', event?.title || '');
		closeModal();
	};

	const closeModal = () => {
		setOpenModalDelEvent(false);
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

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			onKeyDown={handleKeyDown}
			className="outline-none w-[100vw] h-[100vh] overflow-hidden fixed top-0 left-0 z-50 bg-black bg-opacity-80 flex flex-row justify-center items-center"
		>
			<div
				ref={panelRef}
				className="w-fit h-fit bg-theme-setting-primary border-theme-primary [box-shadow:var(--mz-shadow-card)] text-theme-primary rounded-lg flex-col justify-start items-start gap-3 inline-flex overflow-hidden"
			>
				<div className=" w-[440px]">
					<div className="p-4 pb-0">
						<h3 className="font-bold pb-4 text-xl text-theme-primary-active">{t('actions.cancelEventQuestion')}</h3>
						<p className="pb-4">{t('actions.confirmCancelEvent')}</p>
					</div>
					<div className="w-full  p-4 flex justify-end gap-x-4 font-medium">
						<button onClick={closeModal} className="px-4 py-2 hover:underline rounded">
							{t('actions.neverMind')}
						</button>
						<button
							onClick={handleDeleteEvent}
							className="px-4 py-2 bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] rounded transition-colors"
							data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.confirm_cancel_event')}
						>
							{t('actions.cancelEvent')}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};
export default ModalDelEvent;
