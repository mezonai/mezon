import { NAME_BADGE_PRO, parseClanBadgeRef, selectClanBadgesByClan, selectNameBadge, useAppSelector } from '@mezon/store';
import Tooltip from 'rc-tooltip';
import type { CSSProperties } from 'react';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ClanBadgeChip } from './ClanBadgeChip';
import { useClanBadgesInView } from './useClanBadgesInView';
import { resolveEffectiveUserId } from './useUserDecor';

const TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover', 'focus'];
const HOVER_ONLY_TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover'];
const OVERLAY_INNER_STYLE: CSSProperties = { minHeight: 'auto', padding: 0, background: 'transparent' };
const EMPTY_CLAN_IDS: readonly string[] = [];

type ProBadgeTileProps = {
	label: string;
	focusable?: boolean;
	cursorClassName?: string;
	compact?: boolean;
};

const ProBadgeTile = memo(({ label, focusable = true, cursorClassName = 'cursor-default', compact = false }: ProBadgeTileProps) => {
	const overlay = useMemo(
		() => <div className="px-2 py-1 text-xs font-medium rounded bg-[#1e1f22] text-white shadow-md whitespace-nowrap">{label}</div>,
		[label]
	);

	const tooltipTrigger = focusable ? TOOLTIP_TRIGGER : HOVER_ONLY_TOOLTIP_TRIGGER;
	const tabIndex = focusable ? 0 : undefined;
	const sizeClassName = compact
		? 'h-[14px] px-[4px] rounded-[4px] text-[9px] tracking-[0.4px]'
		: 'h-[18px] px-[6px] rounded-[5px] text-[10px] tracking-[0.5px]';
	const tileClassName = `inline-flex items-center justify-center font-bold leading-none select-none shrink-0 transition-all duration-150 bg-[#7c3aed] text-white hover:shadow-[0_0_10px_rgba(124,58,237,0.5)] ${sizeClassName} ${cursorClassName}`;

	return (
		<Tooltip placement="top" trigger={tooltipTrigger} overlay={overlay} overlayInnerStyle={OVERLAY_INNER_STYLE} destroyTooltipOnHide>
			<span className={tileClassName} aria-label={label} tabIndex={tabIndex}>
				PRO
			</span>
		</Tooltip>
	);
});

export type ClanProBadgeProps = {
	className?: string;
};

const ClanProBadgeBase = ({ className }: ClanProBadgeProps) => {
	const { t } = useTranslation('userProfile');
	const label = t('badges.clanPro');

	return (
		<span className={`inline-flex items-center shrink-0 ${className ?? ''}`}>
			<ProBadgeTile label={label} focusable={false} cursorClassName="cursor-pointer" />
		</span>
	);
};

export const ClanProBadge = memo(ClanProBadgeBase);

export type ProNameBadgeProps = {
	userId?: string;
	anonymous?: boolean;
	badge?: string;
	large?: boolean;
	className?: string;
	onDark?: boolean;
};

type BadgeProps = Pick<ProNameBadgeProps, 'large' | 'className' | 'onDark'>;

const ProBadge = memo(({ large, className }: Pick<ProNameBadgeProps, 'large' | 'className'>) => {
	const { t } = useTranslation('userProfile');
	const proLabel = t('badges.mezonPro');

	return (
		<span className={className ? `inline-flex items-center shrink-0 ${className}` : 'inline-flex items-center shrink-0'}>
			<ProBadgeTile label={proLabel} compact={!large} focusable={Boolean(large)} />
		</span>
	);
});

const WornClanBadge = memo(({ badge, className, onDark }: { badge: string; className?: string; onDark?: boolean }) => {
	const parsed = useMemo(() => parseClanBadgeRef(badge), [badge]);
	const clanId = parsed?.clanId;
	const badgeId = parsed?.badgeId;
	const clanIds = useMemo(() => (clanId ? [clanId] : EMPTY_CLAN_IDS), [clanId]);
	const clanBadge = useAppSelector((state) =>
		clanId && badgeId ? selectClanBadgesByClan(state)[clanId]?.find((item) => item.id === badgeId) : undefined
	);
	useClanBadgesInView(clanIds);

	return <ClanBadgeChip badge={clanBadge} className={className} onDark={onDark} />;
});

const NameBadge = ({ badge, large, className, onDark }: BadgeProps & { badge: string }) => {
	if (badge === NAME_BADGE_PRO) {
		return <ProBadge large={large} className={className} />;
	}
	return badge ? <WornClanBadge badge={badge} className={className} onDark={onDark} /> : null;
};

const UserNameBadge = ({ userId, anonymous, ...props }: Omit<ProNameBadgeProps, 'badge'>) => {
	const effectiveUserId = resolveEffectiveUserId(userId, { anonymous });
	const badge = useAppSelector((state) => selectNameBadge(state, effectiveUserId));

	return <NameBadge badge={badge} {...props} />;
};

const ProNameBadgeBase = ({ badge, userId, anonymous, ...props }: ProNameBadgeProps) =>
	badge === undefined ? <UserNameBadge userId={userId} anonymous={anonymous} {...props} /> : <NameBadge badge={badge} {...props} />;

export const ProNameBadge = memo(ProNameBadgeBase);
