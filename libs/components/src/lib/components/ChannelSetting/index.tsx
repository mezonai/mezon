import { useEscapeKeyClose, useOnClickOutside, usePermissionChecker } from '@mezon/core';
import type { InvitePeopleTarget } from '@mezon/store';
import {
	fetchUserChannels,
	rolesClanActions,
	selectChannelById,
	selectCloseMenu,
	selectCurrentClanId,
	selectCurrentUserId,
	selectPermissionsUserClanId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { CLOSE_CLAN_SETTINGS_EVENT, WINDOW_EVENTS } from '@mezon/transport';
import { MezonIcon, MzIcons32 } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import { EPermission } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import QuickMenuAccessManager from '../ClanSettings/SettingChannel/QuickMenuAccessManager';
import SettingCategoryChannel from './Component/CategoryChannel';
import IntegrationsChannel from './Component/IntegrationsChannel';
import InvitesChannel from './Component/InvitesChannel';
import OverviewChannel from './Component/OverviewChannel';
import PermissionsChannel from './Component/PermissionsChannel';
import StreamThumbnailChannel from './Component/StreamThumbnail';
import ChannelSettingItem from './channelSettingItem';
import ExitSetting from './exitSetting';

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
	const channelId = channel.channel_id || channel.id || '';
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
	const currentClanId = useSelector(selectCurrentClanId);
	const currentUserId = useSelector(selectCurrentUserId);
	const liveChannelId = channelFromStore?.channel_id || channelFromStore?.id;
	const liveClanId = channelFromStore?.clan_id;
	const permissionsClanId = useSelector(selectPermissionsUserClanId);
	const [isClanOwner, canManageChannel] = usePermissionChecker([EPermission.clanOwner, EPermission.manageChannel], channelId);
	const isChannelCreator = Boolean(currentUserId && currentUserId !== '0' && currentChannel?.creator_id === currentUserId);
	const isThread =
		currentChannel?.type === ChannelType.CHANNEL_TYPE_THREAD || (Boolean(currentChannel?.parent_id) && currentChannel?.parent_id !== '0');
	const isDmOrGroup = currentChannel?.type === ChannelType.CHANNEL_TYPE_DM || currentChannel?.type === ChannelType.CHANNEL_TYPE_GROUP;
	const inviteTarget: InvitePeopleTarget | null =
		liveChannelId &&
		liveChannelId === channelId &&
		channelId !== '0' &&
		liveClanId &&
		liveClanId !== '0' &&
		liveClanId === currentClanId &&
		liveClanId === channel.clan_id &&
		currentChannel.channel_private === 1 &&
		!isThread &&
		!isDmOrGroup &&
		(isClanOwner || isChannelCreator || (permissionsClanId === liveClanId && canManageChannel))
			? { clanId: liveClanId, channelId, name: currentChannel.channel_label }
			: null;
	const canInvitePrivateChannel = !!inviteTarget;
	const effectiveSetting = currentSetting === EChannelSettingTab.INVITES && !canInvitePrivateChannel ? EChannelSettingTab.OVERVIEW : currentSetting;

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
		if (settingName === EChannelSettingTab.INVITES && !canInvitePrivateChannel) {
			return;
		}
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
		window.addEventListener(CLOSE_CLAN_SETTINGS_EVENT, onClose);
		return () => window.removeEventListener(CLOSE_CLAN_SETTINGS_EVENT, onClose);
	}, [onClose]);

	useEffect(() => {
		if (isChannelGone) {
			onClose();
		}
	}, [isChannelGone, onClose]);

	useEffect(() => {
		if (currentSetting === EChannelSettingTab.INVITES && !canInvitePrivateChannel) {
			setCurrentSetting(EChannelSettingTab.OVERVIEW);
		}
	}, [currentSetting, canInvitePrivateChannel]);

	useEffect(() => {
		setDisplayChannelLabel(currentChannel?.channel_label || '');
	}, [currentChannel?.channel_id, currentChannel?.channel_label]);

	useEffect(() => {
		const handleResize = () => {
			if (window.innerWidth >= 480) {
				setIsSidebarOpen(true);
			} else {
				setIsSidebarOpen(false);
			}
		};
		handleResize();
		window.addEventListener(WINDOW_EVENTS.resize, handleResize);
		return () => window.removeEventListener(WINDOW_EVENTS.resize, handleResize);
	}, []);

	// The tabs read the channel from the store and would crash on the missing entry before the close lands.
	if (isChannelGone) {
		return null;
	}

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="mz-glass-settings-shell flex fixed inset-0  w-screen z-50 cursor-default"
			onMouseDown={(event) => event.stopPropagation()}
			role="button"
		>
			<div className="flex w-screen relative text-white">
				<div className="flex sbm:hidden fixed top-0 left-0 right-0 justify-between items-center z-[60] bg-theme-setting-primary pb-4 pt-4 px-4">
					<div className="absolute inset-0 bg-gradient-to-b from-theme-setting-primary via-theme-setting-primary/95 to-transparent pointer-events-none" />
					<div className="relative z-10">
						{!isSidebarOpen ? (
							<button
								className="text-theme-primary w-[30px] h-[30px] text-theme-primary-hover cursor-pointer group/mzi"
								onClick={handleMenuBtn}
							>
								<MezonIcon icon={MzIcons32.mzMenu} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
							</button>
						) : (
							<button
								className="text-theme-primary w-[30px] h-[30px] text-theme-primary-hover cursor-pointer group/mzi"
								onClick={handleMenuBtn}
							>
								<MezonIcon
									icon={MzIcons32.mzArrowLeftCircle}
									className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
								/>
							</button>
						)}
					</div>
					<div onClick={onClose} className="relative z-10 cursor-pointer">
						<MezonIcon icon={MzIcons32.mzCloseCircle} className="text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]" />
					</div>
				</div>
				<div className="flex flex-row flex-1 w-screen overflow-hidden">
					{isSidebarOpen && (
						<div className="fixed inset-0 bg-black bg-opacity-50 z-40 sbm:hidden" onClick={() => setIsSidebarOpen(false)} />
					)}
					<div
						className={`${
							!isSidebarOpen ? 'hidden sbm:flex' : 'flex fixed sbm:relative left-0 top-0 h-full z-50 sbm:z-auto'
						} mz-glass-settings-nav w-1/6 xl:w-1/4 min-w-56 relative bg-theme-setting-nav text-theme-primary ${closeMenu && !menu && window.innerWidth >= 480 ? 'hidden' : ''}`}
					>
						<ChannelSettingItem
							onItemClick={handleSettingItemClick}
							channel={currentChannel}
							onCloseModal={onClose}
							stateClose={closeMenu}
							stateMenu={menu}
							displayChannelLabel={displayChannelLabel}
							getTabTranslation={getTabTranslation}
							canInvitePrivateChannel={canInvitePrivateChannel}
							hasManageChannelPermission={canManageChannel}
							selectedTab={effectiveSetting}
						/>
					</div>
					<div className="mz-glass-settings-content flex-1 bg-theme-setting-primary text-theme-primary overflow-y-auto hide-scrollbar">
						<div className="flex flex-row flex-1 justify-start h-full">
							<div className="w-full max-w-[740px] pl-4 pr-4 sbm:w-auto sbm:max-w-none sbm:pl-0 sbm:pr-0">
								<div className="relative max-h-full text-theme-primary pt-[70px] sbm:pt-0">
									{effectiveSetting === EChannelSettingTab.OVERVIEW && (
										<OverviewChannel channel={channel} onDisplayLabelChange={setDisplayChannelLabel} />
									)}
									{effectiveSetting === EChannelSettingTab.PREMISSIONS && (
										<PermissionsChannel
											channel_id={channel.id}
											openModalAdd={openModalAdd}
											parentRef={modalRef}
											clanId={channel.clan_id}
										/>
									)}
									{effectiveSetting === EChannelSettingTab.INVITES && inviteTarget && (
										<InvitesChannel key={`${inviteTarget.clanId}:${inviteTarget.channelId}`} target={inviteTarget} />
									)}
									{effectiveSetting === EChannelSettingTab.INTEGRATIONS && <IntegrationsChannel currentChannel={channel} />}
									{effectiveSetting === EChannelSettingTab.CATEGORY && <SettingCategoryChannel channel={channel} />}
									{effectiveSetting === EChannelSettingTab.STREAMING && <StreamThumbnailChannel channel={channel} />}
									{effectiveSetting === EChannelSettingTab.QUICK_MENU && (
										<div className="mz-glass-settings-content overflow-y-auto flex flex-col flex-1 shrink bg-theme-setting-primary w-full lg:pt-[94px] sbm:pb-7 pr-[10px] sbm:pr-[10px] pl-[10px] sbm:pl-[40px] overflow-x-hidden min-w-full sbm:min-w-[700px] 2xl:min-w-[900px] max-w-[740px] hide-scrollbar">
											<QuickMenuAccessManager channelId={channel.channel_id || '0'} clanId={channel.clan_id || '0'} />
										</div>
									)}
								</div>
							</div>
							<ExitSetting onClose={onClose} />
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SettingChannel;
