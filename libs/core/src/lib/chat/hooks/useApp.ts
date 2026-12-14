import { appActions, selectAccountProPlan, selectAllAccount, selectIsShowMemberList, selectTheme, useAppDispatch } from '@mezon/store';
import { ThemeManager, isCustomThemeId, reconcileProEntitlement } from '@mezon/themes';
import { useCallback, useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';

export function useApp() {
	const dispatch = useAppDispatch();
	const isShowMemberList = useSelector(selectIsShowMemberList);
	const appearanceTheme = useSelector(selectTheme);
	const userProfile = useSelector(selectAllAccount);
	const isUserPro = useSelector(selectAccountProPlan);
	const currentUserId = userProfile?.user?.id || null;
	const systemIsDark = window.matchMedia('(prefers-color-scheme: dark)');

	const setAppearanceTheme = useCallback(
		(value: string) => {
			dispatch(appActions.setTheme(value));
		},
		[dispatch]
	);

	const setIsShowMemberList = useCallback(
		(value: boolean) => {
			dispatch(appActions.setIsShowMemberList(value));
		},
		[dispatch]
	);

	useEffect(() => {
		ThemeManager.setActiveUserId(currentUserId);
	}, [currentUserId]);

	useEffect(() => {
		if (!appearanceTheme) {
			setAppearanceTheme(ThemeManager.getCurrentTheme());
		}
	}, [appearanceTheme, setAppearanceTheme]);

	useEffect(() => {
		if (!currentUserId || !appearanceTheme) return;
		const { fallbackTheme } = reconcileProEntitlement(appearanceTheme, Boolean(isUserPro), currentUserId);
		if (fallbackTheme && fallbackTheme !== appearanceTheme) {
			setAppearanceTheme(fallbackTheme);
		}
	}, [appearanceTheme, currentUserId, isUserPro, setAppearanceTheme]);

	useEffect(() => {
		if (!appearanceTheme) return;
		if (currentUserId && !isUserPro && isCustomThemeId(appearanceTheme)) {
			return;
		}

		const currentThemeInStorage = ThemeManager.getCurrentTheme();
		if (currentThemeInStorage === appearanceTheme && ThemeManager.isThemeApplied(appearanceTheme)) {
			const appearanceType = ThemeManager.getAppearanceType(appearanceTheme);
			document.documentElement.classList.toggle('dark', appearanceType !== 'light');
			document.documentElement.style.colorScheme = appearanceType;
			return;
		}

		ThemeManager.loadTheme(appearanceTheme, !isCustomThemeId(appearanceTheme))
			.then((appearanceType) => {
				document.documentElement.classList.toggle('dark', appearanceType !== 'light');
				document.documentElement.style.colorScheme = appearanceType;
			})
			.catch((error) => {
				console.error('Failed to load theme:', error);
				document.documentElement.classList.add('dark');
			});
	}, [appearanceTheme, currentUserId, isUserPro]);

	return useMemo(
		() => ({
			isShowMemberList,
			setIsShowMemberList,
			setAppearanceTheme,
			systemIsDark
		}),
		[isShowMemberList, setIsShowMemberList, setAppearanceTheme, systemIsDark]
	);
}
