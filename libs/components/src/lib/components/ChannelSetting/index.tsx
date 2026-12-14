import { useEscapeKeyClose, useOnClickOutside } from '@mezon/core';
import { fetchUserChannels, rolesClanActions, selectChannelById, selectCloseMenu, useAppDispatch, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import { generateE2eId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import QuickMenuAccessManager from '../ClanSettings/SettingChannel/QuickMenuAccessManager';
import { SettingsShell } from '../SettingsShell';
import SettingCategoryChannel from './Component/CategoryChannel';
import IntegrationsChannel from './Component/IntegrationsChannel';
import InvitesChannel from './Component/InvitesChannel';
import OverviewChannel from './Component/OverviewChannel';
import PermissionsChannel from './Component/PermissionsChannel';
import StreamThumbnailChannel from './Component/StreamThumbnail';
import ChannelSettingItem from './channelSettingItem';

export type ModalSettingProps = {
	onClose: () => void;
	channel: IChannel;
};
export enum EChannelSettingTab {
	OVERVIEW = 'Overview',
	PREMISSIONS = 'Permissions',
	INVITES = 'Invites',
	INTEGRATIONS = 'Integrations',
	CATEGORY = 'Category',
	QUICK_MENU = 'Quick Actions',
	STREAMING = 'Streaming'
}
const SettingChannel = (props: ModalSettingProps) => {
	const { onClose, channel } = props;
	const { t } = useTranslation('channelSetting');
	const channelId = (channel?.channel_id || (channel as any)?.id || '') as string;
	const channelFromStore = useAppSelector((state) => selectChannelById(state, channelId));
	const currentChannel = (channelFromStore || channel) as IChannel;
	// Losing access (removed from a private channel) or a delete drops the channel from the store while this is open.
	// A thread opened from its list may never have been in the store, so only a channel seen here counts as gone.
	const [wasInStore, setWasInStore] = useState(!!channelFromStore);
	if (channelFromStore && !wasInStore) {
		setWasInStore(true);
	}
	const isChannelGone = wasInStore && !channelFromStore;

	const [currentSetting, setCurrentSetting] = useState<string>(EChannelSettingTab.OVERVIEW);
	const [menu, setMenu] = useState(true);
	const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
	const [displayChannelLabel, setDisplayChannelLabel] = useState<string>(currentChannel?.channel_label || '');

	const getTabTranslation = useCallback(
		(tabKey: string) => {
			const translations: Record<string, string> = {
				[EChannelSettingTab.OVERVIEW]: t('tabs.overview'),
				[EChannelSettingTab.PREMISSIONS]: t('tabs.permissions'),
				[EChannelSettingTab.INVITES]: t('tabs.invites'),
				[EChannelSettingTab.INTEGRATIONS]: t('tabs.integrations'),
				[EChannelSettingTab.CATEGORY]: t('tabs.category'),
				[EChannelSettingTab.QUICK_MENU]: t('tabs.quickMenu'),
				[EChannelSettingTab.STREAMING]: t('tabs.streaming')
			};
			return translations[tabKey] || tabKey;
		},
		[t]
	);

	const handleSettingItemClick = (settingName: string) => {
		setCurrentSetting(settingName);
		if (closeMenu) {
			setMenu(false);
		}
		if (window.innerWidth < 480) {
			setIsSidebarOpen(false);
		}

		if (settingName === EChannelSettingTab.PREMISSIONS) {
			dispatch(fetchUserChannels({ channelId: channel.channel_id as string }));
			// Only the member who adds or removes a role updates its channel list locally; every other member still
			// holds the list fetched at startup, so ask the server which roles reach this private channel now.
			if (currentChannel?.channel_private === 1) {
				dispatch(rolesClanActions.fetchRolesClan({ clanId: channel.clan_id as string, noCache: true }));
			}
		}
	};

	const handleMenuBtn = () => {
		setIsSidebarOpen((prev) => !prev);
	};
	const dispatch = useAppDispatch();

	const closeMenu = useSelector(selectCloseMenu);

	const openModalAdd = useRef(false);

	const handleClose = useCallback(() => {
		if (!openModalAdd.current) {
			onClose();
		}
	}, []);

	const modalRef = useRef<HTMLDivElement>(null);

	useEscapeKeyClose(modalRef, handleClose);
	useOnClickOutside(modalRef, handleClose);

	useEffect(() => {
		if (isChannelGone) {
			onClose();
		}
	}, [isChannelGone, onClose]);

	useEffect(() => {
		setDisplayChannelLabel(currentChannel?.channel_label || '');
	}, [currentChannel?.channel_id, currentChannel?.channel_label]);

	useEffect(() => {
		const handleResize = () => {
			if (window.innerWidth >= 768) {
				setIsSidebarOpen(false);
			}
		};
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, []);

	const isThread = channel.type === ChannelType.CHANNEL_TYPE_THREAD;
	const contextIcon = useMemo(() => {
		if (isThread) {
			return <MezonIcon icon={channel.channel_private ? MzIcons16.mzThreadPrivate : MzIcons16.mzThread} />;
		}
		if (channel.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE) {
			return <MezonIcon icon={channel.channel_private ? MzIcons16.mzSpeakerLock : MzIcons16.mzSpeaker} />;
		}
		if (channel.type === ChannelType.CHANNEL_TYPE_STREAMING) {
			return <MezonIcon icon={channel.channel_private ? MzIcons16.mzSpeakerLock : MzIcons16.mzLive} />;
		}
		if (channel.age_restricted === 1) {
			return <MezonIcon icon={MzIcons16.mzChannelWarning} />;
		}
		return <MezonIcon icon={channel.channel_private ? MzIcons16.mzChannelPrivate : MzIcons16.mzChannel} />;
	}, [channel.age_restricted, channel.channel_private, channel.type, isThread]);

	if (isChannelGone) {
		return null;
	}

	return (
		<SettingsShell
			containerRef={modalRef}
			contextTitle={displayChannelLabel || currentChannel?.channel_label || 'Channel'}
			contextIcon={contextIcon}
			sectionTitle={getTabTranslation(currentSetting)}
			onClose={onClose}
			closeButtonE2eId={generateE2eId('clan_page.settings.button.exit')}
			menuIsOpen={isSidebarOpen}
			onToggleMenu={handleMenuBtn}
			onCloseMenu={() => setIsSidebarOpen(false)}
			compact={isThread}
			stopMouseDownPropagation
			zIndexClassName="z-[70]"
			sidebar={
				<ChannelSettingItem
					onItemClick={handleSettingItemClick}
					channel={channel}
					onCloseModal={onClose}
					stateClose={closeMenu}
					stateMenu={menu}
					displayChannelLabel={displayChannelLabel}
					getTabTranslation={getTabTranslation}
				/>
			}
		>
			{currentSetting === EChannelSettingTab.OVERVIEW && <OverviewChannel channel={channel} onDisplayLabelChange={setDisplayChannelLabel} />}
			{currentSetting === EChannelSettingTab.PREMISSIONS && (
				<PermissionsChannel channel_id={channel.id} openModalAdd={openModalAdd} parentRef={modalRef} clanId={channel.clan_id} />
			)}
			{currentSetting === EChannelSettingTab.INVITES && <InvitesChannel />}
			{currentSetting === EChannelSettingTab.INTEGRATIONS && <IntegrationsChannel currentChannel={channel} />}
			{currentSetting === EChannelSettingTab.CATEGORY && <SettingCategoryChannel channel={channel} />}
			{currentSetting === EChannelSettingTab.STREAMING && <StreamThumbnailChannel channel={channel} />}
			{currentSetting === EChannelSettingTab.QUICK_MENU && (
				<div className="w-full min-w-0 flex flex-col">
					<QuickMenuAccessManager channelId={channel.channel_id || '0'} clanId={channel.clan_id || '0'} />
				</div>
			)}
		</SettingsShell>
	);
};

export default SettingChannel;
