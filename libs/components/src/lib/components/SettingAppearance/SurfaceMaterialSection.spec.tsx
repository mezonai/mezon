import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { GlassIntensityPreset, SurfaceMaterialSettings } from '@mezon/themes';
import type { ReactElement } from 'react';
import SurfaceMaterialSection from './SurfaceMaterialSection';

type AnyNode = { props: Record<string, any> };
const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => {
		root: {
			findByProps: (props: Record<string, unknown>) => AnyNode;
			findAllByProps: (props: Record<string, unknown>) => AnyNode[];
		};
		unmount: () => void;
	};
}>('react-test-renderer');

let mockSettings: SurfaceMaterialSettings = { mode: 'standard', intensity: 'balanced', lensRefraction: true, transparency: 50 };
let mockHighContrast = false;
const materialListeners = new Set<() => void>();

const mockSetSurfaceMaterial = jest.fn((partial: Partial<SurfaceMaterialSettings>) => {
	mockSettings = { ...mockSettings, ...partial };
	materialListeners.forEach((fn) => fn());
	return mockSettings;
});

jest.mock(
	'@mezon/themes',
	() => ({
		DEFAULT_GLASS_TRANSPARENCY: 50,
		getSurfaceMaterial: () => mockSettings,
		isSurfaceMaterialHighContrast: () => mockHighContrast,
		setSurfaceMaterial: (partial: Partial<SurfaceMaterialSettings>) => mockSetSurfaceMaterial(partial),
		subscribeSurfaceMaterial: (fn: () => void) => {
			materialListeners.add(fn);
			return () => materialListeners.delete(fn);
		}
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzSparkles: 'sparkles', mzInfo: 'info' } }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }), { virtual: true });
jest.mock('@mezon/utils', () => ({ IS_SAFARI: false }), { virtual: true });

describe('SurfaceMaterialSection', () => {
	beforeEach(() => {
		mockSettings = { mode: 'standard', intensity: 'balanced', lensRefraction: true, transparency: 50 };
		mockHighContrast = false;
		mockSetSurfaceMaterial.mockClear();
		materialListeners.clear();
	});

	it('hides tuning controls when Liquid Glass is disabled and reveals them when enabled', () => {
		const r = create(<SurfaceMaterialSection />);
		const toggle = r.root.findByProps({ 'data-testid': 'mz-surface-material-toggle' });
		expect(toggle.props.checked).toBe(false);
		expect(r.root.findAllByProps({ 'data-testid': 'mz-glass-intensity-balanced' })).toHaveLength(0);

		act(() => toggle.props.onChange({ target: { checked: true } }));
		expect(mockSetSurfaceMaterial).toHaveBeenCalledWith({ mode: 'liquid-glass' });
		expect(r.root.findByProps({ 'data-testid': 'mz-surface-material-toggle' }).props.checked).toBe(true);
		expect(r.root.findByProps({ 'data-testid': 'mz-glass-intensity-balanced' })).toBeDefined();
		expect(r.root.findByProps({ 'data-testid': 'mz-glass-transparency-slider' }).props.value).toBe(50);
		expect(r.root.findByProps({ 'data-testid': 'mz-glass-refraction-toggle' }).props.checked).toBe(true);
		r.unmount();
	});

	it('updates intensity, transparency slider, reset button, and refraction toggles cleanly', () => {
		mockSettings = { mode: 'liquid-glass', intensity: 'balanced', lensRefraction: true, transparency: 50 };
		mockHighContrast = true;

		const r = create(<SurfaceMaterialSection />);
		expect(r.root.findByProps({ 'data-testid': 'mz-glass-hc-notice' })).toBeDefined();

		const vividBtn = r.root.findByProps({ 'data-testid': 'mz-glass-intensity-vivid' });
		act(() => vividBtn.props.onClick());
		expect(mockSetSurfaceMaterial).toHaveBeenCalledWith({ intensity: 'vivid' as GlassIntensityPreset });

		const slider = r.root.findByProps({ 'data-testid': 'mz-glass-transparency-slider' });
		act(() => slider.props.onChange({ target: { value: '85' } }));
		expect(mockSetSurfaceMaterial).toHaveBeenCalledWith({ transparency: 85 });

		const resetBtn = r.root.findByProps({ 'data-testid': 'mz-glass-transparency-reset' });
		act(() => resetBtn.props.onClick());
		expect(mockSetSurfaceMaterial).toHaveBeenCalledWith({ transparency: 50 });

		const refractToggle = r.root.findByProps({ 'data-testid': 'mz-glass-refraction-toggle' });
		act(() => refractToggle.props.onChange({ target: { checked: false } }));
		expect(mockSetSurfaceMaterial).toHaveBeenCalledWith({ lensRefraction: false });
		r.unmount();
	});

	it('syncs range fill percentage at boundary values and uses top-only divider without 4-sided border conflict', () => {
		mockSettings = { mode: 'liquid-glass', intensity: 'subtle', lensRefraction: true, transparency: 0 };
		const r = create(<SurfaceMaterialSection />);
		const slider = r.root.findByProps({ 'data-testid': 'mz-glass-transparency-slider' });
		expect(slider.props.style).toEqual({ '--mz-range-pct': '0%' });
		expect(r.root.findByProps({ 'data-testid': 'mz-glass-transparency-reset' }).props.disabled).toBe(false);

		act(() => slider.props.onChange({ target: { value: '100' } }));
		expect(r.root.findByProps({ 'data-testid': 'mz-glass-transparency-slider' }).props.style).toEqual({ '--mz-range-pct': '100%' });

		const dividerNodes = r.root.findAllByProps({ className: 'pt-3.5 border-t-theme-primary flex flex-col gap-3.5 min-w-0' });
		expect(dividerNodes).toHaveLength(1);
		const balancedBtn = r.root.findByProps({ 'data-testid': 'mz-glass-intensity-balanced' });
		expect(balancedBtn.props.className).toContain('whitespace-nowrap');
		r.unmount();
	});
});
