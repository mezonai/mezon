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
	if (typeof theme === 'string') {
		// Keep light appearances aligned with ThemeManager.isLightTheme.
		document.documentElement.classList.toggle('dark', !['light', 'sunrise', 'cisher'].includes(theme));
	}
} catch {
	// Ignore corrupted persist:apps — fall back to default theme so the app still boots.
}
