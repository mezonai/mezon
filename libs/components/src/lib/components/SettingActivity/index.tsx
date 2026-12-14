import { acitvitiesActions, selectIsActivityTrackingEnabled, useAppDispatch, useAppSelector } from '@mezon/store';
import { generateE2eId } from '@mezon/utils';
import { useTranslation } from 'react-i18next';

type SettingActivityProps = {
	menuIsOpen: boolean;
};

const SettingActivity = (_props: SettingActivityProps) => {
	const { t } = useTranslation(['setting', 'common']);
	const dispatch = useAppDispatch();

	const isActivity = useAppSelector(selectIsActivityTrackingEnabled);

	const handleToggleActivity = (checked: boolean) => {
		dispatch(acitvitiesActions.setActivityTrackingEnabled(checked));
		if (!checked) {
			dispatch(
				acitvitiesActions.createActivity({
					activity_name: '',
					activity_type: 0,
					status: 0
				})
			);
		}
	};

	return (
		<div className="w-full min-w-0 flex flex-col text-theme-primary text-sm">
			<h1 className="text-xl font-semibold tracking-tight mb-6 text-theme-primary-active">{t('setting:appSettings.activity')}</h1>

			<div className="rounded-xl bg-theme-setting-nav border border-theme-primary p-4">
				<div className="flex items-center justify-between gap-4">
					<div className="flex flex-col min-w-0">
						<h2 className="text-base font-medium text-theme-primary-active mb-1">{t('setting:activity.title')}</h2>
						<p className="text-sm text-theme-muted">{t('setting:activity.description')}</p>
					</div>
					<div className="ml-4 flex-shrink-0">
						<label className="relative inline-flex items-center cursor-pointer" data-e2e={generateE2eId(`user_setting.activity.switch`)}>
							<input
								type="checkbox"
								checked={isActivity}
								onChange={(e) => handleToggleActivity(e.target.checked)}
								className="sr-only peer"
							/>
							<div className="w-11 h-6 bg-[var(--mz-hover-strong,var(--bg-item-hover))] border border-[var(--mz-line,var(--border-primary))] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-[var(--mz-t1,#ffffff)] peer-checked:after:bg-[var(--mz-on-accent,#ffffff)] after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--mz-accent,var(--button-theme-primary))] peer-checked:border-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--mz-orbit,#f355ff)] peer-focus-visible:outline-offset-2" />
						</label>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SettingActivity;
