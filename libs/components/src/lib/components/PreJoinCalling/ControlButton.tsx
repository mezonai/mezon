import { Icons } from '@mezon/ui';
import type { ReactNode } from 'react';
import { memo } from 'react';

interface ControlButtonProps {
	onClick: () => void;
	isActive: boolean;
	label: string;
	icon: ReactNode;
	audioLevel?: number;
}

const ControlButton = memo(({ onClick, isActive, label, icon, audioLevel = 0 }: ControlButtonProps) => {
	return (
		<button onClick={onClick} className="flex flex-col items-center gap-2" aria-pressed={isActive} title={label}>
			<Icons.AudioLevelCircle audioLevel={audioLevel} isActive={isActive && audioLevel !== undefined}>
				<div
					className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
						isActive
							? 'btn-primary btn-primary-hover'
							: 'bg-button-secondary bg-secondary-button-hover border border-theme-primary text-theme-primary-active'
					}`}
				>
					{icon}
				</div>
			</Icons.AudioLevelCircle>

			<span className="text-sm text-theme-primary">{label}</span>
		</button>
	);
});

export { ControlButton };
