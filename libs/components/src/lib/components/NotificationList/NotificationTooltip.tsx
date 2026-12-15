import { selectBadgeClanById, selectCurrentClanId } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { RedDot } from '../ChannelTopbar';
import { announceTopbarPopoverOpen, useTopbarPopoverExclusive } from '../ChannelTopbar/topbarPopoverBus';
import { NotificationTooltipContent } from './NotificationTooltipContent';

const SFU_HEADER_ICON_BUTTON_CLASS = '[--sfu-header-icon-fill:var(--mz-icon)] hover:[--sfu-header-icon-fill:var(--text-secondary)] transition-colors';

type NotificationTooltipProps = {
	useSfuHeaderIconFill?: boolean;
};

export const NotificationTooltip = memo(({ useSfuHeaderIconFill = false }: NotificationTooltipProps) => {
	const { t } = useTranslation('notifications');
	const currentClanId = useSelector(selectCurrentClanId);
	const badgeCount = useSelector((state) => selectBadgeClanById(state, currentClanId || ''));
	const [visible, setVisible] = useState(false);
	const [openCount, setOpenCount] = useState(0);
	const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);

	const updatePosition = useCallback(() => {
		const button = buttonRef.current;
		if (!button) return;
		const rect = button.getBoundingClientRect();
		const topbarBottom = button.closest('.mz-topbar-float')?.getBoundingClientRect().bottom ?? rect.bottom;
		setPosition({
			top: Math.round(Math.max(rect.bottom + 10, topbarBottom + 8)),
			right: Math.max(12, Math.round(window.innerWidth - rect.right))
		});
	}, []);

	const handleToggle = useCallback(() => {
		setVisible((prev) => {
			const next = !prev;
			if (next) {
				setOpenCount((c) => c + 1);
			}
			return next;
		});
	}, []);

	const handleCloseTooltip = useCallback(() => {
		setVisible(false);
	}, []);

	useTopbarPopoverExclusive('inbox', visible, handleCloseTooltip);

	useEffect(() => {
		if (visible) {
			announceTopbarPopoverOpen('inbox');
		}
	}, [visible]);

	useLayoutEffect(() => {
		if (!visible) return;
		updatePosition();
		const handleScroll = (event: Event) => {
			if (panelRef.current?.contains(event.target as Node)) return;
			updatePosition();
		};
		window.addEventListener('resize', updatePosition);
		window.addEventListener('scroll', handleScroll, true);
		return () => {
			window.removeEventListener('resize', updatePosition);
			window.removeEventListener('scroll', handleScroll, true);
		};
	}, [visible, updatePosition]);

	useEffect(() => {
		if (!visible) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setVisible(false);
			}
		};
		const handleMouseDown = (event: MouseEvent) => {
			const target = event.target as Node | null;
			if (!target) return;
			if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) {
				return;
			}
			setVisible(false);
		};

		window.addEventListener('keydown', handleKeyDown, true);
		document.addEventListener('mousedown', handleMouseDown);
		document.addEventListener('click', handleMouseDown);
		return () => {
			window.removeEventListener('keydown', handleKeyDown, true);
			document.removeEventListener('mousedown', handleMouseDown);
			document.removeEventListener('click', handleMouseDown);
		};
	}, [visible]);

	const overlay =
		visible && position ? (
			<div
				ref={panelRef}
				className="notification-tooltip"
				style={{ position: 'fixed', top: position.top, right: position.right, zIndex: 9999 }}
			>
				<NotificationTooltipContent key={openCount} onCloseTooltip={handleCloseTooltip} />
			</div>
		) : null;

	return (
		<>
			<button
				ref={buttonRef}
				type="button"
				title={t('inbox')}
				onClick={handleToggle}
				className={`focus-visible:outline-none relative group ${
					useSfuHeaderIconFill
						? `${SFU_HEADER_ICON_BUTTON_CLASS} ${visible ? '[--sfu-header-icon-fill:var(--mz-icon-selected)]' : ''}`
						: `text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${visible ? 'text-[var(--mz-icon-selected)]' : ''}`
				}`}
				onContextMenu={(e) => e.preventDefault()}
				data-e2e={generateE2eId('chat.channel_message.header.button.inbox')}
			>
				<MezonIcon icon={MzIcons20.mzInbox} className={useSfuHeaderIconFill ? 'text-[var(--sfu-header-icon-fill)]' : undefined} />
				{badgeCount > 0 && <RedDot />}
			</button>
			{typeof document !== 'undefined' && overlay ? createPortal(overlay, document.body) : null}
		</>
	);
});
