import { ThemeManager } from '@mezon/themes';

export const AttachmentLoader = ({ appearanceTheme }: { appearanceTheme: string }) => {
	return (
		<div className="w-[30px] h-[30px] flex justify-center items-center">
			<div className={ThemeManager.isLightTheme(appearanceTheme) ? 'light-attachment-loader' : 'dark-attachment-loader'} />
		</div>
	);
};
