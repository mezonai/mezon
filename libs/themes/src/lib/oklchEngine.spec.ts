import {
	ALLOWED_CUSTOM_CSS_VARS,
	QUY_DAO_PRESETS,
	SAMPLE_PRO_MODS,
	adaptRoleColor,
	decodeShareCode,
	deriveCustomTheme,
	encodeShareCode,
	hexToRgb,
	relativeLuminance,
	slugifyThemeName,
	validateCustomThemeSpec,
	wcagContrast
} from './oklchEngine';

describe('oklchEngine', () => {
	it('passes all 16 WCAG checks across all 14 standard presets and 2 sample Pro mods', () => {
		for (const preset of QUY_DAO_PRESETS) {
			const derived = deriveCustomTheme(preset.spec);
			expect(derived.report.failCount).toBe(0);
			expect(derived.report.total).toBe(16);
			for (const cssVar of Object.keys(derived.cssVars)) {
				expect(ALLOWED_CUSTOM_CSS_VARS.has(cssVar)).toBe(true);
			}
		}

		for (const mod of SAMPLE_PRO_MODS) {
			const derived = deriveCustomTheme(mod);
			expect(derived.report.failCount).toBe(0);
			expect(derived.report.total).toBe(16);
		}
	});

	it('enforces AAA 7:1 across Dark, Light, and High Contrast policies', () => {
		const darkPreset = QUY_DAO_PRESETS.find((p) => p.key === 'dark')!;
		const lightPreset = QUY_DAO_PRESETS.find((p) => p.key === 'light')!;
		const hcPreset = QUY_DAO_PRESETS.find((p) => p.key === 'contrast')!;

		const darkAaa = deriveCustomTheme({
			...darkPreset.spec,
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aaa', autoFixContrast: true }
		});
		const lightAaa = deriveCustomTheme({
			...lightPreset.spec,
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aaa', autoFixContrast: true }
		});
		const hc = deriveCustomTheme(hcPreset.spec);

		expect(darkAaa.report.failCount).toBe(0);
		expect(darkAaa.report.status).toBe('AAA');
		expect(lightAaa.report.failCount).toBe(0);
		expect(lightAaa.report.status).toBe('AAA');
		expect(hc.report.status).toBe('AAA');
		expect(hc.cssVars['--mz-focus-w']).toBe('3px');
		expect(hc.cssVars['--mz-shadow-card']).toBe('none');
	});

	it('maintains monotonic elevation on Obsidian Amber (night_amber)', () => {
		const nightAmber = QUY_DAO_PRESETS.find((p) => p.key === 'night_amber')!;
		const derived = deriveCustomTheme(nightAmber.spec);
		const lRail = relativeLuminance(hexToRgb(derived.tokens.rail)!);
		const lSide = relativeLuminance(hexToRgb(derived.tokens.side)!);
		const lChat = relativeLuminance(hexToRgb(derived.tokens.chat)!);
		const lRaised = relativeLuminance(hexToRgb(derived.tokens.raised)!);

		expect(lRail).toBeLessThan(lSide);
		expect(lSide).toBeLessThan(lChat);
		expect(lChat).toBeLessThan(lRaised);
	});

	it('preserves explicit zero values for hue, chroma, angle, and intensity', () => {
		const res = validateCustomThemeSpec({
			v: 1,
			name: 'Zero Values',
			baseMode: 'dark',
			seed: { surfaceHue: 0, surfaceChroma: 0, accentHex: '#882bda', railTone: 'match' },
			backdrop: { enabled: true, angle: 0, stops: ['#111111', '#222222'], intensity: 0 }
		});

		expect(res.ok).toBe(true);
		expect(res.spec?.seed.surfaceHue).toBe(0);
		expect(res.spec?.seed.surfaceChroma).toBe(0);
		expect(res.spec?.backdrop?.angle).toBe(0);
		expect(res.spec?.backdrop?.intensity).toBe(0);
	});

	it('blocks raw CSS injection, unsupported keys, invalid hex, oversized payloads, and HTML tags', () => {
		expect(decodeShareCode('body { background: url("https://evil.example/a.png"); }').ok).toBe(false);
		expect(decodeShareCode(`MZTH1:${'a'.repeat(5000)}`).ok).toBe(false);
		expect(
			validateCustomThemeSpec({
				v: 1,
				name: 'Bad Hex',
				baseMode: 'dark',
				seed: { surfaceHue: 10, surfaceChroma: 0.02, accentHex: 'url(evil)', railTone: 'match' }
			}).ok
		).toBe(false);
		expect(
			validateCustomThemeSpec({
				v: 1,
				name: 'Bad Override',
				baseMode: 'dark',
				seed: { surfaceHue: 10, surfaceChroma: 0.02, accentHex: '#882bda', railTone: 'match' },
				surfaceOverrides: { rawCss: 'red' }
			}).ok
		).toBe(false);

		const xss = validateCustomThemeSpec({
			v: 1,
			name: '<img src=x onerror=alert(1)>',
			baseMode: 'dark',
			seed: { surfaceHue: 10, surfaceChroma: 0.02, accentHex: '#882bda', railTone: 'match' }
		});
		expect(xss.ok).toBe(true);
		expect(xss.spec?.name).not.toMatch(/[<>]/);
	});

	it('roundtrips MZTH1 share codes and normalizes Vietnamese filenames', () => {
		const mod = SAMPLE_PRO_MODS[0];
		const code = encodeShareCode(mod);
		expect(code.startsWith('MZTH1:')).toBe(true);
		const decoded = decodeShareCode(code);
		expect(decoded.ok).toBe(true);
		expect(decoded.spec?.name).toBe(mod.name);
		expect(decoded.spec?.seed.accentHex).toBe(mod.seed.accentHex);

		expect(slugifyThemeName('Tím Đêm Quỹ Đạo')).toBe('tim-dem-quy-dao');
	});

	it('adapts low-contrast role colors to >= 4.5:1 on Light and >= 7.0:1 on High Contrast', () => {
		const adaptedLight = adaptRoleColor('#99aab5', '#fcfbff', 4.5);
		expect(wcagContrast(adaptedLight, '#fcfbff')).toBeGreaterThanOrEqual(4.5);

		const hc = deriveCustomTheme(QUY_DAO_PRESETS.find((p) => p.key === 'contrast')!.spec);
		const adaptedHc = adaptRoleColor('#a855f7', hc.mentionBgHex, 7.0);
		expect(wcagContrast(adaptedHc, hc.mentionBgHex)).toBeGreaterThanOrEqual(7.0);
	});

	it('keeps --bg-primary readable for light themes that use a dark or brand clan rail', () => {
		for (const key of ['mezon_violet', 'coral_studio'] as const) {
			const preset = QUY_DAO_PRESETS.find((p) => p.key === key);
			expect(preset).toBeDefined();
			const derived = deriveCustomTheme(preset!.spec);
			expect(derived.isLight).toBe(true);
			expect(derived.railIsDark).toBe(true);
			expect(derived.cssVars['--mz-rail']).not.toBe(derived.cssVars['--bg-primary']);
			expect(wcagContrast(derived.tokens.t2, derived.cssVars['--bg-primary'])).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('computes worst-case backdrop surfaces so adapted role colors pass AA across gradient stops', () => {
		const purpleHaze = deriveCustomTheme(QUY_DAO_PRESETS.find((p) => p.key === 'purple_haze')!.spec);
		const adaptedPurple = adaptRoleColor('#a855f7', purpleHaze.worstChatHex, 4.5);
		expect(wcagContrast(adaptedPurple, '#1a152c')).toBeGreaterThanOrEqual(4.5);
		expect(wcagContrast(adaptedPurple, '#071a28')).toBeGreaterThanOrEqual(4.5);

		const brightBackdrop = deriveCustomTheme({
			v: 1,
			id: 'bright_grad',
			name: 'Bright Grad',
			baseMode: 'dark',
			seed: { surfaceHue: 220, surfaceChroma: 0.02, accentHex: '#882bda', railTone: 'match' },
			backdrop: { enabled: true, angle: 145, stops: ['#00ffff', '#ffffff'], intensity: 100 },
			surfaceOverrides: {},
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		});
		const adaptedCustom = adaptRoleColor('#a855f7', brightBackdrop.worstChatHex, 4.5);
		expect(wcagContrast(adaptedCustom, brightBackdrop.worstChatHex)).toBeGreaterThanOrEqual(4.5);
	});

	it('uses the WCAG luminance crossover in adaptRoleColor and passes dark AAA with bright accents', () => {
		for (const midSurface of ['#787878', '#808080']) {
			const adapted = adaptRoleColor('#99aab5', midSurface, 4.5);
			expect(wcagContrast(adapted, midSurface)).toBeGreaterThanOrEqual(4.5);
		}

		const yellowDarkAaa = deriveCustomTheme({
			v: 1,
			id: 'yellow_aaa',
			name: 'Yellow AAA',
			baseMode: 'dark',
			seed: { surfaceHue: 260, surfaceChroma: 0.016, accentHex: '#ffff00', railTone: 'match' },
			backdrop: { enabled: false, angle: 145, stops: ['#111111', '#222222'], intensity: 0 },
			surfaceOverrides: {},
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aaa', autoFixContrast: true }
		});
		expect(yellowDarkAaa.report.failCount).toBe(0);
		expect(yellowDarkAaa.report.status).toBe('AAA');
		expect(yellowDarkAaa.cssVars['--bg-button-primary']).toBe(yellowDarkAaa.tokens.accent);
		expect(yellowDarkAaa.cssVars['--bg-button-secondary']).toBe(yellowDarkAaa.tokens.hover);
		expect(yellowDarkAaa.cssVars['--bg-count-page-active']).toBe(yellowDarkAaa.tokens.accent);
		expect(yellowDarkAaa.cssVars['--text-count-page-active']).toBe(yellowDarkAaa.tokens.on_accent);
	});
});
