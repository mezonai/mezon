import { useChannels, usePermissionChecker } from '@mezon/core';
import { selectChannelById, selectWelcomeChannelByClanId, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import { EPermission, generateE2eId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { EChannelSettingTab } from '.';
import ModalConfirm from '../ModalConfirm';
import { SettingsNavItem } from '../SettingsShell';

export type ChannelSettingItemProps = {
	onItemClick: (settingName: string) => void;
	channel: IChannel;
	stateClose: boolean;
	stateMenu: boolean;
	onCloseModal: () => void;
	displayChannelLabel?: string;
	getTabTranslation?: (tabKey: string) => string;
};

const ChannelSettingItem = (props: ChannelSettingItemProps) => {
	const { onItemClick, channel, stateMenu, stateClose, displayChannelLabel, getTabTranslation } = props;
	const { t } = useTranslation('channelSetting');
	const isPrivate = channel.channel_private;
	const isAgeRestrictedChannel = channel?.age_restricted === 1;
	const [selectedButton, setSelectedButton] = useState<string | null>('Overview');
	const [showModal, setShowModal] = useState(false);
	const [hasManageChannelPermission] = usePermissionChecker([EPermission.manageChannel, EPermission.manageClan], channel.channel_id ?? '');

	const channelId = (channel?.channel_id || ('id' in channel ? (channel as { id?: string })?.id : '') || '') as string;
	const channelFromStore = useAppSelector((state) => selectChannelById(state, channelId));
	const currentChannel = (channelFromStore || channel) as IChannel;

	const isThread = channel.type === ChannelType.CHANNEL_TYPE_THREAD;

	const handleButtonClick = (buttonName: string) => {
		setSelectedButton(buttonName);
		onItemClick && onItemClick(buttonName);
	};

	const { handleConfirmDeleteChannel } = useChannels();
	const handleCloseModalShow = () => {
		setShowModal(false);
	};

	const handleDeleteChannel = () => {
		handleConfirmDeleteChannel(channel.channel_id as string, channel.clan_id as string);
		handleCloseModalShow();
		if (props.onCloseModal) {
			props.onCloseModal();
		}
	};

	const renderIcon = () => {
		if (channel.type === ChannelType.CHANNEL_TYPE_THREAD) {
			if (isPrivate) {
				return <MezonIcon icon={MzIcons20.mzThreadPrivate} className="-mt-1 min-w-5 block text-[var(--mz-icon)]" />;
			}
			return <MezonIcon icon={MzIcons20.mzThread} className="-mt-1 min-w-5 text-[var(--mz-icon)]" />;
		}

		if (channel.type === ChannelType.CHANNEL_TYPE_CHANNEL) {
			if (isAgeRestrictedChannel) {
				return <MezonIcon icon={MzIcons20.mzChannelWarning} className="-mt-1 min-w-5 text-[var(--mz-icon)]" />;
			}
			if (isPrivate) {
				return <MezonIcon icon={MzIcons20.mzChannelPrivate} className="-mt-1 min-w-5 block text-[var(--mz-icon)]" />;
			}
			return <MezonIcon icon={MzIcons20.mzChannel} className="-mt-1 min-w-5 text-[var(--mz-icon)]" />;
		}

		if (channel.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE) {
			if (isPrivate) {
				return <MezonIcon icon={MzIcons20.mzSpeakerLock} className="min-w-5 text-[var(--mz-icon)]" />;
			}
			return <MezonIcon icon={MzIcons20.mzSpeaker} className="min-w-5 text-[var(--mz-icon)]" />;
		}

		if (channel.type === ChannelType.CHANNEL_TYPE_STREAMING) {
			if (isPrivate) {
				return <MezonIcon icon={MzIcons20.mzSpeakerLock} className="min-w-5 text-[var(--mz-icon)]" />;
			}
			return <MezonIcon icon={MzIcons20.mzLive} className="min-w-5 text-[var(--mz-icon)]" />;
		}
	};
	const welcomeChannelId = useSelector((state) => selectWelcomeChannelByClanId(state, channel?.clan_id as string));

	return (
		<nav className="flex flex-col flex-1 gap-0.5 w-full">
			<div className="flex items-center gap-2 px-3 pb-2.5 min-w-0">
				<span className="shrink-0 flex items-center">{renderIcon()}</span>
				<p
					className="text-theme-primary-active font-semibold text-xs tracking-wider uppercase truncate"
					data-e2e={generateE2eId('channel_setting_page.side_bar.channel_label')}
				>
					{displayChannelLabel ?? currentChannel?.channel_label ?? 'Unknown Channel'}
				</p>
			</div>

			<ChannelSettingItemButton
				tabName={EChannelSettingTab.OVERVIEW}
				handleOnClick={handleButtonClick}
				selectedButton={selectedButton}
				getTabTranslation={getTabTranslation}
			/>
			{!isThread && (
				<>
					<ChannelSettingItemButton
						tabName={EChannelSettingTab.CATEGORY}
						handleOnClick={handleButtonClick}
						selectedButton={selectedButton}
						getTabTranslation={getTabTranslation}
					/>
					{channel.type !== ChannelType.CHANNEL_TYPE_STREAMING &&
						channel.type !== ChannelType.CHANNEL_TYPE_APP &&
						hasManageChannelPermission && (
							<ChannelSettingItemButton
								tabName={EChannelSettingTab.PREMISSIONS}
								handleOnClick={handleButtonClick}
								selectedButton={selectedButton}
								getTabTranslation={getTabTranslation}
							/>
						)}
				</>
			)}
			{hasManageChannelPermission &&
				channel.type !== ChannelType.CHANNEL_TYPE_STREAMING &&
				channel.type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE && (
					<ChannelSettingItemButton
						tabName={EChannelSettingTab.INTEGRATIONS}
						handleOnClick={handleButtonClick}
						selectedButton={selectedButton}
						getTabTranslation={getTabTranslation}
					/>
				)}
			{hasManageChannelPermission &&
				channel.type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE &&
				channel.type !== ChannelType.CHANNEL_TYPE_STREAMING &&
				channel.type !== ChannelType.CHANNEL_TYPE_APP && (
					<ChannelSettingItemButton
						tabName={EChannelSettingTab.QUICK_MENU}
						handleOnClick={handleButtonClick}
						selectedButton={selectedButton}
						getTabTranslation={getTabTranslation}
					/>
				)}
			{hasManageChannelPermission && channel.type === ChannelType.CHANNEL_TYPE_STREAMING && (
				<ChannelSettingItemButton
					tabName={EChannelSettingTab.STREAMING}
					handleOnClick={handleButtonClick}
					selectedButton={selectedButton}
					getTabTranslation={getTabTranslation}
				/>
			)}

			<div className="mt-auto pt-4">
				<hr className="border-t-theme-primary mb-3" />
				<SettingsNavItem
					label={isThread ? t('fields.threadDelete.delete') : t('fields.channelDelete.delete')}
					danger
					disabled={channel.id === welcomeChannelId}
					onClick={() => {
						if (channel.id !== welcomeChannelId) {
							setShowModal(true);
						}
					}}
					e2eId={generateE2eId('button.base')}
				/>
			</div>
			{showModal && (
				<ModalConfirm
					handleCancel={handleCloseModalShow}
					handleConfirm={handleDeleteChannel}
					title={isThread ? t('confirm.deleteThread.title') : t('confirm.deleteChannel.title')}
					modalName={`${channel?.channel_label || 'Unknown Channel'}`}
					message={t('confirm.cancel')}
					customTitle={
						isThread
							? t('confirm.deleteThread.content', { channelName: channel?.channel_label || 'Unknown Channel' })
							: t('confirm.deleteChannel.content', { channelName: channel?.channel_label || 'Unknown Channel' })
					}
					buttonName={isThread ? t('confirm.deleteThread.confirmText') : t('confirm.deleteChannel.confirmText')}
				/>
			)}
		</nav>
	);
};

export default ChannelSettingItem;
const ChannelSettingItemButton = ({
	tabName,
	handleOnClick,
	selectedButton,
	getTabTranslation
}: {
	tabName: string;
	handleOnClick: (tab: string) => void;
	selectedButton: string | null;
	getTabTranslation?: (tabKey: string) => string;
}) => {
	const handleOnClickTabChannelSetting = () => {
		handleOnClick(tabName);
	};
	return (
		<SettingsNavItem
			label={getTabTranslation ? getTabTranslation(tabName) : tabName}
			active={selectedButton === tabName}
			onClick={handleOnClickTabChannelSetting}
			e2eId={generateE2eId('channel_setting_page.side_bar.item')}
		/>
	);
};
