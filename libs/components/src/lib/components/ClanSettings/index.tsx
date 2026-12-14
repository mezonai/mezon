import { useEscapeKeyClose, usePermissionChecker } from '@mezon/core';
import {
	auditLogFilterActions,
	channelSettingActions,
	deleteClan,
	fetchClanWebhooks,
	fetchWebhooks,
	onboardingActions,
	selectCurrentClanId,
	selectCurrentClanName,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { EPermission, UserAuditLog, generateE2eId } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import DeleteClanModal from '../DeleteClanModal';
import SettingComunity from '../SettingComunity';
import { SettingsShell } from '../SettingsShell';
import AuditLog from './AuditLog';
import ClanProSetting from './ClanProSetting';
import ClanSettingOverview from './ClanSettingOverview';
import Integrations from './Integrations';
import type { ItemObjProps } from './ItemObj';
import { ItemSetting, createTranslatedListItemSetting } from './ItemObj';
import JoinRequests from './JoinRequests';
import CategoryOrderSetting from './OrderCategorySetting';
import SettingArchivedChannels from './SettingArchivedChannels';
import SettingEmoji from './SettingEmoji';
import ServerSettingMainRoles from './SettingMainRoles';
import SettingOnBoarding from './SettingOnBoarding';
import SettingSidebar from './SettingSidebar';
import SettingSoundEffect from './SettingSoundEffect';
import SettingSticker from './SettingSticker';
import TransferOwnership from './TransferOwnership';
import VoiceAccess from './VoiceAccess';
import { useCanViewArchivedChannels } from './hooks/useCanViewArchivedChannels';

export type ModalSettingProps = {
	onClose: () => void;
	initialSetting?: string;
};

const ClanSetting = (props: ModalSettingProps) => {
	const { t } = useTranslation('clanSettings');
	const { t: tMemberTable } = useTranslation('memberTable');
	const { onClose, initialSetting } = props;

	const listItemSetting = createTranslatedListItemSetting(t);

	const allSettings: ItemObjProps[] = useMemo(
		() => [
			{ id: ItemSetting.OVERVIEW, name: t('sidebar.items.overview') },
			{ id: ItemSetting.CLAN_PRO, name: t('sidebar.items.clanPro') },
			{ id: ItemSetting.TRANSFER_OWNERSHIP, name: tMemberTable('transferOwnership') },
			{ id: ItemSetting.ROLES, name: t('sidebar.items.roles') },
			{ id: ItemSetting.CATEGORY_ORDER, name: t('sidebar.items.categoryOrder') },
			{ id: ItemSetting.ARCHIVED_CHANNELS, name: t('sidebar.items.archivedChannels') },
			{ id: ItemSetting.EMOJI, name: t('sidebar.items.emoji') },
			{ id: ItemSetting.IMAGE_STICKERS, name: t('sidebar.items.imageStickers') },
			{ id: ItemSetting.VOIDE_STICKERS, name: t('sidebar.items.voiceStickers') },
			{ id: ItemSetting.INTEGRATIONS, name: t('sidebar.items.integrations') },
			{ id: ItemSetting.AUDIT_LOG, name: t('sidebar.items.auditLog') },
			{ id: ItemSetting.JOIN_REQUESTS, name: t('sidebar.items.joinRequests') },
			{ id: ItemSetting.VOICE_ACCESS, name: t('sidebar.items.voiceAccess') },
			{ id: ItemSetting.ON_BOARDING, name: t('sidebar.items.onboarding') },
			{ id: ItemSetting.ON_COMUNITY, name: t('sidebar.items.enableCommunity') }
		],
		[t, tMemberTable]
	);
	const [currentSettingId, setCurrentSettingId] = useState<string>(() => (initialSetting ? initialSetting : listItemSetting[0].id));
	const currentSetting = useMemo(() => {
		return allSettings.find((item) => item.id === currentSettingId);
	}, [currentSettingId, allSettings]);

	const dispatch = useAppDispatch();
	const [isClanOwner, canManageClan, canManagerChannel, isAdmin] = usePermissionChecker([
		EPermission.clanOwner,
		EPermission.manageClan,
		EPermission.manageChannel,
		EPermission.administrator
	]);
	const { canViewArchivedChannels } = useCanViewArchivedChannels();

	const handleSettingItemClick = (settingItem: ItemObjProps) => {
		setCurrentSettingId(settingItem.id);
		if (window.innerWidth < 768) {
			setIsSidebarOpen(false);
		}
		if (settingItem.id === ItemSetting.INTEGRATIONS) {
			if (canManageClan) {
				dispatch(fetchClanWebhooks({ clanId: currentClanId }));
				dispatch(fetchWebhooks({ channelId: '0', clanId: currentClanId }));
			} else if (canManagerChannel) {
				dispatch(fetchWebhooks({ channelId: '0', clanId: currentClanId }));
			}
		}
		if (settingItem.id === ItemSetting.ARCHIVED_CHANNELS && canViewArchivedChannels) {
			dispatch(channelSettingActions.fetchArchivedChannelsInClan(currentClanId));
		}
	};

	const [isShowDeletePopup, setIsShowDeletePopup] = useState<boolean>(false);
	const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
	const currentClanId = useSelector(selectCurrentClanId) as string;
	const currentClanName = useSelector(selectCurrentClanName);
	const navigate = useNavigate();
	const [_isCommunityEnabled, setIsCommunityEnabled] = useState(false);

	const handleMenuBtn = () => {
		setIsSidebarOpen((prev) => !prev);
	};

	useEffect(() => {
		const handleResize = () => {
			if (window.innerWidth >= 768) {
				setIsSidebarOpen(false);
			}
		};
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, []);

	const currentSettingPage = () => {
		switch (currentSettingId) {
			case ItemSetting.OVERVIEW:
				return <ClanSettingOverview />;
			case ItemSetting.CLAN_PRO:
				return <ClanProSetting />;
			case ItemSetting.TRANSFER_OWNERSHIP:
				return isClanOwner ? <TransferOwnership /> : null;
			case ItemSetting.ROLES:
				return <ServerSettingMainRoles />;
			case ItemSetting.INTEGRATIONS:
				return <Integrations isClanSetting />;
			case ItemSetting.EMOJI:
				return <SettingEmoji parentRef={modalRef} />;
			// case ItemSetting.NOTIFICATION_SOUND:
			//  return <NotificationSoundSetting />;
			case ItemSetting.IMAGE_STICKERS:
				return <SettingSticker parentRef={modalRef} />;
			case ItemSetting.VOIDE_STICKERS:
				return <SettingSoundEffect />;
			case ItemSetting.CATEGORY_ORDER:
				return <CategoryOrderSetting />;
			case ItemSetting.ARCHIVED_CHANNELS:
				return canViewArchivedChannels ? <SettingArchivedChannels /> : null;
			case ItemSetting.AUDIT_LOG:
				return <AuditLog currentClanId={currentClanId} />;
			case ItemSetting.JOIN_REQUESTS:
				return isClanOwner ? <JoinRequests currentClanId={currentClanId} /> : null;
			case ItemSetting.VOICE_ACCESS:
				return isClanOwner || isAdmin ? <VoiceAccess currentClanId={currentClanId} /> : null;
			case ItemSetting.ON_BOARDING:
				return <SettingOnBoarding onClose={onClose} />;
			case ItemSetting.ON_COMUNITY:
				return <SettingComunity clanId={currentClanId} onClose={onClose} onCommunityEnabledChange={setIsCommunityEnabled} />;
		}
	};

	useEffect(() => {
		if (currentSettingId === ItemSetting.DELETE_SERVER) {
			setIsShowDeletePopup(true);
		}
		if (currentSettingId === ItemSetting.ON_BOARDING) {
			dispatch(onboardingActions.closeToOnboard());
		}
	}, [currentSettingId, dispatch]);

	const handleClose = useCallback(() => {
		dispatch(auditLogFilterActions.setAction(''));
		dispatch(
			auditLogFilterActions.setUser({
				userId: '',
				username: UserAuditLog.ALL_USER_AUDIT
			})
		);
		onClose();
	}, [dispatch, onClose]);

	useEffect(() => {
		if (currentSettingId === ItemSetting.TRANSFER_OWNERSHIP && !isClanOwner) {
			onClose();
		}
	}, [currentSettingId, isClanOwner, onClose]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, handleClose);
	const handleDeleteCurrentClan = async () => {
		await dispatch(deleteClan({ clanId: currentClanId || '' }));
		navigate('/mezon');
	};

	const hasCustomHeader = currentSetting?.id === ItemSetting.INTEGRATIONS || currentSetting?.id === ItemSetting.AUDIT_LOG;

	return (
		<div data-e2e={generateE2eId('clan_page.settings')}>
			<SettingsShell
				containerRef={modalRef}
				contextTitle={currentClanName || t('sidebar.items.overview')}
				contextIcon={<MezonIcon icon={MzIcons16.mzClans} />}
				sectionTitle={currentSetting?.name}
				onClose={handleClose}
				closeButtonE2eId={generateE2eId('user_setting.account.exit_setting')}
				menuIsOpen={isSidebarOpen}
				onToggleMenu={handleMenuBtn}
				onCloseMenu={() => setIsSidebarOpen(false)}
				zIndexClassName="z-30"
				sidebar={
					<SettingSidebar
						onClickItem={handleSettingItemClick}
						handleMenu={(value: boolean) => setIsSidebarOpen(value)}
						currentSetting={currentSettingId}
						setIsShowDeletePopup={() => setIsShowDeletePopup(true)}
					/>
				}
			>
				<div className="relative flex-1 min-h-[max(420px,calc(100vh-180px))] text-theme-primary">
					{!hasCustomHeader && currentSetting?.name && (
						<h2 className="text-xl font-semibold tracking-tight mb-5 text-theme-primary-active">{currentSetting.name}</h2>
					)}
					{currentSettingPage()}
				</div>
				{isShowDeletePopup && (
					<DeleteClanModal
						onClose={() => setIsShowDeletePopup(false)}
						buttonLabel={t('sidebar.deleteClan')}
						title={t('deleteClanTitle', { clanName: currentClanName })}
						onClick={handleDeleteCurrentClan}
					/>
				)}
			</SettingsShell>
		</div>
	);
};

export default ClanSetting;
