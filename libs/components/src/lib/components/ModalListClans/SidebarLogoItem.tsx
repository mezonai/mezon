import { mezonAppIcon } from '@mezon/assets';
import { useAuth, useCustomNavigate, useFriends } from '@mezon/core';
import {
	channelsActions,
	directActions,
	selectClanView,
	selectCurrentClanId,
	selectDmGroupCurrentId,
	selectDmGroupCurrentType,
	selectLogoCustom,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Image } from '@mezon/ui';
import { ModeResponsive, createImgproxyUrl, generateE2eId } from '@mezon/utils';
import { useCallback, useState } from 'react';
import { useModal } from 'react-modal-hook';
import type { Coords } from '../ChannelLink';
import NavLinkComponent from '../NavLink';
import PanelClan from '../PanelClan';

const SidebarLogoItem = () => {
	const navigate = useCustomNavigate();
	const dispatch = useAppDispatch();
	const { userProfile } = useAuth();
	const currentClanId = useAppSelector(selectCurrentClanId);
	const currentDmId = useAppSelector(selectDmGroupCurrentId);
	const currentDmIType = useAppSelector(selectDmGroupCurrentType);
	const logoCustom = useAppSelector(selectLogoCustom);
	const DEFAULT_LOGO_DM = mezonAppIcon;
	const setModeResponsive = useCallback(
		(value: ModeResponsive) => {
			dispatch(channelsActions.setModeResponsive({ clanId: currentClanId as string, mode: value }));
		},
		[dispatch, currentClanId]
	);
	const isClanView = useAppSelector(selectClanView);
	const [coords, setCoords] = useState<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});
	const [openRightClickModal, closeRightClickModal] = useModal(
		() => <PanelClan coords={coords} setShowClanListMenuContext={closeRightClickModal} userProfile={userProfile || undefined} />,
		[coords, userProfile]
	);
	const handleMouseClick = async (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
		if (!logoCustom) return;
		const mouseX = event.clientX;
		const mouseY = event.clientY;
		const windowHeight = window.innerHeight;
		const distanceToBottom = windowHeight - event.clientY;
		setCoords({ mouseX, mouseY, distanceToBottom });
		openRightClickModal();
	};
	const handleClickToJoinClan = () => {
		dispatch(directActions.joinDirectMessageSpace({}));
	};
	const { quantityPendingRequest } = useFriends();
	const combinedBadge = quantityPendingRequest || 0;
	return (
		<div className="relative h-[40px]">
			<button
				type="button"
				className="block h-[40px] w-[40px] p-0 leading-none"
				onClick={() => {
					setModeResponsive(ModeResponsive.MODE_DM);
					navigate(!currentDmId ? '/chat/direct/friends' : `/chat/direct/message/${currentDmId}/${currentDmIType}`);
				}}
				draggable="false"
			>
				<NavLinkComponent active={!isClanView}>
					<div onContextMenu={handleMouseClick} data-e2e={generateE2eId('clan_page.side_bar.DM_item')}>
						<Image
							src={logoCustom ? createImgproxyUrl(logoCustom, { width: 100, height: 100, resizeType: 'fill-down' }) : DEFAULT_LOGO_DM}
							className="rounded-lg clan w-[40px] h-[40px] aspect-square object-cover"
							onClick={handleClickToJoinClan}
							draggable="false"
						/>
					</div>
				</NavLinkComponent>
			</button>
			{combinedBadge > 0 ? (
				<div
					className={`flex items-center text-center justify-center text-[12px] font-bold rounded-full border-2 border-[var(--mz-rail,var(--bg-primary))] absolute bottom-[-2px] right-[-2px] ${
						combinedBadge >= 10 ? 'w-[22px] h-[16px]' : 'w-[16px] h-[16px]'
					}`}
					style={{
						background: 'var(--mz-danger-solid, #da373c)',
						color: 'var(--mz-on-danger-solid, #ffffff)'
					}}
				>
					{combinedBadge >= 100 ? '99+' : combinedBadge}
				</div>
			) : null}
		</div>
	);
};

export default SidebarLogoItem;
