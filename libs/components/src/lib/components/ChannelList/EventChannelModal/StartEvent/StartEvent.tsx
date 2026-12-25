import { autoUpdate, flip, FloatingPortal, offset, shift, useClick, useDismiss, useFloating, useInteractions } from '@floating-ui/react';
import { useEscapeKeyClose, useEventManagement, useEventManagementQuantity } from '@mezon/core';
import {
	appActions,
	createExternalMezonMeet,
	getStore,
	selectAllAccount,
	selectCurrentClanId,
	selectCurrentClanName,
	selectIsQuickEventDefault,
	selectMemberClanByUserId,
	selectShowModelDetailEvent,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons24, MzIcons48 } from '@mezon/ui';
import { ERepeatType, generateE2eId, getNameForPrioritize } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import ModalInvite from '../../../ListMemberInvite/modalInvite';
import { REGEX_INVALID_EVENT_TOPIC } from '../eventHelper';
import { getQuickEventTimes } from '../timeFomatEvent';
import ListEventManagement from './ListEventManagement';

type StartEventModalProps = {
	onClose: () => void;
	onOpenCreate: () => void;
	onEventUpdateId: (eventId: string) => void;
};

export const StartEventModal = (props: StartEventModalProps) => {
	const { onClose, onOpenCreate, onEventUpdateId } = props;
	const { numberEventManagement, eventsByUser } = useEventManagementQuantity();
	const { t } = useTranslation(['eventCreator', 'invitation']);
	const dispatch = useAppDispatch();
	const modalRef = useRef<HTMLDivElement>(null);
	const showModalDetailEvent = useSelector(selectShowModelDetailEvent);
	const currentClanId = useSelector(selectCurrentClanId);
	const isQuickEventDefault = useSelector(selectIsQuickEventDefault);
	const { createEventManagement } = useEventManagement();
	const [openCreateMenu, setOpenCreateMenu] = useState(false);
	const [isCreatingEvent, setIsCreatingEvent] = useState(false);
	const [meetingLink, setMeetingLink] = useState('');
	const [isCreatingLink, setIsCreatingLink] = useState(false);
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
		if (!currentClanId || isCreatingEvent) return;
		setIsCreatingEvent(true);
		const state = getStore().getState();
		const user = selectAllAccount(state)?.user;
		const name = getNameForPrioritize(selectMemberClanByUserId(state, user?.id || '')?.clan_nick, user?.display_name, user?.username) || '';
		const times = getQuickEventTimes();
		const event = await createEventManagement(
			currentClanId,
			'',
			'',
			t('quickEvent.title', { name }).replace(new RegExp(REGEX_INVALID_EVENT_TOPIC, 'g'), ''),
			times.selectedDateStart + times.timeStart,
			times.selectedDateEnd + times.timeEnd,
			t('quickEvent.description', { name, clan: selectCurrentClanName(state) }),
			'',
			'0',
			ERepeatType.DOES_NOT_REPEAT,
			true
		);
		if (!event?.id) {
			setIsCreatingEvent(false);
			toast.error(t('quickEvent.createFailed'));
			return;
		}
		setTimeout(() => setIsCreatingEvent(false), 1000);
	}, [currentClanId, isCreatingEvent, createEventManagement, t]);

	const handleCreate = () => {
		setOpenCreateMenu(false);
		if (isQuickEventDefault) {
			handleCreateQuickEvent();
		} else {
			onOpenCreate();
		}
	};

	const handleSelectCreateMode = (isQuick: boolean) => {
		setOpenCreateMenu(false);
		dispatch(appActions.setIsQuickEventDefault(isQuick));
	};

	const [openMeetingLinkModal, closeMeetingLinkModal] = useModal(
		() => <ModalInvite onClose={closeMeetingLinkModal} open={true} isInviteExternalCalling={true} privateRoomLink={meetingLink} />,
		[meetingLink]
	);

	const handleCreateMeetingLink = async () => {
		setIsCreatingLink(true);
		const link = await dispatch(createExternalMezonMeet())
			.unwrap()
			.catch(() => undefined);
		setIsCreatingLink(false);
		if (!link) {
			toast.error(t('invitation:errors.createInviteLink'));
			return;
		}
		setMeetingLink(link);
		openMeetingLinkModal();
	};

	useEffect(() => {
		if (!showModalDetailEvent && modalRef.current) {
			modalRef.current.focus();
		}
	}, [showModalDetailEvent]);

	return (
		<div ref={modalRef} tabIndex={-1} className="outline-none">
			<div className=" flex justify-between items-center p-4 border-b-theme-primary">
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
					<div
						ref={refs.setReference}
						className={`btn-primary btn-primary-hover flex items-stretch rounded-lg [[data-mz-material='liquid-glass']_&]:rounded-full overflow-hidden font-medium whitespace-nowrap ${isCreatingEvent ? 'opacity-50' : ''}`}
					>
						<button
							type="button"
							disabled={isCreatingEvent}
							className="px-3 py-1.5 cursor-pointer disabled:cursor-not-allowed"
							onClick={handleCreate}
							data-e2e={generateE2eId('clan_page.modal.create_event.button_create')}
						>
							{isQuickEventDefault ? t('actions.createQuickEvent') : t('actions.create')}
						</button>
						<button
							{...getReferenceProps()}
							type="button"
							disabled={isCreatingEvent}
							className="px-2 flex items-center border-l border-white/30 hover:bg-black/15 cursor-pointer disabled:cursor-not-allowed"
							aria-label={t('actions.createQuickEvent')}
							data-e2e={generateE2eId('clan_page.modal.create_event.button_create_dropdown')}
						>
							<MezonIcon icon={MzIcons16.mzChevronDown} className={`transition-transform ${openCreateMenu ? 'rotate-180' : ''}`} />
						</button>
					</div>
					{openCreateMenu && (
						<FloatingPortal>
							<div ref={refs.setFloating} style={floatingStyles} className="z-[110]" {...getFloatingProps()}>
								<div className="mz-glass-elevated bg-option-theme border-theme-primary rounded-xl shadow-lg w-[300px] max-w-[calc(100vw-16px)] p-1 flex flex-col gap-0.5">
									{[false, true].map((isQuick) => (
										<button
											key={String(isQuick)}
											type="button"
											className="flex items-start gap-2 p-2 rounded-lg bg-item-hover text-left cursor-pointer"
											onClick={() => handleSelectCreateMode(isQuick)}
										>
											<span className="w-4 pt-0.5 shrink-0 text-theme-primary-active">
												{isQuickEventDefault === isQuick && <MezonIcon icon={MzIcons16.mzCheck} />}
											</span>
											<span className="flex flex-col gap-0.5 min-w-0">
												<span className="text-sm font-semibold text-theme-primary-active">
													{isQuick ? t('actions.createQuickEvent') : t('actions.create')}
												</span>
												<span className="text-xs text-theme-primary">
													{isQuick ? t('quickEvent.optionDescription') : t('quickEvent.fullOptionDescription')}
												</span>
											</span>
										</button>
									))}
								</div>
							</div>
						</FloatingPortal>
					)}
					<button
						type="button"
						disabled={isCreatingLink}
						className="px-3 py-1.5 rounded-lg [[data-mz-material='liquid-glass']_&]:rounded-full border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active font-medium whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
						onClick={handleCreateMeetingLink}
						data-e2e={generateE2eId('clan_page.modal.create_event.button_create_meeting_link')}
					>
						{t('actions.createMeetingLink')}
					</button>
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
