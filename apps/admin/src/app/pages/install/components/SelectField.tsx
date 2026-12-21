import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { useId } from 'react';
import Select from 'react-select';

export type SelectFieldConfig = {
	label: string;
	placeholder: string;
	value: string;
	onChange: (value: string) => void;
	errorMessage?: string;
	options: { label?: string; value: string }[];
};

const SelectField = ({ label, placeholder, options, value, onChange, errorMessage }: SelectFieldConfig) => {
	const id = useId();
	return (
		<div>
			<label htmlFor={id} className="mb-1.5 block text-sm font-medium">
				{label}
			</label>
			<Select
				inputId={id}
				unstyled
				isSearchable={false}
				placeholder={placeholder}
				options={options}
				value={options.find((option) => option.value === value) ?? null}
				onChange={(option) => option && onChange(option.value)}
				aria-invalid={!!errorMessage}
				aria-errormessage={errorMessage ? `${id}-error` : undefined}
				menuPlacement="auto"
				maxMenuHeight={224}
				components={{ IndicatorSeparator: null }}
				className="text-sm"
				classNames={{
					control: ({ isFocused }) =>
						`h-10 !cursor-pointer rounded-md border bg-white px-3 dark:bg-bgModifierHover ${
							errorMessage
								? 'border-colorDanger dark:border-colorTextError'
								: isFocused
									? 'border-gray-500 dark:border-borderDividerLight'
									: 'border-borderLightTabs dark:border-white/10'
						}`,
					placeholder: () => 'text-gray-500 dark:text-textSecondary',
					dropdownIndicator: () => 'text-textSecondary800 dark:text-textSecondary [&_svg]:size-4',
					menu: () => 'my-1 rounded-md border border-borderLightTabs bg-white shadow-md dark:border-borderClan dark:bg-bgSecondary',
					menuList: () => 'p-1 [scrollbar-width:thin] [scrollbar-color:#b5bac1_transparent] dark:[scrollbar-color:#60636b_transparent]',
					option: ({ isFocused }) =>
						`!cursor-pointer rounded px-2 py-2 ${isFocused ? 'bg-bgLightSecondary dark:bg-bgModifierHover' : 'dark:text-textPrimary'}`,
					noOptionsMessage: () => 'p-2 text-gray-500 dark:text-textSecondary'
				}}
				formatOptionLabel={(option, { context }) => (
					<span className="flex items-center justify-between gap-2">
						<span className="truncate">{option.label}</span>
						{context === 'menu' && option.value === value && <MezonIcon icon={MzIcons16.mzCheck} className="shrink-0" />}
					</span>
				)}
			/>
			{errorMessage && (
				<p id={`${id}-error`} role="alert" className="mt-1 text-sm text-colorDanger dark:text-colorTextError">
					{errorMessage}
				</p>
			)}
		</div>
	);
};

export default SelectField;
