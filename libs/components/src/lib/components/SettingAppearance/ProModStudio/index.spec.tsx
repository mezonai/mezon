/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { SAMPLE_PRO_MODS, encodeShareCode } from '@mezon/themes';
import { fireEvent, render, screen } from '@testing-library/react';
import ProModStudio from './index';

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock('@mezon/themes', () => jest.requireActual('../../../../../../themes/src/index'), { virtual: true });
jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, opts?: Record<string, unknown>) => (typeof opts?.['defaultValue'] === 'string' ? opts['defaultValue'] : key)
	})
}));

describe('ProModStudio', () => {
	const baseProps = {
		activeThemeId: 'purple_haze',
		savedThemes: [SAMPLE_PRO_MODS[0]],
		editingSpec: SAMPLE_PRO_MODS[0],
		isDirtyDraft: false,
		onEditSpec: jest.fn(),
		onCreateNewDraft: jest.fn(),
		onDuplicateDraft: jest.fn(),
		onDiscardDraft: jest.fn(),
		onSelectSavedSlot: jest.fn(),
		onSaveApply: jest.fn(),
		onDeleteSaved: jest.fn(),
		onImportSpec: jest.fn(),
		onRequestProUpgrade: jest.fn(),
		onNotify: jest.fn()
	};

	it('gates saving and deleting for Free users and triggers Pro upsell modal', () => {
		const onSaveApply = jest.fn();
		const onRequestProUpgrade = jest.fn();
		render(<ProModStudio {...baseProps} isPro={false} onSaveApply={onSaveApply} onRequestProUpgrade={onRequestProUpgrade} />);

		expect(screen.getByTestId('mz-delete-mod-btn')).toHaveProperty('disabled', true);
		fireEvent.click(screen.getByTestId('mz-save-apply-btn'));
		expect(onRequestProUpgrade).toHaveBeenCalledTimes(1);
		expect(onSaveApply).not.toHaveBeenCalled();
	});

	it('allows Pro users to save and inspect all 16 WCAG checks', () => {
		const onSaveApply = jest.fn();
		render(<ProModStudio {...baseProps} isPro={true} onSaveApply={onSaveApply} />);

		expect(screen.getByTestId('mz-delete-mod-btn')).toHaveProperty('disabled', false);
		fireEvent.click(screen.getByTestId('mz-save-apply-btn'));
		expect(onSaveApply).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByTestId('mz-edtab-contrast'));
		const panel = screen.getByTestId('wcag-contrast-panel');
		expect(panel.querySelectorAll('span.font-mono')).toHaveLength(16);
	});

	it('blocks raw CSS injection and accepts valid MZTH1 codes in Import/Export modal', () => {
		const onImportSpec = jest.fn();
		render(<ProModStudio {...baseProps} isPro={true} onImportSpec={onImportSpec} />);

		fireEvent.click(screen.getByTestId('mz-open-io-btn'));
		const textarea = screen.getByLabelText('themeStudio.jsonConfigLabel') as HTMLTextAreaElement;

		fireEvent.change(textarea, { target: { value: 'body { background: url("https://evil.example/a.png"); }' } });
		fireEvent.click(screen.getByTestId('mz-apply-import-btn'));
		expect(screen.getByTestId('mz-import-error')).toBeTruthy();
		expect(onImportSpec).not.toHaveBeenCalled();

		const validCode = encodeShareCode(SAMPLE_PRO_MODS[1]);
		fireEvent.change(textarea, { target: { value: validCode } });
		fireEvent.click(screen.getByTestId('mz-apply-import-btn'));
		expect(onImportSpec).toHaveBeenCalledTimes(1);
		expect(onImportSpec.mock.calls[0][0]).toMatchObject({ name: 'Kyoto Paper' });
	});

	it('shows floating unsaved changes bar without inline unsaved pill when dirty', () => {
		const onDiscardDraft = jest.fn();
		const onSaveApply = jest.fn();
		render(<ProModStudio {...baseProps} isPro={true} isDirtyDraft={true} onDiscardDraft={onDiscardDraft} onSaveApply={onSaveApply} />);

		expect(screen.queryByTestId('mz-unsaved-draft-pill')).toBeNull();
		expect(screen.getByTestId('mz-unsaved-changes-bar')).toBeTruthy();
		fireEvent.click(screen.getByTestId('mz-discard-draft-btn'));
		expect(onDiscardDraft).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByTestId('mz-floating-save-btn'));
		expect(onSaveApply).toHaveBeenCalledTimes(1);
	});
});
