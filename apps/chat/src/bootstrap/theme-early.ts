const LIGHT_THEMES = ['light', 'sunrise', 'cisher', 'calm_daylight', 'coral_studio', 'mezon_violet'];

try {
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
			if (cached && cached.themeId === theme) {
				const isLight = Boolean(cached.isLight);
				document.documentElement.classList.toggle('dark', !isLight);
				document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
			}
		}
	} else if (typeof theme === 'string') {
		const isLight = LIGHT_THEMES.includes(theme);
		document.documentElement.classList.toggle('dark', !isLight);
		document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
	}
} catch {
	document.documentElement.classList.remove('mz-booting');
}
