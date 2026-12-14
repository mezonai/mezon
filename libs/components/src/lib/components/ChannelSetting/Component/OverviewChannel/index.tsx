import type { ChannelsEntity, IUpdateChannelRequest, IUpdateSystemMessage } from '@mezon/store';
import {
	channelsActions,
	checkDuplicateChannelInCategoryApi,
	checkDuplicateThread,
	fetchSystemMessageByClanId,
	selectAppChannelById,
	selectChannelById,
	selectClanSystemMessage,
	selectTheme,
	updateSystemMessage,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Menu as Dropdown, InputField, MezonIcon, MzIcons20, TextArea } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import { ValidateSpecialCharacters, ValidateURL, checkIsThread, generateE2eId } from '@mezon/utils';
import { unwrapResult } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import type { ReactElement } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useDebouncedCallback } from 'use-debounce';
import ModalSaveChanges from '../../../ClanSettings/ClanSettingOverview/ModalSaveChanges';

export type OverviewChannelProps = {
	channel: IChannel;
	onDisplayLabelChange?: (label: string) => void;
};

const OverviewChannel = (props: OverviewChannelProps) => {
	const { channel, onDisplayLabelChange } = props;
	const { t } = useTranslation('channelSetting');
	const appearanceTheme = useSelector(selectTheme);

	const channelId = (channel?.channel_id || (channel as any)?.id || '') as string;
	const currentChannel = useAppSelector((state) => selectChannelById(state, channelId));

	const channelApp = useAppSelector((state) => selectAppChannelById(state, channelId));

	const [appUrlInit, setAppUrlInit] = useState(channelApp?.app_url || '');
	const [appUrl, setAppUrl] = useState(appUrlInit);
	const dispatch = useAppDispatch();
	const [channelLabelInit, setChannelLabelInit] = useState(currentChannel?.channel_label || '');
	const [topicInit, setTopicInit] = useState(currentChannel?.topic);
	const [ageRestrictedInit, setAgeRestrictedInit] = useState(currentChannel?.age_restricted);
	const [e2eeInit, setE2eeInit] = useState(currentChannel?.e2ee);
	const textAreaRef = useRef<HTMLTextAreaElement>(null);
	const [topic, setTopic] = useState(topicInit);
	const [channelLabel, setChannelLabel] = useState(channelLabelInit);
	const [checkValidate, setCheckValidate] = useState('');
	const [checkValidateEmpty, setCheckValidateEmpty] = useState('');
	const [checkValidateUrl, setCheckValidateUrl] = useState(!ValidateURL().test(appUrlInit || ''));
	const isThread = checkIsThread(currentChannel as ChannelsEntity);
	const maxTopicLength = 512;
	const countCharacterTopic = useMemo(() => maxTopicLength - (topic?.length || 0), [maxTopicLength, topic]);
	const [isAgeRestricted, setIsAgeRestricted] = useState(ageRestrictedInit);
	const [isE2ee, setIsE2ee] = useState(e2eeInit);

	const fetchSystemMessage = async () => {
		if (!currentChannel?.clan_id) return;
		await dispatch(fetchSystemMessageByClanId({ clanId: currentChannel?.clan_id }));
	};

	useEffect(() => {
		fetchSystemMessage();
	}, [currentChannel?.channel_id]);
	useEffect(() => {
		if (!currentChannel) return;
		setChannelLabelInit(currentChannel.channel_label || '');
		setChannelLabel(currentChannel.channel_label || '');
		setTopicInit(currentChannel.topic);
		setTopic(currentChannel.topic);
		setAgeRestrictedInit(currentChannel.age_restricted);
		setIsAgeRestricted(currentChannel.age_restricted);
		setE2eeInit(currentChannel.e2ee);
		setIsE2ee(currentChannel.e2ee);
	}, [currentChannel?.channel_id, currentChannel?.channel_label, currentChannel?.topic, currentChannel?.age_restricted, currentChannel?.e2ee]);

	const handleCheckboxAgeRestricted = (event: React.ChangeEvent<HTMLInputElement>) => {
		const checked = event.target.checked;
		setIsAgeRestricted(checked ? 1 : 0);
	};

	const handleCheckboxE2ee = (event: React.ChangeEvent<HTMLInputElement>) => {
		const checked = event.target.checked;
		setIsE2ee(checked ? 1 : 0);
	};

	const [isCheckForSystemMsg, setIsCheckForSystemMsg] = useState(false);
	const currentSystemMessage = useSelector(selectClanSystemMessage);
	const thisIsSystemMessageChannel = useMemo(() => {
		return currentChannel?.channel_id === currentSystemMessage;
	}, [currentChannel?.channel_id, currentSystemMessage]);

	const label = useMemo(() => {
		return isThread ? 'thread' : 'channel';
	}, [isThread]);

	const messages = useMemo(
		() => ({
			EMPTY_NAME: isThread ? t('fields.threadName.emptyError') : t('fields.channelName.emptyError'),
			INVALID_NAME: isThread ? t('fields.threadName.errorMessage') : t('fields.channelName.errorMessage'),
			DUPLICATE_NAME: isThread ? t('fields.threadName.duplicateError') : t('fields.channelName.duplicateError'),
			INVALID_URL: t('fields.appUrl.invalidError')
		}),
		[t, isThread]
	);

	const handleChangeTextArea = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
		setTopic(e.target.value);
	}, []);

	const debouncedSetChannelName = useDebouncedCallback(async (value: string) => {
		if (!value.trim()) {
			setCheckValidateEmpty(messages.EMPTY_NAME);
			setCheckValidate('');
			return;
		}

		setCheckValidateEmpty('');

		if (channelLabelInit && value.trim() === channelLabelInit.trim()) {
			setCheckValidate('');
			return;
		}

		const regex = ValidateSpecialCharacters();
		if (regex.test(value)) {
			const checkDuplicate = async (checkFunction: any, payload: any) => {
				await dispatch(checkFunction(payload))
					.then(unwrapResult)
					.then((result: any) => {
						if (result) {
							setCheckValidate(messages.DUPLICATE_NAME);
							return;
						}
						setCheckValidate('');
					});
			};

			if (isThread) {
				await checkDuplicate(checkDuplicateThread, {
					thread_name: value.trim(),
					channel_id: currentChannel.parent_id ?? ''
				});
			} else {
				await checkDuplicate(checkDuplicateChannelInCategoryApi, {
					channelName: value.trim(),
					categoryId: currentChannel.category_id ?? ''
				});
			}
			return;
		}

		setCheckValidate(messages.INVALID_NAME);
	}, 300);

	const handleDisplayChannelLabel = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			setChannelLabel(value);
			onDisplayLabelChange?.(value);
			debouncedSetChannelName(value);
		},
		[debouncedSetChannelName, onDisplayLabelChange]
	);

	const handleDisplayAppUrl = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			setAppUrl(value);
			const regex = ValidateURL();
			if (regex.test(value) && value !== '') {
				setCheckValidateUrl(false);
			} else {
				setCheckValidateUrl(true);
			}
		},
		[appUrl, checkValidateUrl]
	);

	const handleReset = useCallback(() => {
		setTopic(topicInit);
		setChannelLabel(channelLabelInit);
		setAppUrl(appUrlInit);
		setIsCheckForSystemMsg(false);
		setIsAgeRestricted(ageRestrictedInit);
		setIsE2ee(e2eeInit);
		onDisplayLabelChange?.(channelLabelInit);
	}, [topicInit, channelLabelInit, appUrlInit, ageRestrictedInit, e2eeInit, onDisplayLabelChange]);

	const handleSave = useCallback(async () => {
		const updatedAppUrl = appUrl === appUrlInit ? '' : appUrl;

		if (isCheckForSystemMsg) {
			const request: IUpdateSystemMessage = {
				clanId: currentChannel.clan_id as string,
				newMessage: {
					channel_id: currentChannel.channel_id,
					boost_message: currentSystemMessage.boost_message,
					setup_tips: currentSystemMessage.setup_tips,
					welcome_random: currentSystemMessage.welcome_random,
					welcome_sticker: currentSystemMessage.welcome_sticker
				}
			};
			await dispatch(updateSystemMessage(request));
			setIsCheckForSystemMsg(false);
		}

		setChannelLabelInit(channelLabel);
		setAppUrlInit(appUrl);
		setTopicInit(topic);
		setAgeRestrictedInit(isAgeRestricted);
		setE2eeInit(isE2ee);

		const updateChannel = {
			clan_id: currentChannel.clan_id,
			channel_id: currentChannel?.channel_id || '0',
			channel_label: channelLabel,
			category_id: currentChannel.category_id,
			app_url: updatedAppUrl,
			app_id: currentChannel.app_id || '0',
			topic,
			age_restricted: isAgeRestricted,
			e2ee: isE2ee,
			parent_id: currentChannel?.parent_id,
			channel_private: currentChannel?.channel_private
		} as IUpdateChannelRequest;

		await dispatch(channelsActions.updateChannel(updateChannel));
	}, [channelLabel, channelLabelInit, appUrl, appUrlInit, topic, currentChannel, isCheckForSystemMsg, dispatch, isAgeRestricted, isE2ee]);

	useEffect(() => {
		const textArea = textAreaRef.current;
		if (textArea) {
			textArea.style.height = 'auto';
			textArea.style.height = `${textArea.scrollHeight}px`;
		}
	}, [topic]);

	const slowModeValues = useMemo(
		() => [
			t('fields.channelSlowMode.slowModeOff') || 'Off',
			t('fields.channelSlowMode._5seconds'),
			t('fields.channelSlowMode._10seconds'),
			t('fields.channelSlowMode._15seconds'),
			t('fields.channelSlowMode._30seconds'),
			t('fields.channelSlowMode._1minute'),
			t('fields.channelSlowMode._2minutes'),
			t('fields.channelSlowMode._5minutes'),
			t('fields.channelSlowMode._10minutes'),
			t('fields.channelSlowMode._15minutes'),
			t('fields.channelSlowMode._30minutes'),
			t('fields.channelSlowMode._1hour'),
			t('fields.channelSlowMode._2hours'),
			t('fields.channelSlowMode._6hours')
		],
		[t]
	);

	const hideInactivityTimes = useMemo(
		() => [
			//t('fields.channelHideInactivity._1hour'),
			//t('fields.channelHideInactivity._24hours'),
			//t('fields.channelHideInactivity._3days'),
			t('fields.channelHideInactivity._1Week')
		],
		[t]
	);

	const [slowModeDropdown, setSlowDropdown] = useState(() => slowModeValues[0]);
	const [hideTimeDropdown, setHideTimeDropdown] = useState(() => hideInactivityTimes[0]);

	// Update dropdown values when translations change
	useEffect(() => {
		setSlowDropdown(slowModeValues[0]);
	}, [slowModeValues]);

	useEffect(() => {
		setHideTimeDropdown(hideInactivityTimes[0]);
	}, [hideInactivityTimes]);

	const hasChange = useMemo(() => {
		return (
			(channelLabelInit !== channelLabel ||
				appUrlInit !== appUrl ||
				topicInit !== topic ||
				ageRestrictedInit !== isAgeRestricted ||
				e2eeInit !== isE2ee ||
				isCheckForSystemMsg) &&
			!checkValidate &&
			!checkValidateEmpty &&
			(!appUrl || !checkValidateUrl)
		);
	}, [
		channelLabelInit,
		channelLabel,
		appUrlInit,
		appUrl,
		topicInit,
		topic,
		checkValidate,
		checkValidateEmpty,
		checkValidateUrl,
		isCheckForSystemMsg,
		ageRestrictedInit,
		isAgeRestricted,
		e2eeInit,
		isE2ee
	]);

	return (
		<div className="w-full min-w-0 flex flex-col text-theme-primary">
			<div className="flex flex-col gap-5 text-sm" data-e2e={generateE2eId(`clan_page.channel_list.settings.overview`)}>
				<h3 className="font-semibold text-xl tracking-tight text-theme-primary-active">{t('overview.title')}</h3>
				<div className="rounded-xl border border-[var(--border-color-primary)] bg-theme-setting-nav p-5 flex flex-col gap-5">
					<div className="flex flex-col gap-1.5">
						<p className="text-xs font-semibold uppercase tracking-wider text-theme-muted">
							{isThread ? t('fields.threadName.title') : t('fields.channelName.title')}
						</p>
						<InputField
							type="text"
							placeholder={channelLabel}
							value={channelLabel}
							onChange={handleDisplayChannelLabel}
							className="pl-3 border-theme-primary bg-theme-setting-primary py-2 w-full outline-none rounded-lg text-theme-primary-active"
							maxLength={Number(process.env.NX_MAX_LENGTH_NAME_ALLOWED)}
							data-e2e={generateE2eId('channel_setting_page.overview.input.channel_name')}
						/>
						{(checkValidateEmpty || checkValidate) && (
							<p className="text-[var(--mz-danger)] text-xs italic font-normal">{checkValidateEmpty || checkValidate}</p>
						)}
					</div>

					{channel.type === ChannelType.CHANNEL_TYPE_APP && (
						<div className="flex flex-col gap-1.5 pt-4 border-t-theme-primary">
							<p className="text-xs font-semibold uppercase tracking-wider text-theme-muted">{t('fields.appUrl.title')}</p>
							<InputField
								disabled={true}
								type="text"
								placeholder={appUrl}
								value={appUrl}
								onChange={handleDisplayAppUrl}
								className="pl-3 py-2 w-full border-theme-primary outline-none rounded-lg bg-theme-setting-primary"
							/>
							{checkValidateUrl && <p className="text-[var(--mz-danger)] text-xs italic font-normal">{messages.INVALID_URL}</p>}
						</div>
					)}

					<div className="flex flex-col gap-1.5 pt-4 border-t-theme-primary">
						<p className="text-xs font-semibold uppercase tracking-wider text-theme-muted">
							{isThread ? t('fields.threadDescription.title') : t('fields.channelDescription.title')}
						</p>
						<div className="relative" data-e2e={generateE2eId('channel_setting_page.overview.input.channel_topic')}>
							<TextArea
								placeholder={isThread ? t('fields.threadDescription.placeholder') : t('fields.channelDescription.placeholder')}
								className="resize-none bg-theme-setting-primary h-auto min-h-[88px] w-full overflow-y-hidden outline-none py-2.5 pl-3 pr-10 rounded-lg border-theme-primary text-theme-primary-active"
								value={topic}
								onChange={handleChangeTextArea}
								rows={1}
								refTextArea={textAreaRef}
								maxLength={maxTopicLength}
							></TextArea>
							<p className="absolute bottom-2 right-2.5 text-xs text-theme-muted">{countCharacterTopic}</p>
						</div>
					</div>
				</div>
				<BottomBlock
					slowModeDropdown={slowModeDropdown}
					setSlowDropdown={setSlowDropdown}
					slowModeValues={slowModeValues}
					appearanceTheme={appearanceTheme}
					hideInactivityTimes={hideInactivityTimes}
					hideTimeDropdown={hideTimeDropdown}
					setHideTimeDropdown={setHideTimeDropdown}
					isCheckForSystemMsg={isCheckForSystemMsg}
					setIsCheckForSystemMsg={setIsCheckForSystemMsg}
					thisIsSystemMessageChannel={thisIsSystemMessageChannel}
					handleCheckboxAgeRestricted={handleCheckboxAgeRestricted}
					handleCheckboxE2ee={handleCheckboxE2ee}
					isAgeRestricted={isAgeRestricted || 0}
					isE2ee={isE2ee || 0}
					channelType={channel.type || 0}
				/>
			</div>
			{hasChange && <ModalSaveChanges onReset={handleReset} onSave={handleSave} />}
		</div>
	);
};

interface IBottomBlockProps {
	slowModeValues: string[];
	appearanceTheme?: string;
	slowModeDropdown: string;
	setSlowDropdown: (value: string) => void;
	hideInactivityTimes: string[];
	hideTimeDropdown: string;
	setHideTimeDropdown: (value: string) => void;
	handleCheckboxAgeRestricted: (event: React.ChangeEvent<HTMLInputElement>) => void;
	handleCheckboxE2ee: (event: React.ChangeEvent<HTMLInputElement>) => void;
	isAgeRestricted: number;
	isE2ee: number;
	isCheckForSystemMsg: boolean;
	setIsCheckForSystemMsg: (value: boolean) => void;
	thisIsSystemMessageChannel: boolean;
	channelType: number;
}

const BottomBlock = ({
	slowModeValues,
	appearanceTheme = 'dark',
	slowModeDropdown,
	setSlowDropdown,
	hideInactivityTimes,
	hideTimeDropdown,
	setHideTimeDropdown,
	handleCheckboxAgeRestricted,
	handleCheckboxE2ee,
	isAgeRestricted,
	isE2ee,
	isCheckForSystemMsg,
	setIsCheckForSystemMsg,
	thisIsSystemMessageChannel,
	channelType
}: IBottomBlockProps) => {
	const { t } = useTranslation('channelSetting');

	const menu = useMemo(() => {
		const menuItems: ReactElement[] = [];

		hideInactivityTimes.map((item, index) => {
			menuItems.push(
				<Dropdown.Item
					key={index}
					onClick={() => {
						setHideTimeDropdown(item);
					}}
					className="truncate !bg-[var(--theme-setting-nav)] bg-item-hover"
				>
					{item}
				</Dropdown.Item>
			);
		});
		return <>{menuItems}</>;
	}, []);
	return (
		channelType !== ChannelType.CHANNEL_TYPE_MEZON_VOICE &&
		channelType !== ChannelType.CHANNEL_TYPE_STREAMING && (
			<div className="rounded-xl border border-[var(--border-color-primary)] bg-theme-setting-nav divide-y divide-[var(--border-color-primary)] text-sm text-theme-primary">
				{channelType !== ChannelType.CHANNEL_TYPE_THREAD && (
					<div className="p-5 flex flex-col gap-2">
						<div className="flex items-center justify-between gap-4">
							<div className="font-semibold text-sm text-theme-primary-active">{t('overview.ageRestricted.title')}</div>
							<input
								className="peer relative h-4 w-8 shrink-0 cursor-pointer appearance-none rounded-full
						bg-[var(--mz-hover-strong)] ring-1 ring-inset ring-[var(--mz-line)] transition-colors after:absolute after:top-0 after:left-0 after:h-4 after:w-4 after:rounded-full
						after:bg-[var(--mz-t2)] after:transition-all
						checked:bg-[var(--mz-accent)] checked:ring-transparent checked:after:left-4 checked:after:bg-[var(--mz-on-accent)]
						checked:hover:bg-[var(--mz-accent-hover)]
						focus:outline-none focus-visible:outline focus-visible:outline-[length:var(--mz-focus-w,2px)] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--mz-orbit)]
						disabled:cursor-not-allowed disabled:opacity-50"
								type="checkbox"
								checked={isAgeRestricted === 1}
								onChange={handleCheckboxAgeRestricted}
							/>
						</div>
						<div className="text-xs text-theme-muted leading-relaxed">{t('overview.ageRestricted.description')}</div>
					</div>
				)}
				<div className="p-5 flex flex-col gap-2">
					<div className="text-xs font-semibold uppercase tracking-wider text-theme-muted">{t('fields.channelHideInactivity.title')}</div>
					<div className="w-full relative">
						<Dropdown menu={menu} className="text-theme-message bg-theme-setting-primary rounded-lg">
							<div className="w-full h-10 rounded-lg border border-theme-primary text-theme-primary-active bg-theme-setting-primary flex flex-row px-3 justify-between items-center cursor-pointer">
								<p className="truncate max-w-[90%] text-sm">{hideTimeDropdown}</p>
								<MezonIcon icon={MzIcons20.mzCaretDown} className="text-[var(--mz-icon)] shrink-0" />
							</div>
						</Dropdown>
					</div>
					<div className="text-xs text-theme-muted leading-relaxed">{t('fields.channelHideInactivity.description')}</div>
				</div>
			</div>
		)
	);
};

export default OverviewChannel;
