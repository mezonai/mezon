import { MezonIcon, MzIcons20 } from '@mezon/ui';

export const PopoutControl = ({ active, label, onToggle }: { active: boolean; label?: string; onToggle: () => void }) => (
	<button
		type="button"
		title={label ?? (active ? 'Close popout' : 'Popout selected video')}
		aria-label={label ?? (active ? 'Close popout' : 'Popout selected video')}
		className={`cursor-pointer p-2 ${active ? 'text-[#5865f2]' : 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]'}`}
		onClick={onToggle}
	>
		<MezonIcon icon={MzIcons20.mzExternalLink} />
	</button>
);
