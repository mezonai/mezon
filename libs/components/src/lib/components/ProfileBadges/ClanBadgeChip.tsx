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
};

const BASE_CHIP_CLASSNAME =
	'inline-flex items-center gap-[3px] h-[18px] px-[6px] rounded-[4px] border text-[11px] font-bold leading-none select-none shrink-0 align-middle max-w-[160px]';

const NEUTRAL_COLOR_CLASSNAME = 'border-theme-primary bg-item-theme text-theme-primary-active';

const ClanBadgeChipBase = ({ badge, className }: ClanBadgeChipProps) => {
	if (!badge?.name) {
		return null;
	}

	const colorEntry = clanBadgeColor(badge.color);
	const iconStyle = clanBadgeIconStyle(badge.icon);
	const chipClassName = [BASE_CHIP_CLASSNAME, colorEntry ? '' : NEUTRAL_COLOR_CLASSNAME, className ?? ''].filter(Boolean).join(' ');
	const chipStyle: CSSProperties | undefined = colorEntry
		? {
				backgroundColor: colorEntry.background,
				color: colorEntry.text,
				borderColor: colorEntry.border
			}
		: undefined;

	return (
		<span className={chipClassName} style={chipStyle} title={badge.name} aria-label={badge.name}>
			{iconStyle ? <span aria-hidden="true" className="w-[12px] h-[12px] shrink-0 inline-block" style={iconStyle} /> : null}
			<span className="truncate min-w-0">{badge.name}</span>
		</span>
	);
};

export const ClanBadgeChip = memo(ClanBadgeChipBase);
