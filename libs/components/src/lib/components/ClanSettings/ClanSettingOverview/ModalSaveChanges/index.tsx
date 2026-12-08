import { ButtonLoading } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useTranslation } from 'react-i18next';

type ModalSaveChangesProps = {
	onSave: () => void;
	onReset: () => void;
	isLoading?: boolean;
	disableSave?: boolean;
};

const ModalSaveChanges = ({ onSave, onReset, isLoading: _isLoading, disableSave }: ModalSaveChangesProps) => {
	const { t } = useTranslation('clanSettings');
	const handleSaveChanges = async () => {
		await onSave();
	};
	return (
		<div className="w-fit min-w-[min(700px,calc(100vw-32px))] max-w-[calc(100vw-32px)] fixed bottom-[20px] left-[50%] translate-x-[-50%] py-[10px] pl-4 pr-[10px] rounded-lg bg-[var(--theme-setting-primary,#ffffff)] dark:bg-[var(--theme-setting-primary,#1e1f22)] text-[var(--text-secondary,#111827)] dark:text-[var(--text-secondary,#f3f4f6)] border border-[var(--border-primary,#e2e8f0)] dark:border-[var(--border-primary,#334155)] [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] text-sm font-medium z-50">
			<div className="flex flex-row justify-between items-center gap-4">
				<h3 className="truncate">{t('modalSaveChanges.title')}</h3>
				<div className="flex shrink-0 flex-row justify-end gap-[20px]">
					<button
						type="button"
						onClick={onReset}
						className="rounded px-4 py-1.5 text-[var(--text-theme-primary,#374151)] dark:text-[var(--text-theme-primary,#d1d5db)] hover:underline cursor-pointer"
						data-e2e={generateE2eId('button.base')}
					>
						{t('modalSaveChanges.reset')}
					</button>
					<ButtonLoading
						label={t('modalSaveChanges.saveChanges')}
						onClick={handleSaveChanges}
						disabled={disableSave}
						className={`ml-auto rounded-lg px-4 py-1.5 text-nowrap ${
							disableSave
								? 'bg-[var(--bg-tertiary,#e5e7eb)] dark:bg-[var(--bg-tertiary,#2b2d31)] text-[var(--text-muted,#9ca3af)] border border-[var(--border-primary,#d1d5db)] dark:border-[var(--border-primary,#3f4147)] cursor-not-allowed disabled:opacity-100'
								: 'bg-[var(--button-theme-primary,#5865f2)] hover:bg-[var(--bg-button-primary-hover,#4752c4)] text-[var(--mz-on-accent,#ffffff)] cursor-pointer'
						}`}
					/>
				</div>
			</div>
		</div>
	);
};

export default ModalSaveChanges;
