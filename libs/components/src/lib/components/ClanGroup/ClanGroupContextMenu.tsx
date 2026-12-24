import { useEscapeKeyClose, useOnClickOutside } from '@mezon/core';
import { selectIsClanRailItemPinned, settingActions, useAppDispatch, useAppSelector } from '@mezon/store';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Coords } from '../ChannelLink';
import ItemPanel from '../PanelChannel/ItemPanel';

export const ClanGroupContextMenu = ({ groupId, coords, onClose }: { groupId: string; coords: Coords; onClose: () => void }) => {
	const { t } = useTranslation('contextMenu');
	const dispatch = useAppDispatch();
	const isPinned = useAppSelector((state) => selectIsClanRailItemPinned(state, 'group', groupId));
	const menuRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(menuRef, onClose);
	useOnClickOutside(menuRef, onClose);

	return (
		<div
			ref={menuRef}
			tabIndex={-1}
			className="mz-glass-elevated fixed z-50 w-[200px] rounded-xl border border-theme-primary bg-theme-contexify p-[10px] shadow-md outline-none"
			style={{
				left: Math.max(0, Math.min(coords.mouseX, window.innerWidth - 212)),
				top: coords.distanceToBottom < 70 ? 'auto' : coords.mouseY,
				bottom: coords.distanceToBottom < 70 ? 12 : 'auto'
			}}
			onContextMenu={(event) => event.preventDefault()}
		>
			<ItemPanel
				onClick={() => {
					dispatch(settingActions.toggleClanPin({ type: 'group', id: groupId }));
					onClose();
				}}
			>
				{isPinned ? t('unpinClanFolder', 'Unpin Folder') : t('pinClanFolder', 'Pin Folder')}
			</ItemPanel>
		</div>
	);
};
