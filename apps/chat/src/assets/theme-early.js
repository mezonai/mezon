try {
	document.documentElement.classList.add('mz-booting');
	const lightThemes = ['light', 'sunrise', 'cisher', 'calm_daylight', 'coral_studio', 'mezon_violet'];
	let theme = localStorage.getItem('current-theme');
	if (!theme) {
		const appData = JSON.parse(localStorage.getItem('persist:apps') || '{}');
		const serializedTheme = appData?.themeApp ?? appData?.theme;
		if (typeof serializedTheme === 'string') {
			try {
				theme = JSON.parse(serializedTheme);
			} catch {
				theme = serializedTheme;
			}
		}
	}
	if (typeof theme === 'string' && theme.startsWith('custom:')) {
		const cachedRaw = localStorage.getItem('mezon:custom-theme-boot:v1');
		if (cachedRaw) {
			const cached = JSON.parse(cachedRaw);
			if (cached && cached.themeId === theme && cached.cssVars && typeof cached.cssVars === 'object') {
				const style = document.documentElement.style;
				for (const [k, v] of Object.entries(cached.cssVars)) {
					if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string' && !/[;{}]|url\s*\(/i.test(v)) {
						style.setProperty(k, v);
					}
				}
				const isLight = Boolean(cached.isLight);
				document.documentElement.classList.toggle('dark', !isLight);
				style.colorScheme = isLight ? 'light' : 'dark';
			}
		}
	} else if (typeof theme === 'string') {
		const isLight = lightThemes.includes(theme);
		document.documentElement.classList.toggle('dark', !isLight);
		document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
	}
} catch {
	document.documentElement.classList.remove('mz-booting');
}
