import { getIconMotion, setIconMotion } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const IconMotionSwitch = () => {
	const { t } = useTranslation('common');
	const [motion, setMotion] = useState(() => getIconMotion());

	const handleToggle = (checked: boolean) => {
		setMotion(checked);
		setIconMotion(checked);
	};

	return (
		<div
			className="rounded-xl border p-4"
			style={{
				background: 'var(--mz-raised, var(--bg-modal-theme))',
				borderColor: 'var(--mz-line, var(--border-primary))'
			}}
		>
			<div className="flex items-center justify-between">
				<div className="flex flex-col">
					<h2 className="text-base font-medium text-theme-primary-active mb-1">{t('iconAnimations')}</h2>
					<p className="text-sm text-theme-primary">{t('iconAnimationsDesc')}</p>
				</div>
				<div className="ml-4 flex-shrink-0">
					<label
						className="relative inline-flex items-center cursor-pointer"
						data-e2e={generateE2eId('user_setting.appearance.icon_motion.switch')}
					>
						<input type="checkbox" checked={motion} onChange={(e) => handleToggle(e.target.checked)} className="sr-only peer" />
						<div className="w-11 h-6 bg-[var(--mz-hover-strong,var(--bg-item-hover))] border border-[var(--mz-line,var(--border-primary))] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-[var(--mz-t1,#ffffff)] peer-checked:after:bg-[var(--mz-on-accent,#ffffff)] after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--mz-accent,var(--button-theme-primary))] peer-checked:border-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--mz-orbit,#f355ff)] peer-focus-visible:outline-offset-2"></div>
					</label>
				</div>
			</div>
		</div>
	);
};

export default IconMotionSwitch;
