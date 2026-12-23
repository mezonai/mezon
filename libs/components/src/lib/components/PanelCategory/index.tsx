import { useEscapeKeyClose, useMarkAsRead, useOnClickOutside, usePermissionChecker, UserRestrictionZone } from '@mezon/core';
import type { MuteCatePayload, SetDefaultNotificationPayload } from '@mezon/store';
import {
	categoriesActions,
	defaultNotificationCategoryActions,
	selectCurrentClanId,
	selectDefaultNotificationCategory,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Menu } from '@mezon/ui';
import type { ICategoryChannel } from '@mezon/utils';
import {
	EMuteState,
	ENotificationTypes,
	EPermission,
	FOR_15_MINUTES_SEC,
	FOR_1_HOUR_SEC,
	FOR_24_HOURS_SEC,
	FOR_3_HOURS_SEC,
	FOR_8_HOURS_SEC,
	generateE2eId
} from '@mezon/utils';
import { format } from 'date-fns';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Coords } from '../ChannelLink';
import { createNotificationTypesListTranslated } from '../PanelChannel';
import GroupPanels from '../PanelChannel/GroupPanels';
import ItemPanel from '../PanelChannel/ItemPanel';

interface IPanelCategoryProps {
	coords: Coords;
	category?: ICategoryChannel;
	onDeleteCategory?: () => void;
	setIsShowPanelChannel: () => void;
	openEditCategory: () => void;
	toggleCollapseCategory?: () => void;
	collapseCategory?: boolean;
}

const PanelCategory: React.FC<IPanelCategoryProps> = ({
	coords,
	category,
	onDeleteCategory,
	setIsShowPanelChannel,
	openEditCategory,
	toggleCollapseCategory,
	collapseCategory
}) => {
	const { t } = useTranslation('contextMenu');
	const { t: tChannelMenu } = useTranslation('channelMenu');
	const notificationTypesList = createNotificationTypesListTranslated(tChannelMenu);
	const panelRef = useRef<HTMLDivElement | null>(null);
	const [positionTop, setPositionTop] = useState(false);
	const [canManageCategory] = usePermissionChecker([EPermission.manageClan]);
	const dispatch = useAppDispatch();
	const defaultCategoryNotificationSetting = useAppSelector((state) => selectDefaultNotificationCategory(state, category?.id as string));
	const currentClanId = useAppSelector(selectCurrentClanId);
	const [muteUntil, setMuteUntil] = useState('');

	const handleDeleteCategory = () => {
		onDeleteCategory?.();
	};

	useEffect(() => {
		const heightPanel = panelRef.current?.clientHeight;
		if (heightPanel && heightPanel > coords.distanceToBottom) {
			setPositionTop(true);
		}
	}, [coords.distanceToBottom]);

	const handleChangeSettingType = (notificationType: number) => {
		const payload: SetDefaultNotificationPayload = {
			category_id: category?.id,
			notification_type: notificationType,
			clan_id: currentClanId || ''
		};
		dispatch(defaultNotificationCategoryActions.setDefaultNotificationCategory(payload));
		handClosePannel();
	};

	const handleScheduleMute = (duration: number) => {
		const payload: MuteCatePayload = {
			id: category?.id,
			mute_time: duration !== Infinity ? duration : EMuteState.MUTED_INFINITY,
			clan_id: currentClanId || ''
		};
		dispatch(defaultNotificationCategoryActions.setMuteCategory(payload));
	};

	const handleMuteCategory = (mute_time: number) => {
		const payload: MuteCatePayload = {
			id: category?.id,
			mute_time,
			clan_id: currentClanId || ''
		};
		if (mute_time === EMuteState.UN_MUTE) {
			setMuteUntil('');
		}
		dispatch(defaultNotificationCategoryActions.setMuteCategory(payload));
	};

	useEffect(() => {
		if (defaultCategoryNotificationSetting?.time_mute) {
			const muteTime = defaultCategoryNotificationSetting.time_mute;
			const now = Date.now();
			if (muteTime > now) {
				const formattedTimeDifference = format(muteTime, 'dd/MM, HH:mm');
				setMuteUntil(t('mutedUntil', { time: formattedTimeDifference }));
			}
		}
	}, [defaultCategoryNotificationSetting]);

	const handClosePannel = useCallback(() => {
		setIsShowPanelChannel();
	}, []);

	useEscapeKeyClose(panelRef, handClosePannel);
	useOnClickOutside(panelRef, () => {
		if (!menuOpenMute.current && !menuOpenNoti.current) {
			handClosePannel();
		}
	});

	const { handleMarkAsReadCategory, statusMarkAsReadCategory } = useMarkAsRead();
	useEffect(() => {
		if (statusMarkAsReadCategory === 'success' || statusMarkAsReadCategory === 'error') {
			setIsShowPanelChannel();
		}
	}, [statusMarkAsReadCategory]);

	const collapseAllCategory = () => {
		dispatch(categoriesActions.setCollapseAllCategory({ clanId: category?.clan_id as string }));
	};

	const menuOpenMute = useRef(false);
	const menuOpenNoti = useRef(false);

	const menuMute = useMemo(() => {
		const menuItems = [
			<ItemPanel onClick={() => handleScheduleMute(FOR_15_MINUTES_SEC)}>{t('muteFor15Minutes')}</ItemPanel>,
			<ItemPanel onClick={() => handleScheduleMute(FOR_1_HOUR_SEC)}>{t('muteFor1Hour')}</ItemPanel>,
			<ItemPanel onClick={() => handleScheduleMute(FOR_3_HOURS_SEC)}>{t('muteFor3Hours')}</ItemPanel>,
			<ItemPanel onClick={() => handleScheduleMute(FOR_8_HOURS_SEC)}>{t('muteFor8Hours')}</ItemPanel>,
			<ItemPanel onClick={() => handleScheduleMute(FOR_24_HOURS_SEC)}>{t('muteFor24Hours')}</ItemPanel>,
			<ItemPanel onClick={() => handleScheduleMute(Infinity)}>{t('muteUntilTurnedBack')}</ItemPanel>
		];
		return <>{menuItems}</>;
	}, [t]);

	const menuNoti = useMemo(() => {
		const menuItems = [
			<ItemPanel
				type="radio"
				name="NotificationSetting"
				defaultNotifi={true}
				onClick={() => handleChangeSettingType(ENotificationTypes.DEFAULT)}
				checked={
					defaultCategoryNotificationSetting?.notification_setting_type === ENotificationTypes.DEFAULT ||
					defaultCategoryNotificationSetting?.notification_setting_type === undefined
				}
			>
				{t('useClanDefault')}
			</ItemPanel>
		];

		notificationTypesList.map((notification) =>
			menuItems.push(
				<ItemPanel
					notificationId={notification.value}
					type="radio"
					name="NotificationSetting"
					key={notification.value}
					onClick={() => handleChangeSettingType(notification.value)}
					checked={defaultCategoryNotificationSetting?.notification_setting_type === notification.value}
				>
					{notification.label}
				</ItemPanel>
			)
		);

		return <>{menuItems}</>;
	}, [notificationTypesList, defaultCategoryNotificationSetting?.notification_setting_type, t]);

	const handleOpenMenuMute = useCallback((visible: boolean) => {
		menuOpenMute.current = visible;
	}, []);
	const handleOpenMenuNoti = useCallback((visible: boolean) => {
		menuOpenNoti.current = visible;
	}, []);
	return (
		<div
			ref={panelRef}
			tabIndex={-1}
			role={'button'}
			onContextMenu={(e) => e.preventDefault()}
			style={{ left: coords.mouseX, bottom: positionTop ? '12px' : 'auto', top: positionTop ? 'auto' : coords.mouseY }}
			className="mz-glass-elevated outline-none fixed top-full rounded-xl z-30 w-[200px] py-[10px] px-[10px] shadow-md bg-theme-contexify border-theme-primary"
			data-e2e={generateE2eId('clan_page.side_bar.panel.category_panel')}
		>
			<GroupPanels>
				<ItemPanel
					onClick={statusMarkAsReadCategory === 'pending' ? undefined : () => handleMarkAsReadCategory(category as ICategoryChannel)}
					disabled={statusMarkAsReadCategory === 'pending'}
				>
					{statusMarkAsReadCategory === 'pending' ? t('processing') : t('markAsRead')}
				</ItemPanel>
			</GroupPanels>
			<GroupPanels>
				<ItemPanel type={'checkbox'} checked={collapseCategory} onClick={toggleCollapseCategory}>
					{t('collapseCategory')}
				</ItemPanel>
				<ItemPanel onClick={collapseAllCategory}>{t('collapseAllCategories')}</ItemPanel>
			</GroupPanels>
			<GroupPanels>
				{!defaultCategoryNotificationSetting?.time_mute ? (
					<Menu
						trigger="hover"
						menu={menuMute}
						align={{
							points: ['bl', 'br']
						}}
						className="mz-glass-elevated bg-theme-contexify text-theme-primary border-theme-primary rounded-xl ml-[3px] py-[6px] px-[8px] w-[200px]"
						onVisibleChange={handleOpenMenuMute}
					>
						<div>
							<ItemPanel dropdown="change here" onClick={() => handleMuteCategory(EMuteState.MUTED_INFINITY)}>
								{t('muteCategory')}
							</ItemPanel>
						</div>
					</Menu>
				) : (
					<ItemPanel onClick={() => handleMuteCategory(EMuteState.UN_MUTE)} subText={muteUntil}>
						{t('unmuteCategory')}
					</ItemPanel>
				)}

				<Menu
					menu={menuNoti}
					trigger="hover"
					align={{
						points: ['bl', 'br']
					}}
					onVisibleChange={handleOpenMenuNoti}
					className="mz-glass-elevated bg-theme-contexify text-theme-primary border-theme-primary rounded-xl ml-[3px] py-[6px] px-[8px] w-[200px]"
				>
					<div>
						<ItemPanel
							dropdown="change here"
							subText={
								defaultCategoryNotificationSetting?.notification_setting_type === ENotificationTypes.DEFAULT ||
								defaultCategoryNotificationSetting?.notification_setting_type === undefined
									? t('useClanDefault')
									: notificationTypesList.find(
											(type) => type.value === defaultCategoryNotificationSetting?.notification_setting_type
										)?.label || ''
							}
						>
							{t('notificationSettings')}
						</ItemPanel>
					</div>
				</Menu>
			</GroupPanels>

			<UserRestrictionZone policy={canManageCategory}>
				<GroupPanels>
					<ItemPanel onClick={openEditCategory}>{t('editCategory')}</ItemPanel>
					{!category?.channels?.length && (
						<ItemPanel onClick={handleDeleteCategory} danger>
							{t('deleteCategory')}
						</ItemPanel>
					)}
				</GroupPanels>
			</UserRestrictionZone>
		</div>
	);
};

export default PanelCategory;
