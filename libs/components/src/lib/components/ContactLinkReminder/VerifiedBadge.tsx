import Tooltip from 'rc-tooltip';
import type { CSSProperties } from 'react';
import { memo, useMemo } from 'react';
import VerifiedSeal from './VerifiedSeal';

const TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover', 'focus'];
const HOVER_ONLY_TOOLTIP_TRIGGER: ('hover' | 'focus')[] = ['hover'];
const OVERLAY_INNER_STYLE: CSSProperties = { minHeight: 'auto', padding: 0, background: 'transparent' };

type VerifiedBadgeProps = {
	label: string;
	className?: string;
	focusable?: boolean;
};

const VerifiedBadge = ({ label, className = '', focusable = true }: VerifiedBadgeProps) => {
	const overlay = useMemo(
		() => <div className="px-2 py-1 text-xs font-medium rounded bg-[#1e1f22] text-white shadow-md whitespace-nowrap">{label}</div>,
		[label]
	);

	const tooltipTrigger = focusable ? TOOLTIP_TRIGGER : HOVER_ONLY_TOOLTIP_TRIGGER;
	const tabIndex = focusable ? 0 : undefined;

	return (
		<Tooltip placement="top" trigger={tooltipTrigger} overlay={overlay} overlayInnerStyle={OVERLAY_INNER_STYLE} destroyTooltipOnHide>
			<span className={`inline-flex shrink-0 cursor-default ${className}`} role="img" aria-label={label} tabIndex={tabIndex}>
				<VerifiedSeal className="w-full h-full" />
			</span>
		</Tooltip>
	);
};

export default memo(VerifiedBadge);
