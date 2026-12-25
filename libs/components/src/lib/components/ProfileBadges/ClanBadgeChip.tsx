import { clanBadgeColor, clanBadgeIconStyle } from '@mezon/utils';
import type { CSSProperties } from 'react';
import { memo } from 'react';

export type ClanBadgeChipBadge = {
	name: string;
	icon?: number;
	color?: number;
};

export type ClanBadgeChipProps = {
	badge?: ClanBadgeChipBadge | null;
	className?: string;
	onDark?: boolean;
};

const BASE_CHIP_CLASSNAME =
	'inline-flex items-center gap-[3px] h-[16px] px-[5px] rounded-[4px] text-[10px] font-bold tracking-[0.2px] leading-none select-none align-middle max-w-[160px]';

const GREY_CHIP_CLASSNAME =
	'text-theme-primary-active bg-[color-mix(in_srgb,currentColor_14%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_50%,transparent)] dark:shadow-none';
const BLACK_CHIP_CLASSNAME = 'text-white bg-[#1B1B20] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]';
const ICON_COLOR_CLASSNAME = 'text-[color:var(--clan-badge-icon)] dark:text-[color:var(--clan-badge-icon-dark)]';

const ClanBadgeChipBase = ({ badge, className, onDark }: ClanBadgeChipProps) => {
	if (!badge?.name) {
		return null;
	}

	const colorEntry = clanBadgeColor(badge.color);
	const iconStyle = clanBadgeIconStyle(badge.icon);
	const shrinkClassName = badge.name.length <= (iconStyle ? 4 : 6) ? 'shrink-0' : 'min-w-[48px] shrink-[1000000]';
	const chipClassName = [
		BASE_CHIP_CLASSNAME,
		shrinkClassName,
		colorEntry?.blackChip || onDark ? BLACK_CHIP_CLASSNAME : GREY_CHIP_CLASSNAME,
		className ?? ''
	]
		.filter(Boolean)
		.join(' ');
	const iconColorStyle = colorEntry
		? ({
				'--clan-badge-icon': onDark ? colorEntry.iconOnDark : colorEntry.iconOnLight,
				'--clan-badge-icon-dark': colorEntry.iconOnDark
			} as CSSProperties)
		: undefined;

	return (
		<span className={chipClassName} title={badge.name} aria-label={badge.name}>
			{iconStyle ? (
				<span
					aria-hidden="true"
					className={`w-[11px] h-[11px] shrink-0 inline-block ${colorEntry ? ICON_COLOR_CLASSNAME : ''}`}
					style={{ ...iconStyle, ...iconColorStyle }}
				/>
			) : null}
			<span className="truncate min-w-0 leading-[14px]">{badge.name}</span>
		</span>
	);
};

export const ClanBadgeChip = memo(ClanBadgeChipBase);
