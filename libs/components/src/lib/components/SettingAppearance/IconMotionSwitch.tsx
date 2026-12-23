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
		<div className="mz-icon-motion-card relative rounded-xl bg-theme-setting-nav p-4 mt-6">
			<div className="flex items-center justify-between gap-4 min-w-0">
				<div className="flex flex-col min-w-0">
					<h2 className="text-base font-medium text-theme-primary-active mb-1">{t('iconAnimations')}</h2>
					<p className="text-sm text-theme-primary break-words">{t('iconAnimationsDesc')}</p>
				</div>
				<div className="shrink-0">
					<label
						className="relative inline-flex items-center cursor-pointer"
						data-e2e={generateE2eId('user_setting.appearance.icon_motion.switch')}
					>
						<input type="checkbox" checked={motion} onChange={(e) => handleToggle(e.target.checked)} className="sr-only peer" />
						<div className="relative w-11 h-6 bg-[var(--bg-item-hover)] ring-1 ring-inset ring-[var(--border-primary)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--button-theme-primary,#5265ec)] peer-focus-visible:outline-offset-2 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:shadow-sm after:transition-transform after:duration-200 peer-checked:bg-[var(--button-theme-primary,#5265ec)] peer-checked:ring-transparent transition-colors"></div>
					</label>
				</div>
			</div>
		</div>
	);
};

export default IconMotionSwitch;
