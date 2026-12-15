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
	const visibleRef = useRef(visible);
	visibleRef.current = visible;

	const updatePosition = useCallback(() => {
		const button = buttonRef.current;
		if (!button) return;
		const rect = button.getBoundingClientRect();
		const topbarBottom = button.closest('.mz-topbar-float')?.getBoundingClientRect().bottom ?? rect.bottom;
		const nextTop = Math.round(Math.max(rect.bottom + 10, topbarBottom + 8));
		const panelWidth = Math.min(480, Math.max(0, window.innerWidth - 24));
		const maxRight = Math.max(12, window.innerWidth - panelWidth - 12);
		const nextRight = Math.min(maxRight, Math.max(12, Math.round(window.innerWidth - rect.right)));
		setPosition((prev) => (prev && prev.top === nextTop && prev.right === nextRight ? prev : { top: nextTop, right: nextRight }));
	}, []);

	const handleToggle = useCallback(() => {
		const next = !visibleRef.current;
		visibleRef.current = next;
		if (next) {
			announceTopbarPopoverOpen('inbox');
			setOpenCount((c) => c + 1);
		}
		setVisible(next);
	}, []);

	const handleCloseTooltip = useCallback(() => {
		visibleRef.current = false;
		setVisible(false);
	}, []);

	useTopbarPopoverExclusive('inbox', visible, handleCloseTooltip);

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
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			const openModal = document.querySelector('.mz-modal-root, [data-mz-portal-modal="true"]');
			if (openModal && !panelRef.current?.contains(openModal)) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			handleCloseTooltip();
		};
		const handlePointerOutside = (event: MouseEvent) => {
			const target = event.target as Node | null;
			if (!target) return;
			const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
			const button = buttonRef.current;
			const panel = panelRef.current;
			if ((button && (path.includes(button) || button.contains(target))) || (panel && (path.includes(panel) || panel.contains(target)))) {
				return;
			}
			const isInsidePortalModal =
				path.some(
					(node) =>
						node instanceof Element &&
						(node.matches('[data-mz-portal-modal="true"], .mz-modal-root') ||
							Boolean(node.closest('[data-mz-portal-modal="true"], .mz-modal-root')))
				) || Boolean((target instanceof Element ? target : target.parentElement)?.closest('[data-mz-portal-modal="true"], .mz-modal-root'));
			if (isInsidePortalModal) {
				return;
			}
			handleCloseTooltip();
		};

		window.addEventListener('keydown', handleKeyDown, true);
		document.addEventListener('mousedown', handlePointerOutside);
		document.addEventListener('click', handlePointerOutside);
		return () => {
			window.removeEventListener('keydown', handleKeyDown, true);
			document.removeEventListener('mousedown', handlePointerOutside);
			document.removeEventListener('click', handlePointerOutside);
		};
	}, [visible, handleCloseTooltip]);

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
