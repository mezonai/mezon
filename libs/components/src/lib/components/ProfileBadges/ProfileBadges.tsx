import Tooltip from 'rc-tooltip';
import type { CSSProperties } from 'react';
import { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProPalette, ProfileBadgeItem } from './proPalette';
import { useProPalette } from './useProPalette';
import { useIsProUser } from './useUserDecor';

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
				d="M5.8 4.7 H10.25 A2.7 2.7 0 0 1 10.25 10.1 H7.65 V13.5 H5.8 Z M7.65 6.25 V8.55 H10.15 A1.15 1.15 0 0 0 10.15 6.25 Z"
			/>
			<path
				fillRule="evenodd"
				clipRule="evenodd"
				fill={inkFill}
				d="M14.95 4.7 H19.4 A2.7 2.7 0 0 1 21.06 9.53 L23.15 13.5 H21.0 L19.15 10.1 H16.8 V13.5 H14.95 Z M16.8 6.25 V8.55 H19.3 A1.15 1.15 0 0 0 19.3 6.25 Z"
			/>
			<path
				fillRule="evenodd"
				clipRule="evenodd"
				fill={inkFill}
				d="M30.7 5.3 A4.05 4.05 0 1 0 30.7 13.4 A4.05 4.05 0 1 0 30.7 5.3 Z M30.7 7.05 A2.3 2.3 0 1 1 30.7 11.65 A2.3 2.3 0 1 1 30.7 7.05 Z"
			/>
			<path fill={inkFill} fillOpacity="0.82" d="M27.52 12.84 A4.92 4.92 0 1 1 34.19 6.17 A4.72 4.72 0 1 0 27.52 12.84 Z" />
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
	const isPro = useIsProUser(userId, { anonymous });

	if (!isPro) {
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
