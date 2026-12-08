import { useEffect, useState } from 'react';
import type { ThemeConfig } from '../lib/ThemeManager';
import { AVAILABLE_THEMES, ThemeManager } from '../lib/ThemeManager';

export interface UseThemeReturn {
	currentTheme: string;
	themes: ThemeConfig[];
	isLoading: boolean;
	error: string | null;
}

export const useTheme = (): UseThemeReturn => {
	const [currentTheme, setCurrentTheme] = useState<string>(() => ThemeManager.getCurrentTheme());
	const [isLoading] = useState<boolean>(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		return ThemeManager.subscribe(() => {
			setCurrentTheme(ThemeManager.getCurrentTheme());
		});
	}, []);

	useEffect(() => {
		if (error) {
			const timer = setTimeout(() => {
				setError(null);
			}, 5000);

			return () => clearTimeout(timer);
		}
		return undefined;
	}, [error]);

	return {
		currentTheme,
		themes: AVAILABLE_THEMES,
		isLoading,
		error
	};
};
