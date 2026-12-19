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
		<div
			className="mz-glass-elevated w-fit min-w-[700px] max-md:min-w-[90%] fixed bottom-[20px] left-[50%] translate-x-[-50%] py-[10px] pl-4 pr-[10px] rounded-[5px] dark:bg-bgProfileBody bg-white text-black dark:text-white border-0 text-sm font-medium z-50"
			style={{ boxShadow: '0 2px 10px 0 hsl(0 calc( 1 * 0%) 0% / 0.1)' }}
		>
			<div className="flex flex-row justify-between items-center">
				<h3>{t('modalSaveChanges.title')}</h3>
				<div className="flex flex-row justify-end gap-[20px]">
					<button onClick={onReset} className="mz-hover rounded px-4 py-1.5 hover:underline" data-e2e={generateE2eId('button.base')}>
						{t('modalSaveChanges.reset')}
					</button>
					<ButtonLoading
						label={t('modalSaveChanges.saveChanges')}
						onClick={handleSaveChanges}
						disabled={disableSave}
						className={`ml-auto rounded-lg px-4 py-1.5 text-nowrap ${
							disableSave
								? 'opacity-50 cursor-not-allowed bg-indigo-600 dark:bg-indigo-600 text-white'
								: 'bg-indigo-600 dark:bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-700 text-white'
						}`}
					/>
				</div>
			</div>
		</div>
	);
};

export default ModalSaveChanges;
