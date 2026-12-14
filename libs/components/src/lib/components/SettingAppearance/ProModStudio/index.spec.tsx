/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { QUY_DAO_PRESETS, SAMPLE_PRO_MODS, encodeShareCode } from '@mezon/themes';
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
		const bar = screen.getByTestId('mz-unsaved-changes-bar');
		expect(bar).toBeTruthy();
		expect(bar.getAttribute('data-alerting')).toBe('false');
		fireEvent.click(screen.getByTestId('mz-discard-draft-btn'));
		expect(onDiscardDraft).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByTestId('mz-floating-save-btn'));
		expect(onSaveApply).toHaveBeenCalledTimes(1);
	});

	it('shakes and highlights the unsaved changes bar when alerting', () => {
		render(<ProModStudio {...baseProps} isPro={true} isDirtyDraft={true} unsavedAlertTick={2} isUnsavedAlerting={true} />);

		const bar = screen.getByTestId('mz-unsaved-changes-bar');
		expect(bar.getAttribute('data-alerting')).toBe('true');
		expect(bar.className).toContain('mz-unsaved-shake');
		expect(bar.className).toContain('mz-unsaved-alert');
	});

	it('clears preset surfaceOverrides when adjusting surface hue or chroma sliders', () => {
		const presetSpec = JSON.parse(JSON.stringify(QUY_DAO_PRESETS[3].spec));
		expect(presetSpec.surfaceOverrides.chat).toBeDefined();

		const draft = JSON.parse(JSON.stringify(presetSpec));
		const onEditSpec = jest.fn((mutator: (d: typeof draft) => void) => mutator(draft));

		render(<ProModStudio {...baseProps} isPro={true} editingSpec={presetSpec} onEditSpec={onEditSpec} />);

		fireEvent.change(screen.getByLabelText(/themeStudio\.surfaceHue/), { target: { value: '180' } });
		expect(draft.seed.surfaceHue).toBe(180);
		expect(draft.surfaceOverrides.rail).toBeUndefined();
		expect(draft.surfaceOverrides.side).toBeUndefined();
		expect(draft.surfaceOverrides.chat).toBeUndefined();
		expect(draft.surfaceOverrides.raised).toBeUndefined();
	});

	it('disables ambient gradient in High Contrast mode and restores AA policy when leaving HC', () => {
		const hcSpec = JSON.parse(JSON.stringify(QUY_DAO_PRESETS.find((p) => p.key === 'contrast')!.spec));
		const draft = JSON.parse(JSON.stringify(hcSpec));
		const onEditSpec = jest.fn((mutator: (d: typeof draft) => void) => mutator(draft));

		render(<ProModStudio {...baseProps} isPro={true} editingSpec={hcSpec} onEditSpec={onEditSpec} />);

		expect((screen.getByLabelText('themeStudio.ambientGradient') as HTMLInputElement).disabled).toBe(true);
		fireEvent.change(screen.getByLabelText('themeStudio.baseMode'), { target: { value: 'dark' } });
		expect(draft.baseMode).toBe('dark');
		expect(draft.chrome.contrastPolicy).toBe('aa');
	});
});
