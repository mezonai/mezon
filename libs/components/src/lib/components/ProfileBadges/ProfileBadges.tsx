import Tooltip from 'rc-tooltip';
import type { CSSProperties } from 'react';
import { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProPalette, ProfileBadgeItem } from './proPalette';
import { hexToRgba } from './proPalette';
import { useProPalette } from './useProPalette';
import { useIsProUser } from './useUserDecor';

const TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover', 'focus'];
const HOVER_ONLY_TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover'];
const OVERLAY_INNER_STYLE: CSSProperties = { minHeight: 'auto', padding: 0, background: 'transparent' };

type ProBadgeTileProps = {
	label: string;
	palette: ProPalette;
	focusable?: boolean;
	cursorClassName?: string;
	compact?: boolean;
};

const ProBadgeTile = memo(({ label, palette, focusable = true, cursorClassName = 'cursor-default', compact = false }: ProBadgeTileProps) => {
	const [isHovered, setIsHovered] = useState(false);

	const handleMouseEnter = useCallback(() => {
		setIsHovered(true);
	}, []);

	const handleMouseLeave = useCallback(() => {
		setIsHovered(false);
	}, []);

	const tileStyle = useMemo<CSSProperties>(() => {
		const base: CSSProperties = {
			backgroundColor: palette.start,
			backgroundImage: `linear-gradient(135deg, ${palette.start}, ${palette.end})`,
			color: '#ffffff'
		};
		if (isHovered) {
			return {
				...base,
				boxShadow: `0 0 10px ${hexToRgba(palette.accent, 0.5)}`
			};
		}
		return base;
	}, [isHovered, palette.accent, palette.end, palette.start]);

	const overlay = useMemo(
		() => (
			<div className="px-2 py-1 text-xs font-medium rounded bg-tooltip-channelapp text-tooltip-app border border-theme-primary shadow-md whitespace-nowrap">
				{label}
			</div>
		),
		[label]
	);

	const tooltipTrigger = focusable ? TOOLTIP_TRIGGER : HOVER_ONLY_TOOLTIP_TRIGGER;
	const tabIndex = focusable ? 0 : undefined;
	const sizeClassName = compact
		? 'h-[14px] px-[4px] rounded-[4px] text-[9px] tracking-[0.4px]'
		: 'h-[18px] px-[6px] rounded-[5px] text-[10px] tracking-[0.5px]';
	const tileClassName = `inline-flex items-center justify-center font-bold leading-none select-none shrink-0 transition-all duration-150 ${sizeClassName} ${cursorClassName}`;

	return (
		<Tooltip placement="top" trigger={tooltipTrigger} overlay={overlay} overlayInnerStyle={OVERLAY_INNER_STYLE} destroyTooltipOnHide>
			<span
				className={tileClassName}
				style={tileStyle}
				onMouseEnter={handleMouseEnter}
				onMouseLeave={handleMouseLeave}
				aria-label={label}
				tabIndex={tabIndex}
			>
				PRO
			</span>
		</Tooltip>
	);
});

export type ProfileBadgesProps = {
	isPro?: boolean;
	badges?: ProfileBadgeItem[];
	palette: ProPalette;
	className?: string;
};

const ProfileBadgesBase = ({ isPro, badges, palette, className }: ProfileBadgesProps) => {
	const { t } = useTranslation('userProfile');
	const proLabel = t('badges.mezonPro');

	const visibleBadges = useMemo(() => (badges ?? (isPro ? [{ kind: 'pro' as const }] : [])).filter((item) => item.kind === 'pro'), [badges, isPro]);

	if (visibleBadges.length === 0) {
		return null;
	}

	return (
		<span className={`inline-flex items-center gap-1 shrink-0 ${className ?? ''}`}>
			{visibleBadges.map((item, idx) => (
				<ProBadgeTile key={`${item.kind}-${idx}`} label={proLabel} palette={palette} />
			))}
		</span>
	);
};

export const ProfileBadges = memo(ProfileBadgesBase);

export type ClanProBadgeProps = {
	className?: string;
};

const ClanProBadgeBase = ({ className }: ClanProBadgeProps) => {
	const { t } = useTranslation('userProfile');
	const palette = useProPalette();
	const label = t('badges.clanPro');

	return (
		<span className={`inline-flex items-center shrink-0 ${className ?? ''}`}>
			<ProBadgeTile label={label} palette={palette} focusable={false} cursorClassName="cursor-pointer" />
		</span>
	);
};

export const ClanProBadge = memo(ClanProBadgeBase);

export type ProNameBadgeProps = {
	userId?: string;
	anonymous?: boolean;
	isPro?: boolean;
	className?: string;
};

const ProNameBadgeInner = memo(({ className }: Pick<ProNameBadgeProps, 'className'>) => {
	const { t } = useTranslation('userProfile');
	const palette = useProPalette();
	const proLabel = t('badges.mezonPro');

	return (
		<span className={className ? `inline-flex items-center shrink-0 ${className}` : 'inline-flex items-center shrink-0'}>
			<ProBadgeTile label={proLabel} palette={palette} compact focusable={false} />
		</span>
	);
});

const ProNameBadgeFromStore = memo(({ userId, anonymous, className }: Omit<ProNameBadgeProps, 'isPro'>) => {
	const isPro = useIsProUser(userId, { anonymous });

	if (!isPro) {
		return null;
	}

	return <ProNameBadgeInner className={className} />;
});

const ProNameBadgeBase = ({ userId, anonymous, isPro, className }: ProNameBadgeProps) => {
	if (isPro !== undefined) {
		if (!isPro || anonymous) {
			return null;
		}
		return <ProNameBadgeInner className={className} />;
	}

	return <ProNameBadgeFromStore userId={userId} anonymous={anonymous} className={className} />;
};

export const ProNameBadge = memo(ProNameBadgeBase);
