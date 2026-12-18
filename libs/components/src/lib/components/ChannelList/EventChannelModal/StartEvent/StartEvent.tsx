import { autoUpdate, flip, FloatingPortal, offset, shift, useClick, useDismiss, useFloating, useInteractions } from '@floating-ui/react';
import { useEscapeKeyClose, useEventManagement, useEventManagementQuantity } from '@mezon/core';
import { selectCreatingLoaded, selectCurrentClanId, selectShowModelDetailEvent } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons24, MzIcons48 } from '@mezon/ui';
import { ERepeatType, generateE2eId } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ItemPanel from '../../../PanelChannel/ItemPanel';
import { getDefaultCreateEventTimes } from '../timeFomatEvent';
import ListEventManagement from './ListEventManagement';

type StartEventModalProps = {
	onClose: () => void;
	onOpenCreate: () => void;
	onEventUpdateId: (eventId: string) => void;
};

export const StartEventModal = (props: StartEventModalProps) => {
	const { onClose, onOpenCreate, onEventUpdateId } = props;
	const { numberEventManagement, eventsByUser } = useEventManagementQuantity();
	const { t } = useTranslation(['eventCreator']);
	const modalRef = useRef<HTMLDivElement>(null);
	const showModalDetailEvent = useSelector(selectShowModelDetailEvent);
	const currentClanId = useSelector(selectCurrentClanId);
	const createStatus = useSelector(selectCreatingLoaded);
	const { createEventManagement } = useEventManagement();
	const [openCreateMenu, setOpenCreateMenu] = useState(false);
	useEscapeKeyClose(modalRef, onClose);

	const { refs, floatingStyles, context } = useFloating({
		open: openCreateMenu,
		onOpenChange: setOpenCreateMenu,
		placement: 'bottom-start',
		strategy: 'fixed',
		middleware: [offset(4), flip(), shift({ padding: 8 })],
		whileElementsMounted: autoUpdate
	});
	const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context), useDismiss(context)]);

	const handleCreateQuickEvent = useCallback(async () => {
		setOpenCreateMenu(false);
		if (!currentClanId || createStatus === 'loading') return;
		const times = getDefaultCreateEventTimes();
		await createEventManagement(
			currentClanId,
			'',
			'',
			t('actions.quickEventTitle'),
			times.selectedDateStart + times.timeStart,
			times.selectedDateEnd + times.timeEnd,
			'',
			'',
			'0',
			ERepeatType.DOES_NOT_REPEAT,
			true
		);
	}, [currentClanId, createStatus, createEventManagement, t]);

	useEffect(() => {
		if (!showModalDetailEvent && modalRef.current) {
			modalRef.current.focus();
		}
	}, [showModalDetailEvent]);

	return (
		<div ref={modalRef} tabIndex={-1} className="outline-none">
			<div className=" flex justify-between items-center p-4 border-b-theme-primary">
				<div className="flex items-center gap-x-4">
					<div
						className="gap-x-2 flex items-center"
						data-e2e={generateE2eId('clan_page.modal.create_event.event_management.number_of_event')}
					>
						<MezonIcon icon={MzIcons24.mzEvent} className="text-[var(--mz-icon)]" />
						<h4 className="font-bold">
							{numberEventManagement === 0 && t('actions.noEvent')}
							{numberEventManagement === 1 && t('actions.event_one')}
							{numberEventManagement > 1 && t('actions.event_other', { count: numberEventManagement })}
						</h4>
					</div>
					<div className="w-[0.1px] h-4 bg-gray-400"></div>
					<div className="flex items-stretch rounded-lg overflow-hidden text-white font-medium">
						<div
							className="btn-primary btn-primary-hover px-2 py-1 cursor-pointer"
							onClick={onOpenCreate}
							data-e2e={generateE2eId('clan_page.modal.create_event.button_create')}
						>
							{t('actions.create')}
						</div>
						<button
							ref={refs.setReference}
							{...getReferenceProps()}
							type="button"
							disabled={createStatus === 'loading'}
							className="btn-primary btn-primary-hover px-1 flex items-center border-l border-white/30 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
							aria-label={t('actions.createQuickEvent')}
							data-e2e={generateE2eId('clan_page.modal.create_event.button_create_dropdown')}
						>
							<MezonIcon icon={MzIcons16.mzChevronDown} className={`transition-transform ${openCreateMenu ? 'rotate-180' : ''}`} />
						</button>
					</div>
					{openCreateMenu && (
						<FloatingPortal>
							<div ref={refs.setFloating} style={floatingStyles} className="z-[110]" {...getFloatingProps()}>
								<div className="bg-option-theme rounded-md shadow-lg min-w-[200px] p-[10px]">
									<ItemPanel children={t('actions.createQuickEvent')} onClick={handleCreateQuickEvent} />
								</div>
							</div>
						</FloatingPortal>
					)}
				</div>
				<span
					className="text-5xl leading-3 text-theme-primary-hover cursor-pointer"
					onClick={onClose}
					data-e2e={generateE2eId('clan_page.modal.create_event.button_close')}
				>
					×
				</span>
			</div>

			{eventsByUser.length !== 0 ? (
				<div className=" h-fit min-h-80 max-h-[80vh]  overflow-y-scroll hide-scrollbar p-4 gap-y-4 flex flex-col">
					<ListEventManagement
						allEventManagement={eventsByUser}
						openModelUpdate={onOpenCreate}
						onUpdateEventId={onEventUpdateId}
						onClose={onClose}
					/>
				</div>
			) : (
				<div className="h-80 flex flex-col justify-center items-center text-center px-8">
					<div className="relative mb-4">
						<MezonIcon icon={MzIcons48.mzEvent} className="size-[60px] text-[var(--mz-icon)]" />
						<span className="absolute -bottom-2 -left-2 text-yellow-400 text-lg">✦</span>
						<span className="absolute -top-1 -right-3 text-cyan-400 text-xs">✦</span>
						<span className="absolute top-0 right-0 w-1.5 h-1.5 bg-cyan-400 rounded-full"></span>
						<span className="absolute -bottom-1 right-2 w-1 h-1 bg-cyan-400 rounded-full"></span>
					</div>
					<h3 className="text-theme-primary-active font-semibold text-lg mb-2">{t('emptyState.title')}</h3>
					<p className="text-theme-primary text-sm mb-1">
						{t('emptyState.description1')} <span className=" text-sm text-theme-primary">{t('emptyState.clan')}</span>.
					</p>
					<p className="text-theme-primary text-sm">{t('emptyState.description2')}</p>
				</div>
			)}
		</div>
	);
};
