/* eslint-disable react-hooks/exhaustive-deps */
import { useEventManagement } from '@mezon/core';
import {
	eventManagementActions,
	selectAllTextChannel,
	selectChannelById,
	selectCreatingLoaded,
	selectCurrentClanId,
	selectEventById,
	selectVoiceChannelAll,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import type { ContentSubmitEventProps } from '@mezon/utils';
import { ERepeatType, OptionEvent, Tabs_Option, generateE2eId, normalizeCalendarUnixSeconds, sanitizeCalendarEventTitle } from '@mezon/utils';
import isEqual from 'lodash.isequal';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { REGEX_INVALID_EVENT_TOPIC } from '../eventHelper';
import { formatTimeStringToHourFormat, getDefaultCreateEventTimes, getTimeTodayMidNight } from '../timeFomatEvent';
import EventInfoModal from './eventInfoModal';
import HeaderEventCreate from './headerEventCreate';
import LocationModal from './locationModal';
import ReviewModal from './reviewModal';

export type ModalCreatePrefill = {
	topic?: string;
	description?: string;
	startTimeSeconds?: number;
	endTimeSeconds?: number;
	repeatType?: number;
};

export type ModalCreateProps = {
	onClose: () => void;
	onCloseEventModal: () => void;
	clearEventId: () => void;
	eventId?: string;
	prefill?: ModalCreatePrefill;
};

const VALID_REPEAT_TYPES = new Set<number>([
	ERepeatType.DOES_NOT_REPEAT,
	ERepeatType.WEEKLY_ON_DAY,
	ERepeatType.EVERY_OTHER_DAY,
	ERepeatType.MONTHLY,
	ERepeatType.ANNUALLY,
	ERepeatType.EVERY_WEEKDAY
]);

function truncateEventDescription(raw?: string): string {
	const trimmed = (raw ?? '').trim();
	if (trimmed.length <= 255) return trimmed;
	const sliced = trimmed.slice(0, 255);
	const lastCode = sliced.charCodeAt(sliced.length - 1);
	return lastCode >= 0xd800 && lastCode <= 0xdbff ? sliced.slice(0, -1) : sliced;
}

function sanitizePrefillTopic(raw?: string): string {
	const sanitized = sanitizeCalendarEventTitle(raw ?? '');
	if (!REGEX_INVALID_EVENT_TOPIC.test(sanitized)) {
		return sanitized;
	}
	return sanitized.replace(new RegExp(REGEX_INVALID_EVENT_TOPIC.source, 'g'), ' ').replace(/\s+/g, ' ').trim();
}

function resolvePrefillRepeatType(repeatType: number | undefined, startSeconds: number): ERepeatType {
	if (repeatType === undefined || !VALID_REPEAT_TYPES.has(repeatType)) {
		return ERepeatType.DOES_NOT_REPEAT;
	}
	if (repeatType === ERepeatType.EVERY_WEEKDAY) {
		const day = new Date(startSeconds * 1000).getDay();
		if (day === 0 || day === 6) {
			return ERepeatType.DOES_NOT_REPEAT;
		}
	}
	return repeatType as ERepeatType;
}

function buildPrefillTimes(prefill: ModalCreatePrefill, fallbackTimes: ReturnType<typeof getDefaultCreateEventTimes>) {
	const startSec = prefill.startTimeSeconds ? normalizeCalendarUnixSeconds(prefill.startTimeSeconds) : 0;
	if (startSec <= 0) {
		return {
			selectedDateStart: fallbackTimes.selectedDateStart,
			selectedDateEnd: fallbackTimes.selectedDateStart,
			timeStart: fallbackTimes.timeStart,
			timeEnd: fallbackTimes.timeEnd,
			startSeconds: Math.floor((fallbackTimes.selectedDateStart + fallbackTimes.timeStart) / 1000)
		};
	}

	const selectedDateStart = getTimeTodayMidNight(startSec * 1000);
	const timeStart = formatTimeStringToHourFormat(startSec);
	const rawEndSec = prefill.endTimeSeconds ? normalizeCalendarUnixSeconds(prefill.endTimeSeconds) : 0;
	const effectiveEndSec = rawEndSec > startSec ? rawEndSec : startSec + 3600;
	const endDateMidnight = getTimeTodayMidNight(effectiveEndSec * 1000);
	let timeEnd = formatTimeStringToHourFormat(effectiveEndSec);
	const MAX_SLOT_23_45_MS = (23 * 60 + 45) * 60 * 1000;
	const MAX_SLOT_23_59_MS = (23 * 60 + 59) * 60 * 1000;
	if (endDateMidnight > selectedDateStart || timeEnd <= timeStart) {
		timeEnd =
			timeStart < MAX_SLOT_23_45_MS ? MAX_SLOT_23_45_MS : timeStart < MAX_SLOT_23_59_MS ? MAX_SLOT_23_59_MS : MAX_SLOT_23_59_MS + 59 * 1000;
	}

	return {
		selectedDateStart,
		selectedDateEnd: selectedDateStart,
		timeStart,
		timeEnd,
		startSeconds: startSec
	};
}

enum EventTabIndex {
	LOCATION = 0,
	EVENTINFO = 1,
	REVIEW = 2
}

const ModalCreate = (props: ModalCreateProps) => {
	const { onClose, eventId, clearEventId, prefill } = props;
	const { t } = useTranslation('eventCreator');
	const currentClanId = useSelector(selectCurrentClanId);
	const voicesChannel = useSelector(selectVoiceChannelAll);
	const textChannels = useSelector(selectAllTextChannel);

	const tabs = [t('tabs.location'), t('tabs.eventInfo'), t('tabs.review')];
	const [currentModal, setCurrentModal] = useState(0);
	const currentEvent = useAppSelector((state) => selectEventById(state, currentClanId ?? '', eventId ?? ''));
	// detach event type
	const isEditEventAction = Boolean(currentEvent);
	const isClanEvent = currentEvent?.channel_id === undefined;
	const isChannelEvent = Boolean(currentEvent?.channel_id && currentEvent?.channel_id !== '0');
	const isPrivateEvent = currentEvent?.is_external;
	const eventChannel = useAppSelector((state) => selectChannelById(state, currentEvent ? currentEvent.channel_id || '0' : '')) || {};

	const createStatus = useSelector(selectCreatingLoaded);
	const dispatch = useAppDispatch();

	const defaultCreateEventTimes = useMemo(() => getDefaultCreateEventTimes(), []);
	const toMsFromSeconds = useCallback((seconds?: number) => (typeof seconds === 'number' ? seconds * 1000 : undefined), []);

	const [contentSubmit, setContentSubmit] = useState<ContentSubmitEventProps>(() => {
		if (currentEvent) {
			return {
				topic: currentEvent.title || '',
				address: currentEvent?.address || '',
				timeStart: currentEvent?.start_time_seconds
					? formatTimeStringToHourFormat(currentEvent.start_time_seconds)
					: defaultCreateEventTimes.timeStart,
				timeEnd: currentEvent?.end_time_seconds
					? formatTimeStringToHourFormat(currentEvent?.end_time_seconds)
					: defaultCreateEventTimes.timeEnd,
				selectedDateStart: currentEvent?.start_time_seconds
					? getTimeTodayMidNight(toMsFromSeconds(currentEvent.start_time_seconds))
					: defaultCreateEventTimes.selectedDateStart,
				selectedDateEnd: currentEvent?.end_time_seconds
					? getTimeTodayMidNight(toMsFromSeconds(currentEvent?.end_time_seconds))
					: defaultCreateEventTimes.selectedDateEnd,
				voiceChannel: currentEvent?.channel_voice_id || '',
				logo: currentEvent.logo || '',
				description: currentEvent.description || '',
				textChannelId: currentEvent.channel_id || '0',
				repeatType: currentEvent.repeat_type || ERepeatType.DOES_NOT_REPEAT,
				isPrivate: Boolean(currentEvent?.is_external)
			};
		}

		if (prefill) {
			const prefillTimes = buildPrefillTimes(prefill, defaultCreateEventTimes);
			return {
				topic: sanitizePrefillTopic(prefill.topic),
				address: '',
				timeStart: prefillTimes.timeStart,
				timeEnd: prefillTimes.timeEnd,
				selectedDateStart: prefillTimes.selectedDateStart,
				selectedDateEnd: prefillTimes.selectedDateEnd,
				voiceChannel: '',
				logo: '',
				description: truncateEventDescription(prefill.description),
				textChannelId: '',
				repeatType: resolvePrefillRepeatType(prefill.repeatType, prefillTimes.startSeconds),
				isPrivate: false
			};
		}

		return {
			topic: '',
			address: '',
			timeStart: defaultCreateEventTimes.timeStart,
			timeEnd: defaultCreateEventTimes.timeEnd,
			selectedDateStart: defaultCreateEventTimes.selectedDateStart,
			selectedDateEnd: defaultCreateEventTimes.selectedDateEnd,
			voiceChannel: '',
			logo: '',
			description: '',
			textChannelId: '',
			repeatType: ERepeatType.DOES_NOT_REPEAT,
			isPrivate: false
		};
	});
	const [buttonWork, setButtonWork] = useState(true);
	const [errorOption, setErrorOption] = useState(false);
	const [errorTime, setErrorTime] = useState(false);

	const { createEventManagement } = useEventManagement();

	const [option, setOption] = useState<string>('');

	const isExistChannelVoice = Boolean(currentEvent?.channel_voice_id);
	const isExistAddress = Boolean(currentEvent?.address);
	const isExistPrivateEvent = currentEvent?.is_external;

	useEffect(() => {
		if (!currentEvent || option) {
			return;
		}

		if (isExistChannelVoice) {
			setOption(OptionEvent.OPTION_SPEAKER);
		} else if (isExistAddress) {
			setOption(OptionEvent.OPTION_LOCATION);
		} else if (isExistPrivateEvent) {
			setOption(OptionEvent.PRIVATE_EVENT);
		}
	}, [currentEvent, option, isExistChannelVoice, isExistAddress, isExistPrivateEvent]);

	const choiceSpeaker = useMemo(() => {
		return option === OptionEvent.OPTION_SPEAKER || (!option && isExistChannelVoice && !isExistAddress && !isExistPrivateEvent);
	}, [isExistChannelVoice, isExistAddress, isExistPrivateEvent, option]);

	const choiceLocation = useMemo(() => {
		return option === OptionEvent.OPTION_LOCATION || (!option && isExistAddress && !isExistChannelVoice && !isExistPrivateEvent);
	}, [isExistChannelVoice, isExistAddress, isExistPrivateEvent, option]);

	const choicePrivateEvent = useMemo(() => {
		return option === OptionEvent.PRIVATE_EVENT || (!option && isExistPrivateEvent && !isExistChannelVoice && !isExistAddress);
	}, [isExistChannelVoice, isExistAddress, isExistPrivateEvent, option]);

	const handleNext = (currentModal: number) => {
		if (currentModal === EventTabIndex.EVENTINFO && !contentSubmit.topic?.trim()) {
			return;
		}
		if (buttonWork && currentModal < tabs.length - 1 && !errorTime && !errorOption) {
			setCurrentModal(currentModal + 1);
		}
	};

	const handleBack = (currentModal: number) => {
		setCurrentModal(currentModal - 1);
	};

	const handleOption = (option: string) => {
		setOption(option);
	};

	const handleCurrentModal = (number: number) => {
		if (errorOption || errorTime) {
			return;
		}

		if (!option) {
			return;
		}

		if (currentModal === EventTabIndex.LOCATION && number === EventTabIndex.REVIEW && !contentSubmit.topic?.trim()) {
			return;
		}

		if (buttonWork || number < 1) {
			setCurrentModal(number);
		}
	};

	const handleSubmit = useCallback(async () => {
		const voice = choiceSpeaker ? contentSubmit.voiceChannel : '';
		const address = choiceLocation ? contentSubmit.address : '';
		const privateEvent = choicePrivateEvent ? contentSubmit.isPrivate : false;

		await createEventManagement(
			currentClanId || '',
			voice,
			address as string,
			contentSubmit.topic,
			contentSubmit.selectedDateStart + contentSubmit.timeStart,
			contentSubmit.selectedDateEnd + contentSubmit.timeEnd,
			contentSubmit.description,
			contentSubmit.logo,
			contentSubmit.textChannelId as string,
			contentSubmit.repeatType as ERepeatType,
			privateEvent as boolean
		);

		onClose();
		clearEventId();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [choiceSpeaker, contentSubmit, choiceLocation, currentClanId, createEventManagement, onClose, clearEventId]);

	const isEventChanged = useMemo(() => {
		if (!currentEvent || !contentSubmit) return false;

		const formattedCurrentEvent = {
			topic: currentEvent.title,
			address: currentEvent.address ?? '',
			voiceChannel: currentEvent.channel_voice_id ?? '',
			logo: currentEvent.logo ?? '',
			description: currentEvent.description ?? '',
			textChannelId: currentEvent.channel_id ?? '',
			repeatType: currentEvent.repeat_type || ERepeatType.DOES_NOT_REPEAT
		};

		const submittedContent = {
			topic: contentSubmit.topic,
			address: contentSubmit.address,
			voiceChannel: contentSubmit.voiceChannel,
			logo: contentSubmit.logo,
			description: contentSubmit.description,
			textChannelId: contentSubmit.textChannelId,
			repeatType: contentSubmit.repeatType
		};
		const currentStartMs = toMsFromSeconds(currentEvent.start_time_seconds) ?? 0;
		const currentEndMs = toMsFromSeconds(currentEvent.end_time_seconds) ?? 0;
		const submittedStartMs = contentSubmit.timeStart + contentSubmit.selectedDateStart;
		const submittedEndMs = contentSubmit.timeEnd + contentSubmit.selectedDateEnd;
		const changeTime = currentStartMs !== submittedStartMs || currentEndMs !== submittedEndMs;
		return !isEqual(submittedContent, formattedCurrentEvent) || changeTime;
	}, [
		currentEvent?.title,
		currentEvent?.address,
		currentEvent?.channel_voice_id,
		currentEvent?.logo,
		currentEvent?.description,
		currentEvent?.channel_id,
		currentEvent?.repeat_type,
		currentEvent?.start_time_seconds,
		currentEvent?.end_time_seconds,

		contentSubmit?.topic,
		contentSubmit?.address,
		contentSubmit?.voiceChannel,
		contentSubmit?.logo,
		contentSubmit?.description,
		contentSubmit?.textChannelId,
		contentSubmit?.repeatType,
		contentSubmit?.selectedDateStart,
		contentSubmit?.selectedDateEnd,
		contentSubmit?.timeStart,
		contentSubmit?.timeEnd,
		toMsFromSeconds
	]);

	const handleUpdate = useCallback(async () => {
		try {
			const address = choiceLocation ? contentSubmit.address : '';
			const voiceChannel = (eventChannel || eventId) && choiceSpeaker ? contentSubmit.voiceChannel : '';
			const creatorId = currentEvent?.creator_id;
			const timeStart = contentSubmit.selectedDateStart + contentSubmit.timeStart;
			const timeEnd = contentSubmit.selectedDateEnd + contentSubmit.timeEnd;
			const currentStartMs = toMsFromSeconds(currentEvent?.start_time_seconds) ?? 0;
			const currentEndMs = toMsFromSeconds(currentEvent?.end_time_seconds) ?? 0;

			const baseEventFields: Partial<Record<string, string | number | boolean>> = {
				event_id: eventId,
				clan_id: currentClanId as string,
				creator_id: creatorId as string,
				channel_id_old: currentEvent?.channel_id || '0',
				is_external: Boolean(currentEvent?.is_external)
			};

			const updatedEventFields: Partial<Record<string, string | number | undefined>> = {
				channel_voice_id: contentSubmit.voiceChannel === currentEvent.channel_voice_id ? undefined : voiceChannel,
				address: contentSubmit.address === currentEvent.address ? undefined : address,
				title: contentSubmit.topic === currentEvent.title ? undefined : contentSubmit.topic,
				start_time_seconds: timeStart === currentStartMs ? undefined : timeStart,
				end_time_seconds: timeEnd === currentEndMs ? undefined : timeEnd,
				repeat_type:
					contentSubmit.repeatType === (currentEvent.repeat_type || ERepeatType.DOES_NOT_REPEAT) ? undefined : contentSubmit.repeatType
			};

			const additionalFields: Partial<Record<string, string | number | undefined>> = {
				description: contentSubmit.description,
				logo: contentSubmit.logo,
				channel_id: contentSubmit.textChannelId
			};

			const combinedUpdatedFields: Partial<Record<string, string | number | boolean>> = {
				...baseEventFields,
				...updatedEventFields
			};

			const validatedFieldsToUpdate = Object.entries(combinedUpdatedFields).reduce<Record<string, string | number | boolean>>(
				(acc, [key, value]) => {
					if (value) {
						acc[key] = value;
					}
					return acc;
				},
				{}
			);

			const finalFieldsToSubmit: Partial<Record<string, string | number | boolean>> = {
				...validatedFieldsToUpdate,
				...additionalFields
			};

			if (isEventChanged) {
				await dispatch(eventManagementActions.updateEventManagement(finalFieldsToSubmit));
				onClose();
				clearEventId();
			}
		} catch (error) {
			console.error('Error in handleUpdate:', error);
		}
	}, [
		choiceLocation,
		contentSubmit,
		currentEvent,
		eventChannel,
		eventId,
		choiceSpeaker,
		currentClanId,
		dispatch,
		onClose,
		clearEventId,
		toMsFromSeconds
	]);

	useEffect(() => {
		if (currentModal >= 1) {
			setButtonWork(false);
		} else {
			setButtonWork(true);
		}

		if (contentSubmit.topic?.trim()) {
			setButtonWork(true);
		}
	}, [currentModal, contentSubmit.topic]);

	const isPrivateVoiceSelected = useMemo(
		() => choiceSpeaker && Boolean(voicesChannel.find((voice) => voice.id === contentSubmit.voiceChannel)?.channel_private),
		[choiceSpeaker, voicesChannel, contentSubmit.voiceChannel]
	);
	const isMissingAudience = isPrivateVoiceSelected && (!contentSubmit.textChannelId || contentSubmit.textChannelId === '0');

	useEffect(() => {
		if ((choiceLocation && contentSubmit.address === '') || (choiceSpeaker && contentSubmit.voiceChannel === '') || isMissingAudience) {
			setErrorOption(true);
		} else {
			setErrorOption(false);
		}
	}, [choiceLocation, choiceSpeaker, contentSubmit.address, contentSubmit.voiceChannel, isMissingAudience, option]);

	useEffect(() => {
		if (prefill && !currentEvent) {
			return;
		}
		if (!eventId) {
			const defaults = getDefaultCreateEventTimes();
			setContentSubmit((prev) => ({
				...prev,
				selectedDateStart: defaults.selectedDateStart,
				selectedDateEnd: defaults.selectedDateEnd,
				timeStart: defaults.timeStart,
				timeEnd: defaults.timeEnd
			}));
		} else if (currentEvent) {
			setContentSubmit((prev) => ({ ...prev, timeStart: formatTimeStringToHourFormat(currentEvent.start_time_seconds || 0) }));
			setContentSubmit((prev) => ({ ...prev, timeEnd: formatTimeStringToHourFormat(currentEvent?.end_time_seconds || 0) }));
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const errorTopic = REGEX_INVALID_EVENT_TOPIC.test(contentSubmit.topic || '');
	const locationTooLong = choiceLocation && (contentSubmit.address?.length ?? 0) > 100;
	const isDisabled = option === '' || errorOption || !isEventChanged || errorTopic || locationTooLong;

	return (
		<div className="mz-glass-modal bg-theme-setting-primary rounded-2xl text-sm p-4 text-theme-primary">
			<div className="flex gap-x-4 mb-4">
				<HeaderEventCreate tabs={tabs} currentModal={currentModal} onHandleTab={(num: number) => handleCurrentModal(num)} />
			</div>

			{currentModal === Tabs_Option.LOCATION && (
				<LocationModal
					onClose={onClose}
					contentSubmit={contentSubmit}
					choiceSpeaker={choiceSpeaker}
					choiceLocation={choiceLocation}
					voicesChannel={voicesChannel}
					handleOption={handleOption}
					setContentSubmit={setContentSubmit}
					textChannels={textChannels}
					choicePrivateEvent={choicePrivateEvent}
					isEditEventAction={isEditEventAction}
					isChannelEvent={isChannelEvent}
					isClanEvent={isClanEvent}
					isPrivateEvent={isPrivateEvent}
					isAudienceRequired={isPrivateVoiceSelected}
				/>
			)}
			{currentModal === Tabs_Option.EVENT_INFO && (
				<EventInfoModal
					onClose={onClose}
					contentSubmit={contentSubmit}
					choiceLocation={choiceLocation}
					setContentSubmit={setContentSubmit}
					setErrorTime={(status: boolean) => setErrorTime(status)}
					errorTopic={errorTopic}
				/>
			)}
			{currentModal === Tabs_Option.REVIEW && (
				<ReviewModal onClose={onClose} event={currentEvent} contentSubmit={contentSubmit} option={option} />
			)}
			<div className="flex justify-between mt-4 w-full ">
				<button
					className={`px-4 py-2 text-theme-link font-bold whitespace-nowrap ${(currentModal === Tabs_Option.LOCATION || errorTime) && 'hidden'}`}
					onClick={() => handleBack(currentModal)}
				>
					{t('actions.back', 'Back')}
				</button>
				<div className="flex justify-end gap-x-4 w-full">
					<button
						className="px-4 py-2 rounded-md border-theme-primary text-theme-primary-hover font-semibold hover:underline"
						onClick={() => {
							onClose();
							clearEventId();
						}}
					>
						{t('actions.cancel', 'Cancel')}
					</button>
					{currentModal === Tabs_Option.REVIEW ? (
						eventId ? (
							<button
								disabled={isDisabled}
								className={`px-4 py-2 rounded-md text-white font-semibold bg-primary ${isDisabled ? 'bg-opacity-50 cursor-not-allowed' : ''}`}
								onClick={handleUpdate}
								data-e2e={generateE2eId('clan_page.modal.create_event.button_edit')}
							>
								{t('actions.edit')}
							</button>
						) : (
							<button
								disabled={createStatus === 'loading' || errorTopic || locationTooLong}
								className={`px-4 py-2 rounded font-semibold text-white bg-primary ${option === '' || errorOption || errorTopic || locationTooLong ? 'bg-opacity-50 cursor-not-allowed' : ''}`}
								onClick={() => handleSubmit()}
								data-e2e={generateE2eId('clan_page.modal.create_event.button_create')}
							>
								{t('actions.create')}
							</button>
						)
					) : (
						<button
							className={`px-4 py-2 rounded font-semibold text-white bg-primary ${
								!buttonWork ||
								errorTime ||
								errorOption ||
								!option ||
								errorTopic ||
								locationTooLong ||
								(currentModal === EventTabIndex.EVENTINFO && !contentSubmit.topic)
									? 'bg-opacity-50 cursor-not-allowed'
									: ''
							}`}
							onClick={() => handleNext(currentModal)}
							disabled={
								!option ||
								!buttonWork ||
								errorTime ||
								errorOption ||
								errorTopic ||
								locationTooLong ||
								(currentModal === EventTabIndex.EVENTINFO && !contentSubmit.topic)
							}
							data-e2e={generateE2eId('clan_page.modal.create_event.next')}
						>
							{t('actions.next')}
						</button>
					)}
				</div>
			</div>
		</div>
	);
};

export default ModalCreate;
