import { useCustomNavigate } from '@mezon/core';
import {
	appActions,
	defaultNotificationActions,
	getStore,
	selectBadgeClanById,
	selectChannelByIdAndClanId,
	selectClanHasUnreadMessage,
	selectIsUseProfileDM,
	useAppDispatch
} from '@mezon/store';
import { Image } from '@mezon/ui';
import type { IClan } from '@mezon/utils';
import { clanFrameId, createImgproxyUrl, generateE2eId } from '@mezon/utils';
import { safeJSONParse } from 'mezon-js';
import { memo, useState, useTransition } from 'react';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import type { Coords } from '../ChannelLink';
import NavLinkComponent from '../NavLink';
import PanelClan from '../PanelClan';
import { ProAvatarFrame } from '../ProfileBadges';

export type SidebarClanItemProps = {
	option: IClan;
	active?: boolean;
	onMouseDown?: (e: React.MouseEvent<HTMLDivElement>) => void;
	className?: string;
	onClanClick?: () => void;
};

const SidebarClanItem = ({ option, active, onMouseDown, className = '', onClanClick }: SidebarClanItemProps) => {
	const [_, startTransition] = useTransition();
	const badgeCountClan = useSelector((state) => selectBadgeClanById(state, option?.clan_id ?? '')) || 0;
	const hasUnreadMessage = useSelector((state) => selectClanHasUnreadMessage(state, option?.clan_id ?? ''));
	const navigate = useCustomNavigate();
	const dispatch = useAppDispatch();

	const handleClick = (event: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
		const store = getStore();
		const idsSelectedChannel = safeJSONParse(localStorage.getItem('remember_channel') || '{}');
		const channelInClan = selectChannelByIdAndClanId(store.getState(), option?.id, option?.welcome_channel_id || '');

		const channelId = idsSelectedChannel[option?.id] || (channelInClan?.channel_private ? '' : channelInClan?.id);
		const link = channelId ? `/chat/clans/${option?.id}/channels/${channelId}` : `/chat/clans/${option?.id}`;
		const isShowDmProfile = selectIsUseProfileDM(store.getState());
		onClanClick?.();

		startTransition(() => {
			navigate(link);
			if (isShowDmProfile) {
				requestIdleCallback(() => {
					dispatch(appActions.setIsUseProfileDM(false));
				});
			}
		});
	};

	const [coords, setCoords] = useState<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});

	const [openRightClickModal, closeRightClickModal] = useModal(() => {
		return <PanelClan coords={coords} setShowClanListMenuContext={closeRightClickModal} clan={option} />;
	}, [coords, option]);

	const handleMouseClick = async (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
		const mouseX = event.clientX;
		const mouseY = event.clientY;
		const windowHeight = window.innerHeight;
		const distanceToBottom = windowHeight - event.clientY;
		setCoords({ mouseX, mouseY, distanceToBottom });
		await dispatch(
			defaultNotificationActions.getDefaultNotificationClan({
				clanId: option.id || option.clan_id || '0'
			})
		);
		openRightClickModal();
	};

	const frameId = clanFrameId(option?.pro_plan, option?.frame);

	const iconContent = (
		<NavLinkComponent active={active} hasFrame={Boolean(frameId)}>
			{option?.logo ? (
				<Image
					draggable="false"
					src={createImgproxyUrl(option?.logo ?? '', { width: 100, height: 100, resizeType: 'fill-down' }) || ''}
					placeholder="clan"
					className={`w-[40px] h-[40px] object-cover ${frameId ? 'rounded-full' : 'rounded-lg'} clan`}
				/>
			) : (
				option?.clan_name && (
					<div
						className={`w-[40px] h-[40px] ${frameId ? 'rounded-full' : 'rounded-xl'} flex justify-center items-center text-[var(--mz-rail-ink,var(--text-theme-primary))] text-[20px] clan bg-[var(--mz-rail-btn,var(--bg-active-member-channel))] hover:bg-[var(--mz-accent,var(--bg-item-hover))] hover:text-[var(--mz-on-accent,var(--text-secondary))]`}
						data-e2e={generateE2eId('clan_page.side_bar.clan_item.name')}
					>
						{(option.clan_name || '').trim().charAt(0).toUpperCase()}
					</div>
				)
			)}
		</NavLinkComponent>
	);

	return (
		<div
			onMouseDown={onMouseDown}
			onContextMenu={handleMouseClick}
			data-id={option?.id}
			className={`relative h-[40px] ${className}`}
			title={option?.clan_name}
			data-e2e={generateE2eId('clan_page.side_bar.clan_item')}
		>
			<button type="button" onClick={handleClick} draggable="false" className="block h-[40px] w-[40px] p-0 leading-none">
				{frameId ? (
					<ProAvatarFrame isPro userId="" frameId={frameId}>
						{iconContent}
					</ProAvatarFrame>
				) : (
					iconContent
				)}
			</button>
			{badgeCountClan > 0 ? (
				<div
					className={`flex items-center justify-center text-[11px] font-bold rounded-full absolute bottom-[-1px] right-[-2px] border-2 border-[var(--mz-rail,var(--bg-primary))] ${
						badgeCountClan >= 10 ? 'w-[22px] h-[16px]' : 'w-[16px] h-[16px]'
					}`}
					style={{
						background: 'var(--mz-danger-solid, #da373c)',
						color: 'var(--mz-on-danger-solid, #ffffff)'
					}}
					data-e2e={generateE2eId('clan_page.badge')}
				>
					{badgeCountClan >= 100 ? '99+' : badgeCountClan}
				</div>
			) : null}
			{hasUnreadMessage && badgeCountClan === 0 && !active ? (
				<div className="before:content-[''] before:w-2 before:h-2 before:rounded-full before:absolute before:top-4 before:left-[-12px] before:bg-[var(--mz-orbit-on-rail,var(--mz-orbit,#f355ff))]"></div>
			) : null}
		</div>
	);
};

export default memo(SidebarClanItem);
