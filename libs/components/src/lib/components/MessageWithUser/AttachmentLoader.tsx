import { ThemeManager, type ThemeName } from '@mezon/themes';

export const AttachmentLoader = ({ appearanceTheme }: { appearanceTheme: ThemeName | string }) => {
	return (
		<div className="w-[30px] h-[30px] flex justify-center items-center">
			<div className={ThemeManager.isLightTheme(appearanceTheme) ? 'light-attachment-loader' : 'dark-attachment-loader'} />
		</div>
	);
};
