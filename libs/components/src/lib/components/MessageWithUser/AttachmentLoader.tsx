import type { ThemeName } from '@mezon/themes';

export const AttachmentLoader = ({ appearanceTheme }: { appearanceTheme: ThemeName }) => {
	return (
		<div className="w-[30px] h-[30px] flex justify-center items-center">
			<div className={appearanceTheme === 'light' ? 'light-attachment-loader' : 'dark-attachment-loader'} />
		</div>
	);
};
