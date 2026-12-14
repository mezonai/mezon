import type { IClan } from '@mezon/utils';

export type SidebarTooltipProps = {
	titleTooltip?: string;
	readonly children: React.ReactElement;
	clan?: IClan;
};

const SidebarTooltip = ({ titleTooltip, clan, children }: SidebarTooltipProps) => {
	return <div>{children}</div>;
};

export default SidebarTooltip;
