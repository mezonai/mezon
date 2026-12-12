import Tooltip from 'rc-tooltip';
import type { CSSProperties } from 'react';
import { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProPalette, ProfileBadgeItem } from './proPalette';
import { useProPalette } from './useProPalette';
import { useShowsProBadge } from './useUserDecor';

const TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover', 'focus'];
const HOVER_ONLY_TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover'];
const OVERLAY_INNER_STYLE: CSSProperties = { minHeight: 'auto', padding: 0, background: 'transparent' };

export type ProMarkSvgProps = {
	compact?: boolean;
	inverted?: boolean;
	accentColor?: string;
	className?: string;
};

export const ProMarkSvg = memo(({ compact = false, inverted = false, accentColor, className }: ProMarkSvgProps) => {
	const width = compact ? 36 : 41;
	const height = compact ? 16 : 18;
	const pillFill = inverted ? 'rgba(255, 255, 255, 0.22)' : accentColor || 'var(--mz-accent, #6d28d9)';
	const pillStroke = inverted ? 'rgba(255, 255, 255, 0.45)' : 'none';
	const inkFill = inverted ? '#ffffff' : 'var(--mz-on-accent, #ffffff)';

	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width={width}
			height={height}
			viewBox="0 0 41 18"
			fill="none"
			aria-hidden="true"
			data-pro-mark="mezon-orbital"
			className={className ? `block shrink-0 ${className}` : 'block shrink-0'}
		>
			<rect x="0.5" y="0.5" width="40" height="17" rx="5.5" fill={pillFill} stroke={pillStroke} strokeWidth={inverted ? 1 : 0} />
			<path
				fillRule="evenodd"
				clipRule="evenodd"
				fill={inkFill}
				d="M6.75 4.7 H11.2 A2.7 2.7 0 0 1 11.2 10.1 H8.6 V13.5 H6.75 Z M8.6 6.25 V8.55 H11.1 A1.15 1.15 0 0 0 11.1 6.25 Z"
			/>
			<path
				fillRule="evenodd"
				clipRule="evenodd"
				fill={inkFill}
				d="M15.9 4.7 H20.35 A2.7 2.7 0 0 1 22.01 9.53 L24.1 13.5 H21.95 L20.1 10.1 H17.75 V13.5 H15.9 Z M17.75 6.25 V8.55 H20.25 A1.15 1.15 0 0 0 20.25 6.25 Z"
			/>
			<path
				fillRule="evenodd"
				clipRule="evenodd"
				fill={inkFill}
				d="M29.95 5.05 A4.15 4.15 0 1 0 29.95 13.35 A4.15 4.15 0 1 0 29.95 5.05 Z M29.95 6.75 A2.45 2.45 0 1 1 29.95 11.65 A2.45 2.45 0 1 1 29.95 6.75 Z"
			/>
			<path fill={inkFill} fillOpacity="0.92" d="M25.85 10.84 A4.01 4.01 0 0 1 30.99 4.91 A4.26 4.26 0 0 0 25.85 10.84 Z" />
		</svg>
	);
});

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

	const accentColor = `var(--mz-accent, ${palette.start})`;

	const tileStyle = useMemo<CSSProperties>(() => {
		const base: CSSProperties = {
			color: accentColor
		};
		if (isHovered) {
			return {
				...base,
				filter: `drop-shadow(0 0 6px color-mix(in srgb, ${accentColor} 55%, transparent))`
			};
		}
		return base;
	}, [isHovered, accentColor]);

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
	const tileClassName = `relative inline-flex items-center justify-center leading-none select-none shrink-0 transition-all duration-150 ${cursorClassName}`;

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
				<ProMarkSvg compact={compact} accentColor={accentColor} />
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
	compact?: boolean;
	className?: string;
};

const ProNameBadgeInner = memo(({ compact = true, className }: Pick<ProNameBadgeProps, 'compact' | 'className'>) => {
	const { t } = useTranslation('userProfile');
	const palette = useProPalette();
	const proLabel = t('badges.mezonPro');

	return (
		<span className={className ? `inline-flex items-center shrink-0 ${className}` : 'inline-flex items-center shrink-0'}>
			<ProBadgeTile label={proLabel} palette={palette} compact={compact} focusable={false} />
		</span>
	);
});

const ProNameBadgeFromStore = memo(({ userId, anonymous, compact, className }: Omit<ProNameBadgeProps, 'isPro'>) => {
	const showsProBadge = useShowsProBadge(userId, { anonymous });

	if (!showsProBadge) {
		return null;
	}

	return <ProNameBadgeInner compact={compact} className={className} />;
});

const ProNameBadgeBase = ({ userId, anonymous, isPro, compact = true, className }: ProNameBadgeProps) => {
	if (isPro !== undefined) {
		if (!isPro || anonymous) {
			return null;
		}
		return <ProNameBadgeInner compact={compact} className={className} />;
	}

	return <ProNameBadgeFromStore userId={userId} anonymous={anonymous} compact={compact} className={className} />;
};

export const ProNameBadge = memo(ProNameBadgeBase);
