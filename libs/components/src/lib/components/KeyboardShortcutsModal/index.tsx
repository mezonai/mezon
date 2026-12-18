import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { IS_MAC_OS } from '@mezon/utils';
import { Fragment, memo } from 'react';
import { useTranslation } from 'react-i18next';
import ModalLayout from '../Modal';

const MOD = IS_MAC_OS ? 'Cmd' : 'Ctrl';

const SHORTCUT_GROUPS: { id: string; items: { id: string; keys: string[][] }[] }[] = [
	{
		id: 'general',
		items: [
			{ id: 'openShortcuts', keys: [['F1'], [MOD, '/']] },
			{ id: 'closeDialog', keys: [['Esc']] },
			{ id: 'focusComposer', keys: [['Esc']] }
		]
	},
	{
		id: 'navigation',
		items: [
			{ id: 'quickSwitcher', keys: [[MOD, 'K']] },
			{ id: 'searchMessages', keys: [[MOD, 'F']] },
			{ id: 'moveSelection', keys: [['↑'], ['↓']] },
			{ id: 'openSelection', keys: [['Enter']] }
		]
	},
	{
		id: 'messaging',
		items: [
			{ id: 'send', keys: [['Enter']] },
			{ id: 'newLine', keys: [['Shift', 'Enter']] },
			{ id: 'editLast', keys: [['↑']] },
			{ id: 'cancelEdit', keys: [['Esc']] },
			{ id: 'cancelReply', keys: [['Esc']] },
			{ id: 'clearAttachments', keys: [['Esc']] },
			{ id: 'pickSuggestion', keys: [['Tab'], ['Enter']] },
			{ id: 'closeSuggestion', keys: [['Esc']] },
			{ id: 'bold', keys: [[MOD, 'B']] },
			{ id: 'undo', keys: [[MOD, 'Z']] },
			{
				id: 'redo',
				keys: [
					[MOD, 'Shift', 'Z'],
					[MOD, 'Y']
				]
			},
			{ id: 'pastePlain', keys: [[MOD, 'Shift', 'V']] },
			{ id: 'buzz', keys: [[MOD, 'G']] },
			{ id: 'anonymous', keys: [[MOD, 'Shift', 'Enter']] }
		]
	},
	{
		id: 'voice',
		items: [
			{ id: 'toggleMute', keys: [[MOD, 'D']] },
			{ id: 'pushToTalk', keys: [['Space']] },
			{ id: 'drawUndo', keys: [[MOD, 'Z']] },
			{ id: 'drawRedo', keys: [[MOD, 'Shift', 'Z']] },
			{ id: 'drawPointer', keys: [['Esc']] }
		]
	},
	{
		id: 'media',
		items: [
			{ id: 'previous', keys: [['←'], ['↑']] },
			{ id: 'next', keys: [['→'], ['↓']] },
			{ id: 'playPause', keys: [['Space']] },
			{ id: 'pdfPage', keys: [['←'], ['→']] },
			{ id: 'zoomIn', keys: [[MOD, '+']] },
			{ id: 'zoomOut', keys: [[MOD, '-']] },
			{ id: 'zoomReset', keys: [[MOD, '0']] }
		]
	}
];

const KeyCap = ({ label }: { label: string }) => (
	<kbd className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-md border border-theme-primary bg-theme-input text-theme-primary-active text-xs font-semibold font-sans shadow-[0_2px_0_rgba(0,0,0,0.15)]">
		{label}
	</kbd>
);

const KeyboardShortcutsModal = ({ onClose }: { onClose: () => void }) => {
	const { t } = useTranslation('common');

	return (
		<ModalLayout onClose={onClose}>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="keyboard-shortcuts-title"
				className="mz-glass-elevated relative z-10 w-full max-w-[560px] max-h-[85vh] flex flex-col rounded-xl border border-theme-primary shadow-shadowBorder bg-theme-setting-primary text-theme-primary"
			>
				<div className="relative flex items-center justify-center px-12 py-4 border-b border-theme-primary">
					<h2 id="keyboard-shortcuts-title" className="text-xl font-bold text-theme-primary-active">
						{t('shortcuts.title')}
					</h2>
					<button
						type="button"
						onClick={onClose}
						aria-label={t('close')}
						className="group/mzi absolute right-4 w-9 h-9 flex items-center justify-center rounded-full bg-theme-input bg-secondary-button-hover"
					>
						<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					</button>
				</div>
				<div className="flex-1 overflow-y-auto thread-scroll px-4 pb-4">
					<p className="flex items-center gap-2 px-2 pt-3 text-sm">
						<MezonIcon icon={MzIcons20.mzKeyboard} className="text-[var(--mz-icon)] shrink-0" />
						{t('shortcuts.hint', { f1: 'F1', combo: `${MOD} + /` })}
					</p>
					{SHORTCUT_GROUPS.map((group) => (
						<section key={group.id} className="mt-4">
							<h3 className="px-2 pb-1 text-base font-semibold text-theme-primary-active">{t(`shortcuts.groups.${group.id}`)}</h3>
							<ul>
								{group.items.map((item) => (
									<li key={item.id} className="flex items-center justify-between gap-4 px-2 py-2 rounded-md bg-item-hover">
										<span className="text-sm">{t(`shortcuts.items.${item.id}`)}</span>
										<span className="flex items-center gap-1.5 shrink-0">
											{item.keys.map((combo, index) => (
												<Fragment key={combo.join('+')}>
													{index > 0 && <span className="text-xs px-0.5">{t('shortcuts.or')}</span>}
													{combo.map((key) => (
														<KeyCap key={key} label={key} />
													))}
												</Fragment>
											))}
										</span>
									</li>
								))}
							</ul>
						</section>
					))}
				</div>
			</div>
		</ModalLayout>
	);
};

export default memo(KeyboardShortcutsModal);
